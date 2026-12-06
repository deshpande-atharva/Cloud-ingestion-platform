#!/usr/bin/env node
"use strict";

const { execFile } = require("child_process");
const { promisify } = require("util");
const path = require("path");
const os = require("os");
const fs = require("fs");
const fsp = fs.promises;
const AWS = require("aws-sdk");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

const execFileAsync = promisify(execFile);

const MAX_PAGES = 1000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024; // 10 MB
const EXTRACT_TIMEOUT = 60000; // 60 seconds

class ExtractWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_EXTRACT_QUEUE_URL;
    super("extract", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.rawBucket = process.env.S3_RAW_BUCKET;
    this.processedBucket = process.env.S3_PROCESSED_BUCKET || this.rawBucket;
  }

  async process(message) {
    const { job_id, tenant_id, s3_key, content_type } = message;

    logger.info({ jobId: job_id, contentType: content_type }, "Extracting text");

    const outputKey = `tenants/${tenant_id}/jobs/${job_id}/extracted.txt`;
    let extractedText;

    switch (content_type) {
      case "application/pdf":
        extractedText = await this._extractPdf(s3_key, job_id);
        break;

      case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        extractedText = await this._extractDocx(s3_key, job_id);
        break;

      case "text/plain":
        extractedText = await this._extractPlainText(s3_key);
        break;

      default: {
        logger.info({ jobId: job_id, contentType: content_type }, "Unsupported content type for extraction, skipping");
        // Set stage to SKIPPED — handled by modifying the success path in base
        const { JobStage } = require("../../models").getModels();
        await JobStage.update(
          {
            status: "SKIPPED",
            lease_owner: null,
            lease_until: null,
            finished_at: new Date(),
            version: require("../../models").getSequelize().literal("version + 1"),
          },
          { where: { job_id, stage: this.stageName } }
        );
        // Create a marker so base.js success path does not overwrite
        this._skipped = true;
        return;
      }
    }

    // Guard: max output size
    if (Buffer.byteLength(extractedText, "utf8") > MAX_OUTPUT_BYTES) {
      const err = new Error(`Extracted text exceeds maximum size of ${MAX_OUTPUT_BYTES} bytes`);
      err.permanent = true;
      throw err;
    }

    // Write extracted text to processed bucket
    await this.s3
      .putObject({
        Bucket: this.processedBucket,
        Key: outputKey,
        Body: extractedText,
        ContentType: "text/plain; charset=utf-8",
      })
      .promise();

    logger.info(
      { jobId: job_id, outputKey, bytes: Buffer.byteLength(extractedText, "utf8") },
      "Text extraction complete"
    );
  }

  async _extractPdf(s3Key, jobId) {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), `extract-${jobId}-`));
    const inputPath = path.join(tmpDir, "input.pdf");
    const outputPath = path.join(tmpDir, "output.txt");

    try {
      // Download PDF
      const obj = await this.s3
        .getObject({ Bucket: this.rawBucket, Key: s3Key })
        .promise();
      await fsp.writeFile(inputPath, obj.Body);

      // Check page count with pdfinfo (part of poppler)
      try {
        const { stdout: infoOut } = await execFileAsync("pdfinfo", [inputPath], {
          timeout: 10000,
        });
        const pagesMatch = infoOut.match(/Pages:\s+(\d+)/);
        if (pagesMatch) {
          const pageCount = parseInt(pagesMatch[1], 10);
          if (pageCount > MAX_PAGES) {
            const err = new Error(`PDF has ${pageCount} pages, exceeding limit of ${MAX_PAGES}`);
            err.permanent = true;
            throw err;
          }
        }
      } catch (infoErr) {
        // If pdfinfo fails, proceed with extraction anyway — pdftotext will catch corrupt PDFs
        if (infoErr.permanent) throw infoErr;
        logger.warn({ jobId, error: infoErr.message }, "pdfinfo failed, proceeding with extraction");
      }

      // Extract text
      await execFileAsync("pdftotext", ["-layout", inputPath, outputPath], {
        timeout: EXTRACT_TIMEOUT,
      });

      const text = await fsp.readFile(outputPath, "utf8");
      return text;
    } finally {
      // Cleanup temp files
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async _extractDocx(s3Key, jobId) {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), `extract-${jobId}-`));
    const inputPath = path.join(tmpDir, "input.docx");
    const outputPath = path.join(tmpDir, "output.txt");

    try {
      // Download DOCX
      const obj = await this.s3
        .getObject({ Bucket: this.rawBucket, Key: s3Key })
        .promise();
      await fsp.writeFile(inputPath, obj.Body);

      // Convert with pandoc
      await execFileAsync(
        "pandoc",
        ["-f", "docx", "-t", "plain", "--wrap=none", "-o", outputPath, inputPath],
        { timeout: EXTRACT_TIMEOUT }
      );

      const text = await fsp.readFile(outputPath, "utf8");
      return text;
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async _extractPlainText(s3Key) {
    const obj = await this.s3
      .getObject({ Bucket: this.rawBucket, Key: s3Key })
      .promise();
    return obj.Body.toString("utf8");
  }
}

module.exports = ExtractWorker;
