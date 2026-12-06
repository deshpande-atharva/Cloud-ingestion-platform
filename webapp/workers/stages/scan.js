#!/usr/bin/env node
"use strict";

const net = require("net");
const AWS = require("aws-sdk");
const { getModels, getSequelize } = require("../../models");
const outboxService = require("../../services/outboxService");
const jobStateMachine = require("../../services/jobStateMachine");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

const CLAMD_HOST = process.env.CLAMD_HOST || "localhost";
const CLAMD_PORT = parseInt(process.env.CLAMD_PORT, 10) || 3310;
const CLAMD_TIMEOUT = parseInt(process.env.CLAMD_TIMEOUT, 10) || 120000; // 2 minutes
const MAX_CHUNK_SIZE = 2048; // ClamAV INSTREAM chunk size

class ScanWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_SCAN_QUEUE_URL;
    super("scan", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.rawBucket = process.env.S3_RAW_BUCKET;
  }

  async process(message) {
    const { job_id, tenant_id, s3_key } = message;

    logger.info({ jobId: job_id, s3Key: s3_key }, "Scanning file with ClamAV");

    // Stream file from S3 to ClamAV via INSTREAM protocol
    const scanResult = await this._scanWithClamd(s3_key);

    if (scanResult.infected) {
      logger.warn(
        { jobId: job_id, virus: scanResult.virus, s3Key: s3_key },
        "File infected, quarantining"
      );

      // Move object to quarantine prefix
      const quarantineKey = `tenants/${tenant_id}/quarantine/${s3_key.split("/").pop()}`;

      await this.s3
        .copyObject({
          Bucket: this.rawBucket,
          CopySource: `${this.rawBucket}/${s3_key}`,
          Key: quarantineKey,
        })
        .promise();

      await this.s3
        .deleteObject({
          Bucket: this.rawBucket,
          Key: s3_key,
        })
        .promise();

      // Transition job to QUARANTINED
      const sequelize = getSequelize();
      const { Job } = getModels();

      const transaction = await sequelize.transaction();
      try {
        const job = await Job.findByPk(job_id, { transaction });
        if (job && !jobStateMachine.TERMINAL_STATES.includes(job.status)) {
          // First transition to PROCESSING if needed
          if (job.status === "PENDING") {
            await jobStateMachine.transition(job, "QUEUED", "worker", "scan_started", transaction);
            job.status = "QUEUED";
            job.version += 1;
          }
          if (job.status === "QUEUED") {
            await jobStateMachine.transition(job, "PROCESSING", "worker", "scan_processing", transaction);
            job.status = "PROCESSING";
            job.version += 1;
          }
          await jobStateMachine.transition(
            job,
            "QUARANTINED",
            "worker",
            `Virus detected: ${scanResult.virus}`,
            transaction
          );

          await outboxService.createEvent(
            "job",
            job_id,
            "job.quarantined",
            {
              job_id,
              tenant_id,
              virus: scanResult.virus,
              quarantine_key: quarantineKey,
              quarantined_at: new Date().toISOString(),
            },
            transaction
          );
        }
        await transaction.commit();
      } catch (err) {
        await transaction.rollback();
        throw err;
      }

      // Mark this stage as FAILED_PERMANENT (quarantine is terminal)
      const permErr = new Error(`Virus detected: ${scanResult.virus}`);
      permErr.permanent = true;
      throw permErr;
    }

    logger.info({ jobId: job_id }, "File scan clean");
  }

  /**
   * Stream file to ClamAV daemon using INSTREAM protocol.
   * Protocol: send "zINSTREAM\0", then chunks as [4-byte big-endian length][data],
   * end with [0x00000000]. Read response.
   */
  _scanWithClamd(s3Key) {
    return new Promise((resolve, reject) => {
      const socket = new net.Socket();
      let response = "";
      let finished = false;

      const cleanup = () => {
        if (!finished) {
          finished = true;
          socket.destroy();
        }
      };

      socket.setTimeout(CLAMD_TIMEOUT);

      socket.on("timeout", () => {
        cleanup();
        reject(new Error("ClamAV scan timeout"));
      });

      socket.on("error", (err) => {
        cleanup();
        reject(err);
      });

      socket.on("data", (data) => {
        response += data.toString();
      });

      socket.on("end", () => {
        finished = true;
        const result = this._parseResponse(response);
        resolve(result);
      });

      socket.connect(CLAMD_PORT, CLAMD_HOST, () => {
        // Send INSTREAM command
        socket.write("zINSTREAM\0");

        // Stream S3 object through ClamAV
        const s3Stream = this.s3
          .getObject({ Bucket: this.rawBucket, Key: s3Key })
          .createReadStream();

        s3Stream.on("data", (chunk) => {
          // Send chunks in MAX_CHUNK_SIZE pieces
          let offset = 0;
          while (offset < chunk.length) {
            const end = Math.min(offset + MAX_CHUNK_SIZE, chunk.length);
            const slice = chunk.slice(offset, end);
            const lengthBuf = Buffer.alloc(4);
            lengthBuf.writeUInt32BE(slice.length, 0);
            socket.write(lengthBuf);
            socket.write(slice);
            offset = end;
          }
        });

        s3Stream.on("end", () => {
          // Send zero-length chunk to signal end of stream
          const endBuf = Buffer.alloc(4, 0);
          socket.write(endBuf);
        });

        s3Stream.on("error", (err) => {
          cleanup();
          reject(err);
        });
      });
    });
  }

  _parseResponse(response) {
    // ClamAV response format: "stream: OK" or "stream: <virus_name> FOUND"
    const trimmed = response.replace(/\0/g, "").trim();

    if (trimmed.endsWith("OK")) {
      return { infected: false, virus: null };
    }

    const match = trimmed.match(/^stream:\s+(.+)\s+FOUND$/);
    if (match) {
      return { infected: true, virus: match[1] };
    }

    // If we cannot parse, treat as error
    throw new Error(`Unexpected ClamAV response: ${trimmed}`);
  }
}

module.exports = ScanWorker;
