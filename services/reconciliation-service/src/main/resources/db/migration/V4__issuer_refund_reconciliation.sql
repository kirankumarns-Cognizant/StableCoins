CREATE TABLE issuer_refund_reconciliation (
 operation_id UUID PRIMARY KEY, fingerprint VARCHAR(64) NOT NULL, source_hash VARCHAR(64) NOT NULL,
 status VARCHAR(20) NOT NULL CHECK(status='MATCHED'), document JSONB NOT NULL,
 matched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER issuer_refund_reconciliation_immutable BEFORE UPDATE OR DELETE ON issuer_refund_reconciliation FOR EACH ROW EXECUTE FUNCTION immutable_issuer_reconciliation();
