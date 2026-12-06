#!/usr/bin/env node
/**
 * Audit Anchor Worker (CronJob — runs every hour)
 *
 * For each tenant, reads the latest audit_head and writes an anchor record
 * to the S3 audit-anchor bucket. Builds a JSONL chain of anchor hashes.
 */

"use strict";

require("dotenv").config();

const crypto = require("crypto");
const AWS = require("aws-sdk");
const { initializeModels, getModels } = require("../models");
const logger = require("../logger/logger");

const AUDIT_ANCHOR_BUCKET = process.env.S3_AUDIT_ANCHOR_BUCKET;
const REGION = process.env.AWS_REGION || "us-east-1";

const s3 = new AWS.S3({ region: REGION, signatureVersion: "v4" });

/**
 * Read an existing object from S3, returning null if it doesn't exist.
 */
async function safeGetObject(bucket, key) {
  try {
    const result = await s3.getObject({ Bucket: bucket, Key: key }).promise();
    return result.Body.toString("utf-8");
  } catch (err) {
    if (err.code === "NoSuchKey" || err.statusCode === 404) {
      return null;
    }
    throw err;
  }
}

/**
 * Process a single tenant: anchor its latest audit head to S3.
 */
async function anchorTenant(tenant) {
  const { AuditHead } = getModels();

  const head = await AuditHead.findByPk(tenant.id);
  if (!head) {
    logger.info({ tenantId: tenant.id }, "No audit head found, skipping anchor");
    return;
  }

  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, "-");

  const anchorRecord = {
    tenant_id: tenant.id,
    seq: parseInt(head.last_seq, 10),
    hash: head.last_hash,
    anchored_at: now.toISOString(),
  };

  // Write individual anchor record
  const anchorKey = `anchors/${tenant.id}/${timestamp}.json`;
  await s3
    .putObject({
      Bucket: AUDIT_ANCHOR_BUCKET,
      Key: anchorKey,
      Body: JSON.stringify(anchorRecord, null, 2),
      ContentType: "application/json",
    })
    .promise();

  logger.info(
    { tenantId: tenant.id, seq: anchorRecord.seq, key: anchorKey },
    "Anchor record written to S3"
  );

  // Append to anchors.jsonl chain
  const chainKey = `anchors/${tenant.id}/anchors.jsonl`;
  const existingChain = await safeGetObject(AUDIT_ANCHOR_BUCKET, chainKey);

  // Compute anchor hash linking to previous anchor
  const prevAnchorHash = existingChain
    ? crypto
        .createHash("sha256")
        .update(existingChain.trim().split("\n").pop())
        .digest("hex")
    : "0".repeat(64);

  const chainEntry = JSON.stringify({
    ...anchorRecord,
    prev_anchor_hash: prevAnchorHash,
    anchor_hash: crypto
      .createHash("sha256")
      .update(prevAnchorHash + JSON.stringify(anchorRecord))
      .digest("hex"),
  });

  const updatedChain = existingChain
    ? existingChain.trimEnd() + "\n" + chainEntry
    : chainEntry;

  await s3
    .putObject({
      Bucket: AUDIT_ANCHOR_BUCKET,
      Key: chainKey,
      Body: updatedChain,
      ContentType: "application/x-ndjson",
    })
    .promise();

  logger.info(
    { tenantId: tenant.id, chainKey },
    "Anchor chain updated"
  );
}

/**
 * Main loop: iterate over all tenants and anchor their audit heads.
 */
async function run() {
  logger.info("Audit anchor worker starting");

  await initializeModels();
  const { Tenant } = getModels();

  const tenants = await Tenant.findAll();
  logger.info({ tenantCount: tenants.length }, "Found tenants to anchor");

  for (const tenant of tenants) {
    try {
      await anchorTenant(tenant);
    } catch (err) {
      logger.error(
        { tenantId: tenant.id, error: err.message, stack: err.stack },
        "Failed to anchor tenant audit"
      );
      // Continue to next tenant — do not let one failure block others
    }
  }

  logger.info("Audit anchor worker completed");
}

// Run immediately when invoked as a script (CronJob entry point)
run()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    logger.error({ error: err.message, stack: err.stack }, "Audit anchor worker failed");
    process.exit(1);
  });
