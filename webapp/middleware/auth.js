const crypto = require("crypto");
const { getModels } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const { Op } = require("sequelize");

/**
 * Returns an auth middleware that checks for the given required scope.
 * If no scope is passed, any valid (non-revoked) API key is accepted.
 *
 * Usage:
 *   router.use(auth());                // any scope
 *   router.post("/uploads", auth("upload"), handler);  // requires "upload" scope
 */
function auth(requiredScope) {
  return async (req, res, next) => {
    const startTime = Date.now();
    statsdClient.increment("api.auth.attempts");

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      statsdClient.increment("api.auth.failures.missing_token");
      logger.warn({ requestId: req.requestId }, "Missing or malformed Authorization header");
      return res
        .status(401)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Unauthorized",
          status: 401,
          detail: "Missing or invalid Bearer token in Authorization header.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const token = authHeader.slice(7); // strip "Bearer "
    const keyHash = crypto.createHash("sha256").update(token).digest("hex");

    try {
      const { ApiKey, Tenant } = getModels();

      const apiKey = await ApiKey.findOne({
        where: {
          key_hash: keyHash,
          revoked_at: { [Op.is]: null },
        },
        include: [{ model: Tenant, as: "tenant" }],
      });

      if (!apiKey || !apiKey.tenant) {
        statsdClient.increment("api.auth.failures.invalid_token");
        logger.warn({ requestId: req.requestId }, "API key not found or revoked");
        return res
          .status(401)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Unauthorized",
            status: 401,
            detail: "API key is invalid or has been revoked.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check scope if required
      if (requiredScope) {
        const scopes = apiKey.scopes || [];
        if (!scopes.includes(requiredScope)) {
          statsdClient.increment("api.auth.failures.insufficient_scope");
          logger.warn(
            { requestId: req.requestId, requiredScope, scopes },
            "Insufficient scope"
          );
          return res
            .status(403)
            .set("Content-Type", "application/problem+json")
            .json({
              type: "about:blank",
              title: "Forbidden",
              status: 403,
              detail: `API key does not have the required scope: ${requiredScope}.`,
              instance: req.originalUrl,
              request_id: req.requestId,
            });
        }
      }

      req.tenant = apiKey.tenant;
      req.apiKey = apiKey;

      statsdClient.increment("api.auth.success");
      statsdClient.timing("api.auth.response_time", Date.now() - startTime);

      next();
    } catch (err) {
      statsdClient.increment("api.auth.errors");
      logger.error({ requestId: req.requestId, error: err.message }, "Auth middleware error");
      return res
        .status(500)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Internal Server Error",
          status: 500,
          detail: "An error occurred while authenticating the request.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }
  };
}

module.exports = auth;
