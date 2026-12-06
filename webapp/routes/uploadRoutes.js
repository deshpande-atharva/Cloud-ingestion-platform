const express = require("express");
const router = express.Router();
const { getModels, getSequelize } = require("../models");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");
const auth = require("../middleware/auth");
const idempotency = require("../middleware/idempotency");
const blobStore = require("../services/blobStore");
const jobStateMachine = require("../services/jobStateMachine");
const outboxService = require("../services/outboxService");
const { ulid } = require("../utils/ulid");
const { Op } = require("sequelize");

// All upload routes require authentication
router.use(auth());

// ─────────────────────────────────────────────────────────────
// POST /v2/uploads — Create a new multipart upload
// ─────────────────────────────────────────────────────────────
router.post(
  "/uploads",
  idempotency({ required: true }),
  async (req, res, next) => {
    const startTime = Date.now();
    statsdClient.increment("api.uploads.create.requests");

    try {
      const { filename, content_type, size_bytes, sha256 } = req.body;

      // Validate required fields
      if (!filename || !content_type || size_bytes == null) {
        statsdClient.increment("api.uploads.create.validation_errors");
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail:
              "Missing required fields: filename, content_type, and size_bytes are required.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const sizeBytes = parseInt(size_bytes, 10);
      if (isNaN(sizeBytes) || sizeBytes <= 0) {
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "size_bytes must be a positive integer.",
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const tenant = req.tenant;

      // Check tenant upload size limit
      if (sizeBytes > parseInt(tenant.max_upload_bytes, 10)) {
        statsdClient.increment("api.uploads.create.size_limit_exceeded");
        return res
          .status(400)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: `File size ${sizeBytes} bytes exceeds tenant maximum of ${tenant.max_upload_bytes} bytes.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check concurrent upload limit
      const { Upload } = getModels();
      const activeUploads = await Upload.count({
        where: {
          tenant_id: tenant.id,
          status: {
            [Op.in]: ["INITIATING", "INITIATED", "UPLOADING", "COMPLETING"],
          },
        },
      });

      if (activeUploads >= tenant.max_concurrent_uploads) {
        statsdClient.increment("api.uploads.create.concurrent_limit_exceeded");
        return res
          .status(429)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Too Many Requests",
            status: 429,
            detail: `Concurrent upload limit of ${tenant.max_concurrent_uploads} reached. Complete or abort existing uploads first.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Generate ULID
      const uploadId = ulid();
      const s3Key = `tenants/${tenant.id}/uploads/${uploadId}/original`;
      const partSizeBytes = 5242880; // 5 MB
      const totalParts = Math.ceil(sizeBytes / partSizeBytes);

      // Create S3 multipart upload
      const { uploadId: s3UploadId } = await blobStore.createMultipartUpload(
        s3Key,
        content_type
      );

      // Calculate expiry (24 hours from now)
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      // Create upload record
      const upload = await Upload.create({
        id: uploadId,
        tenant_id: tenant.id,
        filename,
        content_type,
        size_bytes: sizeBytes,
        sha256: sha256 || null,
        part_size_bytes: partSizeBytes,
        s3_upload_id: s3UploadId,
        status: "INITIATED",
        version: 1,
        created_at: new Date(),
        expires_at: expiresAt,
      });

      // Generate presigned URLs for the first batch of parts (up to 10)
      const firstBatchLimit = Math.min(totalParts, 10);
      const parts = [];
      for (let i = 1; i <= firstBatchLimit; i++) {
        const url = blobStore.getPresignedUrl(s3Key, s3UploadId, i, 3600);
        parts.push({
          partNumber: i,
          url,
          expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
        });
      }

      logger.info(
        {
          requestId: req.requestId,
          uploadId,
          tenantId: tenant.id,
          filename,
          sizeBytes,
          totalParts,
        },
        "Multipart upload created"
      );

      statsdClient.increment("api.uploads.create.success");
      statsdClient.timing(
        "api.uploads.create.response_time",
        Date.now() - startTime
      );

      return res
        .status(201)
        .set("Location", `/v2/uploads/${uploadId}`)
        .json({
          id: upload.id,
          tenant_id: upload.tenant_id,
          filename: upload.filename,
          content_type: upload.content_type,
          size_bytes: upload.size_bytes,
          sha256: upload.sha256,
          part_size_bytes: upload.part_size_bytes,
          status: upload.status,
          total_parts: totalParts,
          created_at: upload.created_at,
          expires_at: upload.expires_at,
          parts,
        });
    } catch (err) {
      statsdClient.increment("api.uploads.create.errors");
      logger.error(
        { requestId: req.requestId, error: err.message, stack: err.stack },
        "Failed to create upload"
      );
      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────
// GET /v2/uploads/:id — Get upload status
// ─────────────────────────────────────────────────────────────
router.get("/uploads/:id", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.uploads.get.requests");

  try {
    const { Upload } = getModels();
    const upload = await Upload.findByPk(req.params.id);

    if (!upload) {
      statsdClient.increment("api.uploads.get.not_found");
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Tenant isolation
    if (upload.tenant_id !== req.tenant.id) {
      statsdClient.increment("api.uploads.get.forbidden");
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Get parts received count from S3 if upload is in progress
    let partsReceived = 0;
    if (
      upload.s3_upload_id &&
      ["INITIATED", "UPLOADING"].includes(upload.status)
    ) {
      try {
        const s3Key = `tenants/${upload.tenant_id}/uploads/${upload.id}/original`;
        const uploadedParts = await blobStore.listParts(
          s3Key,
          upload.s3_upload_id
        );
        partsReceived = uploadedParts.length;
      } catch (err) {
        logger.warn(
          { requestId: req.requestId, error: err.message },
          "Failed to list S3 parts"
        );
      }
    } else if (upload.status === "COMPLETED") {
      partsReceived = Math.ceil(
        parseInt(upload.size_bytes, 10) / upload.part_size_bytes
      );
    }

    statsdClient.increment("api.uploads.get.success");
    statsdClient.timing(
      "api.uploads.get.response_time",
      Date.now() - startTime
    );

    return res.status(200).json({
      id: upload.id,
      tenant_id: upload.tenant_id,
      filename: upload.filename,
      content_type: upload.content_type,
      size_bytes: upload.size_bytes,
      sha256: upload.sha256,
      part_size_bytes: upload.part_size_bytes,
      status: upload.status,
      total_parts: Math.ceil(
        parseInt(upload.size_bytes, 10) / upload.part_size_bytes
      ),
      parts_received: partsReceived,
      created_at: upload.created_at,
      expires_at: upload.expires_at,
      completed_at: upload.completed_at,
    });
  } catch (err) {
    statsdClient.increment("api.uploads.get.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to get upload"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// GET /v2/uploads/:id/parts — Get presigned URLs for parts
// ─────────────────────────────────────────────────────────────
router.get("/uploads/:id/parts", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.uploads.parts.requests");

  try {
    const { Upload } = getModels();
    const upload = await Upload.findByPk(req.params.id);

    if (!upload) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Tenant isolation
    if (upload.tenant_id !== req.tenant.id) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    if (!["INITIATED", "UPLOADING"].includes(upload.status)) {
      return res
        .status(409)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Conflict",
          status: 409,
          detail: `Upload is in status ${upload.status} and cannot generate part URLs.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const offset = parseInt(req.query.offset, 10) || 0;
    const limit = parseInt(req.query.limit, 10) || 10;
    const totalParts = Math.ceil(
      parseInt(upload.size_bytes, 10) / upload.part_size_bytes
    );
    const s3Key = `tenants/${upload.tenant_id}/uploads/${upload.id}/original`;
    const expiresInSec = 3600;

    const parts = [];
    for (
      let i = offset + 1;
      i <= Math.min(offset + limit, totalParts);
      i++
    ) {
      const url = blobStore.getPresignedUrl(
        s3Key,
        upload.s3_upload_id,
        i,
        expiresInSec
      );
      parts.push({
        partNumber: i,
        url,
        expires_at: new Date(Date.now() + expiresInSec * 1000).toISOString(),
      });
    }

    // Update status to UPLOADING if still INITIATED
    if (upload.status === "INITIATED") {
      await upload.update({ status: "UPLOADING", version: upload.version + 1 });
    }

    statsdClient.increment("api.uploads.parts.success");
    statsdClient.timing(
      "api.uploads.parts.response_time",
      Date.now() - startTime
    );

    return res.status(200).json({
      upload_id: upload.id,
      total_parts: totalParts,
      offset,
      limit,
      parts,
    });
  } catch (err) {
    statsdClient.increment("api.uploads.parts.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to get upload parts"
    );
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// POST /v2/uploads/:id/complete — Complete a multipart upload
// ─────────────────────────────────────────────────────────────
router.post(
  "/uploads/:id/complete",
  idempotency({ required: true }),
  async (req, res, next) => {
    const startTime = Date.now();
    statsdClient.increment("api.uploads.complete.requests");

    try {
      const { Upload } = getModels();
      const upload = await Upload.findByPk(req.params.id);

      if (!upload) {
        return res
          .status(404)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Not Found",
            status: 404,
            detail: `Upload ${req.params.id} not found.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Tenant isolation
      if (upload.tenant_id !== req.tenant.id) {
        return res
          .status(404)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Not Found",
            status: 404,
            detail: `Upload ${req.params.id} not found.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Check if already completed
      if (upload.status === "COMPLETED") {
        return res.status(200).json({
          id: upload.id,
          status: upload.status,
          completed_at: upload.completed_at,
        });
      }

      if (!["INITIATED", "UPLOADING"].includes(upload.status)) {
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: `Upload is in status ${upload.status} and cannot be completed.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      const s3Key = `tenants/${upload.tenant_id}/uploads/${upload.id}/original`;
      const totalParts = Math.ceil(
        parseInt(upload.size_bytes, 10) / upload.part_size_bytes
      );

      // List parts from S3 to verify all are uploaded
      const uploadedParts = await blobStore.listParts(
        s3Key,
        upload.s3_upload_id
      );

      if (uploadedParts.length < totalParts) {
        statsdClient.increment("api.uploads.complete.incomplete");
        return res
          .status(409)
          .set("Content-Type", "application/problem+json")
          .json({
            type: "about:blank",
            title: "Conflict",
            status: 409,
            detail: `Upload has ${uploadedParts.length} of ${totalParts} parts. All parts must be uploaded before completing.`,
            instance: req.originalUrl,
            request_id: req.requestId,
          });
      }

      // Set status to COMPLETING
      await upload.update({
        status: "COMPLETING",
        version: upload.version + 1,
      });

      // Build parts list for S3 complete call
      const s3Parts = uploadedParts.map((p) => ({
        ETag: p.etag,
        PartNumber: p.partNumber,
      }));

      // Complete the multipart upload in S3
      const result = await blobStore.completeMultipartUpload(
        s3Key,
        upload.s3_upload_id,
        s3Parts
      );

      // Within a single DB transaction: mark upload COMPLETED + create job
      const sequelize = getSequelize();
      const now = new Date();

      const job = await sequelize.transaction(async (t) => {
        // Update upload record
        await Upload.update(
          {
            status: "COMPLETED",
            completed_at: now,
            version: upload.version + 1,
          },
          {
            where: { id: upload.id },
            transaction: t,
          }
        );

        // Create job with all pipeline stages + outbox event
        const newJob = await jobStateMachine.createJobWithStages(
          upload.tenant_id,
          upload.id,
          t
        );

        // Insert upload.completed outbox event
        await outboxService.createEvent(
          "upload",
          upload.id,
          "upload.completed",
          {
            upload_id: upload.id,
            tenant_id: upload.tenant_id,
            completed_at: now.toISOString(),
          },
          t
        );

        return newJob;
      });

      logger.info(
        {
          requestId: req.requestId,
          uploadId: upload.id,
          tenantId: upload.tenant_id,
          jobId: job.id,
          etag: result.etag,
        },
        "Multipart upload completed, job created"
      );

      statsdClient.increment("api.uploads.complete.success");
      statsdClient.timing(
        "api.uploads.complete.response_time",
        Date.now() - startTime
      );

      return res
        .status(202)
        .set("Location", `/v2/jobs/${job.id}`)
        .json({
          id: upload.id,
          status: "COMPLETED",
          completed_at: now.toISOString(),
          location: result.location,
          etag: result.etag,
          job_id: job.id,
        });
    } catch (err) {
      statsdClient.increment("api.uploads.complete.errors");
      logger.error(
        { requestId: req.requestId, error: err.message, stack: err.stack },
        "Failed to complete upload"
      );

      // Try to set status to FAILED
      try {
        const { Upload } = getModels();
        const upload = await Upload.findByPk(req.params.id);
        if (upload && upload.status === "COMPLETING") {
          await upload.update({
            status: "FAILED",
            version: upload.version + 1,
          });
        }
      } catch (updateErr) {
        logger.error(
          { error: updateErr.message },
          "Failed to update upload status to FAILED"
        );
      }

      next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────
// DELETE /v2/uploads/:id — Abort/delete an upload
// ─────────────────────────────────────────────────────────────
router.delete("/uploads/:id", async (req, res, next) => {
  const startTime = Date.now();
  statsdClient.increment("api.uploads.delete.requests");

  try {
    const { Upload } = getModels();
    const upload = await Upload.findByPk(req.params.id);

    if (!upload) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    // Tenant isolation
    if (upload.tenant_id !== req.tenant.id) {
      return res
        .status(404)
        .set("Content-Type", "application/problem+json")
        .json({
          type: "about:blank",
          title: "Not Found",
          status: 404,
          detail: `Upload ${req.params.id} not found.`,
          instance: req.originalUrl,
          request_id: req.requestId,
        });
    }

    const terminalStatuses = ["COMPLETED", "ABORTED", "FAILED"];

    if (!terminalStatuses.includes(upload.status)) {
      // Abort the S3 multipart upload
      const s3Key = `tenants/${upload.tenant_id}/uploads/${upload.id}/original`;

      await upload.update({
        status: "ABORTING",
        version: upload.version + 1,
      });

      try {
        await blobStore.abortMultipartUpload(s3Key, upload.s3_upload_id);
      } catch (abortErr) {
        logger.warn(
          {
            requestId: req.requestId,
            uploadId: upload.id,
            error: abortErr.message,
          },
          "S3 abort failed (upload may have already been aborted or completed)"
        );
      }

      await upload.update({
        status: "ABORTED",
        version: upload.version + 1,
      });
    }

    logger.info(
      { requestId: req.requestId, uploadId: upload.id },
      "Upload aborted/deleted"
    );

    statsdClient.increment("api.uploads.delete.success");
    statsdClient.timing(
      "api.uploads.delete.response_time",
      Date.now() - startTime
    );

    return res.status(204).end();
  } catch (err) {
    statsdClient.increment("api.uploads.delete.errors");
    logger.error(
      { requestId: req.requestId, error: err.message },
      "Failed to delete upload"
    );
    next(err);
  }
});

module.exports = router;
