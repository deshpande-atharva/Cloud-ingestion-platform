"use strict";

const client = require("prom-client");

// ---------------------------------------------------------------------------
// Default registry — collect default Node.js metrics (GC, event-loop, etc.)
// ---------------------------------------------------------------------------
const register = client.register;
client.collectDefaultMetrics({ register });

// ---------------------------------------------------------------------------
// Application metrics
// ---------------------------------------------------------------------------

/** HTTP server request duration (seconds) */
const httpServerDuration = new client.Histogram({
  name: "http_server_duration_seconds",
  help: "Duration of inbound HTTP requests in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

/** End-to-end job duration (seconds) */
const jobE2eDuration = new client.Histogram({
  name: "job_e2e_duration_seconds",
  help: "End-to-end duration of a job from creation to terminal state",
  labelNames: ["size_bucket", "outcome"],
  buckets: [1, 5, 10, 30, 60, 120, 300],
  registers: [register],
});

/** Per-stage duration (seconds) */
const stageDuration = new client.Histogram({
  name: "stage_duration_seconds",
  help: "Duration of individual processing stages",
  labelNames: ["stage", "status"],
  buckets: [0.5, 1, 5, 10, 30, 60],
  registers: [register],
});

/** Outbox publish lag (seconds) */
const outboxPublishLag = new client.Histogram({
  name: "outbox_publish_lag_seconds",
  help: "Time between outbox record creation and actual publish to SNS",
  buckets: [0.1, 0.5, 1, 2, 5, 10],
  registers: [register],
});

/** Job terminal outcomes counter */
const jobTerminalTotal = new client.Counter({
  name: "job_terminal_total",
  help: "Total number of jobs reaching a terminal state",
  labelNames: ["outcome"],
  registers: [register],
});

/** Admission shedding counter */
const admissionShedTotal = new client.Counter({
  name: "admission_shed_total",
  help: "Number of requests shed at admission",
  labelNames: ["reason"],
  registers: [register],
});

/** Illegal state transition counter */
const illegalTransitionsTotal = new client.Counter({
  name: "illegal_transitions_total",
  help: "Number of illegal job state transition attempts",
  registers: [register],
});

// ---------------------------------------------------------------------------
// Express middleware — record request duration for every request
// ---------------------------------------------------------------------------
function metricsMiddleware(req, res, next) {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const durationNs = Number(process.hrtime.bigint() - start);
    const durationSec = durationNs / 1e9;

    // Determine route label: use the matched express route if available,
    // otherwise fall back to the path to avoid high-cardinality explosion.
    let route = req.route ? req.route.path : req.path;
    if (req.baseUrl) {
      route = req.baseUrl + route;
    }

    httpServerDuration
      .labels(req.method, route, String(res.statusCode))
      .observe(durationSec);
  });

  next();
}

// ---------------------------------------------------------------------------
// GET /metrics handler
// ---------------------------------------------------------------------------
async function metricsHandler(_req, res) {
  try {
    res.set("Content-Type", register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end(err.message);
  }
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------
module.exports = {
  register,
  httpServerDuration,
  jobE2eDuration,
  stageDuration,
  outboxPublishLag,
  jobTerminalTotal,
  admissionShedTotal,
  illegalTransitionsTotal,
  metricsMiddleware,
  metricsHandler,
};
