-- ADR-018 / I04-A2: append-only unsigned recovery. No signed hash is cancellable here.
CREATE TABLE issuer_refund_request (
 operation_id UUID PRIMARY KEY REFERENCES issuer_operation(operation_id), refund_id UUID NOT NULL UNIQUE,
 requester VARCHAR(255) NOT NULL, fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 document JSONB NOT NULL, requested_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE issuer_refund_approval (
 operation_id UUID NOT NULL REFERENCES issuer_refund_request(operation_id), actor_id VARCHAR(255) NOT NULL,
 fingerprint VARCHAR(64) NOT NULL, approved_at TIMESTAMPTZ NOT NULL, PRIMARY KEY(operation_id,actor_id)
);
CREATE TABLE issuer_refund_confirmation (
 operation_id UUID PRIMARY KEY REFERENCES issuer_refund_request(operation_id), reference VARCHAR(64) NOT NULL UNIQUE,
 fingerprint VARCHAR(64) NOT NULL, amount NUMERIC(18,2) NOT NULL CHECK(amount>0),
 simulated BOOLEAN NOT NULL CHECK(simulated), document JSONB NOT NULL, confirmed_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE issuer_rescreen_request (
 request_id UUID PRIMARY KEY, operation_id UUID NOT NULL REFERENCES issuer_operation(operation_id),
 revision INTEGER NOT NULL CHECK(revision>0), fingerprint VARCHAR(64) NOT NULL,
 requester VARCHAR(255) NOT NULL, requested_at TIMESTAMPTZ NOT NULL, UNIQUE(operation_id,revision)
);
CREATE TABLE issuer_screening_approval (
 operation_id UUID NOT NULL REFERENCES issuer_operation(operation_id), request_id UUID NOT NULL REFERENCES issuer_rescreen_request(request_id),
 actor_id VARCHAR(255) NOT NULL, fingerprint VARCHAR(64) NOT NULL, approved_at TIMESTAMPTZ NOT NULL,
 PRIMARY KEY(operation_id,request_id,actor_id)
);
CREATE FUNCTION fence_issuer_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o issuer_operation; n INTEGER;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-operation:'||NEW.operation_id::text,0));
 SELECT * INTO STRICT o FROM issuer_operation WHERE operation_id=NEW.operation_id;
 IF EXISTS(SELECT 1 FROM issuer_mint_submission WHERE operation_id=o.operation_id) THEN RAISE EXCEPTION 'ISSUER_SIGNED_RECOVERY_DENIED'; END IF;
 IF TG_TABLE_NAME='issuer_refund_request' THEN
  IF NEW.document->'instruction' IS DISTINCT FROM o.document OR (NEW.document->>'requester') IS DISTINCT FROM NEW.requester OR (NEW.document->>'refundId') IS DISTINCT FROM NEW.refund_id::text
  OR NEW.requested_at<o.created_at THEN RAISE EXCEPTION 'ISSUER_REFUND_SOURCE_CHANGED'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM issuer_refund_request WHERE operation_id=o.operation_id) OR NEW.fingerprint<>o.fingerprint
  OR now()>=o.expires_at OR NEW.requested_at<o.created_at THEN RAISE EXCEPTION 'ISSUER_RESCREEN_UNAVAILABLE'; END IF;
  SELECT coalesce(max(revision),0)+1 INTO n FROM issuer_rescreen_request WHERE operation_id=o.operation_id;
  IF NEW.revision<>n THEN RAISE EXCEPTION 'ISSUER_RESCREEN_REVISION_CHANGED'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER issuer_refund_fence BEFORE INSERT ON issuer_refund_request FOR EACH ROW EXECUTE FUNCTION fence_issuer_recovery();
CREATE TRIGGER issuer_rescreen_fence BEFORE INSERT ON issuer_rescreen_request FOR EACH ROW EXECUTE FUNCTION fence_issuer_recovery();
CREATE FUNCTION validate_issuer_refund_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r issuer_refund_request; o issuer_operation;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-operation:'||NEW.operation_id::text,0));
 SELECT * INTO STRICT r FROM issuer_refund_request WHERE operation_id=NEW.operation_id;
 SELECT * INTO STRICT o FROM issuer_operation WHERE operation_id=NEW.operation_id;
 IF NEW.fingerprint<>r.fingerprint OR NEW.actor_id IN (r.requester,o.requester) OR NEW.approved_at<r.requested_at
 OR (SELECT count(*) FROM issuer_refund_approval WHERE operation_id=NEW.operation_id)>=2
 OR EXISTS(SELECT 1 FROM issuer_mint_submission WHERE operation_id=NEW.operation_id)
 THEN RAISE EXCEPTION 'ISSUER_REFUND_APPROVAL_INVALID'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER issuer_refund_approval_guard BEFORE INSERT ON issuer_refund_approval FOR EACH ROW EXECUTE FUNCTION validate_issuer_refund_approval();
CREATE FUNCTION validate_issuer_refund_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r issuer_refund_request; o issuer_operation;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-operation:'||NEW.operation_id::text,0));
 SELECT * INTO STRICT r FROM issuer_refund_request WHERE operation_id=NEW.operation_id;
 SELECT * INTO STRICT o FROM issuer_operation WHERE operation_id=NEW.operation_id;
 IF NEW.fingerprint<>r.fingerprint OR NEW.amount<>(o.document->>'amount')::numeric
 OR NEW.reference<>'SIM-REFUND-'||NEW.operation_id::text OR NEW.document->'request' IS DISTINCT FROM r.document
 OR NEW.confirmed_at<r.requested_at OR (SELECT count(*) FROM issuer_refund_approval WHERE operation_id=NEW.operation_id)<>2
 OR EXISTS(SELECT 1 FROM issuer_mint_submission WHERE operation_id=NEW.operation_id)
 THEN RAISE EXCEPTION 'ISSUER_REFUND_CONFIRMATION_INVALID'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER issuer_refund_confirmation_guard BEFORE INSERT ON issuer_refund_confirmation FOR EACH ROW EXECUTE FUNCTION validate_issuer_refund_confirmation();
CREATE FUNCTION validate_issuer_screening_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o issuer_operation; r issuer_rescreen_request; s RECORD;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-operation:'||NEW.operation_id::text,0));
 SELECT * INTO STRICT o FROM issuer_operation WHERE operation_id=NEW.operation_id;
 SELECT * INTO STRICT r FROM issuer_rescreen_request WHERE operation_id=NEW.operation_id ORDER BY revision DESC LIMIT 1;
 SELECT * INTO STRICT s FROM issuer_screening_review WHERE request_id=r.request_id;
 IF NEW.request_id<>r.request_id OR NEW.fingerprint<>o.fingerprint OR NEW.actor_id=o.requester
 OR s.status<>'APPROVED' OR NEW.approved_at<s.checked_at OR NEW.approved_at>=least(s.expires_at,o.expires_at)
 OR (SELECT count(*) FROM issuer_screening_approval WHERE operation_id=NEW.operation_id AND request_id=r.request_id)>=2
 OR EXISTS(SELECT 1 FROM issuer_refund_request WHERE operation_id=NEW.operation_id)
 THEN RAISE EXCEPTION 'ISSUER_SCREENING_APPROVAL_INVALID'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER issuer_screening_approval_guard BEFORE INSERT ON issuer_screening_approval FOR EACH ROW EXECUTE FUNCTION validate_issuer_screening_approval();
CREATE TRIGGER issuer_refund_request_immutable BEFORE UPDATE OR DELETE ON issuer_refund_request FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_refund_approval_immutable BEFORE UPDATE OR DELETE ON issuer_refund_approval FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_refund_confirmation_immutable BEFORE UPDATE OR DELETE ON issuer_refund_confirmation FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_rescreen_request_immutable BEFORE UPDATE OR DELETE ON issuer_rescreen_request FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_screening_approval_immutable BEFORE UPDATE OR DELETE ON issuer_screening_approval FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
