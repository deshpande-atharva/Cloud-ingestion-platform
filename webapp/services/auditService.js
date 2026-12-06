const crypto = require("crypto");
const { getModels, getSequelize } = require("../models");
const logger = require("../logger/logger");

const ZERO_HASH = "0".repeat(64);

/**
 * Produce a canonical JSON string (sorted keys, no whitespace) for hashing.
 */
function canonicalJson(obj) {
  return JSON.stringify(obj, Object.keys(obj).sort());
}

/**
 * Compute SHA-256 hash of prev_hash concatenated with canonical JSON of the event data.
 */
function computeHash(prevHash, eventData) {
  const payload = prevHash + canonicalJson(eventData);
  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Record an audit event in the tamper-evident audit log.
 *
 * @param {string} tenantId - UUID of the tenant
 * @param {Object} params
 * @param {string} params.actorType - 'user' | 'system' | 'worker' | 'admin'
 * @param {string} params.actorId   - Identifier of the actor
 * @param {string} params.action    - Dot-delimited action (e.g. 'upload.created')
 * @param {string} params.resourceType - Resource type (e.g. 'upload', 'document')
 * @param {string} params.resourceId   - Resource identifier
 * @param {string} [params.requestId]  - HTTP request ID for correlation
 * @param {Object} [params.details]    - Arbitrary JSON details
 * @param {import("sequelize").Transaction} transaction - Sequelize transaction
 * @returns {Promise<Object>} The created audit event
 */
async function record(tenantId, params, transaction) {
  const { AuditEvent, AuditHead } = getModels();

  const {
    actorType,
    actorId,
    action,
    resourceType,
    resourceId,
    requestId = null,
    details = null,
  } = params;

  // Get or create the audit head for this tenant
  let head = await AuditHead.findByPk(tenantId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  let prevHash;
  let nextSeq;

  if (!head) {
    prevHash = ZERO_HASH;
    nextSeq = 1;
  } else {
    prevHash = head.last_hash;
    nextSeq = parseInt(head.last_seq, 10) + 1;
  }

  const eventId = crypto.randomUUID();
  const now = new Date();

  // Build the event data object (without hash) for hashing
  const eventData = {
    tenant_id: tenantId,
    seq: nextSeq,
    event_id: eventId,
    actor_type: actorType,
    actor_id: actorId,
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    request_id: requestId,
    at: now.toISOString(),
    details,
    prev_hash: prevHash,
  };

  const hash = computeHash(prevHash, eventData);

  // Insert the audit event
  const auditEvent = await AuditEvent.create(
    {
      tenant_id: tenantId,
      seq: nextSeq,
      event_id: eventId,
      actor_type: actorType,
      actor_id: actorId,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      request_id: requestId,
      at: now,
      details,
      prev_hash: prevHash,
      hash,
    },
    { transaction }
  );

  // Upsert the audit head
  if (head) {
    await AuditHead.update(
      { last_seq: nextSeq, last_hash: hash },
      { where: { tenant_id: tenantId }, transaction }
    );
  } else {
    await AuditHead.create(
      { tenant_id: tenantId, last_seq: nextSeq, last_hash: hash },
      { transaction }
    );
  }

  logger.info(
    { tenantId, seq: nextSeq, action, resourceType, resourceId },
    "Audit event recorded"
  );

  return auditEvent;
}

/**
 * Verify the integrity of the audit chain for a tenant.
 *
 * @param {string} tenantId - UUID of the tenant
 * @param {number} fromSeq  - Starting sequence number (inclusive)
 * @param {number} toSeq    - Ending sequence number (inclusive)
 * @returns {Promise<{valid: boolean, broken_at_seq: number|null, verified_count: number}>}
 */
async function verify(tenantId, fromSeq, toSeq) {
  const { AuditEvent } = getModels();

  const events = await AuditEvent.findAll({
    where: {
      tenant_id: tenantId,
      seq: {
        [require("sequelize").Op.between]: [fromSeq, toSeq],
      },
    },
    order: [["seq", "ASC"]],
  });

  if (events.length === 0) {
    return { valid: true, broken_at_seq: null, verified_count: 0 };
  }

  let verifiedCount = 0;

  for (const event of events) {
    const eventData = {
      tenant_id: event.tenant_id,
      seq: parseInt(event.seq, 10),
      event_id: event.event_id,
      actor_type: event.actor_type,
      actor_id: event.actor_id,
      action: event.action,
      resource_type: event.resource_type,
      resource_id: event.resource_id,
      request_id: event.request_id,
      at: new Date(event.at).toISOString(),
      details: event.details,
      prev_hash: event.prev_hash,
    };

    const expectedHash = computeHash(event.prev_hash || ZERO_HASH, eventData);

    if (expectedHash !== event.hash) {
      logger.warn(
        { tenantId, seq: parseInt(event.seq, 10), expectedHash, actualHash: event.hash },
        "Audit chain integrity violation detected"
      );
      return {
        valid: false,
        broken_at_seq: parseInt(event.seq, 10),
        verified_count: verifiedCount,
      };
    }

    verifiedCount++;
  }

  return { valid: true, broken_at_seq: null, verified_count: verifiedCount };
}

module.exports = { record, verify };
