"use strict";

/**
 * Retry Strategy — exponential backoff with jitter.
 *
 * Used by the base worker to set SQS ChangeMessageVisibility timeout.
 */

const DEFAULT_OPTIONS = {
  base: 1,       // base delay in seconds
  cap: 900,      // max delay in seconds (15 minutes)
  jitterMax: 1,  // max random jitter in seconds
};

/**
 * Calculate the delay (in seconds) for a given retry attempt.
 *
 * Formula: min(cap, base * 2^attempt) + random_jitter
 *
 * @param {number} attempt  - Zero-based attempt counter (0 = first retry)
 * @param {object} [options]
 * @param {number} [options.base=1]       - Base delay in seconds
 * @param {number} [options.cap=900]      - Maximum delay in seconds
 * @param {number} [options.jitterMax=1]  - Maximum random jitter in seconds
 * @returns {number} delay in seconds (integer, suitable for SQS visibility)
 */
function calculateDelay(attempt, options = {}) {
  const { base, cap, jitterMax } = { ...DEFAULT_OPTIONS, ...options };

  const exponential = Math.min(cap, base * Math.pow(2, attempt));
  const jitter = Math.random() * jitterMax;

  return Math.floor(exponential + jitter);
}

module.exports = { calculateDelay };
