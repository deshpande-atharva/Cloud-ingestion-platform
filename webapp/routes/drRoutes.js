"use strict";

const express = require("express");
const router = express.Router();
const { getModels, getSequelize } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const cloudFactory = require("../services/cloudFactory");
const readOnlyGuard = require("../middleware/readOnlyGuard");
const auth = require("../middleware/auth");

const REGION = process.env.AWS_REGION || process.env.GCP_REGION || "unknown";
const PLATFORM_ROLE = process.env.PLATFORM_ROLE || "primary";

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/regional-health — Deep health check (no auth, no body)
// ─────────────────────────────────────────────────────────────────────────────
router.get("/regional-health", async (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.regional_health.requests");

  const checks = {
    database: "unknown",
    queue: "unknown",
    blob: "unknown",
  };

  let overallHealthy = true;

  // ── Database check: write + read test ──────────────────────────────────
  try {
    const sequelize = getSequelize();
    const testKey = `health_check_${Date.now()}`;

    // Write test via raw query
    await sequelize.query(
      "INSERT INTO health_checks (status, created_at, updated_at) VALUES (:status, NOW(), NOW())",
      {
        replacements: { status: testKey },
        type: sequelize.QueryTypes.INSERT,
      }
    );

    // Read test
    const [rows] = await sequelize.query(
      "SELECT id FROM health_checks WHERE status = :status LIMIT 1",
      {
        replacements: { status: testKey },
        type: sequelize.QueryTypes.SELECT,
      }
    );

    // Cleanup
    await sequelize.query(
      "DELETE FROM health_checks WHERE status = :status",
      { replacements: { status: testKey } }
    );

    checks.database = "healthy";
  } catch (err) {
    logger.error({ error: err.message }, "Regional health: database check failed");
    checks.database = "degraded";
    overallHealthy = false;
  }

  // ── Queue check: publish test message ──────────────────────────────────
  try {
    const provider = cloudFactory.getProvider();
    const publisher = cloudFactory.getPublisher();

    if (provider === "gcp") {
      const topicName = process.env.PUBSUB_TOPIC || process.env.GCP_PUBSUB_TOPIC;
      if (topicName) {
        await publisher.publish(topicName, { type: "health_check", timestamp: Date.now() }, {
          stage: "health_check",
          health_check: "true",
        });
      }
    } else {
      const topicArn = process.env.SNS_TOPIC_ARN;
      if (topicArn) {
        await publisher.publish(topicArn, { type: "health_check", timestamp: Date.now() }, {
          event_type: "health_check",
        });
      }
    }

    checks.queue = "healthy";
  } catch (err) {
    logger.error({ error: err.message }, "Regional health: queue check failed");
    checks.queue = "degraded";
    overallHealthy = false;
  }

  // ── Blob check: put + delete test object ───────────────────────────────
  try {
    const blobStore = cloudFactory.getBlobStore();
    const testKey = `_health_check/${Date.now()}.txt`;

    // For GCS, we need a different approach since blobStore uses resumable uploads
    const provider = cloudFactory.getProvider();
    if (provider === "gcp") {
      const { Storage } = require("@google-cloud/storage");
      const storage = new Storage({ projectId: process.env.GCP_PROJECT_ID });
      const bucket = process.env.GCS_RAW_BUCKET;
      if (bucket) {
        const file = storage.bucket(bucket).file(testKey);
        await file.save("health-check", { resumable: false });
        await file.delete();
      }
    } else {
      const AWS = require("aws-sdk");
      const s3 = new AWS.S3({ region: process.env.AWS_REGION || "us-east-1" });
      const bucketName = process.env.S3_RAW_BUCKET;
      if (bucketName) {
        await s3.putObject({ Bucket: bucketName, Key: testKey, Body: "health-check" }).promise();
        await s3.deleteObject({ Bucket: bucketName, Key: testKey }).promise();
      }
    }

    checks.blob = "healthy";
  } catch (err) {
    logger.error({ error: err.message }, "Regional health: blob check failed");
    checks.blob = "degraded";
    overallHealthy = false;
  }

  const statusCode = overallHealthy ? 200 : 503;
  const status = overallHealthy ? "healthy" : "degraded";

  statsdClient.increment(`api.regional_health.${status}`);
  statsdClient.timing("api.regional_health.response_time", Date.now() - startTime);

  return res
    .status(statusCode)
    .set("X-Region", REGION)
    .set("X-Role", PLATFORM_ROLE)
    .json({
      status,
      checks,
      region: REGION,
      role: PLATFORM_ROLE,
      timestamp: new Date().toISOString(),
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/admin/platform-mode — Returns current platform mode
// ─────────────────────────────────────────────────────────────────────────────
router.get("/admin/platform-mode", auth("admin"), async (req, res, next) => {
  statsdClient.increment("api.admin.platform_mode.get.requests");

  try {
    const { PlatformConfig } = getModels();
    let config = await PlatformConfig.findByPk(1);

    if (!config) {
      config = await PlatformConfig.ensureSingleton();
    }

    return res
      .status(200)
      .set("ETag", `"${config.epoch}"`)
      .json({
        mode: config.mode,
        role: config.role,
        epoch: config.epoch,
        updated_at: config.updated_at,
      });
  } catch (err) {
    logger.error({ error: err.message }, "Failed to get platform mode");
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /v2/admin/platform-mode — Change platform mode
// ─────────────────────────────────────────────────────────────────────────────
router.put("/admin/platform-mode", auth("admin"), async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.admin.platform_mode.put.requests");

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

    // Require If-Match (epoch as ETag)
    const ifMatch = req.headers["if-match"];
    if (!ifMatch) {
      return res
        .status(428)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Precondition Required",
          status: 428,
          detail: "If-Match header with current epoch is required.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const { mode } = req.body;
    if (!mode || !["READ_WRITE", "READ_ONLY"].includes(mode)) {
      return res
        .status(400)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "Body must contain { mode: 'READ_WRITE' | 'READ_ONLY' }.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const { PlatformConfig } = getModels();
    const sequelize = getSequelize();

    const result = await sequelize.transaction(async (t) => {
      const config = await PlatformConfig.findByPk(1, {
        lock: t.LOCK.UPDATE,
        transaction: t,
      });

      if (!config) {
        const err = new Error("PlatformConfig not initialized");
        err.status = 500;
        throw err;
      }

      // Check epoch matches If-Match
      const expectedEpoch = parseInt(ifMatch.replace(/"/g, ""), 10);
      if (config.epoch !== expectedEpoch) {
        return {
          status: 412,
          body: {
            type: "about:blank",
            title: "Precondition Failed",
            status: 412,
            detail: `Epoch mismatch: expected ${expectedEpoch}, current is ${config.epoch}.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          },
        };
      }

      // No change needed
      if (config.mode === mode) {
        return {
          status: 200,
          body: {
            mode: config.mode,
            role: config.role,
            epoch: config.epoch,
            updated_at: config.updated_at,
            changed: false,
          },
        };
      }

      // Apply the mode change
      const newEpoch = config.epoch + 1;
      const now = new Date();

      await PlatformConfig.update(
        {
          mode,
          epoch: newEpoch,
          updated_at: now,
        },
        {
          where: { id: 1, epoch: config.epoch },
          transaction: t,
        }
      );

      logger.info(
        {
          previousMode: config.mode,
          newMode: mode,
          newEpoch,
          idempotencyKey,
        },
        "Platform mode changed"
      );

      return {
        status: 200,
        body: {
          mode,
          role: config.role,
          epoch: newEpoch,
          updated_at: now.toISOString(),
          changed: true,
        },
        newEpoch,
      };
    });

    // Invalidate the read-only guard cache on mode change
    if (result.body.changed) {
      readOnlyGuard.invalidateCache();
    }

    statsdClient.increment("api.admin.platform_mode.put.success");
    statsdClient.timing(
      "api.admin.platform_mode.put.response_time",
      Date.now() - startTime
    );

    const responseHeaders = {};
    if (result.newEpoch) {
      responseHeaders["ETag"] = `"${result.newEpoch}"`;
    }

    return res
      .status(result.status)
      .set(result.status === 412 ? "Content-Type" : "Content-Type", result.status === 412 ? "application/problem+json" : "application/json")
      .set(responseHeaders)
      .json(result.body);
  } catch (err) {
    statsdClient.increment("api.admin.platform_mode.put.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to update platform mode"
    );
    next(err);
  }
});

module.exports = router;
