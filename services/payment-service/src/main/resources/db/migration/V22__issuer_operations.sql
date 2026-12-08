-- ADR-018 payment owner: qualified simulated deposits and issuance authority.
CREATE TABLE issuer_operation (
 operation_id UUID PRIMARY KEY, customer_id UUID NOT NULL REFERENCES customer(customer_id),
 correlation_id VARCHAR(60) NOT NULL UNIQUE, requester VARCHAR(255) NOT NULL,
 document JSONB NOT NULL CHECK(jsonb_typeof(document)='object'),
 fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 created_at TIMESTAMPTZ NOT NULL, expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>created_at)
);
CREATE TABLE issuer_deposit_confirmation (
 operation_id UUID PRIMARY KEY REFERENCES issuer_operation(operation_id),customer_id UUID NOT NULL,
 deposit_reference VARCHAR(64) NOT NULL, amount NUMERIC(18,2) NOT NULL CHECK(amount>0),
 fingerprint VARCHAR(64) NOT NULL, simulated BOOLEAN NOT NULL CHECK(simulated),
 confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now(),UNIQUE(customer_id,deposit_reference)
);
CREATE TABLE issuer_approval (
 operation_id UUID NOT NULL REFERENCES issuer_operation(operation_id),actor_id VARCHAR(255) NOT NULL,
 fingerprint VARCHAR(64) NOT NULL,actor_role VARCHAR(32) NOT NULL CHECK(actor_role='ISSUER_APPROVER'),
 approved_at TIMESTAMPTZ NOT NULL,PRIMARY KEY(operation_id,actor_id)
);
CREATE TABLE issuer_operation_audit (
 event_id UUID PRIMARY KEY,operation_id UUID NOT NULL REFERENCES issuer_operation(operation_id),
 event_type VARCHAR(60) NOT NULL,actor_id VARCHAR(255) NOT NULL,
 envelope JSONB NOT NULL CHECK(jsonb_typeof(envelope)='object'),recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER issuer_operation_immutable BEFORE UPDATE OR DELETE ON issuer_operation FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_deposit_immutable BEFORE UPDATE OR DELETE ON issuer_deposit_confirmation FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_approval_immutable BEFORE UPDATE OR DELETE ON issuer_approval FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE TRIGGER issuer_audit_immutable BEFORE UPDATE OR DELETE ON issuer_operation_audit FOR EACH ROW EXECUTE FUNCTION payment_settlement_binding_immutable();
CREATE FUNCTION validate_issuer_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE q issuer_operation;
BEGIN
 SELECT * INTO STRICT q FROM issuer_operation WHERE operation_id=NEW.operation_id FOR UPDATE;
 IF NEW.actor_id=q.requester OR NEW.fingerprint<>q.fingerprint OR NEW.approved_at<q.created_at OR NEW.approved_at>=q.expires_at
 OR (SELECT count(*) FROM issuer_approval WHERE operation_id=q.operation_id)>=2 THEN RAISE EXCEPTION 'ISSUER_INDEPENDENT_APPROVAL_REQUIRED'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER issuer_approval_binding BEFORE INSERT ON issuer_approval FOR EACH ROW EXECUTE FUNCTION validate_issuer_approval();
