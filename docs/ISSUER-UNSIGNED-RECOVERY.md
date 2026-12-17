# Unsigned issuer recovery (ADR-018 / I04-A2)

This implementation adds recovery for qualified SIMULATED deposits before any
mint submission has been signed. It does not implement burning, real bank
payments, automatic reminting or refund of a signed/unknown/reverted transaction.
Current acceptance status remains in the central backlog under I04-A2 and I04.

## Refund

A current ISSUER_OPERATOR requests cancellation/refund for the exact operation
fingerprint using a UUID Idempotency-Key. The supported reasons are
CUSTOMER_CANCELLED, SCREENING_REJECTED, SCREENING_UNAVAILABLE and
AUTHORIZATION_EXPIRED. The latter three must agree with the recorded evidence.
The request requires explicit simulated-refund confirmation and a qualified
DEPOSIT journal. It immediately prevents this operation from signing; there is
no automatic cancellation of the refund intent.

Two distinct current ISSUER_APPROVER subjects, neither the original issuance
requester nor the refund requester, approve the separate refund-request
fingerprint. Both approvals and the requesting operator's authority are checked
before the second approval creates one deterministic SIM-REFUND reference. This
is an explicitly labelled in-process simulator, not a bank instruction. Failure
rolls back the second vote and confirmation together. Repeated identical requests
and approvals do not create another refund; conflicting keys/bodies fail closed.

Payment-service owns the immutable request, approvals and confirmation. Ledger
retains the original DEPOSIT journal and appends REFUND: debit pending-deposit
liability, credit simulated reserve cash. The refund journal is bound to the
exact confirmation hash, contains no invented transaction hash/gas fee/token
movement, and is sealed against later edits/extra entries. Reconciliation requires
the exact qualified deposit, two approvals, confirmation and both journals, plus
coherent reserve/pending/outstanding books. It records a separate immutable
SIMULATED_REFUND_RECONCILED outcome. A balanced but incorrectly bound journal
cannot match. Future deposit capacity excludes a refunded operation only after
its refund reconciliation; its original deposit reference remains consumed.

The application and database signing/refund paths take the same operation-level
transaction advisory lock. A before-insert trigger also fences signing against
refund intent. If signing commits first, refund is denied. If refund intent
commits first, signing is denied. Any SIGNED, ATTEMPTED, SUBMITTED, UNKNOWN,
CONFIRMED or REVERTED submission is outside this recovery branch. Retain its
original hash, gas and deposit obligation for the existing I04 investigation path.

## Rescreening

An ISSUER_OPERATOR can request a new screening decision for a rejected,
unavailable or expired screening while the original instruction remains valid
and unsigned. A fresh approved screening cannot be silently replaced. One pending
review is allowed; replay retains the original request identity. Compliance owns
an append-only review row; the earlier screening is never overwritten.

The original amount, wallet, contract, deposit, policy and deadline do not change.
Each review requires two fresh issuer approvals bound to that review, even if the
same people approved an earlier decision. Pending or rejected/unavailable reviews
cannot mint. An expired instruction cannot be revived through rescreening; its
unsigned deposit can take the explicit refund path. A historical refund preserves
its original instruction/books when issuance limits or policy version change,
provided customer and asset identity still match; it does not reauthorize a mint.

## API and UI

All endpoints remain under /api/v1/issuer/issuances with existing verified-subject,
server-owned customer membership and issuer-role checks:

| Endpoint | Actor and body |
| --- | --- |
| POST /{id}/refunds | ISSUER_OPERATOR; Idempotency-Key, original fingerprint, reason, simulatedRefundConfirmed=true |
| POST /{id}/refund-approvals | ISSUER_APPROVER; refund-request fingerprint |
| POST /{id}/rescreenings | ISSUER_OPERATOR; Idempotency-Key, original fingerprint |

The existing issuer screen exposes only actions reported available by the
backend. Confirmation is tied to the selected evidence/actor. Uncertain commands
retain their request key; refresh and retry the same body. Exports include refund
requests/approvals/confirmation/report and screening review requests. UI checks
are additional safeguards; backend authorization remains authoritative.

## Deployment and validation boundary

Apply the additive owner migrations and refreshed table grants before enabling
this code. They add payment recovery/approval tables, compliance screening reviews,
refund journal type, refund reconciliation and a blockchain signing fence. They
perform no data seeding, refund, mint, burn or update of historical journals.
The bootstrap ownership inventory includes all new tables.

The issuer runner now requires eight fresh, nonempty, zero-skip Failsafe reports
(minimum74 database cases) and five explicit Surefire reports. PostgreSQL fixtures
use the existing ECR Public compatible image source. Local unit/frontend success
is not database, AWS or browser acceptance. Publish a new exact-source validation
build before deploying images; existing e839c6e images do not contain this recovery
increment. Keep issuer submission disabled until reviewed deployment and connected
acceptance. AWS Besu, secrets/roles, private application access and restart/restore
remain A03-I1/A03-WEB1/I04 acceptance gates, not claims made by this guide.
