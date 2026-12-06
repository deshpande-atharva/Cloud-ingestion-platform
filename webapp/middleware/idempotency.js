const crypto = require("crypto");
const { getModels } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const { Op } = require("sequelize");

const LOCK_TIMEOUT_MS = 60000; // 60 seconds
const KEY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Idempotency middleware factory.
 * @param {Object} options
 * @param {boolean} [options.required=true] - Whether the Idempotency-Key header is required
 * @returns Express middleware
 */
function idempotency(options = {}) {
  const { required = true } = options;

  return async (req, res, next) => {
    const idempotencyKey = req.headers["idempotency-key"];

    // If key not provided
    if (!idempotencyKey) {
      if (required) {
        statsdClient.increment("api.idempotency.missing_key");
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "Idempotency-Key header is required for this endpoint.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }
      // Not required and not provided — just proceed
      return next();
    }

    if (idempotencyKey.length > 255) {
      return res
        .status(400)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "Idempotency-Key must be at most 255 characters.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const tenantId = req.tenant.id;
    const endpoint = `${req.method} ${req.baseUrl}${req.route ? req.route.path : req.path}`;
    const requestHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(req.body || {}))
      .digest("hex");

    try {
      const { IdempotencyKey } = getModels();

      // Look up existing key
      const existing = await IdempotencyKey.findOne({
        where: {
          tenant_id: tenantId,
          key: idempotencyKey,
          endpoint,
        },
      });

      if (existing) {
        // Check request hash matches
        if (existing.request_hash !== requestHash) {
          statsdClient.increment("api.idempotency.hash_mismatch");
          return res
            .status(422)
            .set("Content-Type", "application/problem+json")
            .json({
              type: "about:blank",
              title: "Unprocessable Entity",
              status: 422,
              detail:
                "Idempotency-Key has been used with a different request body. Each unique request must use a unique key.",
              instance: req.originalUrl,
              request_id: req.requestId,
            });
        }

        if (existing.state === "COMPLETED") {
          // Return cached response
          statsdClient.increment("api.idempotency.cache_hit");
          logger.info(
            { requestId: req.requestId, idempotencyKey },
            "Returning cached idempotent response"
          );
          const cachedBody = existing.response_body
            ? JSON.parse(existing.response_body)
            : {};
          return res
            .status(existing.response_status)
            .set("Content-Type", "application/json")
            .json(cachedBody);
        }

        // State is IN_PROGRESS
        const ageMs = Date.now() - new Date(existing.created_at).getTime();
        if (ageMs < LOCK_TIMEOUT_MS) {
          // Another request is still processing
          statsdClient.increment("api.idempotency.conflict");
          return res
            .status(409)
            .set("Content-Type", "application/problem+json")
            .json({
              type: "about:blank",
              title: "Conflict",
              status: 409,
              detail:
                "A request with this Idempotency-Key is currently being processed. Please retry later.",
              instance: req.originalUrl,
              request_id: req.requestId,
            });
        }

        // Lock has expired — crash recovery, reclaim
        logger.warn(
          { requestId: req.requestId, idempotencyKey, ageMs },
          "Reclaiming stale idempotency lock"
        );
        statsdClient.increment("api.idempotency.reclaim");
        await existing.update({
          created_at: new Date(),
          state: "IN_PROGRESS",
          response_status: null,
          response_body: null,
        });
      } else {
        // Create new record
        await IdempotencyKey.create({
          tenant_id: tenantId,
          key: idempotencyKey,
          endpoint,
          request_hash: requestHash,
          state: "IN_PROGRESS",
          created_at: new Date(),
          expires_at: new Date(Date.now() + KEY_TTL_MS),
        });
      }

      statsdClient.increment("api.idempotency.new_request");

      // Wrap res.json to capture response
      const originalJson = res.json.bind(res);
      res.json = function (body) {
        // Save the response asynchronously — do not block
        IdempotencyKey.update(
          {
            state: "COMPLETED",
            response_status: res.statusCode,
            response_body: JSON.stringify(body),
          },
          {
            where: {
              tenant_id: tenantId,
              key: idempotencyKey,
              endpoint,
            },
          }
        ).catch((err) => {
          logger.error(
            { requestId: req.requestId, error: err.message },
            "Failed to save idempotency response"
          );
        });

        return originalJson(body);
      };

      next();
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Idempotency middleware error"
      );
      return res
        .status(500)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Internal Server Error",
          status: 500,
          detail: "An error occurred while processing the idempotency key.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }
  };
}

module.exports = idempotency;
