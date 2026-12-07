-- ADR-017 payment owner; all recovery history is append-only.
CREATE TABLE payment_besu_cancellation_request (
 request_id UUID PRIMARY KEY, execution_id UUID NOT NULL REFERENCES payment_besu_funding(execution_id),
 payment_id VARCHAR(50) NOT NULL REFERENCES payment(payment_id), customer_id UUID NOT NULL,
 requester VARCHAR(255) NOT NULL, reason VARCHAR(240) NOT NULL,
 request_document JSONB NOT NULL CHECK(jsonb_typeof(request_document)='object'),
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'),
 requested_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>requested_at),
 UNIQUE(request_id,execution_id), CHECK(expires_at<=requested_at+interval '24 hours')
);
CREATE TABLE payment_besu_cancellation_approval (
 request_id UUID NOT NULL REFERENCES payment_besu_cancellation_request(request_id), actor_id VARCHAR(255) NOT NULL,
 actor_role VARCHAR(30) NOT NULL CHECK(actor_role='PAYMENT_APPROVER'),
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'), approved_at TIMESTAMPTZ NOT NULL,
 PRIMARY KEY(request_id,actor_id)
);
CREATE TABLE payment_besu_cancellation_refund (
 execution_id UUID PRIMARY KEY REFERENCES payment_besu_funding(execution_id), request_id UUID NOT NULL UNIQUE,
 request_fingerprint VARCHAR(64) NOT NULL CHECK(request_fingerprint ~ '^[0-9a-f]{64}$'),
 account_id UUID NOT NULL REFERENCES account(account_id), source_usd NUMERIC(18,2) NOT NULL CHECK(source_usd>0),
 balance_before NUMERIC(18,2) NOT NULL CHECK(balance_before>=0), balance_after NUMERIC(18,2) NOT NULL,
 refunded_at TIMESTAMPTZ NOT NULL DEFAULT now(), CHECK(balance_after-balance_before=source_usd),
 FOREIGN KEY(request_id,execution_id) REFERENCES payment_besu_cancellation_request(request_id,execution_id)
);
CREATE TABLE payment_besu_cancellation_completed (
 execution_id UUID PRIMARY KEY, request_id UUID NOT NULL UNIQUE, completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(request_id,execution_id) REFERENCES payment_besu_cancellation_request(request_id,execution_id)
);
CREATE TABLE payment_besu_event_replay_audit (
 request_id UUID NOT NULL REFERENCES payment_besu_cancellation_request(request_id),
 event_id VARCHAR(36) NOT NULL REFERENCES payment_outbox_event(event_id),
 payload_hash VARCHAR(64) NOT NULL CHECK(payload_hash ~ '^[0-9a-f]{64}$'),
 previous_status VARCHAR(20) NOT NULL CHECK(previous_status='FAILED'), previous_retry_count INTEGER NOT NULL,
 previous_error TEXT NOT NULL, recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(request_id,event_id)
);
CREATE TRIGGER cancellation_request_immutable BEFORE UPDATE OR DELETE ON payment_besu_cancellation_request
 FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER cancellation_approval_immutable BEFORE UPDATE OR DELETE ON payment_besu_cancellation_approval
 FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER cancellation_refund_immutable BEFORE UPDATE OR DELETE ON payment_besu_cancellation_refund
 FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER cancellation_completed_immutable BEFORE UPDATE OR DELETE ON payment_besu_cancellation_completed
 FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER cancellation_replay_audit_immutable BEFORE UPDATE OR DELETE ON payment_besu_event_replay_audit
 FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();

CREATE FUNCTION validate_unsigned_cancellation_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.request_document->>'requestId' IS DISTINCT FROM NEW.request_id::text
 OR NEW.request_document->>'requester' IS DISTINCT FROM NEW.requester
 OR NEW.request_document->>'reason' IS DISTINCT FROM NEW.reason
 OR (NEW.request_document->>'requestedAt')::timestamptz IS DISTINCT FROM NEW.requested_at
 OR (NEW.request_document->>'expiresAt')::timestamptz IS DISTINCT FROM NEW.expires_at
 OR NOT EXISTS(SELECT 1 FROM payment_besu_funding f WHERE f.execution_id=NEW.execution_id AND f.payment_id=NEW.payment_id
   AND f.customer_id=NEW.customer_id AND f.execution_document=NEW.request_document->'execution') THEN
  RAISE EXCEPTION 'BESU_CANCELLATION_REQUEST_BINDING_REQUIRED';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cancellation_request_binding BEFORE INSERT ON payment_besu_cancellation_request
 FOR EACH ROW EXECUTE FUNCTION validate_unsigned_cancellation_request();
CREATE FUNCTION validate_unsigned_cancellation_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE q payment_besu_cancellation_request;
BEGIN
 SELECT * INTO STRICT q FROM payment_besu_cancellation_request WHERE request_id=NEW.request_id FOR UPDATE;
 IF NEW.actor_id=q.requester OR NEW.request_fingerprint<>q.request_fingerprint
   OR NEW.approved_at<q.requested_at OR NEW.approved_at>=q.expires_at
   OR (SELECT count(*) FROM payment_besu_cancellation_approval WHERE request_id=q.request_id)>=2 THEN
  RAISE EXCEPTION 'BESU_CANCELLATION_INDEPENDENT_APPROVAL_REQUIRED';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cancellation_approval_binding BEFORE INSERT ON payment_besu_cancellation_approval
 FOR EACH ROW EXECUTE FUNCTION validate_unsigned_cancellation_approval();
