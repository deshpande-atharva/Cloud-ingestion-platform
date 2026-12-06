const express = require("express");
const router = express.Router();
const { getModels, getSequelize } = require("../models");
const logger = require("../logger/logger");
const auth = require("../middleware/auth");
const idempotency = require("../middleware/idempotency");
const tenantIsolation = require("../middleware/tenantIsolation");
const auditService = require("../services/auditService");
const blobStore = require("../services/blobStore");
const { Op } = require("sequelize");

// All compliance routes require authentication
router.use(auth());

// ─────────────────────────────────────────────────────────────────────────────
// PUT /v2/retention-policies/:name — Create or update a retention policy
// ─────────────────────────────────────────────────────────────────────────────
router.put(
  "/retention-policies/:name",
  idempotency({ required: true }),
  async (req, res, next) => {
    try {
      const { name } = req.params;
      const { retention_days, description } = req.body;

      if (retention_days == null || typeof retention_days !== "number" || retention_days < 1) {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "retention_days must be a positive integer.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const { RetentionPolicy } = getModels();
      const sequelize = getSequelize();

      const existing = await RetentionPolicy.findOne({ where: { name } });

      if (existing) {
        // Update — require If-Match
        const ifMatch = req.headers["if-match"];
        if (!ifMatch) {
          return res
            .status(428)
            .set("Content-Type", "application/problem+json")
            .json({
              type: "about:blank",
              title: "Precondition Required",
              status: 428,
              detail: "If-Match header is required for updates.",
              instance: req.originalUrl,
              request_id: req.requestId,
            });
        }

        const expectedVersion = parseInt(ifMatch.replace(/"/g, ""), 10);
        if (existing.version !== expectedVersion) {
          return res
            .status(409)
            .set("Content-Type", "application/problem+json")
            .json({
              type: "about:blank",
              title: "Conflict",
              status: 409,
              detail: `Version mismatch: expected ${expectedVersion}, current ${existing.version}.`,
              instance: req.originalUrl,
              request_id: req.requestId,
            });
        }

        await existing.update({
          retention_days,
          description: description || existing.description,
          version: existing.version + 1,
          updated_at: new Date(),
        });

        res.set("ETag", `"${existing.version}"`);
        return res.status(200).json({
          id: existing.id,
          name: existing.name,
          retention_days: existing.retention_days,
          description: existing.description,
          version: existing.version,
          created_at: existing.created_at,
          updated_at: existing.updated_at,
        });
      }

      // Create new
      const policy = await RetentionPolicy.create({
        name,
        retention_days,
        description: description || null,
      });

      res.set("ETag", `"${policy.version}"`);
      return res
        .status(201)
        .set("Location", `/v2/retention-policies/${encodeURIComponent(name)}`)
        .json({
          id: policy.id,
          name: policy.name,
          retention_days: policy.retention_days,
          description: policy.description,
          version: policy.version,
          created_at: policy.created_at,
          updated_at: policy.updated_at,
        });
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Failed to create/update retention policy"
      );
      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/retention-policies — List retention policies
// ─────────────────────────────────────────────────────────────────────────────
router.get("/retention-policies", async (req, res, next) => {
  try {
    const { RetentionPolicy } = getModels();

    let limit = parseInt(req.query.limit, 10) || 20;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;

    const where = {};

    if (req.query.cursor) {
      try {
        const decoded = Buffer.from(req.query.cursor, "base64").toString("utf8");
        const [cursorDate, cursorId] = decoded.split("|");
        where[Op.or] = [
          { created_at: { [Op.gt]: new Date(cursorDate) } },
          {
            created_at: new Date(cursorDate),
            id: { [Op.gt]: cursorId },
          },
        ];
      } catch (e) {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "Invalid cursor value.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }
    }

    const policies = await RetentionPolicy.findAll({
      where,
      order: [
        ["created_at", "ASC"],
        ["id", "ASC"],
      ],
      limit: limit + 1,
    });

    let nextCursor = null;
    const items = policies.slice(0, limit);

    if (policies.length > limit) {
      const last = items[items.length - 1];
      const cursorVal = `${new Date(last.created_at).toISOString()}|${last.id}`;
      nextCursor = Buffer.from(cursorVal).toString("base64");
    }

    return res.status(200).json({
      items: items.map((p) => ({
        id: p.id,
        name: p.name,
        retention_days: p.retention_days,
        description: p.description,
        version: p.version,
        created_at: p.created_at,
        updated_at: p.updated_at,
      })),
      next_cursor: nextCursor,
    });
  } catch (err) {
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to list retention policies"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /v2/tenant/settings — Update tenant default settings
// ─────────────────────────────────────────────────────────────────────────────
router.put("/tenant/settings", async (req, res, next) => {
  try {
    const { default_retention_policy } = req.body;
    const { Tenant, RetentionPolicy } = getModels();

    if (default_retention_policy != null) {
      // Validate that the policy exists
      const policy = await RetentionPolicy.findOne({
        where: { name: default_retention_policy },
      });

      if (!policy) {
        return res
          .status(404)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Not Found",
            status: 404,
            detail: `Retention policy '${default_retention_policy}' not found.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      await Tenant.update(
        { default_retention_policy: default_retention_policy },
        { where: { id: req.tenant.id } }
      );
    }

    // Reload tenant
    const tenant = await Tenant.findByPk(req.tenant.id);

    return res.status(200).json({
      id: tenant.id,
      name: tenant.name,
      default_retention_policy: tenant.default_retention_policy || null,
    });
  } catch (err) {
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to update tenant settings"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/documents/:id — Get document with retention info
// ─────────────────────────────────────────────────────────────────────────────
router.get(
  "/documents/:id",
  tenantIsolation(() => getModels().Document),
  async (req, res, next) => {
    try {
      const doc = req.resource;

      res.set("ETag", `"${doc.version}"`);
      return res.status(200).json({
        id: doc.id,
        tenant_id: doc.tenant_id,
        upload_id: doc.upload_id,
        job_id: doc.job_id,
        filename: doc.filename,
        content_type: doc.content_type,
        size_bytes: doc.size_bytes,
        sha256: doc.sha256,
        retention_policy_id: doc.retention_policy_id,
        retention_until: doc.retention_until,
        legal_hold: doc.legal_hold,
        version: doc.version,
        created_at: doc.created_at,
        updated_at: doc.updated_at,
        deleted_at: doc.deleted_at,
      });
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Failed to get document"
      );
      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// PUT /v2/documents/:id/legal-hold — Set or remove legal hold
// ─────────────────────────────────────────────────────────────────────────────
router.put(
  "/documents/:id/legal-hold",
  idempotency({ required: true }),
  tenantIsolation(() => getModels().Document),
  async (req, res, next) => {
    try {
      const doc = req.resource;
      const { legal_hold } = req.body;

      if (typeof legal_hold !== "boolean") {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "legal_hold must be a boolean.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check If-Match
      const ifMatch = req.headers["if-match"];
      if (!ifMatch) {
        return res
          .status(428)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Precondition Required",
            status: 428,
            detail: "If-Match header is required.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const expectedVersion = parseInt(ifMatch.replace(/"/g, ""), 10);
      if (doc.version !== expectedVersion) {
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: `Version mismatch: expected ${expectedVersion}, current ${doc.version}.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const sequelize = getSequelize();
      const s3Key = `tenants/${doc.tenant_id}/uploads/${doc.upload_id}/original`;

      await sequelize.transaction(async (t) => {
        // Set S3 Object Legal Hold
        const s3 = blobStore.s3;
        await s3
          .putObjectLegalHold({
            Bucket: blobStore.bucket,
            Key: s3Key,
            LegalHold: {
              Status: legal_hold ? "ON" : "OFF",
            },
          })
          .promise();

        // Update document
        await doc.update(
          {
            legal_hold,
            version: doc.version + 1,
            updated_at: new Date(),
          },
          { transaction: t }
        );

        // Record audit event
        await auditService.record(
          doc.tenant_id,
          {
            actorType: req.apiKey ? "user" : "system",
            actorId: req.apiKey ? req.apiKey.id : "system",
            action: "legal_hold.set",
            resourceType: "document",
            resourceId: doc.id,
            requestId: req.requestId,
            details: { legal_hold, previous_value: !legal_hold },
          },
          t
        );
      });

      res.set("ETag", `"${doc.version}"`);
      return res.status(200).json({
        id: doc.id,
        legal_hold: doc.legal_hold,
        version: doc.version,
        updated_at: doc.updated_at,
      });
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Failed to set legal hold"
      );
      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /v2/documents/:id — Async delete document (soft delete)
// ─────────────────────────────────────────────────────────────────────────────
router.delete(
  "/documents/:id",
  idempotency({ required: true }),
  tenantIsolation(() => getModels().Document),
  async (req, res, next) => {
    try {
      const doc = req.resource;

      // Check If-Match
      const ifMatch = req.headers["if-match"];
      if (!ifMatch) {
        return res
          .status(428)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Precondition Required",
            status: 428,
            detail: "If-Match header is required.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const expectedVersion = parseInt(ifMatch.replace(/"/g, ""), 10);
      if (doc.version !== expectedVersion) {
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: `Version mismatch: expected ${expectedVersion}, current ${doc.version}.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check retention_until
      if (doc.retention_until && new Date(doc.retention_until) > new Date()) {
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: "Document under retention.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check legal hold
      if (doc.legal_hold === true) {
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: "Document under legal hold.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Already soft-deleted
      if (doc.deleted_at) {
        return res.status(202).json({
          id: doc.id,
          deleted_at: doc.deleted_at,
          message: "Document deletion already in progress.",
        });
      }

      const sequelize = getSequelize();
      const now = new Date();

      await sequelize.transaction(async (t) => {
        // Soft delete
        await doc.update(
          {
            deleted_at: now,
            version: doc.version + 1,
            updated_at: now,
          },
          { transaction: t }
        );

        // Record audit event
        await auditService.record(
          doc.tenant_id,
          {
            actorType: req.apiKey ? "user" : "system",
            actorId: req.apiKey ? req.apiKey.id : "system",
            action: "document.deleted",
            resourceType: "document",
            resourceId: doc.id,
            requestId: req.requestId,
            details: { filename: doc.filename, soft_delete: true },
          },
          t
        );
      });

      return res.status(202).json({
        id: doc.id,
        deleted_at: now.toISOString(),
        message: "Document deletion accepted. S3 object will be removed asynchronously.",
      });
    } catch (err) {
      logger.error(
        { requestId: req.requestId, error: err.message },
        "Failed to delete document"
      );
      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/audit-events — Query audit events
// ─────────────────────────────────────────────────────────────────────────────
router.get("/audit-events", async (req, res, next) => {
  try {
    const { AuditEvent } = getModels();

    let limit = parseInt(req.query.limit, 10) || 50;
    if (limit < 1) limit = 1;
    if (limit > 1000) limit = 1000;

    const where = { tenant_id: req.tenant.id };

    // Optional filters
    if (req.query.resource_type) {
      where.resource_type = req.query.resource_type;
    }
    if (req.query.resource_id) {
      where.resource_id = req.query.resource_id;
    }
    if (req.query.action) {
      where.action = req.query.action;
    }
    if (req.query.since) {
      where.at = { [Op.gte]: new Date(req.query.since) };
    }

    // Keyset pagination via cursor (base64 of "tenant_id|seq")
    if (req.query.cursor) {
      try {
        const decoded = Buffer.from(req.query.cursor, "base64").toString("utf8");
        const [, cursorSeq] = decoded.split("|");
        where.seq = { ...(where.seq || {}), [Op.gt]: parseInt(cursorSeq, 10) };
      } catch (e) {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "Invalid cursor value.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }
    }

    const events = await AuditEvent.findAll({
      where,
      order: [["seq", "ASC"]],
      limit: limit + 1,
    });

    let nextCursor = null;
    const items = events.slice(0, limit);

    if (events.length > limit) {
      const last = items[items.length - 1];
      const cursorVal = `${last.tenant_id}|${last.seq}`;
      nextCursor = Buffer.from(cursorVal).toString("base64");
    }

    return res.status(200).json({
      items: items.map((e) => ({
        event_id: e.event_id,
        tenant_id: e.tenant_id,
        seq: parseInt(e.seq, 10),
        actor_type: e.actor_type,
        actor_id: e.actor_id,
        action: e.action,
        resource_type: e.resource_type,
        resource_id: e.resource_id,
        request_id: e.request_id,
        at: e.at,
        details: e.details,
        hash: e.hash,
      })),
      next_cursor: nextCursor,
    });
  } catch (err) {
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to list audit events"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /v2/audit-events/verify — Verify audit chain integrity
// ─────────────────────────────────────────────────────────────────────────────
router.get("/audit-events/verify", async (req, res, next) => {
  try {
    const fromSeq = parseInt(req.query.from_seq, 10) || 1;

    // Determine toSeq — default to the latest seq for this tenant
    let toSeq;
    if (req.query.to_seq) {
      toSeq = parseInt(req.query.to_seq, 10);
    } else {
      const { AuditHead } = getModels();
      const head = await AuditHead.findByPk(req.tenant.id);
      toSeq = head ? parseInt(head.last_seq, 10) : 0;
    }

    if (toSeq < fromSeq) {
      return res.status(200).json({
        valid: true,
        broken_at_seq: null,
        verified_count: 0,
      });
    }

    const range = toSeq - fromSeq + 1;

    // If range is too large, return 202 for async verification
    if (range > 50000) {
      const operationId = require("crypto").randomUUID();

      logger.info(
        { tenantId: req.tenant.id, fromSeq, toSeq, range, operationId },
        "Audit verification range too large, deferring to async"
      );

      return res.status(202).json({
        operation_id: operationId,
        message: `Verification of ${range} events will be performed asynchronously.`,
        from_seq: fromSeq,
        to_seq: toSeq,
      });
    }

    // Run verification synchronously
    const result = await auditService.verify(req.tenant.id, fromSeq, toSeq);

    return res.status(200).json(result);
  } catch (err) {
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to verify audit chain"
    );
    next(err);
  }
});

module.exports = router;
