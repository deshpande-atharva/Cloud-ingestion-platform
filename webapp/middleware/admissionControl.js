"use strict";

const AWS = require("aws-sdk");
const { getModels } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const { Op } = require("sequelize");
const { TERMINAL_STATES } = require("../services/jobStateMachine");

// ── Configuration ───────────────────────────────────────────────────────────
const QUEUE_AGE_THRESHOLD_S = parseInt(process.env.ADMISSION_QUEUE_AGE_THRESHOLD_S, 10) || 300;
const VALIDATE_QUEUE_URL = process.env.SQS_VALIDATE_QUEUE_URL || "";
const SQS_CACHE_TTL_MS = 10000; // 10 seconds

// ── SQS metrics cache ──────────────────────────────────────────────────────
let cachedQueueAge = null;
let cacheTimestamp = 0;

const sqs = new AWS.SQS({ region: process.env.AWS_REGION || "us-east-1" });

/**
 * Fetch the ApproximateAgeOfOldestMessage from the validate queue.
 * Results are cached for SQS_CACHE_TTL_MS to avoid excessive API calls.
 *
 * @returns {Promise<number>} age in seconds, or 0 if unavailable
 */
async function getQueueAge() {
  const now = Date.now();
  if (cachedQueueAge !== null && now - cacheTimestamp < SQS_CACHE_TTL_MS) {
    return cachedQueueAge;
  }

  if (!VALIDATE_QUEUE_URL) {
    return 0;
  }

  try {
    const result = await sqs
      .getQueueAttributes({
        QueueUrl: VALIDATE_QUEUE_URL,
        AttributeNames: ["ApproximateAgeOfOldestMessage"],
      })
      .promise();

    const age = parseInt(
      result.Attributes?.ApproximateAgeOfOldestMessage || "0",
      10
    );
    cachedQueueAge = age;
    cacheTimestamp = now;
    return age;
  } catch (err) {
    logger.warn(
      { error: err.message },
      "Failed to fetch SQS queue attributes — skipping queue age check"
    );
    return 0;
  }
}

/**
 * Admission-control middleware for POST /uploads.
 *
 * 1. Checks whether the validate queue is overloaded (oldest message age).
 * 2. Checks the tenant's in-flight upload/job count against their limit.
 */
function admissionControl() {
  return async (req, res, next) => {
    try {
      // ── Queue-depth load shedding ───────────────────────────────────────
      const queueAge = await getQueueAge();

      if (queueAge > QUEUE_AGE_THRESHOLD_S) {
        statsdClient.increment("admission_shed_total", 1, ["reason:queue_age"]);
        logger.warn(
          {
            requestId: req.requestId,
            queueAge,
            threshold: QUEUE_AGE_THRESHOLD_S,
          },
          "Admission control: shedding load — queue age exceeded"
        );

        const retryAfter = Math.min(60, Math.ceil(queueAge / 10));

        return res
          .status(503)
          .set("Content-Type", "application/problem+json")
          .set("Retry-After", String(retryAfter))
          .json({
            type: "about:blank",
            title: "Service Unavailable",
            status: 503,
            detail:
              "The system is currently experiencing high load. Please retry later.",
            instance: req.originalUrl,
            request_id: req.requestId,
            retry_after: retryAfter,
          });
      }

      // ── Per-tenant in-flight limit ──────────────────────────────────────
      const tenant = req.tenant;
      if (tenant) {
        const { Job } = getModels();
        const inFlight = await Job.count({
          where: {
            tenant_id: tenant.id,
            status: { [Op.notIn]: TERMINAL_STATES },
          },
        });

        const maxConcurrent = tenant.max_concurrent_uploads || 10;

        if (inFlight > maxConcurrent) {
          statsdClient.increment("admission_shed_total", 1, [
            "reason:tenant_inflight",
          ]);
          logger.warn(
            {
              requestId: req.requestId,
              tenantId: tenant.id,
              inFlight,
              maxConcurrent,
            },
            "Admission control: shedding load — tenant in-flight limit exceeded"
          );

          return res
            .status(429)
            .set("Content-Type", "application/problem+json")
            .set("Retry-After", "30")
            .json({
              type: "about:blank",
              title: "Too Many Requests",
              status: 429,
              detail: `You have ${inFlight} jobs in flight, exceeding the limit of ${maxConcurrent}. Please wait for existing jobs to complete.`,
              instance: req.originalUrl,
              request_id: req.requestId,
              retry_after: 30,
            });
        }
      }

      next();
    } catch (err) {
      // Admission control must not block requests on internal errors
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Admission control error — allowing request through"
      );
      next();
    }
  };
}

module.exports = admissionControl;
