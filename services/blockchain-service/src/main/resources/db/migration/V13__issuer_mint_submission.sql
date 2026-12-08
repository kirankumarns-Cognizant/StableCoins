CREATE TABLE issuer_signer_scope (scope_key VARCHAR(200) PRIMARY KEY);
CREATE TABLE issuer_mint_submission (
 operation_id UUID PRIMARY KEY,scope_key VARCHAR(200) NOT NULL REFERENCES issuer_signer_scope(scope_key),
 fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 tx_hash VARCHAR(66) NOT NULL UNIQUE,signed_payload TEXT NOT NULL,
 nonce NUMERIC(78,0) NOT NULL CHECK(nonce>=0),gas_limit NUMERIC(78,0) NOT NULL CHECK(gas_limit>0),
 gas_price NUMERIC(78,0) NOT NULL CHECK(gas_price>0),
 before_supply NUMERIC(78,0) NOT NULL CHECK(before_supply>=0),before_balance NUMERIC(78,0) NOT NULL CHECK(before_balance>=0),
 status VARCHAR(20) NOT NULL CHECK(status IN ('SIGNED','ATTEMPTED','SUBMITTED','UNKNOWN','CONFIRMED','REVERTED')),
 signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),UNIQUE(scope_key,nonce)
);
CREATE TABLE issuer_mint_receipt (
 operation_id UUID PRIMARY KEY REFERENCES issuer_mint_submission(operation_id),fingerprint VARCHAR(64) NOT NULL,
 tx_hash VARCHAR(66) NOT NULL UNIQUE,block_number BIGINT NOT NULL CHECK(block_number>0),block_hash VARCHAR(66) NOT NULL,
 success BOOLEAN NOT NULL,gas_used NUMERIC(78,0) NOT NULL CHECK(gas_used>0),gas_price NUMERIC(78,0) NOT NULL CHECK(gas_price>0),
 fee_wei NUMERIC(78,0) NOT NULL CHECK(fee_wei=gas_used*gas_price),
 supply_after NUMERIC(78,0) NOT NULL CHECK(supply_after>=0),balance_after NUMERIC(78,0) NOT NULL CHECK(balance_after>=0),
 document JSONB NOT NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE issuer_chain_audit (audit_id UUID PRIMARY KEY,operation_id UUID NOT NULL,tx_hash VARCHAR(66) NOT NULL,state VARCHAR(20) NOT NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE FUNCTION protect_issuer_submission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'ISSUER_SIGNED_IDENTITY_IMMUTABLE'; END IF;
 IF (NEW.operation_id,NEW.scope_key,NEW.fingerprint,NEW.tx_hash,NEW.signed_payload,NEW.nonce,NEW.gas_limit,NEW.gas_price,NEW.before_supply,NEW.before_balance,NEW.signed_at)
 IS DISTINCT FROM (OLD.operation_id,OLD.scope_key,OLD.fingerprint,OLD.tx_hash,OLD.signed_payload,OLD.nonce,OLD.gas_limit,OLD.gas_price,OLD.before_supply,OLD.before_balance,OLD.signed_at)
 OR NOT ((OLD.status='SIGNED' AND NEW.status='ATTEMPTED') OR (OLD.status IN ('ATTEMPTED','SUBMITTED','UNKNOWN') AND NEW.status IN ('SUBMITTED','UNKNOWN','CONFIRMED','REVERTED')))
 THEN RAISE EXCEPTION 'ISSUER_SUBMISSION_TRANSITION_INVALID'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER issuer_submission_guard BEFORE UPDATE OR DELETE ON issuer_mint_submission FOR EACH ROW EXECUTE FUNCTION protect_issuer_submission();
CREATE TRIGGER issuer_receipt_immutable BEFORE UPDATE OR DELETE ON issuer_mint_receipt FOR EACH ROW EXECUTE FUNCTION besu_observation_immutable();
CREATE TRIGGER issuer_chain_audit_immutable BEFORE UPDATE OR DELETE ON issuer_chain_audit FOR EACH ROW EXECUTE FUNCTION besu_observation_immutable();
