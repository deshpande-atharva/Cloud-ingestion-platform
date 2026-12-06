module.exports = (req, res, next) => {
  // Check for query parameters
  if (Object.keys(req.query).length > 0) {
    return res
      .status(400)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .end();
  }

  // Check for request body asd
  if (
    req.headers["content-length"] &&
    parseInt(req.headers["content-length"]) > 0
  ) {
    return res
      .status(400)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .end();
  }

  // Check for any headers (excluding default headers)
  const defaultHeaders = [
    "host",
    "connection",
    "user-agent",
    "accept",
    "accept-encoding",
    "accept-language",
    "content-length",
    "content-type",
    "cookie",
    "origin",
    "referer",
    "authorization",
    "cache-control",
    "postman-token",
    "x-forwarded-port",
    "x-forwarded-proto",
    "x-amzn-trace-id",
    "x-forwarded-for",
  ];
  const customHeaders = Object.keys(req.headers).filter(
    (header) => !defaultHeaders.includes(header.toLowerCase())
  );
  if (customHeaders.length > 0) {
    return res
      .status(400)
      .set("Cache-Control", "no-cache, no-store, must-revalidate")
      .set("Pragma", "no-cache")
      .set("Content-Length", "0")
      .end();
  }

  next();
};

// module.exports = errorHandler;
