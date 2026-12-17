ALTER TABLE issuer_journal DROP CONSTRAINT issuer_journal_journal_type_check;
ALTER TABLE issuer_journal ADD CONSTRAINT issuer_journal_journal_type_check
 CHECK(journal_type IN ('DEPOSIT','ISSUANCE','TOKEN_ISSUANCE','MINT_GAS','REFUND'));
