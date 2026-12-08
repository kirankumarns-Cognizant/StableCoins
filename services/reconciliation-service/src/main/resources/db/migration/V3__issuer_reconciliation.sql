CREATE TABLE issuer_reconciliation (
 operation_id UUID PRIMARY KEY,fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 status VARCHAR(20) NOT NULL CHECK(status='MATCHED'),document JSONB NOT NULL,
 source_hash VARCHAR(64) NOT NULL CHECK(source_hash ~ '^[0-9a-f]{64}$'),
 matched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE FUNCTION immutable_issuer_reconciliation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ISSUER_RECONCILIATION_IMMUTABLE'; END $$;
CREATE TRIGGER issuer_reconciliation_immutable BEFORE UPDATE OR DELETE ON issuer_reconciliation FOR EACH ROW EXECUTE FUNCTION immutable_issuer_reconciliation();

CREATE TABLE issuer_reconciliation_finding(operation_id UUID NOT NULL,reason VARCHAR(120) NOT NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(operation_id,reason));
CREATE TRIGGER issuer_finding_immutable BEFORE UPDATE OR DELETE ON issuer_reconciliation_finding FOR EACH ROW EXECUTE FUNCTION immutable_issuer_reconciliation();
