# Expired unsigned recovery: Codespaces validation

ADR-017 is accepted for implementation. This change is default off and is a
validation checkpoint, not completed connected acceptance. B10-A10/A11 remain
open. It applies to funded, pinned executions with expired quote and delivery
deadlines and no signing/submission evidence. It does not implement minting,
redemption or abandonment of an unfunded claim.

## Test first

Preserve any local edits before pulling. From `/workspaces/StableCoins`, use
`git pull --ff-only --autostash origin main`; stop and inspect if Git reports
conflicts. Do not discard the owner's knowledge notes or untracked files.

Confirm Java 21 and a reachable Docker daemon:

```bash
java -version
docker info --format '{{.ServerVersion}}'
```

Run the focused Java unit tests and PostgreSQL integration suites. Testcontainers
creates disposable PostgreSQL containers; this command does not start the
application or operate on the existing payment database. First execution may
download Maven dependencies and `postgres:16-alpine`.

```bash
bash services/mvnw -B -ntp -f services/pom.xml \
  -pl payment-service,blockchain-service,settlement-ledger-service -am \
  '-Dtest=BesuCancellation*Test,BesuSubmissionServiceTest,PrivateSettlementApplicationTest' \
  '-Dit.test=BesuCancellationPersistenceIT,BesuLiquidityPersistenceIT,BesuCancellationAccountingPersistenceIT' \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dfailsafe.failIfNoSpecifiedTests=false clean verify
```

Require `BUILD SUCCESS` and a fresh Failsafe report for each of the three named
integration suites, with tests executed and zero failures, errors or skips.
Unit success or compiled integration classes alone do not satisfy this gate.
These are owner persistence tests, including concurrency and rollback; external
owner proofs use fixtures. Full distributed recovery acceptance remains separate.

## After test results are reviewed

Do not activate or resume recovery solely because the command above passed.
Review the exact retained obligation and the three-owner runtime sequence first.
The versioned configuration action is
`node infrastructure/besu/activation.cjs cancellation --confirm-private-demo`.
It checks identity/catalog and configures only the local cancellation profile;
it does not start processes or authorize a recovery. Follow the central SOP for
retained-state checks and service startup. The cancellation profile disables
new funding and first submission. All three service migrations must be present
before a recovery request is made.

The implemented UI path, once enabled and validated, is:

1. `demo-a-operator`: open the retained payment, then **Execution journey**.
   Review the exact execution, enter a reason, select the recovery confirmation
   and click **Request expired payment recovery**.
2. `demo-a-approver-one`: open the same payment and recovery request, verify its
   fingerprint and reason, select the confirmation and click **Approve recovery request**.
3. `demo-a-approver-two`: independently inspect and approve the same request.
   The requester cannot approve and both approvers must be distinct.
4. Inspect recovery progress. Workers fence signing, preserve and selectively
   redeliver original eligible events, append balanced compensation, restore the
   exact simulated USD principal once and acknowledge capacity release.
5. Require immutable completion evidence and payment **CANCELLED**. This outcome
   is not a confirmed token delivery or successful payment reconciliation.

Never extend quote expiry, delete the claim, edit balances, manually release the
pin or reset all failed events. A new payment requires a separate instruction
after the retained obligation is resolved.
