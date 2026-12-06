// const express = require("express");
// const router = express.Router();
// const { getModels } = require("../models");
// const errorHandler = require("../middleware/errorHandler");

// router.use(errorHandler);

// router.get("/", async (req, res) => {
//   try {
//     const { HealthCheck } = getModels();
//     await HealthCheck.create();
//     res
//       .status(200)
//       .set("Cache-Control", "no-cache, no-store, must-revalidate")
//       .set("Pragma", "no-cache")
//       .set("Content-Length", "0")
//       .send();
//   } catch (error) {
//     console.error("Error during health check:", error);
//     res
//       .status(503)
//       .set("Cache-Control", "no-cache, no-store, must-revalidate")
//       .set("Pragma", "no-cache")
//       .set("Content-Length", "0")
//       .send();
//   }
// });

// router.all("/", (req, res) => {
//   res
//     .status(405)
//     .set("Cache-Control", "no-cache, no-store, must-revalidate")
//     .set("Pragma", "no-cache")
//     .set("Content-Length", "0")
//     .send();
// });

// module.exports = router;
const express = require("express");
const router = express.Router();
const { getModels } = require("../models");
const errorHandler = require("../middleware/errorHandler");
// const pino = require("pino");
// const logger = pino();
// const logger = require("./logger/logger");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");

router.use(errorHandler);

router.get("/", async (req, res) => {
  try {
    if (
      Object.keys(req.query).length > 0 ||
      (req.headers["content-length"] &&
        parseInt(req.headers["content-length"]) > 0)
    ) {
      return res
        .status(400)
        .set("Cache-Control", "no-cache, no-store, must-revalidate")
        .set("Pragma", "no-cache")
        .set("Content-Length", "0")
        .end();
    }
    const startTime = Date.now();
    statsdClient.increment("api.healthCheck.requests"); // Count API calls
    const { HealthCheck } = getModels();
    logger.info("Performing health check...");
    await HealthCheck.create();
    const duration = Date.now() - startTime;
    statsdClient.timing("api.healthCheck.response_time", duration);

    res
      .status(200)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .send();

    logger.info("Health check passed");
  } catch (error) {
    statsdClient.increment("api.healthCheck.errors"); // Count failed requests
    logger.error("Error during health check:", error);
    res
      .status(503)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .send();
  }
});

router.all("/", (req, res) => {
  logger.warn(`Unsupported method ${req.method} attempted`);
  statsdClient.increment("api.healthCheck.unsupported_method"); // Count failed requests
  res
    .status(405)
    .set("Cache-Control", "no-cache, no-store, must-revalidate")
    .set("Pragma", "no-cache")
    .set("Content-Length", "0")
    .send();
});

module.exports = router;
