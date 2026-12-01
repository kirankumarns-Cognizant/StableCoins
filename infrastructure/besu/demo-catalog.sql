-- Explicit local demo catalog only; never payment, approval, journal or wallet creation.
BEGIN;
__READ_ONLY__
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
DO $besu_catalog$
DECLARE p jsonb := __CATALOG_JSON__::jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('besu-demo-catalog:' || (p->>'customerId'), 0));
  IF __APPLY__ THEN
    INSERT INTO customer(customer_id,name,customer_type,status)
    VALUES ((p->>'customerId')::uuid,'Fictional Besu Demo Customer','CORPORATE','ACTIVE')
    ON CONFLICT(customer_id) DO NOTHING;
    INSERT INTO account(account_id,customer_id,currency,account_type,balance,status)
    VALUES ((p->>'accountId')::uuid,(p->>'customerId')::uuid,'USD','DEMO_SIMULATED_USD',100000.00,'ACTIVE')
    ON CONFLICT(account_id) DO NOTHING;
    INSERT INTO beneficiary(beneficiary_id,customer_id,name,country,currency,wallet_address,status)
    VALUES ((p->>'beneficiaryId')::uuid,(p->>'customerId')::uuid,
      'Besu DEMOUSD Demo Supplier','USA','USD',p->>'recipient','ACTIVE')
    ON CONFLICT(beneficiary_id) DO NOTHING;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customer WHERE customer_id=(p->>'customerId')::uuid
      AND customer_type='CORPORATE' AND status='ACTIVE')
    THEN RAISE EXCEPTION 'BESU_CATALOG_CUSTOMER_CONFLICT'; END IF;
  IF NOT EXISTS (SELECT 1 FROM account WHERE account_id=(p->>'accountId')::uuid
      AND customer_id=(p->>'customerId')::uuid AND currency='USD'
      AND account_type='DEMO_SIMULATED_USD' AND status='ACTIVE' AND balance>=0)
    THEN RAISE EXCEPTION 'BESU_CATALOG_ACCOUNT_CONFLICT'; END IF;
  IF NOT EXISTS (SELECT 1 FROM beneficiary WHERE beneficiary_id=(p->>'beneficiaryId')::uuid
      AND customer_id=(p->>'customerId')::uuid AND name='Besu DEMOUSD Demo Supplier'
      AND country='USA' AND currency='USD' AND wallet_address=p->>'recipient' AND status='ACTIVE')
    THEN RAISE EXCEPTION 'BESU_CATALOG_BENEFICIARY_CONFLICT'; END IF;
  IF EXISTS (SELECT 1 FROM beneficiary WHERE customer_id=(p->>'customerId')::uuid
      AND lower(wallet_address)=p->>'recipient' AND beneficiary_id<>(p->>'beneficiaryId')::uuid)
    THEN RAISE EXCEPTION 'BESU_CATALOG_DUPLICATE_RECIPIENT'; END IF;
END;
$besu_catalog$;
SELECT json_build_object('status','BESU_CATALOG_MATCHES','customerId',customer_id,
 'accountId',account_id,'simulatedUsdBalance',balance::text,
 'beneficiaryId',(SELECT beneficiary_id FROM beneficiary WHERE beneficiary_id=(__CATALOG_JSON__::jsonb->>'beneficiaryId')::uuid))
FROM account WHERE account_id=(__CATALOG_JSON__::jsonb->>'accountId')::uuid;
COMMIT;
