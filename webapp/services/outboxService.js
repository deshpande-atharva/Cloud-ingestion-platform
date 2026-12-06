const crypto = require("crypto");
const { getModels } = require("../models");
const logger = require("../logger/logger");

/**
 * Convert a UUID string (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx) to a 16-byte Buffer.
 */
function uuidToBuffer(uuid) {
  const hex = uuid.replace(/-/g, "");
  return Buffer.from(hex, "hex");
}

/**
 * Convert a 16-byte Buffer back to a UUID string.
 */
function bufferToUuid(buf) {
  const hex = Buffer.isBuffer(buf) ? buf.toString("hex") : Buffer.from(buf).toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Convert a 16-byte Buffer to hex string (for processed_events event_id).
 */
function bufferToHex(buf) {
  return Buffer.isBuffer(buf) ? buf.toString("hex") : Buffer.from(buf).toString("hex");
}

/**
 * Insert an outbox event within a transaction.
 *
 * @param {string}   aggregateType  e.g. "job"
 * @param {string}   aggregateId    e.g. the job id
 * @param {string}   eventType      e.g. "job.created", "stage.completed"
 * @param {object}   payload        JSON-serialisable event body
 * @param {object}   transaction    Sequelize transaction
 * @param {string}   [traceparent]  W3C traceparent header value
 * @returns {object} the created outbox record
 */
async function createEvent(aggregateType, aggregateId, eventType, payload, transaction, traceparent) {
  const { Outbox } = getModels();

  const eventId = crypto.randomUUID();
  const idBuf = uuidToBuffer(eventId);

  const record = await Outbox.create(
    {
      id: idBuf,
      aggregate_type: aggregateType,
      aggregate_id: aggregateId,
      event_type: eventType,
      payload,
      traceparent: traceparent || null,
    },
    { transaction }
  );

  logger.info(
    { eventId, aggregateType, aggregateId, eventType },
    "Outbox event created"
  );

  return { ...record.toJSON(), uuid: eventId };
}

module.exports = {
  createEvent,
  uuidToBuffer,
  bufferToUuid,
  bufferToHex,
};
