#!/usr/bin/env node
/**
 * Database Backup CronJob Script
 *
 * Runs mysqldump against RDS, encrypts with KMS, and uploads to S3 backup bucket.
 * Intended to be run as a Kubernetes CronJob.
 */

"use strict";

require("dotenv").config();

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const AWS = require("aws-sdk");
const logger = require("../logger/logger");

const DB_HOST = process.env.DB_HOST;
const DB_PORT = process.env.DB_PORT || "3306";
const DB_USER = process.env.DB_USER;
const DB_PASSWORD = process.env.DB_PASSWORD;
const DB_NAME = process.env.DB_NAME || "csye6225";
const S3_BACKUP_BUCKET = process.env.S3_BACKUP_BUCKET || process.env.S3_RAW_BUCKET;
const KMS_KEY_ID = process.env.KMS_BACKUP_KEY_ID || process.env.KMS_KEY_ID;
const AWS_REGION = process.env.AWS_REGION || "us-east-1";

const s3 = new AWS.S3({ region: AWS_REGION });
const kms = new AWS.KMS({ region: AWS_REGION });

const DUMP_DIR = "/tmp/db-backups";

async function run() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dumpFile = path.join(DUMP_DIR, `${DB_NAME}-${timestamp}.sql`);
  const encryptedFile = `${dumpFile}.enc`;
  const s3Key = `db-backups/${DB_NAME}/${DB_NAME}-${timestamp}.sql.enc`;

  logger.info({ timestamp, database: DB_NAME }, "Starting database backup");

  try {
    // Ensure dump directory exists
    fs.mkdirSync(DUMP_DIR, { recursive: true });

    // ── Step 1: mysqldump ──────────────────────────────────────────────
    logger.info("Running mysqldump with --single-transaction...");

    const dumpCommand = [
      "mysqldump",
      "--single-transaction",
      "--routines",
      "--triggers",
      "--set-gtid-purged=OFF",
      `--host=${DB_HOST}`,
      `--port=${DB_PORT}`,
      `--user=${DB_USER}`,
      `--result-file=${dumpFile}`,
      DB_NAME,
    ].join(" ");

    execSync(dumpCommand, {
      env: { ...process.env, MYSQL_PWD: DB_PASSWORD },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 300000, // 5 minute timeout
    });

    const dumpStats = fs.statSync(dumpFile);
    logger.info(
      { sizeBytes: dumpStats.size, file: dumpFile },
      "mysqldump completed"
    );

    // ── Step 2: Encrypt with KMS ───────────────────────────────────────
    logger.info("Encrypting backup with KMS...");

    // Generate a data encryption key
    const dataKey = await kms
      .generateDataKey({
        KeyId: KMS_KEY_ID,
        KeySpec: "AES_256",
      })
      .promise();

    // Encrypt the dump file using the plaintext key
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv("aes-256-cbc", dataKey.Plaintext, iv);

    const input = fs.createReadStream(dumpFile);
    const output = fs.createWriteStream(encryptedFile);

    // Write envelope: encrypted data key length (4 bytes) + encrypted key + IV + ciphertext
    const encKeyLen = Buffer.alloc(4);
    encKeyLen.writeUInt32BE(dataKey.CiphertextBlob.length);
    output.write(encKeyLen);
    output.write(dataKey.CiphertextBlob);
    output.write(iv);

    await new Promise((resolve, reject) => {
      input.pipe(cipher).pipe(output);
      output.on("finish", resolve);
      output.on("error", reject);
      input.on("error", reject);
    });

    const encStats = fs.statSync(encryptedFile);
    logger.info(
      { sizeBytes: encStats.size },
      "Encryption completed"
    );

    // ── Step 3: Upload to S3 ───────────────────────────────────────────
    logger.info({ bucket: S3_BACKUP_BUCKET, key: s3Key }, "Uploading to S3...");

    const encryptedData = fs.readFileSync(encryptedFile);

    await s3
      .putObject({
        Bucket: S3_BACKUP_BUCKET,
        Key: s3Key,
        Body: encryptedData,
        ServerSideEncryption: "aws:kms",
        SSEKMSKeyId: KMS_KEY_ID,
        Metadata: {
          "backup-timestamp": timestamp,
          "database-name": DB_NAME,
          "source-host": DB_HOST,
          "dump-size-bytes": String(dumpStats.size),
        },
      })
      .promise();

    logger.info(
      {
        bucket: S3_BACKUP_BUCKET,
        key: s3Key,
        timestamp,
        dumpSizeBytes: dumpStats.size,
        encryptedSizeBytes: encStats.size,
      },
      "Database backup completed successfully"
    );

    // ── Step 4: Cleanup local files ────────────────────────────────────
    fs.unlinkSync(dumpFile);
    fs.unlinkSync(encryptedFile);
    logger.info("Cleaned up temporary files");

    // Clear sensitive key material
    dataKey.Plaintext.fill(0);
  } catch (err) {
    logger.error(
      { error: err.message, stack: err.stack },
      "Database backup FAILED"
    );

    // Cleanup on failure
    try {
      if (fs.existsSync(dumpFile)) fs.unlinkSync(dumpFile);
      if (fs.existsSync(encryptedFile)) fs.unlinkSync(encryptedFile);
    } catch {
      // ignore cleanup errors
    }

    process.exit(1);
  }
}

run()
  .then(() => {
    logger.info("db-backup worker exiting successfully");
    process.exit(0);
  })
  .catch((err) => {
    logger.error({ error: err.message }, "db-backup worker fatal error");
    process.exit(1);
  });
