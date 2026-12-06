const express = require("express");
const router = express.Router();
const { getModels, getSequelize } = require("../models");
const auth = require("../middleware/auth");
const jobStateMachine = require("../services/jobStateMachine");
const outboxService = require("../services/outboxService");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const { Op } = require("sequelize");

// All job routes require authentication
router.use(auth());

// ---------------------------------------------------------------------------
// GET /v2/jobs/:id — Get a single job by ID
// ---------------------------------------------------------------------------
router.get("/jobs/:id", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.get.requests");

  try {
    const { Job, JobStage } = getModels();
    const job = await Job.findByPk(req.params.id, {
      include: [{ model: JobStage, as: "stages" }],
    });

    if (!job) {
      statsdClient.increment("api.jobs.get.not_found");
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    // Tenant isolation
    if (job.tenant_id !== req.tenant.id) {
      statsdClient.increment("api.jobs.get.forbidden");
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    res.set("ETag", `"${job.version}"`);
    statsdClient.timing("api.jobs.get.response_time", Date.now() - startTime);

    return res.status(200).json({
      id: job.id,
      tenant_id: job.tenant_id,
      upload_id: job.upload_id,
      status: job.status,
      version: job.version,
      cancel_requested: job.cancel_requested,
      created_at: job.created_at,
      updated_at: job.updated_at,
      terminal_at: job.terminal_at,
      error_class: job.error_class,
      error_detail: job.error_detail,
      stages: (job.stages || []).map((s) => ({
        stage: s.stage,
        status: s.status,
        attempt: s.attempt,
        started_at: s.started_at,
        finished_at: s.finished_at,
      })),
    });
  } catch (err) {
    statsdClient.increment("api.jobs.get.errors");
    logger.error({ requestId: req.requestId, error: err.message }, "Error fetching job");
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /v2/jobs — List jobs with filtering + keyset pagination
// ---------------------------------------------------------------------------
router.get("/jobs", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.list.requests");

  try {
    const { Job } = getModels();

    let limit = parseInt(req.query.limit, 10) || 20;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;

    const where = { tenant_id: req.tenant.id };

    // Optional status filter
    if (req.query.status) {
      where.status = req.query.status;
    }

    // Keyset pagination via cursor (base64 of "created_at|id")
    if (req.query.cursor) {
      try {
        const decoded = Buffer.from(req.query.cursor, "base64").toString("utf8");
        const [cursorDate, cursorId] = decoded.split("|");
        where[Op.or] = [
          { created_at: { [Op.lt]: new Date(cursorDate) } },
          {
            created_at: new Date(cursorDate),
            id: { [Op.lt]: cursorId },
          },
        ];
      } catch (e) {
        return res.status(400).set("Content-Type", "application/problem+json").json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "Invalid cursor value.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
      }
    }

    const jobs = await Job.findAll({
      where,
      order: [
        ["created_at", "DESC"],
        ["id", "DESC"],
      ],
      limit: limit + 1, // fetch one extra to determine if there's a next page
    });

    let nextCursor = null;
    const items = jobs.slice(0, limit);

    if (jobs.length > limit) {
      const last = items[items.length - 1];
      const cursorVal = `${new Date(last.created_at).toISOString()}|${last.id}`;
      nextCursor = Buffer.from(cursorVal).toString("base64");
    }

    statsdClient.timing("api.jobs.list.response_time", Date.now() - startTime);

    return res.status(200).json({
      items: items.map((j) => ({
        id: j.id,
        upload_id: j.upload_id,
        status: j.status,
        created_at: j.created_at,
        updated_at: j.updated_at,
        terminal_at: j.terminal_at,
      })),
      next_cursor: nextCursor,
    });
  } catch (err) {
    statsdClient.increment("api.jobs.list.errors");
    logger.error({ requestId: req.requestId, error: err.message }, "Error listing jobs");
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /v2/jobs/:id/transitions — Audit trail
// ---------------------------------------------------------------------------
router.get("/jobs/:id/transitions", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.transitions.requests");

  try {
    const { Job, JobTransition } = getModels();

    // Check job exists and belongs to tenant
    const job = await Job.findByPk(req.params.id, { attributes: ["id", "tenant_id"] });
    if (!job || job.tenant_id !== req.tenant.id) {
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    let limit = parseInt(req.query.limit, 10) || 50;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;

    const where = { job_id: req.params.id };

    if (req.query.cursor) {
      try {
        const decoded = Buffer.from(req.query.cursor, "base64").toString("utf8");
        const [cursorAt, cursorId] = decoded.split("|");
        where[Op.or] = [
          { at: { [Op.lt]: new Date(cursorAt) } },
          {
            at: new Date(cursorAt),
            id: { [Op.lt]: cursorId },
          },
        ];
      } catch (e) {
        return res.status(400).set("Content-Type", "application/problem+json").json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "Invalid cursor value.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
      }
    }

    const transitions = await JobTransition.findAll({
      where,
      order: [
        ["at", "DESC"],
        ["id", "DESC"],
      ],
      limit: limit + 1,
    });

    let nextCursor = null;
    const items = transitions.slice(0, limit);

    if (transitions.length > limit) {
      const last = items[items.length - 1];
      const cursorVal = `${new Date(last.at).toISOString()}|${last.id}`;
      nextCursor = Buffer.from(cursorVal).toString("base64");
    }

    statsdClient.timing("api.jobs.transitions.response_time", Date.now() - startTime);

    return res.status(200).json({
      items: items.map((t) => ({
        id: t.id,
        from_status: t.from_status,
        to_status: t.to_status,
        actor: t.actor,
        reason: t.reason,
        at: t.at,
      })),
      next_cursor: nextCursor,
    });
  } catch (err) {
    statsdClient.increment("api.jobs.transitions.errors");
    logger.error({ requestId: req.requestId, error: err.message }, "Error fetching transitions");
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /v2/jobs/:id/cancel — Cancel a job
// ---------------------------------------------------------------------------
router.post("/jobs/:id/cancel", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.cancel.requests");

  try {
    // Idempotency-Key required
    const idempotencyKey = req.headers["idempotency-key"];
    if (!idempotencyKey) {
      return res.status(400).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "Idempotency-Key header is required.",
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    // If-Match required (optimistic concurrency)
    const ifMatch = req.headers["if-match"];
    if (!ifMatch) {
      return res.status(428).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Precondition Required",
        status: 428,
        detail: "If-Match header is required for cancel operations.",
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    const expectedVersion = parseInt(ifMatch.replace(/"/g, ""), 10);
    if (isNaN(expectedVersion)) {
      return res.status(400).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Bad Request",
        status: 400,
        detail: "If-Match header must contain a valid version number.",
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    const { Job } = getModels();
    const sequelize = getSequelize();

    const job = await Job.findByPk(req.params.id);
    if (!job || job.tenant_id !== req.tenant.id) {
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    // If already in a terminal state, return 200 (idempotent)
    if (jobStateMachine.TERMINAL_STATES.includes(job.status)) {
      statsdClient.timing("api.jobs.cancel.response_time", Date.now() - startTime);
      return res.status(200).json({
        id: job.id,
        status: job.status,
        version: job.version,
        message: "Job is already in a terminal state.",
      });
    }

    // Check version matches
    if (job.version !== expectedVersion) {
      return res.status(409).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Conflict",
        status: 409,
        detail: `Version mismatch: expected ${expectedVersion}, current ${job.version}.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    const result = await sequelize.transaction(async (t) => {
      const updated = await jobStateMachine.transition(
        job,
        "CANCELLED",
        "api",
        "user_requested",
        t
      );

      // Insert outbox event for job.cancelled
      await outboxService.createEvent(
        "job",
        job.id,
        "job.cancelled",
        {
          job_id: job.id,
          tenant_id: job.tenant_id,
          upload_id: job.upload_id,
          status: "CANCELLED",
          cancelled_at: new Date().toISOString(),
        },
        t
      );

      return updated;
    });

    statsdClient.timing("api.jobs.cancel.response_time", Date.now() - startTime);

    return res.status(202).json({
      id: result.id,
      status: result.status,
      version: result.version,
      message: "Cancellation initiated.",
    });
  } catch (err) {
    statsdClient.increment("api.jobs.cancel.errors");

    if (err.status === 409) {
      return res.status(409).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Conflict",
        status: 409,
        detail: err.message,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    logger.error({ requestId: req.requestId, error: err.message }, "Error cancelling job");
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /v2/jobs/:id/artifacts — List artifacts with presigned GET URLs
// ---------------------------------------------------------------------------
router.get("/jobs/:id/artifacts", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.artifacts.requests");

  try {
    const { Job } = getModels();
    const AWS = require("aws-sdk");
    const s3 = new AWS.S3({
      region: process.env.AWS_REGION || "us-east-1",
      signatureVersion: "v4",
    });
    const processedBucket = process.env.S3_PROCESSED_BUCKET || process.env.S3_RAW_BUCKET;

    const job = await Job.findByPk(req.params.id, { attributes: ["id", "tenant_id", "status"] });
    if (!job || job.tenant_id !== req.tenant.id) {
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    if (job.status !== "COMPLETED") {
      return res.status(409).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Conflict",
        status: 409,
        detail: `Job ${req.params.id} is not completed (current status: ${job.status}).`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    // Read manifest.json
    const manifestKey = `tenants/${job.tenant_id}/jobs/${job.id}/manifest.json`;
    let manifest;
    try {
      const obj = await s3
        .getObject({ Bucket: processedBucket, Key: manifestKey })
        .promise();
      manifest = JSON.parse(obj.Body.toString("utf8"));
    } catch (err) {
      if (err.code === "NoSuchKey") {
        return res.status(404).set("Content-Type", "application/problem+json").json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: "Manifest not found for this job.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
      }
      throw err;
    }

    // Generate presigned URLs for each artifact
    const expiresIn = parseInt(req.query.expires_in, 10) || 3600;
    const artifacts = (manifest.artifacts || []).map((a) => ({
      name: a.name,
      s3_key: a.s3_key,
      sha256: a.sha256,
      size_bytes: a.size_bytes,
      url: s3.getSignedUrl("getObject", {
        Bucket: processedBucket,
        Key: a.s3_key,
        Expires: Math.min(expiresIn, 86400), // cap at 24h
      }),
    }));

    statsdClient.timing("api.jobs.artifacts.response_time", Date.now() - startTime);

    return res.status(200).json({ job_id: job.id, artifacts });
  } catch (err) {
    statsdClient.increment("api.jobs.artifacts.errors");
    logger.error({ requestId: req.requestId, error: err.message }, "Error fetching artifacts");
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /v2/jobs/:id/findings — Findings summary
// ---------------------------------------------------------------------------
router.get("/jobs/:id/findings", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.jobs.findings.requests");

  try {
    const { Job } = getModels();
    const AWS = require("aws-sdk");
    const s3 = new AWS.S3({
      region: process.env.AWS_REGION || "us-east-1",
      signatureVersion: "v4",
    });
    const processedBucket = process.env.S3_PROCESSED_BUCKET || process.env.S3_RAW_BUCKET;

    const job = await Job.findByPk(req.params.id, { attributes: ["id", "tenant_id", "status"] });
    if (!job || job.tenant_id !== req.tenant.id) {
      return res.status(404).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Not Found",
        status: 404,
        detail: `Job ${req.params.id} not found.`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    if (job.status !== "COMPLETED") {
      return res.status(409).set("Content-Type", "application/problem+json").json({
        type: "about:blank",
        title: "Conflict",
        status: 409,
        detail: `Job ${req.params.id} is not completed (current status: ${job.status}).`,
        instance: req.originalUrl,
        request_id: req.requestId,
      });
    }

    // Read findings.json
    const findingsKey = `tenants/${job.tenant_id}/jobs/${job.id}/findings.json`;
    let findings;
    try {
      const obj = await s3
        .getObject({ Bucket: processedBucket, Key: findingsKey })
        .promise();
      findings = JSON.parse(obj.Body.toString("utf8"));
    } catch (err) {
      if (err.code === "NoSuchKey") {
        // No findings — return empty
        statsdClient.timing("api.jobs.findings.response_time", Date.now() - startTime);
        return res.status(200).json({
          job_id: job.id,
          total: 0,
          by_type: {},
          details: [],
        });
      }
      throw err;
    }

    // Build summary — counts by type
    const counts = {};
    for (const f of findings) {
      counts[f.type] = (counts[f.type] || 0) + 1;
    }

    // Only include raw offsets if the caller has the "findings:detail" scope
    const includeDetails = req.apiKey && req.apiKey.scopes && req.apiKey.scopes.includes("findings:detail");

    statsdClient.timing("api.jobs.findings.response_time", Date.now() - startTime);

    return res.status(200).json({
      job_id: job.id,
      total: findings.length,
      by_type: counts,
      ...(includeDetails ? { details: findings } : {}),
    });
  } catch (err) {
    statsdClient.increment("api.jobs.findings.errors");
    logger.error({ requestId: req.requestId, error: err.message }, "Error fetching findings");
    next(err);
  }
});

module.exports = router;
