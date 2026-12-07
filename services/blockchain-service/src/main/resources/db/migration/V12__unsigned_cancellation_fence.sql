-- ADR-017 blockchain owner: serialize the durable fence with every signed insert.
CREATE TABLE besu_cancellation_fence (
 execution_id UUID PRIMARY KEY REFERENCES besu_liquidity_commitment(execution_id), request_id UUID NOT NULL UNIQUE,
 scope_key VARCHAR(300) NOT NULL REFERENCES besu_treasury_scope(scope_key),
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'), fenced_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE besu_cancellation_release (
 execution_id UUID PRIMARY KEY REFERENCES besu_cancellation_fence(execution_id), request_id UUID NOT NULL UNIQUE,
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'), released_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER besu_cancellation_fence_immutable BEFORE UPDATE OR DELETE ON besu_cancellation_fence
 FOR EACH ROW EXECUTE FUNCTION besu_observation_immutable();
CREATE TRIGGER besu_cancellation_release_immutable BEFORE UPDATE OR DELETE ON besu_cancellation_release
 FOR EACH ROW EXECUTE FUNCTION besu_observation_immutable();
CREATE FUNCTION besu_cancellation_unsigned_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM besu_treasury_scope WHERE scope_key=NEW.scope_key FOR UPDATE;
 IF TG_TABLE_NAME='besu_cancellation_fence' THEN
  IF EXISTS(SELECT 1 FROM besu_signed_submission WHERE execution_id=NEW.execution_id)
     OR NOT EXISTS(SELECT 1 FROM besu_liquidity_commitment WHERE execution_id=NEW.execution_id AND scope_key=NEW.scope_key AND status='PINNED')
     THEN RAISE EXCEPTION 'BESU_CANCELLATION_UNSIGNED_REQUIRED'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM besu_cancellation_fence WHERE execution_id=NEW.execution_id)
     THEN RAISE EXCEPTION 'BESU_EXECUTION_CANCELLED'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER besu_cancellation_only_unsigned BEFORE INSERT ON besu_cancellation_fence
 FOR EACH ROW EXECUTE FUNCTION besu_cancellation_unsigned_guard();
CREATE TRIGGER besu_submission_cancellation_fence BEFORE INSERT ON besu_signed_submission
 FOR EACH ROW EXECUTE FUNCTION besu_cancellation_unsigned_guard();

CREATE FUNCTION validate_unsigned_cancellation_release() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE f besu_cancellation_fence;
BEGIN
 SELECT * INTO STRICT f FROM besu_cancellation_fence WHERE execution_id=NEW.execution_id;
 PERFORM 1 FROM besu_treasury_scope WHERE scope_key=f.scope_key FOR UPDATE;
 IF NEW.request_id<>f.request_id OR NEW.request_fingerprint<>f.request_fingerprint
   OR EXISTS(SELECT 1 FROM besu_signed_submission WHERE execution_id=f.execution_id)
   OR NOT EXISTS(SELECT 1 FROM payment_besu_cancellation_refund a WHERE a.execution_id=f.execution_id AND a.request_id=f.request_id AND a.request_fingerprint=f.request_fingerprint)
   OR NOT EXISTS(SELECT 1 FROM besu_cancellation_ledger_ack a WHERE a.execution_id=f.execution_id AND a.request_id=f.request_id AND a.request_fingerprint=f.request_fingerprint) THEN
  RAISE EXCEPTION 'BESU_CANCELLATION_OWNER_ACKNOWLEDGEMENTS_REQUIRED';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cancellation_release_owner_evidence BEFORE INSERT ON besu_cancellation_release
 FOR EACH ROW EXECUTE FUNCTION validate_unsigned_cancellation_release();
