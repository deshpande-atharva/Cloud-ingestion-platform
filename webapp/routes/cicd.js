const express = require("express");
const router = express.Router();
const { getModels } = require("../models");
const errorHandler = require("../middleware/errorHandler");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");

router.use(errorHandler);
//get api for /cicd and added some more of it to test

router.get("/", async (req, res) => {
  try {
    //start the aws response time
    const startTime = Date.now();
    statsdClient.increment("api.cicd.requests"); // Count API calls
    const { HealthCheck } = getModels();
    logger.info("Performing health check...");
    await HealthCheck.create();
    const duration = Date.now() - startTime;
    statsdClient.timing("api.cicd.response_time", duration);

    res
      .status(200)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .send();

    logger.info("Health check passed");
  } catch (error) {
    statsdClient.increment("api.cicd.errors"); // Count failed requests
    logger.error("Error during health check:", error);
    res
      .status(503)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .send();
  }
});

//new environment
router.all("/", (req, res) => {
  logger.warn(`Unsupported method ${req.method} attempted`);
  statsdClient.increment("api.cicd.unsupported_method"); // Count failed requests
  res
    .status(405)
    .set("Cache-Control", "no-cache, no-store, must-revalidate")
    .set("Pragma", "no-cache")
    .set("Content-Length", "0")
    .send();
});

module.exports = router;
