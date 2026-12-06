#!/usr/bin/env node
"use strict";

const crypto = require("crypto");
const AWS = require("aws-sdk");
const { initializeModels, getModels, getSequelize } = require("../../models");
const outboxService = require("../../services/outboxService");
const logger = require("../../logger/logger");
const statsdClient = require("../../logger/statsD");
const errorClassifier = require("../../services/errorClassifier");
const retryStrategy = require("../../services/retryStrategy");
const { breakers } = require("../../services/circuitBreaker");
const { Bulkhead } = require("../../services/bulkhead");
const faultInjector = require("../../services/faultInjector");

const DEFAULT_VISIBILITY_TIMEOUT = 300; // 5 minutes
const MAX_RECEIVE_COUNT = 5;

// ── Per-worker bulkheads ────────────────────────────────────────────────────
const s3Bulkhead = new Bulkhead("s3", { maxConcurrent: 10, maxQueue: 50 });
const dbBulkhead = new Bulkhead("database", { maxConcurrent: 15, maxQueue: 100 });

class BaseStageWorker {
  /**
   * @param {string} stageName   – e.g. "validate", "scan"
   * @param {string} queueUrl    – SQS queue URL (from env)
   * @param {string} [region]    – AWS region
   */
  constructor(stageName, queueUrl, region) {
    this.stageName = stageName;
    this.queueUrl = queueUrl;
    this.region = region || process.env.AWS_REGION || "us-east-1";
    this.workerId = `${stageName}-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
    this.visibilityTimeout = parseInt(process.env.VISIBILITY_TIMEOUT, 10) || DEFAULT_VISIBILITY_TIMEOUT;
    this.running = false;
    this.activeMessages = new Map(); // receiptHandle -> { heartbeatTimer, message }

    this.sqs = new AWS.SQS({ region: this.region });

    // Graceful shutdown
    process.on("SIGTERM", () => this._shutdown("SIGTERM"));
    process.on("SIGINT", () => this._shutdown("SIGINT"));
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  async start() {
    await initializeModels();
    this.running = true;
    logger.info({ worker: this.workerId, stage: this.stageName, queue: this.queueUrl }, "Stage worker started");

    while (this.running) {
      try {
        await this._poll();
      } catch (err) {
        logger.error({ worker: this.workerId, error: err.message, stack: err.stack }, "Poll loop error");
        // Back off on unexpected errors
        await this._sleep(5000);
      }
    }

    logger.info({ worker: this.workerId }, "Stage worker stopped");
  }

  /**
   * Override in subclass. Must return void on success, throw on failure.
   * @param {object} message – parsed SQS message body
   */
  async process(/* message */) {
    throw new Error("process() must be implemented by subclass");
  }

  // ---------------------------------------------------------------------------
  // SQS polling
  // ---------------------------------------------------------------------------

  async _poll() {
    const resp = await this.sqs
      .receiveMessage({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 20,
        VisibilityTimeout: this.visibilityTimeout,
        MessageAttributeNames: ["All"],
        AttributeNames: ["ApproximateReceiveCount"],
      })
      .promise();

    const messages = resp.Messages || [];
    if (messages.length === 0) return;

    // Process messages concurrently but bounded
    await Promise.all(messages.map((m) => this._handleMessage(m)));
  }

  async _handleMessage(sqsMessage) {
    const receiptHandle = sqsMessage.ReceiptHandle;
    let body;

    try {
      body = JSON.parse(sqsMessage.Body);
      // If this came through SNS, unwrap the Message field
      if (body.Message && body.TopicArn) {
        body = JSON.parse(body.Message);
      }
    } catch (err) {
      logger.error({ error: err.message, raw: sqsMessage.Body }, "Failed to parse SQS message body");
      await this._deleteMessage(receiptHandle);
      return;
    }

    const jobId = body.job_id;
    const eventId = body.event_id || sqsMessage.MessageId;

    if (!jobId) {
      logger.warn({ body }, "SQS message missing job_id, discarding");
      await this._deleteMessage(receiptHandle);
      return;
    }

    const sequelize = getSequelize();
    const { JobStage, ProcessedEvent, Job } = getModels();

    // ----- Consumer idempotency check -----
    const existing = await ProcessedEvent.findOne({
      where: { consumer: this.stageName, event_id: eventId },
    });
    if (existing) {
      logger.info({ jobId, eventId, stage: this.stageName }, "Duplicate event, skipping");
      await this._deleteMessage(receiptHandle);
      return;
    }

    // ----- Claim stage via conditional UPDATE -----
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + this.visibilityTimeout * 1000);

    const [affectedRows] = await JobStage.update(
      {
        status: "RUNNING",
        lease_owner: this.workerId,
        lease_until: leaseUntil,
        attempt: sequelize.literal("attempt + 1"),
        started_at: now,
        version: sequelize.literal("version + 1"),
      },
      {
        where: {
          job_id: jobId,
          stage: this.stageName,
          status: { [require("sequelize").Op.in]: ["PENDING", "QUEUED", "FAILED_RETRYABLE"] },
          [require("sequelize").Op.or]: [
            { lease_until: null },
            { lease_until: { [require("sequelize").Op.lt]: now } },
          ],
        },
      }
    );

    if (affectedRows === 0) {
      logger.info({ jobId, stage: this.stageName }, "Could not claim stage (already running or terminal)");
      await this._deleteMessage(receiptHandle);
      return;
    }

    // ----- Check if job is cancelled -----
    const job = await Job.findByPk(jobId);
    if (job && job.cancel_requested) {
      logger.info({ jobId, stage: this.stageName }, "Job cancel requested, releasing");
      await JobStage.update(
        { status: "FAILED_PERMANENT", lease_owner: null, lease_until: null, finished_at: new Date() },
        { where: { job_id: jobId, stage: this.stageName } }
      );
      await this._deleteMessage(receiptHandle);
      return;
    }

    // ----- Start heartbeat -----
    const heartbeatInterval = Math.floor((this.visibilityTimeout * 1000) / 3);
    const heartbeatTimer = setInterval(async () => {
      try {
        const newLease = new Date(Date.now() + this.visibilityTimeout * 1000);
        await this.sqs
          .changeMessageVisibility({
            QueueUrl: this.queueUrl,
            ReceiptHandle: receiptHandle,
            VisibilityTimeout: this.visibilityTimeout,
          })
          .promise();
        await JobStage.update(
          { lease_until: newLease },
          { where: { job_id: jobId, stage: this.stageName, lease_owner: this.workerId } }
        );
      } catch (err) {
        logger.warn({ jobId, stage: this.stageName, error: err.message }, "Heartbeat failed");
      }
    }, heartbeatInterval);

    this.activeMessages.set(receiptHandle, { heartbeatTimer, jobId });

    try {
      // ----- Execute stage-specific processing -----
      await this.process(body);

      // ----- On success -----
      const transaction = await sequelize.transaction();
      try {
        await JobStage.update(
          {
            status: "SUCCEEDED",
            lease_owner: null,
            lease_until: null,
            finished_at: new Date(),
            version: sequelize.literal("version + 1"),
          },
          {
            where: { job_id: jobId, stage: this.stageName },
            transaction,
          }
        );

        // Consumer dedup record
        await ProcessedEvent.create(
          { consumer: this.stageName, event_id: eventId, processed_at: new Date() },
          { transaction }
        );

        // Outbox event for stage completion
        await outboxService.createEvent(
          "stage",
          jobId,
          "stage.completed",
          {
            job_id: jobId,
            tenant_id: body.tenant_id,
            stage: this.stageName,
            status: "SUCCEEDED",
            completed_at: new Date().toISOString(),
          },
          transaction
        );

        await transaction.commit();
      } catch (err) {
        await transaction.rollback();
        throw err;
      }

      // Delete from SQS
      await this._deleteMessage(receiptHandle);

      logger.info({ jobId, stage: this.stageName }, "Stage completed successfully");
    } catch (err) {
      logger.error({ jobId, stage: this.stageName, error: err.message, stack: err.stack }, "Stage processing failed");

      const isPermanent = this._classifyError(err, sqsMessage);

      if (isPermanent) {
        await this._handlePermanentFailure(jobId, err, receiptHandle);
      } else {
        await this._handleRetryableFailure(jobId, err, receiptHandle);
      }
    } finally {
      this._clearHeartbeat(receiptHandle);
    }
  }

  // ---------------------------------------------------------------------------
  // Error classification (uses errorClassifier service)
  // ---------------------------------------------------------------------------

  _classifyError(err, sqsMessage) {
    const classification = errorClassifier.classify(err);

    // If the error classifier says PERMANENT, it's permanent
    if (classification.type === "PERMANENT") return true;

    // If explicitly marked permanent by the stage handler
    if (err.permanent === true) return true;

    // Check receive count — if exceeded max retries, treat as permanent
    const receiveCount = parseInt(
      (sqsMessage.Attributes && sqsMessage.Attributes.ApproximateReceiveCount) || "1",
      10
    );
    if (receiveCount >= MAX_RECEIVE_COUNT) return true;

    // RETRYABLE
    return false;
  }

  async _handlePermanentFailure(jobId, err, receiptHandle) {
    const classification = errorClassifier.classify(err);
    const { JobStage, Job, JobTransition } = getModels();
    const sequelize = getSequelize();

    statsdClient.increment(`worker.${this.stageName}.failures`, 1, [
      `type:PERMANENT`,
      `category:${classification.category}`,
    ]);

    const transaction = await sequelize.transaction();
    try {
      await JobStage.update(
        {
          status: "FAILED_PERMANENT",
          lease_owner: null,
          lease_until: null,
          finished_at: new Date(),
          version: sequelize.literal("version + 1"),
        },
        { where: { job_id: jobId, stage: this.stageName }, transaction }
      );

      // Dead-letter the job
      const job = await Job.findByPk(jobId, { transaction });
      if (job && !["DEAD_LETTERED", "COMPLETED", "CANCELLED"].includes(job.status)) {
        const now = new Date();
        await Job.update(
          {
            status: "DEAD_LETTERED",
            version: job.version + 1,
            updated_at: now,
            terminal_at: now,
            error_class: classification.category,
            error_detail: (err.message || "").slice(0, 2000),
          },
          { where: { id: jobId, version: job.version }, transaction }
        );

        await JobTransition.create(
          {
            job_id: jobId,
            from_status: job.status,
            to_status: "DEAD_LETTERED",
            actor: this.workerId,
            reason: `PERMANENT:${classification.category} — ${(err.message || "").slice(0, 500)}`,
            at: now,
          },
          { transaction }
        );

        await outboxService.createEvent(
          "job",
          jobId,
          "job.dead_lettered",
          {
            job_id: jobId,
            tenant_id: job.tenant_id,
            stage: this.stageName,
            error_class: classification.category,
            error_type: "PERMANENT",
            error_detail: (err.message || "").slice(0, 2000),
            dead_lettered_at: now.toISOString(),
          },
          transaction
        );
      }

      // Stage-level failure event
      await outboxService.createEvent(
        "stage",
        jobId,
        "stage.failed",
        {
          job_id: jobId,
          stage: this.stageName,
          status: "FAILED_PERMANENT",
          error_class: classification.category,
          error: err.message,
          failed_at: new Date().toISOString(),
        },
        transaction
      );

      await transaction.commit();
    } catch (txErr) {
      await transaction.rollback();
      logger.error({ jobId, error: txErr.message }, "Failed to persist permanent failure");
    }

    await this._deleteMessage(receiptHandle);
    statsdClient.increment(`worker.${this.stageName}.dead_lettered`);
    logger.warn({ jobId, stage: this.stageName, error: err.message, errorClass: classification.category }, "Stage permanently failed — job dead-lettered");
  }

  async _handleRetryableFailure(jobId, err, receiptHandle) {
    const classification = errorClassifier.classify(err);
    const { JobStage } = getModels();

    statsdClient.increment(`worker.${this.stageName}.failures`, 1, [
      `type:RETRYABLE`,
      `category:${classification.category}`,
    ]);

    // Read the current stage to get the attempt count
    const stage = await JobStage.findOne({
      where: { job_id: jobId, stage: this.stageName },
    });
    const attempt = stage ? stage.attempt : 1;

    await JobStage.update(
      {
        status: "FAILED_RETRYABLE",
        lease_owner: null,
        lease_until: null,
        version: getSequelize().literal("version + 1"),
      },
      { where: { job_id: jobId, stage: this.stageName } }
    );

    // Calculate backoff delay using retryStrategy
    const delay = retryStrategy.calculateDelay(attempt);

    logger.info(
      { jobId, stage: this.stageName, attempt, delay },
      "Retrying with exponential backoff"
    );

    // Change SQS message visibility timeout so it reappears after delay
    try {
      await this.sqs
        .changeMessageVisibility({
          QueueUrl: this.queueUrl,
          ReceiptHandle: receiptHandle,
          VisibilityTimeout: delay,
        })
        .promise();
    } catch (visErr) {
      logger.warn({ jobId, error: visErr.message }, "Failed to set SQS backoff visibility — message will reappear at default timeout");
    }

    statsdClient.increment(`worker.${this.stageName}.retries`);
    logger.warn({ jobId, stage: this.stageName, error: err.message, errorCategory: classification.category }, "Stage failed (retryable, backoff scheduled)");
  }

  // ---------------------------------------------------------------------------
  // Resilience wrappers — subclasses should use these for external calls
  // ---------------------------------------------------------------------------

  /**
   * Wrap an S3 call through circuit breaker + bulkhead + fault injector.
   * @param {Function} fn - async function that calls S3
   * @returns {Promise<*>}
   */
  async s3Call(fn) {
    return s3Bulkhead.execute(() =>
      breakers.s3.execute(() => faultInjector.inject("s3", fn))
    );
  }

  /**
   * Wrap a database call through circuit breaker + bulkhead.
   * @param {Function} fn
   * @returns {Promise<*>}
   */
  async dbCall(fn) {
    return dbBulkhead.execute(() =>
      breakers.database.execute(fn)
    );
  }

  /**
   * Wrap a ClamAV call through circuit breaker + fault injector.
   * @param {Function} fn
   * @returns {Promise<*>}
   */
  async clamdCall(fn) {
    return breakers.clamd.execute(() => faultInjector.inject("clamd", fn));
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  async _deleteMessage(receiptHandle) {
    try {
      await this.sqs
        .deleteMessage({
          QueueUrl: this.queueUrl,
          ReceiptHandle: receiptHandle,
        })
        .promise();
    } catch (err) {
      logger.warn({ error: err.message }, "Failed to delete SQS message");
    }
  }

  _clearHeartbeat(receiptHandle) {
    const entry = this.activeMessages.get(receiptHandle);
    if (entry) {
      clearInterval(entry.heartbeatTimer);
      this.activeMessages.delete(receiptHandle);
    }
  }

  async _shutdown(signal) {
    logger.info({ worker: this.workerId, signal }, "Shutdown signal received");
    this.running = false;

    // Clear all heartbeats
    for (const [receiptHandle, entry] of this.activeMessages.entries()) {
      clearInterval(entry.heartbeatTimer);
      // Release messages so they can be processed by other workers
      try {
        await this.sqs
          .changeMessageVisibility({
            QueueUrl: this.queueUrl,
            ReceiptHandle: receiptHandle,
            VisibilityTimeout: 0,
          })
          .promise();
      } catch (err) {
        logger.warn({ error: err.message }, "Failed to release message during shutdown");
      }
    }
    this.activeMessages.clear();
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

module.exports = BaseStageWorker;
