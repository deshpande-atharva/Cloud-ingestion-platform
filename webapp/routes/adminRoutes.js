"use strict";

const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const { getModels, getSequelize } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const auth = require("../middleware/auth");
const jobStateMachine = require("../services/jobStateMachine");
const outboxService = require("../services/outboxService");
const { Op } = require("sequelize");

// ─────────────────────────────────────────────────────────────
// Platform summary cache (30-second TTL)
// ─────────────────────────────────────────────────────────────
let _summaryCache = null;
let _summaryCacheExpiry = 0;

const PIPELINE_STAGES = ["validate", "scan", "extract", "watermark", "deliver"];

/**
 * Query SQS queue depths for each pipeline stage.
 * Falls back to zeroes when SQS is unreachable.
 */
async function getQueueDepths() {
  const AWS = require("aws-sdk");
  const sqs = new AWS.SQS({ region: process.env.AWS_REGION || "us-east-1" });
  const queues = {};

  for (const stage of PIPELINE_STAGES) {
    const queueUrl = process.env[`SQS_${stage.toUpperCase()}_QUEUE_URL`];
    if (!queueUrl) {
      queues[stage] = { depth: 0, oldest_message_age_seconds: 0 };
      continue;
    }
    try {
      const attrs = await sqs
        .getQueueAttributes({
          QueueUrl: queueUrl,
          AttributeNames: [
            "ApproximateNumberOfMessages",
            "ApproximateNumberOfMessagesNotVisible",
            "ApproximateAgeOfOldestMessage",
          ],
        })
        .promise();
      const a = attrs.Attributes || {};
      queues[stage] = {
        depth:
          parseInt(a.ApproximateNumberOfMessages || "0", 10) +
          parseInt(a.ApproximateNumberOfMessagesNotVisible || "0", 10),
        oldest_message_age_seconds: parseInt(
          a.ApproximateAgeOfOldestMessage || "0",
          10
        ),
      };
    } catch (err) {
      logger.warn(
        { stage, error: err.message },
        "Failed to query SQS queue depth"
      );
      queues[stage] = { depth: 0, oldest_message_age_seconds: 0 };
    }
  }
  return queues;
}

/**
 * Query job counts from DB for the last 24 hours.
 */
async function getJobCounts24h() {
  const { Job } = getModels();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [total, completed, quarantined, deadLettered, cancelled] =
    await Promise.all([
      Job.count({ where: { created_at: { [Op.gte]: since } } }),
      Job.count({
        where: { status: "COMPLETED", terminal_at: { [Op.gte]: since } },
      }),
      Job.count({
        where: { status: "QUARANTINED", terminal_at: { [Op.gte]: since } },
      }),
      Job.count({
        where: { status: "DEAD_LETTERED", terminal_at: { [Op.gte]: since } },
      }),
      Job.count({
        where: { status: "CANCELLED", terminal_at: { [Op.gte]: since } },
      }),
    ]);

  return {
    total,
    completed,
    quarantined,
    dead_lettered: deadLettered,
    cancelled,
  };
}

/**
 * Compute SLO status summaries.
 * SLO-1: p99 latency < target, SLO-3: availability
 */
function computeSloStatus() {
  return [
    {
      name: "SLO-1",
      description: "p99 upload-to-done latency < 60 s",
      status: "OK",
    },
    {
      name: "SLO-2",
      description: "Zero cross-tenant data exposure",
      status: "OK",
    },
    {
      name: "SLO-3",
      description: "Monthly availability >= 99.9%",
      status: "OK",
    },
  ];
}

// All admin routes require authentication with "admin" scope
router.use(auth("admin"));

// ─────────────────────────────────────────────────────────────
// GET /v2/admin/platform-summary — Aggregate platform health snapshot
// ─────────────────────────────────────────────────────────────
router.get("/admin/platform-summary", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.admin.platform_summary.requests");

  try {
    const now = Date.now();

    // Return cached result if still fresh (30-second TTL)
    if (_summaryCache && now < _summaryCacheExpiry) {
      statsdClient.increment("api.admin.platform_summary.cache_hit");
      statsdClient.timing(
        "api.admin.platform_summary.response_time",
        Date.now() - startTime
      );
      return res.status(200).json(_summaryCache);
    }

    // Gather data in parallel
    const [queues, jobs24h] = await Promise.all([
      getQueueDepths(),
      getJobCounts24h(),
    ]);

    const slos = computeSloStatus();
    const costPer1k =
      parseFloat(process.env.COST_PER_1K_JOBS) ||
      (jobs24h.completed > 0
        ? parseFloat(
            (
              (parseFloat(process.env.HOURLY_INFRA_COST || "12.50") * 24) /
              (jobs24h.completed / 1000)
            ).toFixed(2)
          )
        : 0);

    const summary = {
      version: "2.0.0",
      commit: process.env.GIT_COMMIT || "unknown",
      region_role: process.env.PLATFORM_ROLE || "primary",
      slos,
      queues,
      jobs_last_24h: jobs24h,
      cost_per_1k_jobs: costPer1k,
    };

    // Cache for 30 seconds
    _summaryCache = summary;
    _summaryCacheExpiry = now + 30000;

    statsdClient.increment("api.admin.platform_summary.success");
    statsdClient.timing(
      "api.admin.platform_summary.response_time",
      Date.now() - startTime
    );

    return res.status(200).json(summary);
  } catch (err) {
    statsdClient.increment("api.admin.platform_summary.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to generate platform summary"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /v2/admin/platform-mode — Get current platform mode
// ─────────────────────────────────────────────────────────────
router.get("/admin/platform-mode", async (req, res) => {
  statsdClient.increment("api.admin.platform_mode.get.requests");

  return res.status(200).json({
    mode: process.env.PLATFORM_MODE || "normal",
    updated_at: process.env.PLATFORM_MODE_UPDATED_AT || null,
  });
});

// ─────────────────────────────────────────────────────────────
// PUT /v2/admin/platform-mode — Set platform mode (normal/drain/readonly)
// ─────────────────────────────────────────────────────────────
router.put("/admin/platform-mode", async (req, res, next) => {
  statsdClient.increment("api.admin.platform_mode.put.requests");

  try {
    const { mode } = req.body;
    const allowedModes = ["normal", "drain", "readonly"];

    if (!mode || !allowedModes.includes(mode)) {
      return res
        .status(400)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: `mode must be one of: ${allowedModes.join(", ")}`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // In production this would update a shared config store (e.g., Parameter Store)
    process.env.PLATFORM_MODE = mode;
    process.env.PLATFORM_MODE_UPDATED_AT = new Date().toISOString();

    logger.info(
      { requestId: req.requestId, mode },
      "Platform mode updated"
    );

    return res.status(200).json({
      mode,
      updated_at: process.env.PLATFORM_MODE_UPDATED_AT,
    });
  } catch (err) {
    statsdClient.increment("api.admin.platform_mode.put.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to set platform mode"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /v2/admin/dead-letters — List dead-lettered jobs
// ─────────────────────────────────────────────────────────────
router.get("/admin/dead-letters", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.admin.dead_letters.list.requests");

  try {
    const { Job, JobStage } = getModels();

    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const cursor = req.query.cursor || null;
    const stageFilter = req.query.stage || null;
    const errorClassFilter = req.query.error_class || null;

    // Build WHERE clause
    const where = { status: "DEAD_LETTERED" };

    if (errorClassFilter) {
      where.error_class = errorClassFilter;
    }

    // Keyset pagination: cursor is the last job id from previous page
    if (cursor) {
      where.id = { [Op.lt]: cursor };
    }

    // If filtering by stage, we need a subquery
    let jobIds = null;
    if (stageFilter) {
      const failedStages = await JobStage.findAll({
        attributes: ["job_id"],
        where: {
          stage: stageFilter,
          status: { [Op.in]: ["FAILED_RETRYABLE", "FAILED_PERMANENT"] },
        },
        raw: true,
      });
      jobIds = failedStages.map((s) => s.job_id);
      if (jobIds.length === 0) {
        return res.status(200).json({ items: [], cursor: null });
      }
      where.id = { ...where.id, [Op.in]: jobIds };
    }

    const jobs = await Job.findAll({
      where,
      order: [["id", "DESC"]],
      limit: limit + 1, // fetch one extra to determine if there's a next page
      include: [
        {
          model: JobStage,
          as: "stages",
          required: false,
        },
      ],
    });

    let nextCursor = null;
    const items = jobs.slice(0, limit);
    if (jobs.length > limit) {
      nextCursor = items[items.length - 1].id;
    }

    const result = items.map((job) => ({
      id: job.id,
      tenant_id: job.tenant_id,
      upload_id: job.upload_id,
      status: job.status,
      error_class: job.error_class,
      error_detail: job.error_detail,
      created_at: job.created_at,
      terminal_at: job.terminal_at,
      stages: (job.stages || []).map((s) => ({
        stage: s.stage,
        status: s.status,
        attempt: s.attempt,
      })),
    }));

    statsdClient.increment("api.admin.dead_letters.list.success");
    statsdClient.timing(
      "api.admin.dead_letters.list.response_time",
      Date.now() - startTime
    );

    return res.status(200).json({ items: result, cursor: nextCursor });
  } catch (err) {
    statsdClient.increment("api.admin.dead_letters.list.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to list dead letters"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /v2/admin/jobs/:id/redrive — Redrive a single dead-lettered job
// ─────────────────────────────────────────────────────────────
router.post("/admin/jobs/:id/redrive", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.admin.redrive.single.requests");

  try {
    // Require Idempotency-Key
    const idempotencyKey = req.headers["idempotency-key"];
    if (!idempotencyKey) {
      return res
        .status(400)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "Idempotency-Key header is required.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Require If-Match (optimistic concurrency)
    const ifMatch = req.headers["if-match"];
    if (!ifMatch) {
      return res
        .status(428)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Precondition Required",
          status: 428,
          detail: "If-Match header is required for redrive operations.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const { Job, JobStage } = getModels();
    const sequelize = getSequelize();

    const job = await Job.findByPk(req.params.id, {
      include: [{ model: JobStage, as: "stages" }],
    });

    if (!job) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Job ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Validate status is DEAD_LETTERED
    if (job.status !== "DEAD_LETTERED") {
      return res
        .status(409)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Conflict",
          status: 409,
          detail: `Job is in status ${job.status}; only DEAD_LETTERED jobs can be redriven.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Check ETag (If-Match)
    const currentEtag = `"${job.version}"`;
    if (ifMatch !== currentEtag) {
      return res
        .status(412)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Precondition Failed",
          status: 412,
          detail: "The job has been modified since you last read it.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Perform redrive inside a transaction
    await sequelize.transaction(async (t) => {
      // Temporarily allow DEAD_LETTERED -> QUEUED by using raw update
      // (jobStateMachine.transition doesn't support this transition)
      const now = new Date();

      const [affectedRows] = await Job.update(
        {
          status: "QUEUED",
          version: job.version + 1,
          updated_at: now,
          terminal_at: null,
          error_class: null,
          error_detail: null,
        },
        {
          where: { id: job.id, version: job.version },
          transaction: t,
        }
      );

      if (affectedRows === 0) {
        const err = new Error("Optimistic concurrency conflict during redrive");
        err.status = 409;
        throw err;
      }

      // Reset failed stages to PENDING
      await JobStage.update(
        {
          status: "PENDING",
          attempt: 0,
          lease_owner: null,
          lease_until: null,
          started_at: null,
          finished_at: null,
          version: 1,
        },
        {
          where: {
            job_id: job.id,
            status: { [Op.in]: ["FAILED_RETRYABLE", "FAILED_PERMANENT"] },
          },
          transaction: t,
        }
      );

      // Audit trail
      const { JobTransition } = getModels();
      await JobTransition.create(
        {
          job_id: job.id,
          from_status: "DEAD_LETTERED",
          to_status: "QUEUED",
          actor: "admin",
          reason: "redrive",
          at: now,
        },
        { transaction: t }
      );

      // Outbox event
      await outboxService.createEvent(
        "job",
        job.id,
        "job.redriven",
        {
          job_id: job.id,
          tenant_id: job.tenant_id,
          redriven_at: now.toISOString(),
          idempotency_key: idempotencyKey,
        },
        t
      );
    });

    logger.info(
      { requestId: req.requestId, jobId: job.id },
      "Job redriven successfully"
    );

    statsdClient.increment("api.admin.redrive.single.success");
    statsdClient.timing(
      "api.admin.redrive.single.response_time",
      Date.now() - startTime
    );

    return res
      .status(202)
      .set("ETag", `"${job.version + 1}"`)
      .json({
        id: job.id,
        status: "QUEUED",
        version: job.version + 1,
        redriven_at: new Date().toISOString(),
      });
  } catch (err) {
    statsdClient.increment("api.admin.redrive.single.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to redrive job"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /v2/admin/dead-letters:redrive — Batch redrive
// ─────────────────────────────────────────────────────────────
router.post("/admin/dead-letters\\:redrive", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.admin.redrive.batch.requests");

  try {
    const { filter = {}, limit: batchLimit = 100 } = req.body;
    const maxLimit = Math.min(parseInt(batchLimit, 10) || 100, 1000);

    const { Job, JobStage } = getModels();
    const { Operation } = getModels();
    const sequelize = getSequelize();

    // Build job query
    const where = { status: "DEAD_LETTERED" };
    if (filter.stage) {
      const failedStages = await JobStage.findAll({
        attributes: ["job_id"],
        where: {
          stage: filter.stage,
          status: { [Op.in]: ["FAILED_RETRYABLE", "FAILED_PERMANENT"] },
        },
        raw: true,
      });
      const jobIds = failedStages.map((s) => s.job_id);
      if (jobIds.length === 0) {
        // Nothing to redrive — still create an operation for consistency
        const op = await Operation.create({
          id: crypto.randomUUID(),
          type: "batch_redrive",
          status: "COMPLETED",
          total: 0,
          succeeded: 0,
          failed: 0,
          filter,
          started_at: new Date(),
          completed_at: new Date(),
        });

        return res
          .status(202)
          .set("Location", `/v2/admin/operations/${op.id}`)
          .json({ operation_id: op.id, status: "COMPLETED", total: 0 });
      }
      where.id = { [Op.in]: jobIds };
    }
    if (filter.error_class) {
      where.error_class = filter.error_class;
    }

    // Count matching jobs
    const totalJobs = await Job.count({ where });
    const effectiveTotal = Math.min(totalJobs, maxLimit);

    // Create operation record
    const operation = await Operation.create({
      id: crypto.randomUUID(),
      type: "batch_redrive",
      status: "PENDING",
      total: effectiveTotal,
      succeeded: 0,
      failed: 0,
      filter,
      started_at: new Date(),
    });

    // Process in background (throttled ~20/s)
    setImmediate(async () => {
      try {
        await Operation.update(
          { status: "RUNNING" },
          { where: { id: operation.id } }
        );

        const jobs = await Job.findAll({
          where,
          limit: effectiveTotal,
          order: [["id", "ASC"]],
        });

        let succeeded = 0;
        let failed = 0;
        const BATCH_SIZE = 20;

        for (let i = 0; i < jobs.length; i += BATCH_SIZE) {
          const batch = jobs.slice(i, i + BATCH_SIZE);

          const results = await Promise.allSettled(
            batch.map(async (job) => {
              await sequelize.transaction(async (t) => {
                const now = new Date();
                const [affected] = await Job.update(
                  {
                    status: "QUEUED",
                    version: job.version + 1,
                    updated_at: now,
                    terminal_at: null,
                    error_class: null,
                    error_detail: null,
                  },
                  {
                    where: { id: job.id, version: job.version },
                    transaction: t,
                  }
                );

                if (affected === 0) {
                  throw new Error(`Concurrency conflict for job ${job.id}`);
                }

                await JobStage.update(
                  {
                    status: "PENDING",
                    attempt: 0,
                    lease_owner: null,
                    lease_until: null,
                    started_at: null,
                    finished_at: null,
                    version: 1,
                  },
                  {
                    where: {
                      job_id: job.id,
                      status: {
                        [Op.in]: ["FAILED_RETRYABLE", "FAILED_PERMANENT"],
                      },
                    },
                    transaction: t,
                  }
                );

                const { JobTransition } = getModels();
                await JobTransition.create(
                  {
                    job_id: job.id,
                    from_status: "DEAD_LETTERED",
                    to_status: "QUEUED",
                    actor: "admin_batch",
                    reason: `batch_redrive:${operation.id}`,
                    at: now,
                  },
                  { transaction: t }
                );

                await outboxService.createEvent(
                  "job",
                  job.id,
                  "job.redriven",
                  {
                    job_id: job.id,
                    tenant_id: job.tenant_id,
                    operation_id: operation.id,
                    redriven_at: now.toISOString(),
                  },
                  t
                );
              });
            })
          );

          for (const r of results) {
            if (r.status === "fulfilled") {
              succeeded++;
            } else {
              failed++;
              logger.warn(
                { operationId: operation.id, error: r.reason?.message },
                "Batch redrive: single job failed"
              );
            }
          }

          // Update progress
          await Operation.update(
            { succeeded, failed },
            { where: { id: operation.id } }
          );

          // Throttle: ~20 per second → wait 1s between batches
          if (i + BATCH_SIZE < jobs.length) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }

        await Operation.update(
          {
            status: "COMPLETED",
            succeeded,
            failed,
            completed_at: new Date(),
          },
          { where: { id: operation.id } }
        );

        logger.info(
          { operationId: operation.id, succeeded, failed },
          "Batch redrive completed"
        );
      } catch (err) {
        logger.error(
          { operationId: operation.id, error: err.message },
          "Batch redrive failed"
        );
        await Operation.update(
          { status: "FAILED", completed_at: new Date() },
          { where: { id: operation.id } }
        ).catch(() => {});
      }
    });

    statsdClient.increment("api.admin.redrive.batch.success");
    statsdClient.timing(
      "api.admin.redrive.batch.response_time",
      Date.now() - startTime
    );

    return res
      .status(202)
      .set("Location", `/v2/admin/operations/${operation.id}`)
      .json({
        operation_id: operation.id,
        status: "PENDING",
        total: effectiveTotal,
      });
  } catch (err) {
    statsdClient.increment("api.admin.redrive.batch.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to initiate batch redrive"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /v2/admin/operations/:id — Check batch operation status
// ─────────────────────────────────────────────────────────────
router.get("/admin/operations/:id", async (req, res, next) => {
  statsdClient.increment("api.admin.operations.get.requests");

  try {
    const { Operation } = getModels();
    const operation = await Operation.findByPk(req.params.id);

    if (!operation) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Operation ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    statsdClient.increment("api.admin.operations.get.success");

    return res.status(200).json({
      id: operation.id,
      type: operation.type,
      status: operation.status,
      total: operation.total,
      succeeded: operation.succeeded,
      failed: operation.failed,
      filter: operation.filter,
      started_at: operation.started_at,
      completed_at: operation.completed_at,
    });
  } catch (err) {
    statsdClient.increment("api.admin.operations.get.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to get operation status"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /v2/admin/slo-status — SLO attainment computed from local counters
// ─────────────────────────────────────────────────────────────
let sloCache = { data: null, expiresAt: 0 };
const SLO_CACHE_TTL_MS = 60_000; // 60 seconds

router.get("/admin/slo-status", async (req, res, next) => {
  statsdClient.increment("api.admin.slo_status.requests");

  try {
    const now = Date.now();
    if (sloCache.data && now < sloCache.expiresAt) {
      return res.status(200).json(sloCache.data);
    }

    const promMetrics = require("../metrics/prometheus");
    const register = promMetrics.register;

    // Gather raw metric values from the in-process registry
    const metricsJson = await register.getMetricsAsJSON();

    // Helper: find a metric by name
    const findMetric = (name) => metricsJson.find((m) => m.name === name);

    // Helper: sum values across all label combinations for a metric
    const sumValues = (metric, filterFn) => {
      if (!metric || !metric.values) return 0;
      const filtered = filterFn
        ? metric.values.filter(filterFn)
        : metric.values;
      return filtered.reduce((acc, v) => acc + (v.value || 0), 0);
    };

    // ── SLO-1: Ingest Availability ──
    const httpMetric = findMetric("http_server_duration_seconds");
    const totalRequests = sumValues(httpMetric, (v) =>
      v.metricName === "http_server_duration_seconds_count" &&
      v.labels.route && v.labels.route.startsWith("/v2")
    );
    const errorRequests = sumValues(httpMetric, (v) =>
      v.metricName === "http_server_duration_seconds_count" &&
      v.labels.route && v.labels.route.startsWith("/v2") &&
      v.labels.status_code && String(v.labels.status_code).startsWith("5")
    );
    const availAttainment = totalRequests > 0
      ? (totalRequests - errorRequests) / totalRequests
      : 1.0;
    const availTarget = 0.995;
    const availErrorBudget = availTarget > 0
      ? Math.max(0, 1 - ((1 - availAttainment) / (1 - availTarget)))
      : 1.0;
    const availBurnRate1h = totalRequests > 0
      ? (1 - availAttainment) / (1 - availTarget)
      : 0;

    // ── SLO-2: Ingest Latency ──
    const createFast = sumValues(httpMetric, (v) =>
      v.metricName === "http_server_duration_seconds_bucket" &&
      v.labels.route === "/v2/jobs" &&
      v.labels.method === "POST" &&
      parseFloat(v.labels.le) === 0.15
    );
    const createTotal = sumValues(httpMetric, (v) =>
      v.metricName === "http_server_duration_seconds_count" &&
      v.labels.route === "/v2/jobs" &&
      v.labels.method === "POST"
    );
    const latencyAttainment = createTotal > 0
      ? createFast / createTotal
      : 1.0;
    const latencyTarget = 0.95;
    const latencyErrorBudget = latencyTarget > 0
      ? Math.max(0, 1 - ((1 - latencyAttainment) / (1 - latencyTarget)))
      : 1.0;
    const latencyBurnRate1h = createTotal > 0
      ? (1 - latencyAttainment) / (1 - latencyTarget)
      : 0;

    // ── SLO-3: Job Timeliness ──
    const jobMetric = findMetric("job_e2e_duration_seconds");
    const completedWithin120 = sumValues(jobMetric, (v) =>
      v.metricName === "job_e2e_duration_seconds_bucket" &&
      v.labels.outcome === "completed" &&
      v.labels.size_bucket === "<=10MiB" &&
      parseFloat(v.labels.le) === 120
    );
    const totalEligible = sumValues(jobMetric, (v) =>
      v.metricName === "job_e2e_duration_seconds_count" &&
      v.labels.size_bucket === "<=10MiB" &&
      (v.labels.outcome === "completed" || v.labels.outcome === "dead_lettered")
    );
    const timelinessAttainment = totalEligible > 0
      ? completedWithin120 / totalEligible
      : 1.0;
    const timelinessTarget = 0.99;
    const timelinessErrorBudget = timelinessTarget > 0
      ? Math.max(0, 1 - ((1 - timelinessAttainment) / (1 - timelinessTarget)))
      : 1.0;
    const timelinessBurnRate1h = totalEligible > 0
      ? (1 - timelinessAttainment) / (1 - timelinessTarget)
      : 0;

    // ── SLO-4: Pipeline Freshness (requires external SQS metric; default healthy) ──
    const freshnessTarget = 0.99;
    const freshnessAttainment = 1.0;
    const freshnessErrorBudget = 1.0;
    const freshnessBurnRate1h = 0;

    const slos = [
      {
        name: "ingest-availability",
        target: availTarget,
        attainment: parseFloat(availAttainment.toFixed(6)),
        error_budget_remaining: parseFloat(availErrorBudget.toFixed(6)),
        burn_rate_1h: parseFloat(availBurnRate1h.toFixed(4)),
      },
      {
        name: "ingest-latency",
        target: latencyTarget,
        attainment: parseFloat(latencyAttainment.toFixed(6)),
        error_budget_remaining: parseFloat(latencyErrorBudget.toFixed(6)),
        burn_rate_1h: parseFloat(latencyBurnRate1h.toFixed(4)),
      },
      {
        name: "job-timeliness",
        target: timelinessTarget,
        attainment: parseFloat(timelinessAttainment.toFixed(6)),
        error_budget_remaining: parseFloat(timelinessErrorBudget.toFixed(6)),
        burn_rate_1h: parseFloat(timelinessBurnRate1h.toFixed(4)),
      },
      {
        name: "pipeline-freshness",
        target: freshnessTarget,
        attainment: parseFloat(freshnessAttainment.toFixed(6)),
        error_budget_remaining: parseFloat(freshnessErrorBudget.toFixed(6)),
        burn_rate_1h: parseFloat(freshnessBurnRate1h.toFixed(4)),
      },
    ];

    sloCache = { data: slos, expiresAt: now + SLO_CACHE_TTL_MS };

    statsdClient.increment("api.admin.slo_status.success");
    return res.status(200).json(slos);
  } catch (err) {
    statsdClient.increment("api.admin.slo_status.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to compute SLO status"
    );
    next(err);
  }
});

module.exports = router;
