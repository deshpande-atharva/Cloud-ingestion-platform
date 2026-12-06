#!/usr/bin/env node
"use strict";

const AWS = require("aws-sdk");
const BaseStageWorker = require("./base");
const logger = require("../../logger/logger");

const MAX_MEGAPIXELS = 100;
const THUMBNAIL_WIDTH = 256;

class ThumbnailWorker extends BaseStageWorker {
  constructor() {
    const queueUrl = process.env.SQS_THUMBNAIL_QUEUE_URL;
    super("thumbnail", queueUrl);
    this.s3 = new AWS.S3({ region: this.region, signatureVersion: "v4" });
    this.rawBucket = process.env.S3_RAW_BUCKET;
    this.processedBucket = process.env.S3_PROCESSED_BUCKET || this.rawBucket;
  }

  async process(message) {
    const { job_id, tenant_id, s3_key, content_type } = message;

    logger.info({ jobId: job_id, contentType: content_type }, "Generating thumbnail");

    // Only process image types and PDFs (first page)
    const imageTypes = [
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
      "image/tiff",
      "image/bmp",
    ];

    if (!imageTypes.includes(content_type) && content_type !== "application/pdf") {
      // For non-image types, try to generate from the file anyway; skip if not possible
      logger.info({ jobId: job_id, contentType: content_type }, "Non-image content type, skipping thumbnail");
      const { JobStage } = require("../../models").getModels();
      await JobStage.update(
        {
          status: "SKIPPED",
          lease_owner: null,
          lease_until: null,
          finished_at: new Date(),
          version: require("../../models").getSequelize().literal("version + 1"),
        },
        { where: { job_id, stage: this.stageName } }
      );
      this._skipped = true;
      return;
    }

    // Download file from S3
    const obj = await this.s3
      .getObject({ Bucket: this.rawBucket, Key: s3_key })
      .promise();

    const inputBuffer = obj.Body;

    // Lazy-load sharp to avoid issues in environments where it is not installed
    const sharp = require("sharp");

    // Decompression bomb guard: check metadata before full decode
    const metadata = await sharp(inputBuffer).metadata();

    if (metadata.width && metadata.height) {
      const megapixels = (metadata.width * metadata.height) / 1_000_000;
      if (megapixels > MAX_MEGAPIXELS) {
        const err = new Error(
          `Image is ${megapixels.toFixed(1)} megapixels, exceeding limit of ${MAX_MEGAPIXELS} MP`
        );
        err.permanent = true;
        throw err;
      }
    }

    // Generate 256px wide WebP thumbnail
    const thumbnailBuffer = await sharp(inputBuffer, {
      limitInputPixels: MAX_MEGAPIXELS * 1_000_000,
      sequentialRead: true,
    })
      .resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();

    const outputKey = `tenants/${tenant_id}/jobs/${job_id}/thumbnail.webp`;

    await this.s3
      .putObject({
        Bucket: this.processedBucket,
        Key: outputKey,
        Body: thumbnailBuffer,
        ContentType: "image/webp",
      })
      .promise();

    logger.info(
      { jobId: job_id, outputKey, bytes: thumbnailBuffer.length },
      "Thumbnail generated"
    );
  }
}

module.exports = ThumbnailWorker;
