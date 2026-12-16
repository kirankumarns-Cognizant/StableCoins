-- Dedicated fictional POC customer setup for issuance. No payment balance, deposit, reserve or token supply.
-- Run with psql -X --set ON_ERROR_STOP=1 against the dedicated stablecoins POC database.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
 IF current_database() <> 'stablecoins' THEN RAISE EXCEPTION 'ISSUER_POC_DATABASE_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('issuer-customer-fixture:11111111-1111-1111-1111-111111111111',0));
 INSERT INTO public.customer(customer_id,name,customer_type,status)
 VALUES ('11111111-1111-1111-1111-111111111111','Fictional Stablecoin Issuer Demo Corporate','CORPORATE','ACTIVE')
 ON CONFLICT(customer_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.customer WHERE customer_id='11111111-1111-1111-1111-111111111111'
               AND customer_type='CORPORATE' AND status='ACTIVE')
 THEN RAISE EXCEPTION 'ISSUER_EXISTING_CUSTOMER_CONFLICT'; END IF;
END $$;
COMMIT;
SELECT 'ISSUER_CUSTOMER_REFERENCE_READY' AS status,
       false AS payment_balance_created, false AS issuer_deposit_created, false AS mint_requested;
