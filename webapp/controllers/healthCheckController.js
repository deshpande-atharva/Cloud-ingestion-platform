const { HealthCheck } = require("../models");
const logger = require("./logger/logger");

exports.performHealthCheck = async (req, res) => {
  try {
    await HealthCheck.create({ datetime: new Date() });
    res.status(200).send();
  } catch (error) {
    // console.error("Error during health check:", error);
    logger.info("Error during health check:", error);
    res.status(503).send();
  }
};
