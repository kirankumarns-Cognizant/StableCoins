# Besu demo catalog preparation (B10-A2)

This explicit local/Codespaces setup preserves existing public customer records,
beneficiaries, wallets, balances and the original application configuration.
Remaining work is tracked in [the central backlog](../../docs/40-IMPLEMENTATION-BACKLOG.md).

## Inputs and prerequisites

Preparation uses retained deployment metadata and a protected snapshot of the
existing customer's effective workbench policy. It performs no RPC or database
operation. It does not create wallets, restart services, deploy tokens or enable
acceptance/execution. Node dependencies are the existing isolated Besu dependencies.

When Codespaces is running, obtain a fresh response from the existing authenticated
GET `http://127.0.0.1:8080/api/v1/payments/workbench` for the intended operator.
The following Bash example keeps the access token out of command arguments and
writes a new snapshot rather than overwriting a previous one:

```bash
cd /workspaces/StableCoins
umask 077
BESU_CATALOG_SNAPSHOT="$(mktemp .local/besu-network/workbench-catalog.XXXXXX.json)"
read -r -s -p "API access token: " BESU_CATALOG_ACCESS_TOKEN
printf '\n'
printf 'header = "Authorization: Bearer %s"\n' "$BESU_CATALOG_ACCESS_TOKEN" |
  curl --config - --noproxy '*' --fail --silent --show-error --max-time 20 \
    http://127.0.0.1:8080/api/v1/payments/workbench > "$BESU_CATALOG_SNAPSHOT"
unset BESU_CATALOG_ACCESS_TOKEN
chmod 600 "$BESU_CATALOG_SNAPSHOT"
```

Use a current API access token accepted by this application, not an ID token.
If curl fails, stop and resolve authentication/service availability; do not prepare
from its incomplete output. Never publish the snapshot: it can contain customer
and actor information. The helper retains only the validated customer/policy,
not the other catalog data. The file is operator configuration input, not proof
of authorization or a replacement for the API's verified membership checks.

## Prepare and review without enabling anything

```bash
node infrastructure/besu/demo-catalog.cjs prepare \
  11111111-1111-1111-1111-111111111111 "$BESU_CATALOG_SNAPSHOT"
```

Outputs, protected under `.local/besu-network/demo-catalog/`:

- `plan.json`: pinned chain/token/treasury/recipient, deterministic catalog IDs
  and the base/proposed policy.
- `application.properties`: a configuration candidate with acceptance disabled,
  the exact expected context/recipient, and the customer's existing public outcomes
  and providers plus TOKEN_WALLET and BESU-SIMULATED-PROVIDER.

The proposed policy retains the original maximum fee and approval count (at least
two), and receives a distinct version. Arrays are normalized so ordering alone
does not change the plan. These changes are not installed in the running app.
Other configuration and membership imports must be preserved when the candidate
is reviewed for staged activation under B10-A4. Compare against the current
effective policy before installation; an old snapshot must not override a newer
policy. Policy version changes require fresh review/approvals where applicable.

Repeating preparation with equivalent inputs reuses the same files without writes.
Different existing outputs are preserved and rejected. Do not delete a plan merely
to bypass a changed-chain/token/configuration warning; inspect the change first.

## Apply catalog records explicitly, then check

These commands require Docker, PostgreSQL with the payment-service migrations,
and the retained Besu network reachable through its existing operator RPC.
They verify the live retained chain/token before any database access.

```bash
node infrastructure/besu/demo-catalog.cjs apply
node infrastructure/besu/demo-catalog.cjs check
```

Apply creates missing records only: an active fictional corporate customer if
absent, a dedicated DEMO_SIMULATED_USD account with an initial **simulated**
100,000.00 USD balance, and a Besu DEMOUSD beneficiary using the existing
dedicated wallet address. Existing customer identity/name is preserved.
The account ID is stable for the customer/chain/token/treasury; the beneficiary
ID additionally binds the recipient. Changed intentional wallet generations are
not overwritten or deleted.

A single PostgreSQL transaction takes a customer-scoped advisory lock, inserts
with ON CONFLICT DO NOTHING, and verifies ownership, type, currency, status and
recipient. Conflicts roll back all new records. Repeat runs do not replenish a
spent balance or create another account/beneficiary. A recipient already recorded
under another ID is rejected for review. Check runs in a read-only transaction
and cannot provision missing rows.

The output reports the expected network/contract/recipient and observed simulated
USD balance without passwords, keys, raw database errors or membership contents.
Database credentials stay inside the PostgreSQL container. No queues, payments,
approvals, financial journals, token supply or wallet files are changed.

## Validation boundary

These records and a matching chain are prerequisites, not evidence of a completed
Besu payment. Configuration installation and activation, customer UI, approved
execution and end-to-end acceptance remain B10-A3 through B10-A6. The helper never
installs its candidate, enables workers or starts a stopped Codespace.

The actual SQL template has disposable PostgreSQL tests for repeat setup with
spent balances/public records, read-only missing-record checks, conflict rollback,
duplicate-recipient rejection and concurrent application. Execute them when Docker
is available:

```bash
bash services/mvnw -f services/pom.xml -pl payment-service -am \
  -Dtest=BesuCatalogConfigurationTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=BesuDemoCatalogPersistenceIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

A skipped Docker suite is not a pass. Retain fresh test reports as B10-A5 evidence.

## B10-A3 customer creation UI boundary

For the subsequent checked handoff from this candidate to mounted application
configuration, see [disabled configuration installation](CONFIGURATION.md). It
requires all private gates off, preserves the original and enables no execution.

The customer UI has a separate New Besu payment route at `#/payments/new-besu`. It reads authenticated creation options from `GET /api/v1/besu-acceptance/payments/options` and creates the confirmed instruction through `POST /api/v1/besu-acceptance/payments`.

The endpoint requires the local Spring profile, both existing flow/acceptance feature flags, verified PAYMENT_OPERATOR membership, configured account and beneficiary IDs, and the exact authorized customer and network/token identity. The generated configuration candidate now includes `app.besu.acceptance.source-account-id` and `app.besu.acceptance.beneficiary-id`.

Saved candidates produced by older tooling may lack these fields. Review and refresh them through the controlled B10-A4 configuration procedure before use; do not silently enable flags or overwrite retained private state.

Options availability is a configuration/catalog check, not an RPC or balance observation. Execution remains disabled. Missing configuration presents an unavailable state rather than substituting a public USDC instruction. DEMOUSD and native BESU_GAS amounts remain separate; USD funding is simulated.

The UI preserves uncertain creation requests for retry with their original body and idempotency key. Live end-to-end acceptance, browser rehearsal and operational activation remain B10-A4-A6 in the central backlog.
