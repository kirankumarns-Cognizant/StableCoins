# Private issuer demo ? ADR-018

Scope: I01?I04 and issuance portions of I06?I09. Fiat deposits, reserve cash and
screening are simulated. IDEMOUSD minting, signing, receipts and issuer journals
are real application/contract operations when their recorded evidence exists.
This additive token starts at zero supply; existing DEMOUSD and public USDC are
preserved. No setup, deployment or mint has been performed by adding this code.

## Validate one batch before changing the retained environment

Run from repository root in Codespaces after pulling the reviewed revision.
Node >=22.18, Java 21 and a running Docker daemon are required. These tests use
an ephemeral Hardhat network and disposable PostgreSQL containers, not the
retained Besu wallets, chain or application database. Docker-dependent tests must
execute without skips; a compile alone is insufficient.

The versioned runner executes the complete command list below and verifies that all eight Failsafe and five required Surefire XML reports are fresh, nonempty and contain no skips/failures/errors. It does not start the retained application or chain. Preview with --plan; run the batch with:

~~~bash
node infrastructure/besu/issuer/validate.cjs
~~~

Equivalent expanded steps:

~~~bash
cd /workspaces/StableCoins &&
npm --prefix infrastructure/besu ci --ignore-scripts --no-fund &&
npm --prefix infrastructure/besu/issuer ci --ignore-scripts --no-fund &&
npm --prefix infrastructure/besu/issuer test &&
npm --prefix infrastructure/besu/issuer audit &&
npm --prefix frontend ci --ignore-scripts --no-fund &&
npm --prefix frontend test &&
npm --prefix frontend run build &&
./services/mvnw -f services/pom.xml \
  -pl payment-service,compliance-quote-service,blockchain-service,settlement-ledger-service,reconciliation-service -am \
  '-Dtest=Issuer*Test,AwsIssuerSigningServiceTest,CustomerAndServiceAccessTest,PaymentAccessSecurityTest,AccessTokenValidationTest,MessagingConnectionTest,BesuFundingTransportTest' \
  '-Dsurefire.failIfNoSpecifiedTests=false' \
  '-Dit.test=IssuerCustomerSetupIT,IssuancePersistenceIT,IssuerLedgerPersistenceIT,IssuerScreeningPersistenceIT,IssuerRefundReconciliationIT,BesuCancellationPersistenceIT,BesuLiquidityPersistenceIT,BesuCancellationAccountingPersistenceIT' \
  '-Dfailsafe.failIfNoSpecifiedTests=false' verify
~~~

Expect four customer-reference, sixteen issuance/recovery, nine issuer ledger, three screening-review and five refund-reconciliation cases,
plus the 37 previously demonstrated recovery cases, with zero failures, errors and skips. These are owner-storage tests with explicit
external-owner fixtures, not a live multi-service mint. Retained-chain permission,
restart/unknown recovery, UI approvals and exact live reconciliation still require
connected acceptance. A failed check stops the batch; preserve its report.

## Functional and ownership contract

| Trigger / evidence | Functional result | Writer / invariant |
|---|---|---|
| Record deposit and request issuance | Records one qualified simulated deposit for the named customer and wallet | payment-service; unique customer/deposit reference, UUID idempotency key and immutable instruction |
| DEPOSIT journal | Recognizes simulated reserve cash and pending deposit liability | ledger; Dr reserve / Cr pending, USD only |
| Simulated screening | Evaluates the configured customer/wallet policy scenario | compliance; APPROVED, REJECTED or UNAVAILABLE, labelled simulated; 15-minute freshness |
| Approve this issuance, twice | Two distinct issuer approvers approve the same fingerprint | payment-service; requester excluded, current membership required, concurrent third vote rejected |
| SIGNED | Retains the exact mint transaction, nonce and hash | blockchain-service; no broadcast is implied |
| ATTEMPTED / SUBMITTED / UNKNOWN | Broadcast once or retain an unresolved original hash | blockchain-service; no automatic resend, replacement or second mint |
| CONFIRMED | Verifies canonical QBFT receipt, exact zero-address Transfer and Issuance event, supply and wallet increase | blockchain-service; network/genesis/code, transaction and amount must match |
| ISSUANCE / TOKEN_ISSUANCE / MINT_GAS | Recognizes liability, unit controls and actual gas atomically | ledger; immutable per-asset journals, no USD/native/token netting |
| RECONCILED | Matches deposit, receipt, journals, reserves and supply | reconciliation-service; immutable scoped report and source hash |

The API is /api/v1/issuer/issuances: GET options/list/{id}, POST deposit with
Idempotency-Key, POST {id}/approvals with the exact fingerprint. Requests bind the
customer, recipient, token identity, policy, gas budget and deadline. A POST that
loses its response must reuse the same key and body. Monetary and unit values are
exchanged as decimal strings. No payment row or invented payment ID is created.
Issuer notifications use issuer-1.0 with operationId and paymentId=null; the
existing payment event contract retains its required paymentId.

After two approvals, explicitly enabled workers perform issuance. There is no
second operator execute click for issuance. The UI is #/issuer ? Stablecoin
issuance. It provides Record deposit and request issuance, Approve this issuance,
Refresh issuer evidence and Export issuance evidence. Issuer roles are explicitly
configured; payment roles alone cannot mint or approve issuance.

## Reviewed setup after validation and owner authorization

For the environment input matrix, exact local command sequence and required AWS
preparation/acceptance contract, see
[issuer environment preparation and AWS handover](../../../docs/AWS-ISSUER-ENVIRONMENT-PREPARATION.md).
The Compose setup helper remains local-only. An explicitly gated AWS signing/runtime adapter is available in source; the complete AWS setup equivalent remains
tracked as A03-I1 and must be implemented/rehearsed before AWS activation.

The commands below change the retained private environment and are a separate,
explicit setup stage. Do not initialize/reset Besu or replace DEMOUSD. Run each
step only after the preceding result is confirmed. Secrets stay under ignored,
owner-only .local/besu-issuer. Back up the private state using the central SOP;
do not copy its keys or password files into Git or chat.

1. Build the validated application images with node infrastructure/besu/application.cjs build.
2. Stop application services with node infrastructure/besu/application.cjs stop.
3. Provision five dedicated encrypted wallets and immutable limits:
   node infrastructure/besu/issuer/setup.cjs provision 100.00 1000.00 --confirm-private-demo.
   This creates keys only; it does not deploy, fund or mint.
4. Stop the retained chain with node infrastructure/besu/cli.cjs stop; run
   node infrastructure/besu/issuer/setup.cjs allow-accounts --confirm-private-demo.
   The helper requires all relevant containers stopped, preserves existing accounts
   and node permissions, and backs up all five permission files before adding accounts.
5. Restart the same chain with node infrastructure/besu/cli.cjs start.
6. Run node infrastructure/besu/issuer/setup.cjs fund-gas --confirm-private-demo.
   This explicitly transfers 0.01 existing BESU_GAS to each dedicated wallet from
   the retained private treasury. This is not public ETH, fiat, a faucet or minting.
7. Run node infrastructure/besu/issuer/setup.cjs deploy --confirm-private-demo.
   The immutable London-compatible artifact and constructor limits are checked
   against actual deployed bytecode, including immutable slots. Supply starts at zero.
8. Run node infrastructure/besu/issuer/setup.cjs allow-customer --confirm-private-demo.
   Only the dedicated customer wallet is enabled. BURNER_ROLE is not provisioned.
9. Copy membership.example.json to ignored .local/besu-issuer/membership.json,
   chmod 600 that file and replace example IDs with verified Cognito subject IDs.
   Explicitly retain each actor's existing payment roles when adding issuer roles.
   Do not create ad-hoc SQL membership rows or grant issuer rights through JWT claims.
10. Run node infrastructure/besu/issuer/setup.cjs configure .local/besu-issuer/membership.json --confirm-private-demo.
    This validates/pins configuration and does not start services or mint.
11. Start observer mode first: node infrastructure/besu/issuer/setup.cjs resume.
    Check node --env-file=.env scripts/local-workbench.cjs status --show-failures.
    Observer mode leaves first mint disabled. Check issuer login/options and fresh
    policy, identity and zero supply before authorizing financial execution.
12. When authorized, run node infrastructure/besu/issuer/setup.cjs start --confirm-private-demo.
    This permits first mint after the two independent issuer approvals, including already approved, unexpired queued instructions. It leaves
    new payment creation and payment first submission disabled for the issuer demo.

A nonterminal setup hash must be observed by re-running the same setup command;
the command polls that retained hash and never re-signs or re-broadcasts an
ATTEMPTED/UNKNOWN transaction. If it stays unresolved, preserve state and inspect
the node. A stale operation.lock fails closed: inspect the recorded PID/process
and transaction files before removing that exact lock after owner review. Never
remove transaction files or regenerate a wallet to escape an unknown outcome.

Use issuer/setup.cjs resume after restarting Codespaces, rather than the payment
helper: it mounts issuer configuration and disables first mint. The payment helper
does not retain issuer mounts. To return to the payment demo, stop the issuer
application and review unresolved issuer obligations before restoring the existing
payment start/profile procedure. A service health check alone proves neither mint
permissions nor reserve/supply reconciliation.

## Boundaries and retained obligations

- Rejected/expired/unsigned operations retain their pending simulated deposit
  liability. Unknown transactions retain the original hash and obligation. This
  batch implements an authorized unsigned refund/rescreening workflow under I04-A2.
  Refund intent fences signing immediately; two independent refund approvals
  authorize a deterministic simulated refund, then ledger-owned compensation
  and refund reconciliation. Rescreening retains the instruction deadline and
  earlier decisions, and requires two new issuance approvals. Expired instructions
  cannot be revived. SIGNED/attempted/unknown/reverted submissions are excluded
  from this unsigned recovery branch; retain their original hash and obligation.
  No SQL edits or replacement deposit stand in for refund evidence.
- A reverted mint records actual gas and retains the deposit obligation; no token
  liability or successful issuance report is invented. Unresolved prior issuance
  blocks another operation sharing the signer until reviewed reconciliation.
- Supply checking is deliberately conservative. Out-of-band minting, token
  movements during the pinned before/after observation or altered authority may
  defer completion and require investigation. No repair mint is automatic.
- Administrative key possession can bypass application deposit/approval policy;
  on-chain role/limit controls do not attest real fiat backing. Production custody,
  bank verification, legal backing and independent attestation remain I10.
- Operation-bound escrow, release and burn primitives are present and tested so
  this non-upgradeable token has a later redemption path. The burn role is not
  granted by setup. Redemption APIs, customer signing consent, approval/payout
  orchestration, payable accounting and redemption reconciliation are still I05.
- The Compose setup is non-root Linux/local only. The optional AWS_PRIVATE_DEMO runtime uses scoped Secrets Manager references rather than mounted signing files; no AWS deployment or public token issuance is enabled by adding this code. POSIX file modes still require connected Linux validation for local setup.

## Managed PostgreSQL fixture image source

The eight issuer-gate PostgreSQL integration suites use
public.ecr.aws/docker/library/postgres:16-alpine as a declared compatible
substitute for postgres, matching the existing DatabaseInitializationIT fixture.
This avoids Docker Hub's unauthenticated pull quota on CodeBuild's shared egress.
It changes only disposable test-container sourcing. Every database assertion and
the fresh, nonempty, zero-failure/error/skip report requirement remains mandatory.
If the mirror cannot be fetched, validation fails rather than falling back to a
retained database or skipping Docker tests. Run a new exact-source validation
attempt after a published fix; do not automatically restart the old failed build.
