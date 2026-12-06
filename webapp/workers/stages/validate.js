#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const AWS = require("aws-sdk");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

// Magic bytes for common file types
const MAGIC_SIGNATURES = {
  "application/pdf": [Buffer.from([0x25, 0x50, 0x44, 0x46])], // %PDF
  "image/png": [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  "image/jpeg": [Buffer.from([0xff, 0xd8, 0xff])],
  "image/gif": [Buffer.from("GIF87a"), Buffer.from("GIF89a")],
  "image/webp": [Buffer.from("RIFF")], // first 4 bytes; "WEBP" at offset 8
  "application/zip": [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  ],
  "text/plain": [], // no magic bytes check for text
};

class ValidateWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_VALIDATE_QUEUE_URL;
    super("validate", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.rawBucket = process.env.S3_RAW_BUCKET;
  }

  async process(message) {
    const { job_id, tenant_id, upload_id, s3_key, content_type, size_bytes, sha256: declaredSha } = message;

    logger.info({ jobId: job_id, s3Key: s3_key, contentType: content_type }, "Validating upload");

    // 1. Download first 8KB for magic byte check
    const headChunk = await this.s3
      .getObject({
        Bucket: this.rawBucket,
        Key: s3_key,
        Range: "bytes=0-8191",
      })
      .promise();

    const headerBytes = headChunk.Body;

    // 2. Magic byte validation
    if (content_type && MAGIC_SIGNATURES[content_type] && MAGIC_SIGNATURES[content_type].length > 0) {
      const signatures = MAGIC_SIGNATURES[content_type];
      const matches = signatures.some((sig) => {
        if (headerBytes.length < sig.length) return false;
        return sig.every((byte, i) => headerBytes[i] === byte);
      });

      if (!matches) {
        const err = new Error(
          `Content-type mismatch: declared ${content_type} but magic bytes do not match. ` +
          `First 8 bytes: ${headerBytes.slice(0, 8).toString("hex")}`
        );
        err.permanent = true;
        throw err;
      }
    }

    // 3. Verify actual size matches declared size
    const headResult = await this.s3
      .headObject({
        Bucket: this.rawBucket,
        Key: s3_key,
      })
      .promise();

    const actualSize = headResult.ContentLength;
    if (size_bytes && actualSize !== parseInt(size_bytes, 10)) {
      const err = new Error(
        `Size mismatch: declared ${size_bytes} bytes but actual is ${actualSize} bytes`
      );
      err.permanent = true;
      throw err;
    }

    // 4. Recompute SHA-256 of full object
    const computedSha = await this._computeSha256(s3_key);

    if (declaredSha && computedSha !== declaredSha) {
      const err = new Error(
        `SHA-256 mismatch: declared ${declaredSha} but computed ${computedSha}`
      );
      err.permanent = true;
      throw err;
    }

    logger.info(
      { jobId: job_id, actualSize, computedSha, contentType: content_type },
      "Validation passed"
    );
  }

  async _computeSha256(s3Key) {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash("sha256");
      const stream = this.s3
        .getObject({ Bucket: this.rawBucket, Key: s3Key })
        .createReadStream();

      stream.on("data", (chunk) => hash.update(chunk));
      stream.on("end", () => resolve(hash.digest("hex")));
      stream.on("error", (err) => reject(err));
    });
  }
}

module.exports = ValidateWorker;
