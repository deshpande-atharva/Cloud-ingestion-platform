#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const AWS = require("aws-sdk");
const { getModels, getSequelize } = require("../../models");
const jobStateMachine = require("../../services/jobStateMachine");
const outboxService = require("../../services/outboxService");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

class FinalizeWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_FINALIZE_QUEUE_URL;
    super("finalize", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.processedBucket = process.env.S3_PROCESSED_BUCKET || process.env.S3_RAW_BUCKET;
  }

  async process(message) {
    const { job_id, tenant_id } = message;

    logger.info({ jobId: job_id }, "Finalizing job");

    const { JobStage, Job } = getModels();

    // Check prerequisite stages (thumbnail, redact) are SUCCEEDED or SKIPPED
    const prerequisites = ["thumbnail", "redact"];
    const stages = await JobStage.findAll({
      where: { job_id, stage: prerequisites },
    });

    for (const stage of stages) {
      if (stage.status !== "SUCCEEDED" && stage.status !== "SKIPPED") {
        const err = new Error(
          `Prerequisite stage "${stage.stage}" is in status ${stage.status}, cannot finalize`
        );
        // If a prerequisite has permanently failed, finalization should also permanently fail
        if (stage.status === "FAILED_PERMANENT") {
          err.permanent = true;
        }
        throw err;
      }
    }

    // Gather all artifacts
    const prefix = `tenants/${tenant_id}/jobs/${job_id}/`;
    const artifacts = [];

    const listResult = await this.s3
      .listObjectsV2({
        Bucket: this.processedBucket,
        Prefix: prefix,
      })
      .promise();

    for (const obj of listResult.Contents || []) {
      // Skip manifest itself if it exists from a previous attempt
      if (obj.Key.endsWith("manifest.json")) continue;

      const head = await this.s3
        .headObject({ Bucket: this.processedBucket, Key: obj.Key })
        .promise();

      // Compute SHA-256 of artifact
      const sha256 = await this._computeSha256(obj.Key);

      artifacts.push({
        name: obj.Key.split("/").pop(),
        s3_key: obj.Key,
        sha256,
        size_bytes: head.ContentLength,
      });
    }

    // Load findings summary if available
    let findingsSummary = null;
    try {
      const findingsObj = await this.s3
        .getObject({
          Bucket: this.processedBucket,
          Key: `${prefix}findings.json`,
        })
        .promise();

      const findings = JSON.parse(findingsObj.Body.toString("utf8"));
      // Create summary with counts by type
      const counts = {};
      for (const f of findings) {
        counts[f.type] = (counts[f.type] || 0) + 1;
      }
      findingsSummary = { total: findings.length, by_type: counts };
    } catch (err) {
      if (err.code !== "NoSuchKey") throw err;
      findingsSummary = { total: 0, by_type: {} };
    }

    // Create manifest
    const manifest = {
      job_id,
      tenant_id,
      artifacts,
      findings: findingsSummary,
      worker_image_digest: process.env.WORKER_IMAGE_DIGEST || "unknown",
      finalized_at: new Date().toISOString(),
    };

    const manifestKey = `${prefix}manifest.json`;
    await this.s3
      .putObject({
        Bucket: this.processedBucket,
        Key: manifestKey,
        Body: JSON.stringify(manifest, null, 2),
        ContentType: "application/json",
      })
      .promise();

    // Transition job to COMPLETED
    const sequelize = getSequelize();
    const transaction = await sequelize.transaction();
    try {
      const job = await Job.findByPk(job_id, { transaction, lock: true });

      if (job && !jobStateMachine.TERMINAL_STATES.includes(job.status)) {
        // Ensure job is in PROCESSING state
        if (job.status === "PENDING") {
          await jobStateMachine.transition(job, "QUEUED", "worker", "finalize", transaction);
          job.status = "QUEUED";
          job.version += 1;
        }
        if (job.status === "QUEUED") {
          await jobStateMachine.transition(job, "PROCESSING", "worker", "finalize", transaction);
          job.status = "PROCESSING";
          job.version += 1;
        }

        await jobStateMachine.transition(
          job,
          "COMPLETED",
          "worker",
          "All stages completed",
          transaction
        );

        await outboxService.createEvent(
          "job",
          job_id,
          "job.completed",
          {
            job_id,
            tenant_id,
            status: "COMPLETED",
            manifest_key: manifestKey,
            artifacts_count: artifacts.length,
            findings_count: findingsSummary.total,
            completed_at: new Date().toISOString(),
          },
          transaction
        );
      }

      await transaction.commit();
    } catch (err) {
      await transaction.rollback();
      throw err;
    }

    logger.info(
      { jobId: job_id, manifestKey, artifactsCount: artifacts.length },
      "Job finalized and completed"
    );
  }

  async _computeSha256(s3Key) {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash("sha256");
      const stream = this.s3
        .getObject({ Bucket: this.processedBucket, Key: s3Key })
        .createReadStream();

      stream.on("data", (chunk) => hash.update(chunk));
      stream.on("end", () => resolve(hash.digest("hex")));
      stream.on("error", (err) => reject(err));
    });
  }
}

module.exports = FinalizeWorker;
