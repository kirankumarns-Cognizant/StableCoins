-- ADR-017 ledger owner; original POSTED journals are never modified.
CREATE TABLE besu_cancellation_ledger_ack (
 execution_id UUID PRIMARY KEY, request_id UUID NOT NULL UNIQUE,
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'),
 original_ids JSONB NOT NULL CHECK(jsonb_array_length(original_ids)=3),
 compensation_ids JSONB NOT NULL CHECK(jsonb_array_length(compensation_ids)=3),
 compensated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER besu_cancellation_ack_immutable BEFORE UPDATE OR DELETE ON besu_cancellation_ledger_ack
 FOR EACH ROW EXECUTE FUNCTION protect_besu_ledger_receipt();

CREATE FUNCTION require_besu_cancellation_ack() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM besu_cancellation_ledger_ack a, jsonb_array_elements_text(a.compensation_ids) AS ids(journal_id) WHERE ids.journal_id=NEW.journal_id::text) THEN
  RAISE EXCEPTION 'BESU_CANCELLATION_ACCOUNTING_ACK_REQUIRED';
 END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER besu_cancellation_journal_ack AFTER INSERT OR UPDATE ON ledger_journal
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN(NEW.journal_type IN ('CANCEL_FUNDING','CANCEL_CONVERSION_USD','CANCEL_CONVERSION_DEMOUSD') AND NEW.status='POSTED')
 EXECUTE FUNCTION require_besu_cancellation_ack();

CREATE FUNCTION protect_cancellation_journal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM besu_cancellation_ledger_ack a WHERE a.original_ids ? OLD.journal_id::text OR a.compensation_ids ? OLD.journal_id::text) THEN
  RAISE EXCEPTION 'BESU_CANCELLATION_JOURNAL_HISTORY_IMMUTABLE';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER cancellation_journal_history BEFORE UPDATE OR DELETE ON ledger_journal
 FOR EACH ROW EXECUTE FUNCTION protect_cancellation_journal_history();
