#!/usr/bin/env node
"use strict";

const fs = require("fs");

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = { input: null, output: null };
  for (let i = 2; i < argv.length; i++) {
    switch (argv[i]) {
      case "--input":
        args.input = argv[++i];
        break;
      case "--output":
        args.output = argv[++i];
        break;
      default:
        console.error(`Unknown flag: ${argv[i]}`);
        process.exit(1);
    }
  }
  if (!args.input) {
    console.error("--input is required");
    process.exit(1);
  }
  if (!args.output) {
    console.error("--output is required");
    process.exit(1);
  }
  return args;
}

// ---------------------------------------------------------------------------
// Metric extraction helpers
// ---------------------------------------------------------------------------

/**
 * Extracts a percentile value from a k6 metric object.
 * k6 JSON summary stores percentiles under metric.values["p(xx)"].
 */
function getPercentile(metric, pct) {
  if (!metric || !metric.values) return null;
  const key = `p(${pct})`;
  return metric.values[key] !== undefined ? metric.values[key] : null;
}

function getRate(metric) {
  if (!metric || !metric.values) return null;
  return metric.values.rate !== undefined ? metric.values.rate : null;
}

function getCount(metric) {
  if (!metric || !metric.values) return null;
  return metric.values.count !== undefined ? metric.values.count : null;
}

// ---------------------------------------------------------------------------
// Threshold evaluation
// ---------------------------------------------------------------------------
const THRESHOLDS = {
  "http_req_duration_p95_lt_500ms": {
    metric: "http_req_duration",
    extract: (m) => getPercentile(m, 95),
    pass: (val) => val !== null && val < 500,
    description: "p95 latency < 500ms",
  },
  "http_req_failed_rate_lt_0.01": {
    metric: "http_req_failed",
    extract: (m) => getRate(m),
    pass: (val) => val !== null && val < 0.01,
    description: "error rate < 1%",
  },
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const { input, output } = parseArgs(process.argv);

  const raw = fs.readFileSync(input, "utf-8");
  const data = JSON.parse(raw);

  const metrics = data.metrics || {};
  const httpDuration = metrics.http_req_duration || null;
  const httpFailed = metrics.http_req_failed || null;
  const httpReqs = metrics.http_reqs || null;

  // Calculate throughput (rps)
  let rps = null;
  if (httpReqs && httpReqs.values) {
    rps = httpReqs.values.rate !== undefined ? httpReqs.values.rate : null;
  }

  // Build summary
  const summary = {
    timestamp: new Date().toISOString(),
    metrics: {
      latency_p50_ms: getPercentile(httpDuration, 50),
      latency_p95_ms: getPercentile(httpDuration, 95),
      latency_p99_ms: getPercentile(httpDuration, 99),
      error_rate: getRate(httpFailed),
      throughput_rps: rps,
      total_requests: getCount(httpReqs),
    },
    thresholds: {},
  };

  // Evaluate each threshold
  for (const [name, def] of Object.entries(THRESHOLDS)) {
    const metric = metrics[def.metric] || null;
    const value = def.extract(metric);
    const passed = def.pass(value);
    summary.thresholds[name] = {
      description: def.description,
      value,
      pass: passed,
    };
  }

  // Overall pass/fail
  summary.overall_pass = Object.values(summary.thresholds).every((t) => t.pass);

  fs.writeFileSync(output, JSON.stringify(summary, null, 2));
  console.log(`Results written to ${output}`);
  console.log(`Overall: ${summary.overall_pass ? "PASS" : "FAIL"}`);

  if (!summary.overall_pass) {
    process.exit(1);
  }
}

main();
