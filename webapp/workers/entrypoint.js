#!/usr/bin/env node
"use strict";

require("dotenv").config();

const logger = require("../logger/logger");

const STAGE_WORKERS = {
  validate: () => new (require("./stages/validate"))(),
  scan: () => new (require("./stages/scan"))(),
  extract: () => new (require("./stages/extract"))(),
  thumbnail: () => new (require("./stages/thumbnail"))(),
  redact: () => new (require("./stages/redact"))(),
  finalize: () => new (require("./stages/finalize"))(),
};

const stage = process.env.STAGE;

if (!stage) {
  logger.error("STAGE environment variable is required");
  process.exit(1);
}

if (!STAGE_WORKERS[stage]) {
  logger.error({ stage }, `Unknown stage: ${stage}. Valid stages: ${Object.keys(STAGE_WORKERS).join(", ")}`);
  process.exit(1);
}

logger.info({ stage, pid: process.pid }, "Starting stage worker");

const worker = STAGE_WORKERS[stage]();

worker.start().catch((err) => {
  logger.error({ stage, error: err.message, stack: err.stack }, "Stage worker fatal error");
  process.exit(1);
});
