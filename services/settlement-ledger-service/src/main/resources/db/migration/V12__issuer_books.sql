-- Issuer books are separate from historical payment CONTROL journals.
CREATE TABLE issuer_journal (
 journal_id UUID PRIMARY KEY,operation_id UUID NOT NULL, customer_id UUID NOT NULL,
 journal_type VARCHAR(32) NOT NULL CHECK(journal_type IN ('DEPOSIT','ISSUANCE','TOKEN_ISSUANCE','MINT_GAS')),
 fingerprint VARCHAR(64) NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 document JSONB NOT NULL CHECK(jsonb_typeof(document)='object'),
 status VARCHAR(10) NOT NULL DEFAULT 'POSTED' CHECK(status='POSTED'),posted_at TIMESTAMPTZ NOT NULL DEFAULT now(),posting_transaction XID8 NOT NULL DEFAULT pg_current_xact_id(),
 UNIQUE(operation_id,journal_type)
);
CREATE TABLE issuer_journal_entry (
 journal_id UUID NOT NULL REFERENCES issuer_journal(journal_id),line_no SMALLINT NOT NULL,
 account_code VARCHAR(50) NOT NULL,asset VARCHAR(20) NOT NULL CHECK(asset IN ('USD','IDEMOUSD','BESU_GAS')),
 debit NUMERIC(38,18) NOT NULL CHECK(debit>=0),credit NUMERIC(38,18) NOT NULL CHECK(credit>=0),
 PRIMARY KEY(journal_id,line_no),CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0))
);
CREATE FUNCTION immutable_issuer_journal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ISSUER_JOURNAL_IMMUTABLE'; END $$;
CREATE TRIGGER issuer_journal_immutable BEFORE UPDATE OR DELETE ON issuer_journal FOR EACH ROW EXECUTE FUNCTION immutable_issuer_journal();
CREATE TRIGGER issuer_entry_immutable BEFORE UPDATE OR DELETE ON issuer_journal_entry FOR EACH ROW EXECUTE FUNCTION immutable_issuer_journal();
CREATE FUNCTION seal_issuer_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NOT EXISTS(SELECT 1 FROM issuer_journal WHERE journal_id=NEW.journal_id AND posting_transaction=pg_current_xact_id()) THEN RAISE EXCEPTION 'ISSUER_POSTED_JOURNAL_SEALED'; END IF;RETURN NEW;END $$;
CREATE TRIGGER issuer_entry_seal BEFORE INSERT ON issuer_journal_entry FOR EACH ROW EXECUTE FUNCTION seal_issuer_entries();
CREATE FUNCTION balanced_issuer_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (SELECT count(*) FROM issuer_journal_entry WHERE journal_id=NEW.journal_id)<2
 OR EXISTS(SELECT asset FROM issuer_journal_entry WHERE journal_id=NEW.journal_id GROUP BY asset HAVING sum(debit-credit)<>0)
 THEN RAISE EXCEPTION 'ISSUER_JOURNAL_UNBALANCED'; END IF;RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER issuer_journal_balance AFTER INSERT ON issuer_journal DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION balanced_issuer_journal();
