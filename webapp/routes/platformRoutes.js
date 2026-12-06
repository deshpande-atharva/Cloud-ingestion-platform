const express = require("express");
const router = express.Router();
const { getSequelize } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");

// GET /v2/livez — Liveness probe (no DB dependency)
router.get("/livez", (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.livez.requests");

  logger.info({ requestId: req.requestId }, "Liveness probe requested");

  res
    .status(200)
    .set("Cache-Control", "no-cache, no-store, must-revalidate")
    .json({ status: "ok" });

  statsdClient.timing("api.livez.response_time", Date.now() - startTime);
  logger.info({ requestId: req.requestId }, "Liveness probe passed");
});

// GET /v2/readyz — Readiness probe (checks DB connectivity)
router.get("/readyz", async (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.readyz.requests");

  logger.info({ requestId: req.requestId }, "Readiness probe requested");

  try {
    const sequelize = getSequelize();
    await sequelize.authenticate();

    const duration = Date.now() - startTime;
    statsdClient.timing("api.readyz.response_time", duration);
    logger.info({ requestId: req.requestId }, "Readiness probe passed");

    res
      .status(200)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .json({
        status: "ready",
        checks: { database: "up" },
      });
  } catch (error) {
    statsdClient.increment("api.readyz.errors");
    logger.error(
      { requestId: req.requestId, error: error.message },
      "Readiness probe failed — database unreachable"
    );

    const duration = Date.now() - startTime;
    statsdClient.timing("api.readyz.response_time", duration);

    res
      .status(503)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .json({
        status: "not_ready",
        checks: { database: "down" },
      });
  }
});

module.exports = router;
