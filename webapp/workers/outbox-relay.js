#!/usr/bin/env node
/**
 * Outbox Relay Worker
 *
 * Standalone Node.js process that polls the outbox table for unpublished events
 * and publishes them to SNS in batches. Uses SELECT ... FOR UPDATE SKIP LOCKED
 * to safely run multiple relay instances.
 */

"use strict";

require("dotenv").config();

const AWS = require("aws-sdk");
const { initializeModels, getModels, getSequelize } = require("../models");
const { bufferToHex, bufferToUuid } = require("../services/outboxService");
const logger = require("../logger/logger");

const SNS_TOPIC_ARN = process.env.SNS_TOPIC_ARN;
const BATCH_SIZE = 100;
const POLL_INTERVAL_MS = 100;
const SNS_BATCH_SIZE = 10; // AWS SNS PublishBatch limit

const sns = new AWS.SNS({
  region: process.env.AWS_REGION || "us-east-1",
});

let running = true;

async function publishBatchToSNS(events) {
  // Split into chunks of 10 (SNS PublishBatch limit)
  const chunks = [];
  for (let i = 0; i < events.length; i += SNS_BATCH_SIZE) {
    chunks.push(events.slice(i, i + SNS_BATCH_SIZE));
  }

  for (const chunk of chunks) {
    const entries = chunk.map((evt, idx) => {
      const payload =
        typeof evt.payload === "string"
          ? JSON.parse(evt.payload)
          : evt.payload;

      const messageAttributes = {
        event_type: {
          DataType: "String",
          StringValue: evt.event_type,
        },
      };

      // Add optional attributes from payload for SNS filter policies
      if (payload.job_id) {
        messageAttributes.job_id = {
          DataType: "String",
          StringValue: payload.job_id,
        };
      }
      if (payload.tenant_id) {
        messageAttributes.tenant_id = {
          DataType: "String",
          StringValue: payload.tenant_id,
        };
      }
      if (payload.stage) {
        messageAttributes.stage = {
          DataType: "String",
          StringValue: payload.stage,
        };
      }

      return {
        Id: String(idx),
        Message: JSON.stringify(payload),
        MessageAttributes: messageAttributes,
      };
    });

    const result = await sns
      .publishBatch({
        TopicArn: SNS_TOPIC_ARN,
        PublishBatchRequestEntries: entries,
      })
      .promise();

    if (result.Failed && result.Failed.length > 0) {
      logger.error(
        { failed: result.Failed },
        "Some outbox events failed to publish to SNS"
      );
    }
  }
}

async function pollOnce() {
  const sequelize = getSequelize();

  const transaction = await sequelize.transaction();
  try {
    // SELECT unpublished events with row-level locking, skipping locked rows
    const [events] = await sequelize.query(
      `SELECT id, aggregate_type, aggregate_id, event_type, payload, traceparent, created_at, publish_attempts
       FROM outbox
       WHERE published_at IS NULL
       ORDER BY created_at ASC
       LIMIT :limit
       FOR UPDATE SKIP LOCKED`,
      {
        replacements: { limit: BATCH_SIZE },
        transaction,
        type: sequelize.QueryTypes.SELECT,
        raw: true,
      }
    );

    // sequelize.query with SELECT type returns array directly
    const rows = Array.isArray(events) ? (Array.isArray(events[0]) ? events[0] : events) : [];

    if (rows.length === 0) {
      await transaction.commit();
      return 0;
    }

    // Publish to SNS
    await publishBatchToSNS(rows);

    // Mark as published
    const ids = rows.map((r) => r.id);
    const now = new Date();

    await sequelize.query(
      `UPDATE outbox
       SET published_at = :now, publish_attempts = publish_attempts + 1
       WHERE id IN (:ids)`,
      {
        replacements: { now, ids },
        transaction,
      }
    );

    await transaction.commit();

    logger.info(
      { count: rows.length },
      "Outbox relay: published batch"
    );

    return rows.length;
  } catch (err) {
    await transaction.rollback();
    logger.error({ error: err.message, stack: err.stack }, "Outbox relay: poll error");
    return 0;
  }
}

async function runLoop() {
  logger.info("Outbox relay worker started");

  while (running) {
    const count = await pollOnce();

    // If we got a full batch, poll again immediately; otherwise sleep
    if (count < BATCH_SIZE) {
      await sleep(POLL_INTERVAL_MS);
    }
  }

  logger.info("Outbox relay worker stopped");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Graceful shutdown
function shutdown(signal) {
  logger.info({ signal }, "Outbox relay: shutdown signal received");
  running = false;
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Main entry point
(async () => {
  try {
    await initializeModels();
    await runLoop();
    process.exit(0);
  } catch (err) {
    logger.error({ error: err.message, stack: err.stack }, "Outbox relay: fatal error");
    process.exit(1);
  }
})();
