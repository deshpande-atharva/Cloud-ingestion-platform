#!/usr/bin/env node
"use strict";

const AWS = require("aws-sdk");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

// PII detection patterns
const PII_PATTERNS = {
  email: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  phone: /(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}/g,
  ssn: /\d{3}-\d{2}-\d{4}/g,
  credit_card: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{1,4}\b/g,
};

class RedactWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_REDACT_QUEUE_URL;
    super("redact", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.processedBucket = process.env.S3_PROCESSED_BUCKET || process.env.S3_RAW_BUCKET;
  }

  async process(message) {
    const { job_id, tenant_id } = message;

    logger.info({ jobId: job_id }, "Running PII redaction");

    const extractedKey = `tenants/${tenant_id}/jobs/${job_id}/extracted.txt`;

    // Read extracted text
    let text;
    try {
      const obj = await this.s3
        .getObject({ Bucket: this.processedBucket, Key: extractedKey })
        .promise();
      text = obj.Body.toString("utf8");
    } catch (err) {
      if (err.code === "NoSuchKey") {
        // No extracted text — might have been skipped
        logger.info({ jobId: job_id }, "No extracted text found, skipping redaction");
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
        this._skipped = true;
        return;
      }
      throw err;
    }

    // Detect PII and collect findings
    const findings = [];
    let redactedText = text;

    // Process each PII type
    for (const [type, pattern] of Object.entries(PII_PATTERNS)) {
      // Reset regex state
      pattern.lastIndex = 0;
      let match;

      // Collect all matches first
      const matches = [];
      while ((match = pattern.exec(text)) !== null) {
        // For credit cards, validate with Luhn algorithm
        if (type === "credit_card") {
          const digits = match[0].replace(/[\s-]/g, "");
          if (digits.length < 13 || digits.length > 19 || !this._luhnCheck(digits)) {
            continue;
          }
        }

        matches.push({
          type,
          offset: match.index,
          length: match[0].length,
          value: match[0],
        });
      }

      // Record findings (without the actual value)
      for (const m of matches) {
        findings.push({
          type: m.type,
          offset: m.offset,
          length: m.length,
        });
      }
    }

    // Replace PII in text — work from end to start so offsets remain valid
    const sortedFindings = [...findings].sort((a, b) => b.offset - a.offset);
    for (const finding of sortedFindings) {
      redactedText =
        redactedText.slice(0, finding.offset) +
        "[REDACTED]" +
        redactedText.slice(finding.offset + finding.length);
    }

    // Write redacted text
    const redactedKey = `tenants/${tenant_id}/jobs/${job_id}/redacted.txt`;
    await this.s3
      .putObject({
        Bucket: this.processedBucket,
        Key: redactedKey,
        Body: redactedText,
        ContentType: "text/plain; charset=utf-8",
      })
      .promise();

    // Write findings JSON
    const findingsKey = `tenants/${tenant_id}/jobs/${job_id}/findings.json`;
    await this.s3
      .putObject({
        Bucket: this.processedBucket,
        Key: findingsKey,
        Body: JSON.stringify(findings, null, 2),
        ContentType: "application/json",
      })
      .promise();

    logger.info(
      { jobId: job_id, findingsCount: findings.length, redactedKey, findingsKey },
      "PII redaction complete"
    );
  }

  /**
   * Luhn algorithm check for credit card numbers.
   * @param {string} digits — string of digits only
   * @returns {boolean}
   */
  _luhnCheck(digits) {
    let sum = 0;
    let alternate = false;

    for (let i = digits.length - 1; i >= 0; i--) {
      let n = parseInt(digits[i], 10);
      if (alternate) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alternate = !alternate;
    }

    return sum % 10 === 0;
  }
}

module.exports = RedactWorker;
