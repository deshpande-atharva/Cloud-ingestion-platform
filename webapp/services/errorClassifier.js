"use strict";

/**
 * Error Classifier — determines whether an error is retryable or permanent.
 *
 * classify(error) returns { type: 'RETRYABLE' | 'PERMANENT', category: string }
 */

const RETRYABLE_ERRNO = new Set([
  "ETIMEDOUT",
  "ESOCKETTIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

const PERMANENT_S3_CODES = new Set([
  "NoSuchKey",
  "NoSuchBucket",
  "AccessDenied",
  "InvalidAccessKeyId",
  "SignatureDoesNotMatch",
  "AccountProblem",
  "InvalidBucketName",
  "InvalidObjectState",
]);

/**
 * Classify an error into RETRYABLE or PERMANENT.
 *
 * @param {Error} error
 * @returns {{ type: 'RETRYABLE'|'PERMANENT', category: string }}
 */
function classify(error) {
  if (!error) {
    return { type: "PERMANENT", category: "unknown" };
  }

  const code = error.code || "";
  const statusCode = error.statusCode || error.status || 0;
  const message = (error.message || "").toLowerCase();
  const name = (error.name || "").toLowerCase();

  // ── Retryable: network / socket / timeout errors ──────────────────────
  if (RETRYABLE_ERRNO.has(code)) {
    return { type: "RETRYABLE", category: "network" };
  }

  // ── Retryable: lease lost ─────────────────────────────────────────────
  if (message.includes("lease") && (message.includes("lost") || message.includes("expired"))) {
    return { type: "RETRYABLE", category: "lease_lost" };
  }

  // ── Retryable: AWS SDK retryable flag ─────────────────────────────────
  if (error.retryable === true) {
    return { type: "RETRYABLE", category: "aws_retryable" };
  }

  // ── Retryable: 5xx server responses ───────────────────────────────────
  if (statusCode >= 500 && statusCode < 600) {
    return { type: "RETRYABLE", category: "server_error" };
  }

  // ── Retryable: 429 throttle ───────────────────────────────────────────
  if (statusCode === 429 || code === "Throttling" || code === "TooManyRequestsException") {
    return { type: "RETRYABLE", category: "throttle" };
  }

  // ── Retryable: timeout in name ────────────────────────────────────────
  if (code === "TimeoutError" || name.includes("timeout") || message.includes("timed out")) {
    return { type: "RETRYABLE", category: "timeout" };
  }

  // ── Permanent: S3 4xx / known permanent codes ─────────────────────────
  if (PERMANENT_S3_CODES.has(code)) {
    return { type: "PERMANENT", category: "s3_client_error" };
  }

  // ── Permanent: validation errors ──────────────────────────────────────
  if (
    name.includes("validation") ||
    message.includes("validation") ||
    code === "ERR_ASSERTION"
  ) {
    return { type: "PERMANENT", category: "validation" };
  }

  // ── Permanent: corrupt file ───────────────────────────────────────────
  if (message.includes("corrupt") || message.includes("malformed")) {
    return { type: "PERMANENT", category: "corrupt_file" };
  }

  // ── Permanent: file too large ─────────────────────────────────────────
  if (
    message.includes("too large") ||
    message.includes("exceeds maximum") ||
    code === "EntityTooLarge"
  ) {
    return { type: "PERMANENT", category: "file_too_large" };
  }

  // ── Permanent: unsupported format ─────────────────────────────────────
  if (
    message.includes("unsupported format") ||
    message.includes("unsupported type") ||
    message.includes("unsupported content")
  ) {
    return { type: "PERMANENT", category: "unsupported_format" };
  }

  // ── Permanent: JSON parse errors ──────────────────────────────────────
  if (name === "syntaxerror" || error instanceof SyntaxError) {
    return { type: "PERMANENT", category: "json_parse" };
  }

  // ── Permanent: generic 4xx (excluding 429 already handled) ────────────
  if (statusCode >= 400 && statusCode < 500) {
    return { type: "PERMANENT", category: "client_error" };
  }

  // ── Default: treat unknown errors as permanent to avoid infinite retry ─
  return { type: "PERMANENT", category: "unknown" };
}

module.exports = { classify };
