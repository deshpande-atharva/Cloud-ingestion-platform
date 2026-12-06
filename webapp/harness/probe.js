/**
 * Probe — RTO Measurement Harness (k6 script)
 *
 * Hits /v2/regional-health every 1 second and also probes a known job.
 * Logs: timestamp, region (from X-Region header), status, latency.
 *
 * Usage:
 *   k6 run --env BASE_URL=https://demo.example.com --env KNOWN_JOB_ID=abc123 probe.js
 *
 * Environment variables:
 *   BASE_URL      — Target API (default: http://localhost:8081)
 *   KNOWN_JOB_ID  — A known job ID to probe (optional)
 *   DURATION      — Test duration (default: 5m)
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Counter, Rate } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://localhost:8081";
const KNOWN_JOB_ID = __ENV.KNOWN_JOB_ID || "";
const DURATION = __ENV.DURATION || "5m";

// Custom metrics
const healthLatency = new Trend("health_check_latency", true);
const jobLatency = new Trend("job_probe_latency", true);
const healthErrors = new Counter("health_check_errors");
const jobErrors = new Counter("job_probe_errors");
const failoverDetected = new Counter("failover_detected");
const regionSwitch = new Rate("region_switch_rate");

// Track the last seen region for failover detection
let lastRegion = "";

export const options = {
  scenarios: {
    probe: {
      executor: "constant-arrival-rate",
      rate: 1,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 2,
      maxVUs: 5,
    },
  },
  thresholds: {
    health_check_latency: ["p(95)<2000"],
    health_check_errors: ["count<100"],
  },
};

export default function () {
  const timestamp = new Date().toISOString();

  // ── Probe 1: /v2/regional-health ─────────────────────────────────────
  const healthRes = http.get(`${BASE_URL}/v2/regional-health`, {
    timeout: "10s",
    tags: { name: "regional-health" },
  });

  const region = healthRes.headers["X-Region"] || healthRes.headers["x-region"] || "unknown";
  const role = healthRes.headers["X-Role"] || healthRes.headers["x-role"] || "unknown";

  healthLatency.add(healthRes.timings.duration);

  const healthOk = check(healthRes, {
    "health status is 200 or 503": (r) => r.status === 200 || r.status === 503,
    "health has status field": (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.status !== undefined;
      } catch {
        return false;
      }
    },
  });

  if (!healthOk) {
    healthErrors.add(1);
  }

  // Detect region switch (failover indicator)
  if (lastRegion && region !== lastRegion) {
    failoverDetected.add(1);
    regionSwitch.add(1);
    console.log(
      `[FAILOVER] ${timestamp} region changed: ${lastRegion} -> ${region}`
    );
  } else {
    regionSwitch.add(0);
  }
  lastRegion = region;

  // Log every probe
  console.log(
    `[PROBE] ${timestamp} health=${healthRes.status} region=${region} role=${role} latency=${healthRes.timings.duration}ms`
  );

  // ── Probe 2: GET /v2/jobs/{known_id} ─────────────────────────────────
  if (KNOWN_JOB_ID) {
    const jobRes = http.get(`${BASE_URL}/v2/jobs/${KNOWN_JOB_ID}`, {
      timeout: "10s",
      tags: { name: "job-probe" },
      headers: {
        Authorization: `Bearer ${__ENV.API_KEY || ""}`,
      },
    });

    jobLatency.add(jobRes.timings.duration);

    const jobOk = check(jobRes, {
      "job probe responds": (r) => r.status === 200 || r.status === 404 || r.status === 401,
    });

    if (!jobOk) {
      jobErrors.add(1);
    }

    console.log(
      `[JOB]   ${timestamp} status=${jobRes.status} latency=${jobRes.timings.duration}ms`
    );
  }

  // 1-second probe interval is handled by constant-arrival-rate executor
}

export function handleSummary(data) {
  const summary = {
    timestamp: new Date().toISOString(),
    base_url: BASE_URL,
    duration: DURATION,
    total_probes: data.metrics.iterations ? data.metrics.iterations.values.count : 0,
    health_check: {
      p50_latency: data.metrics.health_check_latency
        ? data.metrics.health_check_latency.values["p(50)"]
        : null,
      p95_latency: data.metrics.health_check_latency
        ? data.metrics.health_check_latency.values["p(95)"]
        : null,
      p99_latency: data.metrics.health_check_latency
        ? data.metrics.health_check_latency.values["p(99)"]
        : null,
      errors: data.metrics.health_check_errors
        ? data.metrics.health_check_errors.values.count
        : 0,
    },
    failover: {
      detected: data.metrics.failover_detected
        ? data.metrics.failover_detected.values.count
        : 0,
    },
  };

  return {
    "probe-results.json": JSON.stringify(summary, null, 2),
    stdout: textSummary(data, { indent: " ", enableColors: true }),
  };
}

function textSummary(data, opts) {
  // k6 built-in textSummary is available globally
  if (typeof globalThis.textSummary === "function") {
    return globalThis.textSummary(data, opts);
  }
  return JSON.stringify(data, null, 2);
}
