"use strict";

const { getModels } = require("../models");
const logger = require("../logger/logger");

// ── Mode Cache ─────────────────────────────────────────────────────────────
const CACHE_TTL_MS = 5000; // 5 seconds
let cachedMode = null;
let cacheTimestamp = 0;

// Paths that bypass the read-only guard
const BYPASS_PATHS = [
  "/regional-health",
  "/v2/regional-health",
  "/admin/platform-mode",
  "/v2/admin/platform-mode",
  "/healthz",
  "/v2/livez",
  "/v2/readyz",
];

// HTTP methods considered mutating
const MUTATING_METHODS = new Set(["POST", "PUT", "DELETE", "PATCH"]);

/**
 * Middleware that blocks mutating requests when the platform is in READ_ONLY mode.
 * Caches the mode for CACHE_TTL_MS to minimize DB queries.
 */
function readOnlyGuard() {
  return async (req, res, next) => {
    // Skip non-mutating methods
    if (!MUTATING_METHODS.has(req.method)) {
      return next();
    }

    // Skip bypass paths
    const path = req.path || req.originalUrl;
    for (const bypass of BYPASS_PATHS) {
      if (path === bypass || path.endsWith(bypass)) {
        return next();
      }
    }

    try {
      const mode = await getCurrentMode();

      if (mode === "READ_ONLY") {
        logger.warn(
          {
            requestId: req.requestId,
            method: req.method,
            path,
          },
          "Rejecting mutating request — platform is in READ_ONLY mode"
        );

        return res
          .status(503)
          .set("Content-Type", "application/problem+json")
          .set("Retry-After", "60")
          .json({
            type: "about:blank",
            title: "Service Unavailable",
            status: 503,
            detail:
              "The platform is currently in READ_ONLY mode. Mutating operations are temporarily unavailable.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      next();
    } catch (err) {
      // If we cannot determine the mode, fail open to avoid blocking everything
      logger.error(
        { error: err.message },
        "readOnlyGuard: failed to check mode — allowing request"
      );
      next();
    }
  };
}

/**
 * Get the current platform mode, using a 5-second cache.
 * @returns {Promise<string>} "READ_WRITE" or "READ_ONLY"
 */
async function getCurrentMode() {
  const now = Date.now();
  if (cachedMode !== null && now - cacheTimestamp < CACHE_TTL_MS) {
    return cachedMode;
  }

  const { PlatformConfig } = getModels();
  if (!PlatformConfig) {
    return "READ_WRITE";
  }

  const config = await PlatformConfig.findByPk(1);
  cachedMode = config ? config.mode : "READ_WRITE";
  cacheTimestamp = now;

  return cachedMode;
}

/**
 * Invalidate the cached mode (called after mode changes).
 */
readOnlyGuard.invalidateCache = function () {
  cachedMode = null;
  cacheTimestamp = 0;
};

module.exports = readOnlyGuard;
