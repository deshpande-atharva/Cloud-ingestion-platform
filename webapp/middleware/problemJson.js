const logger = require("../logger/logger");

const STATUS_TITLES = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
};

/**
 * RFC 9457 problem+json error handler.
 * Must be registered as the last middleware (after routes).
 */
const problemJson = (err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  const title = err.title || STATUS_TITLES[status] || "Error";
  const detail = err.message || "An unexpected error occurred";
  const type = err.type || "about:blank";

  logger.error(
    {
      requestId: req.requestId,
      status,
      detail,
      stack: err.stack,
    },
    "Unhandled error"
  );

  res.status(status).set("Content-Type", "application/problem+json").json({
    type,
    title,
    status,
    detail,
    instance: req.originalUrl,
    request_id: req.requestId,
  });
};

module.exports = problemJson;
