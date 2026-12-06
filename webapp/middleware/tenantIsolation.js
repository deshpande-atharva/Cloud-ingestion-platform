const logger = require("../logger/logger");

/**
 * Tenant isolation middleware factory.
 *
 * Returns middleware that loads a resource by :id from the given model,
 * verifies it belongs to req.tenant, and attaches it to req.resource.
 * Returns 404 (not 403) if the resource does not exist or belongs to
 * another tenant, to avoid leaking existence information.
 *
 * @param {Function} modelGetter - A function that returns the Sequelize model,
 *   e.g. () => getModels().Document
 * @param {Object} [options]
 * @param {string} [options.paramName='id'] - The route param holding the resource ID
 * @param {string} [options.tenantField='tenant_id'] - The column storing the tenant ID
 * @returns {Function} Express middleware
 */
function tenantIsolation(modelGetter, options = {}) {
  const { paramName = "id", tenantField = "tenant_id" } = options;

  return async (req, res, next) => {
    try {
      const resourceId = req.params[paramName];
      if (!resourceId) {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: `Missing required parameter: ${paramName}`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const Model = modelGetter();
      const resource = await Model.findByPk(resourceId);

      if (!resource || resource[tenantField] !== req.tenant.id) {
        return res
          .status(404)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Not Found",
            status: 404,
            detail: `Resource ${resourceId} not found.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Attach the loaded resource so downstream handlers can use it
      req.resource = resource;
      next();
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Tenant isolation middleware error"
      );
      return res
        .status(500)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Internal Server Error",
          status: 500,
          detail: "An error occurred while verifying resource access.",
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }
  };
}

module.exports = tenantIsolation;
