# Disabled Besu catalog configuration handoff

This is B10-A4 engineering tooling under accepted ADR-016. It does not establish
private payment acceptance or enable customer execution. Current work and closure
criteria remain in the [central backlog](../../docs/40-IMPLEMENTATION-BACKLOG.md).

The demo catalog candidate and the application's mounted configuration are
different files. Preparing the catalog alone does not install its account,
beneficiary, policy or pinned context into payment-service.

## Boundary and prerequisites

The existing prepared application variable file must explicitly retain its public
mode, customer, paths and private chain identity. Every private capability must
be false. Older variable files without BESU_ACCEPTANCE_ENABLED treat it as false;
an ambient shell variable cannot supply the missing acceptance switch.

The protected demo-catalog plan and candidate must exactly match regeneration
from the retained manifest and policy snapshot. The target must be the recognized
base configuration, the exact disabled catalog candidate or the exact staged
configuration. Customized files are preserved and rejected for review.

Do not run installation during local source validation. When Codespaces runtime
acceptance is scheduled, first read the central SOP, inspect pending work/queues,
complete the applicable database gate and preserve all chain, wallet and database
state. Apply and check the catalog using [its procedure](DEMO-CATALOG.md).

## Explicit commands for that scheduled acceptance window

```bash
node infrastructure/besu/configuration.cjs inspect
node infrastructure/besu/configuration.cjs install --confirm-disabled-configuration
```

Inspection is offline and read-only. Installation rechecks the existing private
chain identity and performs the catalog's READ ONLY database check before changing
a file. It does not apply/seed the catalog, reserve funds, start containers,
unlock wallets or submit a transaction.

Installation acquires an exclusive installer lock, revalidates inputs after the
asynchronous checks, and preserves the original as
`application.properties.before-besu-catalog`. It writes a protected temporary file
and atomically replaces only application.properties. Existing backups must match
one of the recognized disabled originals; conflicting backups are never replaced.
An exact rerun still checks identity/catalog but does not rewrite target or backup.
An abandoned lock requires investigation rather than automatic deletion.

The installed acceptance property references
`${BESU_ACCEPTANCE_ENABLED:false}`. Installation never edits application.env,
enables this switch, changes public mode, or starts the application. The original
catalog candidate remains disabled and byte-for-byte unchanged. A successful
installation reports executionEnabled=false.

## Startup and resume controls

The application helper checks every retained private identity field, including
recipient and validators, and rejects unrecognized mounted configuration before
starting the chain or application. Acceptance creation requires the staged catalog
form; a base-only configuration cannot enable it. The existing local-profile,
verified customer/operator, exact identity and catalog checks still apply in Java.

Worker configuration is checked for dependencies before config/build/start/resume:

| Requested capability | Required support |
|---|---|
| Acceptance creation | Private adapter, workflow API and observation API |
| Observation API or receipt worker | Private adapter; observation remains independent of the workflow API |
| New reservation/funding workers | Funding owner, funding events, accounting, reconciliation and closure |
| First submission | Private adapter and receipt worker; funding owner/events, accounting owner/workers, reconciliation and closure owner/workers |
| Funding events or accounting workers | Accounting owner |
| Closure workers | Closure owner, accounting and reconciliation |
| Recovery workers | Recovery owner and accounting |

These are configuration checks, not replacements for fresh capacity, two independent
approvals, durable claim/funding acknowledgements, signed-transaction verification,
canonical receipts, balanced journals or reconciliation. Existing owners enforce
those rules at their transaction boundaries.

Resume forces acceptance creation, new reservation/funding workers and first
submission off for that invocation. It does not rewrite saved configuration or
authorize another network for a signed/unknown transaction. Other continuation
workers retain their explicit gates. Public configuration remains unchanged.
Stop remains available even when worker dependency combinations are inconsistent.

No enable action is supplied by the installer. The separate versioned activation
procedure below configures capabilities without starting processes. Deliberate activation and actual
authenticated approval-to-RECONCILED evidence remain the scheduled B10-A4/A5
acceptance window, followed by B10-A6 rehearsal and separate public regression.

## Versioned capability activation (B10-A4)

Pull the reviewed source revision before using this helper. Do not reproduce
inline environment-edit scripts. These commands configure this local/Codespaces
environment only; AWS requires its own reviewed deployment adaptation and secrets.

```bash
node infrastructure/besu/activation.cjs inspect
node infrastructure/besu/activation.cjs funding --confirm-private-demo
node infrastructure/besu/activation.cjs execution --confirm-private-demo
```

Run these as separate operator steps, inspecting each result. Inspection is
offline/read-only. Funding configuration enables reservation, simulated funding,
receipt observation, accounting, closure and reconciliation support while leaving
first submission false. Execution configuration additionally sets first submission
true; it requires the funding profile first. Recovery switches stay false in both
profiles. Acceptance creation remains scoped by the existing catalog and API gates.

Each configuration action verifies the retained live chain/token identity and
read-only database catalog through the existing catalog check. It requires exact
staged properties and a recognized capability profile, shares the installer lock,
rechecks protected inputs after asynchronous reads, preserves a protected unique
backup and atomically replaces application.env. The funding profile created by the
earlier inline command is recognized; repeating it performs checks without a rewrite.
Unknown/custom capability combinations and implicit downgrades are rejected.

The helper never starts Docker, unlocks a wallet, edits a payment, changes a quote,
extends a deadline, releases a hold or signs/submits a transaction. After a deliberate
configuration change, application.cjs start applies it and workers can act on existing
eligible work, not only the payment currently visible in the browser. Review private
claims, funding, reservations, signed submissions and public pending work before
starting. Complete configuration/startup/readiness before preparing a new short-lived
quote. For the normal demo: operator intent/readiness/quote, first independent
approver acceptance/approval, second independent approval, then operator execution.
The execution request is made once; workers continue it under fresh backend checks.

An expired claim cannot be refreshed by replay or replaced on the same payment.
Do not delete it or extend its quote. Absence of funding, liquidity and submission
rows permits preserving that historical request while considering a separate new
payment under the existing creation rules; it does not implement cancellation or
make the old claim reusable. Audited terminal handling remains B10-A10. A funded,
pinned, signed or unknown transaction needs its own reviewed recovery path.

Configuration success is not runtime acceptance. Verify actual transaction receipt,
per-asset journals and RECONCILED under B10-A5/A6. Never run this helper with a fake
local profile in AWS to bypass the current deployment boundary.

## CLI circular-import startup failure

If startup warns about a non-existent `PROPERTIES` export inside a circular
dependency and reports `BESU_APPLICATION_OPERATION_FAILED`, preserve all installed
configuration, backups and chain state. The application helper must publish its
exports before invoking its CLI; otherwise the configuration/catalog imports see
an incomplete module. Pull the corrected helper and rerun `application.cjs start`.
This tooling-only correction requires no image rebuild, configuration reinstall,
wallet generation or chain reset. Capability flags retain their saved values.
