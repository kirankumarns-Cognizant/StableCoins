CREATE FUNCTION fence_issuer_mint_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-operation:'||NEW.operation_id::text,0));
 IF EXISTS(SELECT 1 FROM issuer_refund_request WHERE operation_id=NEW.operation_id)
 THEN RAISE EXCEPTION 'ISSUER_REFUND_PREVENTS_SIGNING'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER issuer_mint_recovery_fence BEFORE INSERT ON issuer_mint_submission FOR EACH ROW EXECUTE FUNCTION fence_issuer_mint_insert();
