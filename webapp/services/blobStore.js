const AWS = require("aws-sdk");
const logger = require("../logger/logger");

class BlobStore {
  constructor() {
    this.bucket = process.env.S3_RAW_BUCKET;
    this.region = process.env.AWS_REGION || "us-east-1";
    this.s3 = new AWS.S3({
      region: this.region,
      signatureVersion: "v4",
    });
  }

  /**
   * Initiate a multipart upload on S3.
   * @param {string} key - The S3 object key
   * @param {string} contentType - MIME type
   * @returns {Promise<{uploadId: string}>}
   */
  async createMultipartUpload(key, contentType) {
    logger.info({ bucket: this.bucket, key, contentType }, "Creating multipart upload");
    const result = await this.s3
      .createMultipartUpload({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      })
      .promise();
    return { uploadId: result.UploadId };
  }

  /**
   * Generate a presigned PUT URL for a specific part.
   * @param {string} key - S3 object key
   * @param {string} uploadId - Multipart upload ID
   * @param {number} partNumber - Part number (1-based)
   * @param {number} [expiresIn=3600] - URL expiration in seconds
   * @returns {string} Presigned URL
   */
  getPresignedUrl(key, uploadId, partNumber, expiresIn = 3600) {
    return this.s3.getSignedUrl("uploadPart", {
      Bucket: this.bucket,
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
      Expires: expiresIn,
    });
  }

  /**
   * Complete a multipart upload.
   * @param {string} key - S3 object key
   * @param {string} uploadId - Multipart upload ID
   * @param {Array<{ETag: string, PartNumber: number}>} parts - Uploaded parts
   * @returns {Promise<{location: string, etag: string}>}
   */
  async completeMultipartUpload(key, uploadId, parts) {
    logger.info({ bucket: this.bucket, key, uploadId, partsCount: parts.length }, "Completing multipart upload");
    const result = await this.s3
      .completeMultipartUpload({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts,
        },
      })
      .promise();
    return { location: result.Location, etag: result.ETag };
  }

  /**
   * Abort a multipart upload.
   * @param {string} key - S3 object key
   * @param {string} uploadId - Multipart upload ID
   */
  async abortMultipartUpload(key, uploadId) {
    logger.info({ bucket: this.bucket, key, uploadId }, "Aborting multipart upload");
    await this.s3
      .abortMultipartUpload({
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
      })
      .promise();
  }

  /**
   * Head an object to get metadata.
   * @param {string} key - S3 object key
   * @returns {Promise<{contentLength: number, contentType: string, etag: string}>}
   */
  async headObject(key) {
    const result = await this.s3
      .headObject({
        Bucket: this.bucket,
        Key: key,
      })
      .promise();
    return {
      contentLength: result.ContentLength,
      contentType: result.ContentType,
      etag: result.ETag,
    };
  }

  /**
   * Generate a presigned GET URL.
   * @param {string} key - S3 object key
   * @param {number} [expiresIn=3600] - URL expiration in seconds
   * @returns {string} Presigned URL
   */
  getPresignedGetUrl(key, expiresIn = 3600) {
    return this.s3.getSignedUrl("getObject", {
      Bucket: this.bucket,
      Key: key,
      Expires: expiresIn,
    });
  }

  /**
   * Delete an object from S3.
   * @param {string} key - S3 object key
   */
  async deleteObject(key) {
    logger.info({ bucket: this.bucket, key }, "Deleting object");
    await this.s3
      .deleteObject({
        Bucket: this.bucket,
        Key: key,
      })
      .promise();
  }

  /**
   * List uploaded parts for a multipart upload.
   * @param {string} key - S3 object key
   * @param {string} uploadId - Multipart upload ID
   * @returns {Promise<Array<{partNumber: number, size: number, etag: string}>>}
   */
  async listParts(key, uploadId) {
    const allParts = [];
    let partNumberMarker;

    // Paginate through all parts
    while (true) {
      const params = {
        Bucket: this.bucket,
        Key: key,
        UploadId: uploadId,
      };
      if (partNumberMarker) {
        params.PartNumberMarker = partNumberMarker;
      }

      const result = await this.s3.listParts(params).promise();

      for (const part of result.Parts || []) {
        allParts.push({
          partNumber: part.PartNumber,
          size: part.Size,
          etag: part.ETag,
        });
      }

      if (!result.IsTruncated) break;
      partNumberMarker = result.NextPartNumberMarker;
    }

    return allParts;
  }
}

// Export singleton instance
module.exports = new BlobStore();
