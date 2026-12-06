"use strict";

const { Storage } = require("@google-cloud/storage");
const logger = require("../logger/logger");

class BlobStoreGcs {
  constructor() {
    this.bucket = process.env.GCS_RAW_BUCKET;
    this.region = process.env.GCP_REGION || "us-east1";
    this.projectId = process.env.GCP_PROJECT_ID;
    this.storage = new Storage({
      projectId: this.projectId,
    });
  }

  /**
   * Initiate a resumable upload on GCS (analogous to S3 multipart upload).
   * @param {string} key - The GCS object key
   * @param {string} contentType - MIME type
   * @returns {Promise<{uploadId: string}>}
   */
  async createMultipartUpload(key, contentType) {
    logger.info({ bucket: this.bucket, key, contentType }, "Creating resumable upload on GCS");

    const file = this.storage.bucket(this.bucket).file(key);
    const [uri] = await file.createResumableUpload({
      metadata: {
        contentType,
      },
    });

    // Use the resumable URI as the uploadId equivalent
    // Base64 encode to make it safe for transport
    const uploadId = Buffer.from(uri).toString("base64");
    return { uploadId };
  }

  /**
   * Generate a signed URL for uploading a part (PUT).
   * GCS uses signed URLs for direct uploads; partNumber is encoded in metadata.
   * @param {string} key - GCS object key
   * @param {string} uploadId - Resumable upload URI (base64 encoded)
   * @param {number} partNumber - Part number (used for naming composite objects)
   * @param {number} [expiresIn=3600] - URL expiration in seconds
   * @returns {Promise<string>} Signed URL
   */
  async getPresignedUrl(key, uploadId, partNumber, expiresIn = 3600) {
    const partKey = `${key}.part${partNumber}`;
    const file = this.storage.bucket(this.bucket).file(partKey);

    const [url] = await file.getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + expiresIn * 1000,
      contentType: "application/octet-stream",
    });

    return url;
  }

  /**
   * Complete a multipart upload by composing parts into the final object.
   * @param {string} key - GCS object key
   * @param {string} uploadId - Resumable upload URI (base64 encoded)
   * @param {Array<{ETag: string, PartNumber: number}>} parts - Uploaded parts
   * @returns {Promise<{location: string, etag: string}>}
   */
  async completeMultipartUpload(key, uploadId, parts) {
    logger.info({ bucket: this.bucket, key, partsCount: parts.length }, "Completing multipart upload on GCS");

    const bucket = this.storage.bucket(this.bucket);
    const destination = bucket.file(key);

    // Sort parts by PartNumber
    const sortedParts = [...parts].sort((a, b) => a.PartNumber - b.PartNumber);

    // Compose source files (the individual parts)
    const sources = sortedParts.map((p) => bucket.file(`${key}.part${p.PartNumber}`));

    // GCS compose supports max 32 sources; handle larger by chaining
    if (sources.length <= 32) {
      await destination.compose(sources);
    } else {
      // Chain compose for > 32 parts
      let intermediates = [];
      for (let i = 0; i < sources.length; i += 32) {
        const chunk = sources.slice(i, i + 32);
        const intermediateName = `${key}._compose_${i}`;
        const intermediate = bucket.file(intermediateName);
        await intermediate.compose(chunk);
        intermediates.push(intermediate);
      }
      await destination.compose(intermediates);
      // Clean up intermediates
      await Promise.all(intermediates.map((f) => f.delete().catch(() => {})));
    }

    // Clean up part files
    await Promise.all(sources.map((f) => f.delete().catch(() => {})));

    const [metadata] = await destination.getMetadata();

    return {
      location: `gs://${this.bucket}/${key}`,
      etag: metadata.etag || metadata.md5Hash,
    };
  }

  /**
   * Abort a multipart upload — delete any uploaded parts.
   * @param {string} key - GCS object key
   * @param {string} uploadId - Resumable upload URI (base64 encoded)
   */
  async abortMultipartUpload(key, uploadId) {
    logger.info({ bucket: this.bucket, key }, "Aborting multipart upload on GCS");

    const bucket = this.storage.bucket(this.bucket);
    const [files] = await bucket.getFiles({ prefix: `${key}.part` });
    await Promise.all(files.map((f) => f.delete().catch(() => {})));
  }

  /**
   * Head an object to get metadata.
   * @param {string} key - GCS object key
   * @returns {Promise<{contentLength: number, contentType: string, etag: string}>}
   */
  async headObject(key) {
    const file = this.storage.bucket(this.bucket).file(key);
    const [metadata] = await file.getMetadata();

    return {
      contentLength: parseInt(metadata.size, 10),
      contentType: metadata.contentType,
      etag: metadata.etag || metadata.md5Hash,
    };
  }

  /**
   * Generate a signed GET URL.
   * @param {string} key - GCS object key
   * @param {number} [expiresIn=3600] - URL expiration in seconds
   * @returns {Promise<string>} Signed URL
   */
  async getPresignedGetUrl(key, expiresIn = 3600) {
    const file = this.storage.bucket(this.bucket).file(key);

    const [url] = await file.getSignedUrl({
      version: "v4",
      action: "read",
      expires: Date.now() + expiresIn * 1000,
    });

    return url;
  }

  /**
   * Delete an object from GCS.
   * @param {string} key - GCS object key
   */
  async deleteObject(key) {
    logger.info({ bucket: this.bucket, key }, "Deleting object from GCS");
    await this.storage.bucket(this.bucket).file(key).delete();
  }

  /**
   * List uploaded parts for a multipart upload.
   * @param {string} key - GCS object key
   * @param {string} uploadId - Resumable upload URI (base64 encoded)
   * @returns {Promise<Array<{partNumber: number, size: number, etag: string}>>}
   */
  async listParts(key, uploadId) {
    const bucket = this.storage.bucket(this.bucket);
    const [files] = await bucket.getFiles({ prefix: `${key}.part` });

    return files.map((file) => {
      const match = file.name.match(/\.part(\d+)$/);
      return {
        partNumber: match ? parseInt(match[1], 10) : 0,
        size: parseInt(file.metadata.size, 10),
        etag: file.metadata.etag || file.metadata.md5Hash,
      };
    }).sort((a, b) => a.partNumber - b.partNumber);
  }
}

module.exports = new BlobStoreGcs();
