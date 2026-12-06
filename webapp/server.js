// ── OpenTelemetry must be initialised before any other require ──
require("./tracing/tracer");

const express = require("express");
const { initializeModels } = require("./models");
const healthCheckRoutes = require("./routes/healthCheckRoutes");
const errorHandler = require("./middleware/errorHandler");
const readOnlyGuard = require("./middleware/readOnlyGuard");
const drRoutes = require("./routes/drRoutes");
const fileRoutes = require("./routes/fileRoutes");
const platformRoutes = require("./routes/platformRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const jobRoutes = require("./routes/jobRoutes");
const complianceRoutes = require("./routes/complianceRoutes");
const adminRoutes = require("./routes/adminRoutes");
const requestId = require("./middleware/requestId");
const problemJson = require("./middleware/problemJson");
// const pino = require("pino");
// const logger = pino();
const logger = require("./logger/logger");
const cicd = require("./routes/cicd");
const { metricsMiddleware, metricsHandler } = require("./metrics/prometheus");

const app = express();
const port = process.env.PORT || 8081;

// Assign a unique request ID to every inbound request
app.use(requestId);

// Prometheus metrics middleware — record duration for every request
app.use(metricsMiddleware);

app.use(express.json());

// Prometheus metrics endpoint (unauthenticated for scraping)
app.get("/metrics", metricsHandler);

app.use("/healthz", healthCheckRoutes);
app.use("/v2", drRoutes);
app.use("/v2", platformRoutes);

// Apply read-only guard before mutating routes
app.use(readOnlyGuard());

app.use("/v2", fileRoutes);
app.use("/v2", uploadRoutes);
app.use("/v2", jobRoutes);
app.use("/v2", complianceRoutes);
app.use("/v2", adminRoutes);
app.use("/cicd", cicd);
app.use(errorHandler);

// RFC 9457 problem+json catch-all error handler (must be last)
app.use(problemJson);

const startServer = async () => {
  await initializeModels();
  if (process.env.NODE_ENV !== "test") {
    app.listen(port, () => {
      logger.info(`Server running on http://localhost:${port}`);
    });
  }
};

startServer().catch(console.error);

//we will need to export app so that we can use it in our test file.
module.exports = app;
