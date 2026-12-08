-- Screening owner. Explicitly simulated and operation-bound; no payment mutation.
CREATE TABLE issuer_screening (
 operation_id UUID PRIMARY KEY, fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 status VARCHAR(20) NOT NULL CHECK(status IN ('APPROVED','REJECTED','UNAVAILABLE')),
 policy_version VARCHAR(100) NOT NULL, simulated BOOLEAN NOT NULL CHECK(simulated),
 checked_at TIMESTAMPTZ NOT NULL,expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>checked_at)
);
CREATE FUNCTION immutable_issuer_screening() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ISSUER_SCREENING_IMMUTABLE'; END $$;
CREATE TRIGGER issuer_screening_immutable BEFORE UPDATE OR DELETE ON issuer_screening FOR EACH ROW EXECUTE FUNCTION immutable_issuer_screening();
