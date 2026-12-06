const express = require("express");
const multer = require("multer");
const { getModels } = require("../models");
const AWS = require("aws-sdk");
const { v4: uuidv4 } = require("uuid");
const path = require("path");
const logger = require("../logger/logger");
const statsdClient = require("../logger/statsD");

const router = express.Router();

// Configure AWS SDK
// new ami
const s3 = new AWS.S3({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION || "us-east-1",
});

// Multer: Store file in memory before uploading to S3
const upload = multer({ storage: multer.memoryStorage() });

// Function to extract bucket name from S3_BUCKET_URL
const getBucketName = () => {
  const s3Url = process.env.S3_BUCKET_URL;
  logger.info({ s3Url }, "Extracting bucket name");

  if (!s3Url) {
    logger.error("S3 bucket URL is not configured");
    throw new Error("S3 bucket URL is not configured");
  }

  const parts = s3Url.split("/");
  return parts[parts.length - 1];
};

const bucket = getBucketName();
logger.info({ bucket }, "S3 bucket name extracted");

// **POST: Upload file to S3 and store metadata in DB**
router.post("/file", upload.single("profilePic"), async (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.uploadFile.requests"); // Increment request counter
  logger.info("Received a file upload request");
  try {
    if (!req.file) {
      statsdClient.increment("api.uploadFile.errors"); // Track error occurrences
      logger.warn("No file uploaded");
      return res.status(400);
    }

    const fileExt = path.extname(req.file.originalname).toLowerCase();
    if (fileExt !== ".jpg") {
      statsdClient.increment("api.uploadFile.errors");
      logger.warn({ fileExt }, "Invalid file format");
      return res.status(400);
    }

    const { FileStorage } = getModels();
    const file = req.file;
    const fileId = uuidv4();
    const fileName = `${fileId}-${file.originalname}`;
    const bucketName = getBucketName();
    // **Track S3 Upload Time**
    const s3StartTime = Date.now();

    // Upload file to S3
    logger.info({ fileName, bucketName }, "Uploading file to S3");
    const uploadResult = await s3
      .upload({
        Bucket: bucketName,
        Key: fileName,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
      .promise();
    statsdClient.timing(
      "api.uploadFile.s3_upload_time",
      Date.now() - s3StartTime
    );
    logger.info({ fileName }, "File uploaded to S3 successfully");

    // Construct file URL
    const fileUrl = `${process.env.S3_BUCKET_URL}/${fileName}`;

    // Save metadata to DB
    const dbStartTime = Date.now();
    const newFile = await FileStorage.create({
      id: fileId,
      file_name: file.originalname,
      url: fileUrl,
    });
    statsdClient.timing(
      "api.uploadFile.db_insert_time",
      Date.now() - dbStartTime
    );
    logger.info({ fileId, fileName, fileUrl }, "File metadata saved to DB");
    statsdClient.timing("api.uploadFile.response_time", Date.now() - startTime); //timing check after success
    logger.info({ fileId, fileName, fileUrl }, "File successfully uploaded");

    res.status(201).json({
      id: newFile.id,
      file_name: newFile.file_name,
      url: newFile.url,
      upload_date: newFile.upload_date,
    });
  } catch (error) {
    statsdClient.increment("api.uploadFile.errors");
    logger.error({ error }, "Error uploading file");
    res.status(500);
  }
});

// **GET: Fetch file metadata from DB**
router.get("/file/:id", async (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.getFile.requests");
  try {
    const { FileStorage } = getModels();
    const { id } = req.params;
    logger.info({ id }, "Fetching file metadata");

    const queryStartTime = Date.now();
    const file = await FileStorage.findByPk(id);
    statsdClient.timing(
      "api.getFile.db_query_time",
      Date.now() - queryStartTime
    );
    if (!file) {
      statsdClient.increment("api.getFile.errors");
      logger.warn({ id }, "File not found");
      return res.status(404).json({ error: "File not found" });
    }

    statsdClient.timing("api.getFile.response_time", Date.now() - startTime);
    logger.info({ id, fileName: file.file_name }, "File metadata retrieved");
    res.status(200).json({
      id: file.id,
      file_name: file.file_name,
      url: file.url,
      upload_date: file.upload_date,
    });
  } catch (error) {
    statsdClient.increment("api.getFile.errors");
    logger.error({ error }, "Error fetching file");
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// **DELETE: Remove file from S3 and database**
router.delete("/file/:id", async (req, res) => {
  const startTime = Date.now();
  statsdClient.increment("api.deleteFile.requests");
  try {
    const { FileStorage } = getModels();
    const { id } = req.params;
    logger.info({ id }, "Received delete request");

    // Find file in DB
    const queryStartTime = Date.now();
    const file = await FileStorage.findByPk(id);
    statsdClient.timing(
      "api.getFile.db_query_time",
      Date.now() - queryStartTime
    );
    if (!file) {
      statsdClient.increment("api.deleteFile.errors");
      logger.warn({ id }, "File not found");
      return res.status(404);
    }

    // Extract bucket name
    const bucketName = getBucketName();

    // Extract object key from stored URL
    const objectKey = file.url.replace(`${process.env.S3_BUCKET_URL}/`, "");

    // Delete file from S3
    const deleteParams = {
      Bucket: bucketName,
      Key: objectKey,
    };
    const s3DeleteTime = Date.now();
    await s3.deleteObject(deleteParams).promise();
    statsdClient.timing(
      "api.deleteFile.s3_delete_time",
      Date.now() - s3DeleteTime
    );
    logger.info({ objectKey }, "File deleted from S3");

    // Delete record from database
    await file.destroy();
    logger.info({ id }, "File record deleted from database");
    statsdClient.timing("api.deleteFile.response_time", Date.now() - startTime);

    return res.status(204).send();
  } catch (error) {
    statsdClient.increment("api.deleteFile.errors");
    logger.error({ error }, "Error deleting file");
    return res.status(500);
  }
});

// Handle unsupported HTTP methods
router.all("/file", (req, res) => {
  statsdClient.increment("api.unsupportedMethod.requests");
  logger.warn({ method: req.method }, "Unsupported HTTP method");
  res.status(405).send();
});

router.all("/file/:id", (req, res) => {
  statsdClient.increment("api.unsupportedMethod.requests");
  logger.warn({ method: req.method }, "Unsupported HTTP method");
  res.status(405).send();
});

module.exports = router;
