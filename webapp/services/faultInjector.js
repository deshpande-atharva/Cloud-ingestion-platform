"use strict";

const logger = require("../logger/logger");

/**
 * Fault Injector — introduces artificial failures for chaos testing.
 *
 * Controlled by environment variables (typically mounted via ConfigMap):
 *   FAULT_INJECTION_ENABLED — master switch (must be "true")
 *   FAULT_S3_LATENCY_MS     — artificial delay for S3 calls
 *   FAULT_CLAMD_LATENCY_MS  — artificial delay for ClamAV calls
 *   FAULT_FORCE_EXCEPTION   — percentage (0-100) of requests that throw
 *   FAULT_OOM               — if "true", allocate memory to simulate OOM
 */

function isEnabled() {
  return process.env.FAULT_INJECTION_ENABLED === "true";
}

/**
 * Sleep helper.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wrap a function call with configured faults for a given dependency.
 *
 * @param {string}   dependency - "s3", "clamd", etc.
 * @param {Function} fn         - The original async function to call
 * @returns {Promise<*>} result of fn (after any injected delay/fault)
 */
async function inject(dependency, fn) {
  if (!isEnabled()) {
    return fn();
  }

  // ── Latency injection ──────────────────────────────────────────────────
  const latencyEnv = `FAULT_${dependency.toUpperCase()}_LATENCY_MS`;
  const latencyMs = parseInt(process.env[latencyEnv], 10);
  if (latencyMs > 0) {
    logger.warn(
      { dependency, latencyMs },
      "Fault injection: adding artificial latency"
    );
    await sleep(latencyMs);
  }

  // ── Random exception injection ─────────────────────────────────────────
  const exceptionRate = parseInt(process.env.FAULT_FORCE_EXCEPTION, 10);
  if (exceptionRate > 0 && Math.random() * 100 < exceptionRate) {
    const err = new Error(
      `Fault injection: forced exception for ${dependency}`
    );
    err.code = "FAULT_INJECTED";
    logger.warn({ dependency }, "Fault injection: throwing forced exception");
    throw err;
  }

  // ── OOM simulation ────────────────────────────────────────────────────
  if (process.env.FAULT_OOM === "true") {
    logger.warn({ dependency }, "Fault injection: simulating OOM");
    const arrays = [];
    // eslint-disable-next-line no-constant-condition
    while (true) {
      arrays.push(new Array(1e6).fill("x"));
    }
  }

  return fn();
}

module.exports = { inject, isEnabled };
