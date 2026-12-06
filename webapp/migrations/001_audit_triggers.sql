-- =============================================================================
-- Migration 001: Audit event append-only triggers and grants
-- =============================================================================
-- These triggers enforce the append-only invariant at the database level,
-- preventing any UPDATE or DELETE on audit_events rows.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- BEFORE UPDATE trigger — block all updates on audit_events
-- ---------------------------------------------------------------------------
DELIMITER $$

CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_events is append-only: updates not allowed';
END$$

-- ---------------------------------------------------------------------------
-- BEFORE DELETE trigger — block all deletes on audit_events
-- ---------------------------------------------------------------------------
CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_events is append-only: deletes not allowed';
END$$

DELIMITER ;

-- ---------------------------------------------------------------------------
-- Grants: app user can only SELECT + INSERT on audit_events,
-- and SELECT + INSERT + UPDATE on audit_heads
-- ---------------------------------------------------------------------------
-- Replace 'webapp_user'@'%' with the actual application database user.

GRANT SELECT, INSERT ON audit_events TO 'webapp_user'@'%';
GRANT SELECT, INSERT, UPDATE ON audit_heads TO 'webapp_user'@'%';
