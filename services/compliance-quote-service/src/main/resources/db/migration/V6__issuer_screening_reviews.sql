CREATE TABLE issuer_screening_review (
 request_id UUID PRIMARY KEY, operation_id UUID NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 fingerprint VARCHAR(64) NOT NULL, policy_version VARCHAR(100) NOT NULL,
 status VARCHAR(20) NOT NULL CHECK(status IN ('APPROVED','REJECTED','UNAVAILABLE')),
 simulated BOOLEAN NOT NULL CHECK(simulated), checked_at TIMESTAMPTZ NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>checked_at), UNIQUE(operation_id,revision)
);
CREATE TRIGGER issuer_screening_review_immutable BEFORE UPDATE OR DELETE ON issuer_screening_review FOR EACH ROW EXECUTE FUNCTION immutable_issuer_screening();
