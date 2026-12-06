#!/usr/bin/env node
/**
 * Lease Sweeper — CronJob worker
 *
 * Finds job_stages with status = RUNNING and lease_until < NOW().
 * Transitions them to FAILED_RETRYABLE (up to a max attempt limit of 5).
 * Beyond max attempts, transitions the stage to FAILED_PERMANENT and the
 * job to DEAD_LETTERED. Inserts outbox events for re-queue or failure.
 */

"use strict";

require("dotenv").config();

const { initializeModels, getModels, getSequelize } = require("../models");
const outboxService = require("../services/outboxService");
const jobStateMachine = require("../services/jobStateMachine");
const logger = require("../logger/logger");

const MAX_ATTEMPTS = 5;
const SWEEP_BATCH_SIZE = 100;

async function sweep() {
  const sequelize = getSequelize();
  const { JobStage, Job } = getModels();

  // Find expired leases
  const expiredStages = await sequelize.query(
    `SELECT js.job_id, js.stage, js.attempt, js.version, js.lease_owner,
            j.tenant_id, j.upload_id, j.status AS job_status, j.version AS job_version
     FROM job_stages js
     JOIN jobs j ON j.id = js.job_id
     WHERE js.status = 'RUNNING'
       AND js.lease_until < NOW()
     LIMIT :limit
     FOR UPDATE OF js SKIP LOCKED`,
    {
      replacements: { limit: SWEEP_BATCH_SIZE },
      type: sequelize.QueryTypes.SELECT,
    }
  );

  if (!expiredStages || expiredStages.length === 0) {
    logger.info("Lease sweeper: no expired leases found");
    return 0;
  }

  let sweptCount = 0;

  for (const stage of expiredStages) {
    const transaction = await sequelize.transaction();
    try {
      const newAttempt = stage.attempt + 1;
      const now = new Date();

      if (newAttempt >= MAX_ATTEMPTS) {
        // Max retries exceeded — mark stage as FAILED_PERMANENT
        const [stageUpdated] = await JobStage.update(
          {
            status: "FAILED_PERMANENT",
            version: stage.version + 1,
            finished_at: now,
            lease_owner: null,
            lease_until: null,
          },
          {
            where: {
              job_id: stage.job_id,
              stage: stage.stage,
              version: stage.version,
            },
            transaction,
          }
        );

        if (stageUpdated === 0) {
          await transaction.rollback();
          continue;
        }

        // Transition the job to DEAD_LETTERED if still PROCESSING
        if (stage.job_status === "PROCESSING") {
          const job = await Job.findByPk(stage.job_id, { transaction });
          if (job && job.status === "PROCESSING") {
            await jobStateMachine.transition(
              job,
              "DEAD_LETTERED",
              `sweeper:${stage.stage}`,
              `stage ${stage.stage} exceeded max attempts (${MAX_ATTEMPTS})`,
              transaction
            );

            await outboxService.createEvent(
              "job",
              stage.job_id,
              "job.dead_lettered",
              {
                job_id: stage.job_id,
                tenant_id: stage.tenant_id,
                upload_id: stage.upload_id,
                stage: stage.stage,
                reason: `max_attempts_exceeded (${MAX_ATTEMPTS})`,
                dead_lettered_at: now.toISOString(),
              },
              transaction
            );
          }
        }

        logger.warn(
          { jobId: stage.job_id, stage: stage.stage, attempt: newAttempt },
          "Lease sweeper: stage exceeded max attempts, marked FAILED_PERMANENT"
        );
      } else {
        // Reset to FAILED_RETRYABLE for re-queue
        const [stageUpdated] = await JobStage.update(
          {
            status: "FAILED_RETRYABLE",
            attempt: newAttempt,
            version: stage.version + 1,
            finished_at: now,
            lease_owner: null,
            lease_until: null,
          },
          {
            where: {
              job_id: stage.job_id,
              stage: stage.stage,
              version: stage.version,
            },
            transaction,
          }
        );

        if (stageUpdated === 0) {
          await transaction.rollback();
          continue;
        }

        // Insert outbox event to trigger re-queue via SNS → SQS
        await outboxService.createEvent(
          "job",
          stage.job_id,
          "stage.retry",
          {
            job_id: stage.job_id,
            tenant_id: stage.tenant_id,
            upload_id: stage.upload_id,
            stage: stage.stage,
            attempt: newAttempt,
            retried_at: now.toISOString(),
          },
          transaction
        );

        logger.info(
          { jobId: stage.job_id, stage: stage.stage, attempt: newAttempt },
          "Lease sweeper: stage lease expired, set to FAILED_RETRYABLE"
        );
      }

      await transaction.commit();
      sweptCount++;
    } catch (err) {
      await transaction.rollback();
      logger.error(
        {
          jobId: stage.job_id,
          stage: stage.stage,
          error: err.message,
          stack: err.stack,
        },
        "Lease sweeper: error processing expired stage"
      );
    }
  }

  logger.info({ sweptCount }, "Lease sweeper: completed sweep");
  return sweptCount;
}

// Main entry point — runs once and exits (designed for cron)
(async () => {
  try {
    await initializeModels();
    const count = await sweep();
    logger.info({ count }, "Lease sweeper: finished");
    process.exit(0);
  } catch (err) {
    logger.error({ error: err.message, stack: err.stack }, "Lease sweeper: fatal error");
    process.exit(1);
  }
})();
