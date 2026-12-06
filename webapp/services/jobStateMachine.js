const crypto = require("crypto");
const { getModels, getSequelize } = require("../models");
const outboxService = require("./outboxService");
const logger = require("../logger/logger");

// ---------------------------------------------------------------------------
// Valid job-level state transitions
// ---------------------------------------------------------------------------
const VALID_TRANSITIONS = {
  PENDING: ["QUEUED", "CANCELLED"],
  QUEUED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["COMPLETED", "QUARANTINED", "DEAD_LETTERED", "CANCELLED"],
};

const TERMINAL_STATES = ["COMPLETED", "QUARANTINED", "DEAD_LETTERED", "CANCELLED"];

// ---------------------------------------------------------------------------
// Stage DAG — defines the processing pipeline
// ---------------------------------------------------------------------------
const STAGE_DAG = {
  validate: ["scan"],
  scan: ["extract"],
  extract: ["thumbnail", "redact"],
  thumbnail: ["finalize"],
  redact: ["finalize"],
  finalize: [],
};

const ALL_STAGES = Object.keys(STAGE_DAG);

// ---------------------------------------------------------------------------
// Generate a prefixed ULID-style ID
// ---------------------------------------------------------------------------
function generateJobId() {
  // Simple ULID-like: timestamp (10 chars, base32-ish hex) + random (16 chars)
  const ts = Date.now().toString(36).padStart(10, "0");
  const rand = crypto.randomBytes(8).toString("hex");
  return `job_${ts}${rand}`;
}

// ---------------------------------------------------------------------------
// transition() — move a job to a new status with optimistic concurrency
// ---------------------------------------------------------------------------
async function transition(job, toStatus, actor, reason, transaction) {
  const fromStatus = job.status;

  // Validate that this transition is allowed
  const allowed = VALID_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.includes(toStatus)) {
    const err = new Error(
      `Illegal transition: ${fromStatus} -> ${toStatus}`
    );
    err.status = 409;
    err.title = "Conflict";
    throw err;
  }

  const { Job, JobTransition } = getModels();

  const now = new Date();
  const isTerminal = TERMINAL_STATES.includes(toStatus);

  // Optimistic concurrency: WHERE version = currentVersion
  const [affectedRows] = await Job.update(
    {
      status: toStatus,
      version: job.version + 1,
      updated_at: now,
      ...(isTerminal ? { terminal_at: now } : {}),
    },
    {
      where: {
        id: job.id,
        version: job.version,
      },
      transaction,
    }
  );

  if (affectedRows === 0) {
    const err = new Error(
      "Optimistic concurrency conflict: job was modified by another process"
    );
    err.status = 409;
    err.title = "Conflict";
    throw err;
  }

  // Insert audit trail record
  await JobTransition.create(
    {
      job_id: job.id,
      from_status: fromStatus,
      to_status: toStatus,
      actor,
      reason: reason || null,
      at: now,
    },
    { transaction }
  );

  logger.info(
    { jobId: job.id, fromStatus, toStatus, actor, reason },
    "Job transitioned"
  );

  // Return updated job snapshot
  return {
    ...job.toJSON ? job.toJSON() : { ...job },
    status: toStatus,
    version: job.version + 1,
    updated_at: now,
    ...(isTerminal ? { terminal_at: now } : {}),
  };
}

// ---------------------------------------------------------------------------
// createJobWithStages() — create a job + all pipeline stages atomically
// ---------------------------------------------------------------------------
async function createJobWithStages(tenantId, uploadId, transaction) {
  const { Job, JobStage, JobTransition } = getModels();

  const jobId = generateJobId();
  const now = new Date();

  // 1. Create the job
  const job = await Job.create(
    {
      id: jobId,
      tenant_id: tenantId,
      upload_id: uploadId,
      status: "PENDING",
      version: 1,
      cancel_requested: false,
      created_at: now,
      updated_at: now,
    },
    { transaction }
  );

  // 2. Create all stage records
  const stageRecords = ALL_STAGES.map((stage) => ({
    job_id: jobId,
    stage,
    status: "PENDING",
    attempt: 0,
    version: 1,
  }));
  await JobStage.bulkCreate(stageRecords, { transaction });

  // 3. Record the initial transition
  await JobTransition.create(
    {
      job_id: jobId,
      from_status: "NONE",
      to_status: "PENDING",
      actor: "api",
      reason: "job_created",
      at: now,
    },
    { transaction }
  );

  // 4. Insert outbox event for job.created
  await outboxService.createEvent(
    "job",
    jobId,
    "job.created",
    {
      job_id: jobId,
      tenant_id: tenantId,
      upload_id: uploadId,
      status: "PENDING",
      created_at: now.toISOString(),
    },
    transaction
  );

  logger.info({ jobId, tenantId, uploadId }, "Job created with stages");

  return job;
}

module.exports = {
  VALID_TRANSITIONS,
  TERMINAL_STATES,
  STAGE_DAG,
  ALL_STAGES,
  transition,
  createJobWithStages,
  generateJobId,
};
