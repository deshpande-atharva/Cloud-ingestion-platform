#!/usr/bin/env node
/**
 * Reconciler Worker
 *
 * Consumes messages from q-reconcile SQS queue. Handles S3 ObjectCreated events
 * forwarded by the s3-normalizer Lambda: checks if the corresponding upload is
 * in COMPLETING state and the S3 object exists, then idempotently creates a job.
 *
 * Uses the processed_events table for consumer-side idempotency.
 */

"use strict";

require("dotenv").config();

const AWS = require("aws-sdk");
const { initializeModels, getModels, getSequelize } = require("../models");
const jobStateMachine = require("../services/jobStateMachine");
const outboxService = require("../services/outboxService");
const logger = require("../logger/logger");

const QUEUE_URL = process.env.RECONCILE_QUEUE_URL;
const CONSUMER_NAME = "reconciler";
const MAX_MESSAGES = 10;
const WAIT_TIME_SECONDS = 20;

const sqs = new AWS.SQS({ region: process.env.AWS_REGION || "us-east-1" });
const s3 = new AWS.S3({ region: process.env.AWS_REGION || "us-east-1" });

let running = true;

/**
 * Parse the S3 key to extract tenant_id and upload_id.
 * Expected format: tenants/{tenant_id}/uploads/{upload_id}/original
 */
function parseS3Key(key) {
  const parts = key.split("/");
  if (parts.length >= 4 && parts[0] === "tenants" && parts[2] === "uploads") {
    return {
      tenantId: parts[1],
      uploadId: parts[3],
    };
  }
  return null;
}

async function handleMessage(message) {
  const sequelize = getSequelize();
  const { ProcessedEvent, Upload, Job } = getModels();

  let body;
  try {
    body = JSON.parse(message.Body);
  } catch (e) {
    logger.error({ messageId: message.MessageId, error: e.message }, "Reconciler: failed to parse message body");
    return;
  }

  // Determine the event ID for idempotency
  const eventId = body.event_id || body.id || message.MessageId;

  // Check consumer-level idempotency
  const existing = await ProcessedEvent.findOne({
    where: { consumer: CONSUMER_NAME, event_id: String(eventId) },
  });

  if (existing) {
    logger.info({ eventId }, "Reconciler: event already processed, skipping");
    return;
  }

  // Handle S3 event (from s3-normalizer Lambda)
  const s3Key = body.s3_key || (body.detail && body.detail.object && body.detail.object.key) || null;
  const s3Bucket = body.s3_bucket || (body.detail && body.detail.bucket && body.detail.bucket.name) || null;

  if (!s3Key) {
    logger.warn({ eventId, body }, "Reconciler: no s3_key found in message, checking event_type");

    // Handle outbox-originated events (job.created, upload.completed)
    if (body.event_type === "upload.completed" || body.upload_id) {
      const uploadId = body.upload_id;
      if (!uploadId) {
        logger.warn({ eventId }, "Reconciler: upload.completed event without upload_id");
        return;
      }

      await sequelize.transaction(async (t) => {
        const upload = await Upload.findByPk(uploadId, { transaction: t });
        if (!upload || upload.status !== "COMPLETED") {
          logger.info({ uploadId, status: upload ? upload.status : "not_found" }, "Reconciler: upload not in COMPLETED state");
          return;
        }

        // Check if job already exists for this upload
        const existingJob = await Job.findOne({
          where: { upload_id: uploadId },
          transaction: t,
        });

        if (existingJob) {
          logger.info({ uploadId, jobId: existingJob.id }, "Reconciler: job already exists for upload");
        } else {
          // Create the job idempotently
          const job = await jobStateMachine.createJobWithStages(
            upload.tenant_id,
            uploadId,
            t
          );
          logger.info({ uploadId, jobId: job.id }, "Reconciler: created job for upload");
        }

        // Record processed event
        await ProcessedEvent.create(
          { consumer: CONSUMER_NAME, event_id: String(eventId) },
          { transaction: t }
        );
      });

      return;
    }

    logger.info({ eventId }, "Reconciler: unrecognized event, skipping");
    return;
  }

  // Parse S3 key
  const parsed = parseS3Key(s3Key);
  if (!parsed) {
    logger.warn({ s3Key }, "Reconciler: unrecognized S3 key format");
    return;
  }

  const { tenantId, uploadId } = parsed;

  await sequelize.transaction(async (t) => {
    // Check upload status
    const upload = await Upload.findByPk(uploadId, { transaction: t });
    if (!upload) {
      logger.warn({ uploadId }, "Reconciler: upload not found in DB");
      return;
    }

    if (upload.status !== "COMPLETING" && upload.status !== "COMPLETED") {
      logger.info(
        { uploadId, status: upload.status },
        "Reconciler: upload not in COMPLETING/COMPLETED state"
      );
      return;
    }

    // Verify S3 object exists
    if (s3Bucket) {
      try {
        await s3.headObject({ Bucket: s3Bucket, Key: s3Key }).promise();
      } catch (err) {
        logger.warn(
          { s3Bucket, s3Key, error: err.message },
          "Reconciler: S3 object not found"
        );
        return;
      }
    }

    // Check if job already exists for this upload
    const existingJob = await Job.findOne({
      where: { upload_id: uploadId },
      transaction: t,
    });

    if (existingJob) {
      logger.info(
        { uploadId, jobId: existingJob.id },
        "Reconciler: job already exists"
      );
    } else {
      // Idempotently create the job
      const job = await jobStateMachine.createJobWithStages(
        tenantId,
        uploadId,
        t
      );
      logger.info(
        { uploadId, jobId: job.id },
        "Reconciler: job created from S3 event"
      );
    }

    // Record processed event
    await ProcessedEvent.create(
      { consumer: CONSUMER_NAME, event_id: String(eventId) },
      { transaction: t }
    );
  });
}

async function pollOnce() {
  const result = await sqs
    .receiveMessage({
      QueueUrl: QUEUE_URL,
      MaxNumberOfMessages: MAX_MESSAGES,
      WaitTimeSeconds: WAIT_TIME_SECONDS,
      MessageAttributeNames: ["All"],
    })
    .promise();

  const messages = result.Messages || [];
  if (messages.length === 0) {
    return 0;
  }

  for (const message of messages) {
    try {
      await handleMessage(message);

      // Delete the message from the queue after successful processing
      await sqs
        .deleteMessage({
          QueueUrl: QUEUE_URL,
          ReceiptHandle: message.ReceiptHandle,
        })
        .promise();
    } catch (err) {
      logger.error(
        { messageId: message.MessageId, error: err.message, stack: err.stack },
        "Reconciler: failed to process message"
      );
      // Don't delete — let the message retry via visibility timeout / DLQ
    }
  }

  return messages.length;
}

async function runLoop() {
  logger.info("Reconciler worker started");

  while (running) {
    try {
      await pollOnce();
    } catch (err) {
      logger.error({ error: err.message, stack: err.stack }, "Reconciler: poll loop error");
      // Brief backoff on error
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  logger.info("Reconciler worker stopped");
}

// Graceful shutdown
function shutdown(signal) {
  logger.info({ signal }, "Reconciler: shutdown signal received");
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
    logger.error({ error: err.message, stack: err.stack }, "Reconciler: fatal error");
    process.exit(1);
  }
})();
