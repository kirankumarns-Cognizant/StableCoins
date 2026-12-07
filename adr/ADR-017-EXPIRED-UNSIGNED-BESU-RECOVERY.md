# ADR-017: Recovery of expired, unsigned private Besu executions

Status: ACCEPTED by owner on 7 December 2026 for implementation; individual live recovery still requires the implemented authorizations.
Date: 2026-12-07.
Backlog: B10-A10 (terminal recovery) and B10-A11 (retained-event delivery).
Amends: ADR-016 for the scoped recovery below; preserves ADR-004 and ADR-015.

## Problem

A private payment can commit simulated USD funding and pin treasury liquidity while its funding notification fails publication. If its quote then expires before signing, repairing transport does not restore current execution authority. The existing recovery path for a conclusively reverted transaction does not authorize cancellation of a funded, unsigned execution. Replacing claims, extending immutable quotes or releasing pinned liquidity manually would violate the existing controls.

Connected evidence and private execution identifiers belong in activity records, not this architectural contract. No assumption of on-chain failure follows from an absent submission row alone.

## Accepted decision

Add a default-off, authenticated, independently authorized cancellation/unwind workflow for expired private executions that are conclusively unsigned. Preserve the original payment and claim permanently. Completion means cancelled/unwound with simulated USD restored and qualified liquidity released; it never means token delivery, successful settlement or RECONCILED payment execution.

1. An operator requests recovery against the exact execution ID and fingerprint with an idempotency key and reason. Two distinct authorized customer approvers approve that recovery; the requester cannot approve it. These are separate from the original transfer approvals.
2. The blockchain owner establishes a durable cancellation fence under the same execution/signing locks used to persist signed submissions. Require an expired quote and delivery deadline, committed simulated funding, exact owner identity, and no signed submission, nonce allocation, broadcast attempt, unresolved transaction or verified receipt. Existing SIGNED, ATTEMPTED, UNKNOWN, SUBMITTED, CONFIRMED or REVERTED evidence is outside this workflow and must retain its dedicated handling. If signing wins the race, cancellation refuses. If cancellation wins, no current or future worker may sign that execution.
3. Keep the PINNED commitment until the ledger and payment owners acknowledge the exact unwind. Retain the fence across crashes; incomplete recovery remains visibly pending and retains obligations.
4. Provide an exact-event redelivery mechanism for the original retained audit/funding notifications, with the previous FAILED status, retry count, error and payload fingerprint recorded append-only before any retry. Preserve event ID, correlation ID, payload and historical funding timestamp. Restrict replay to reviewed event types and exact identities; do not reset all failures. Delivery alone does not authorize signing or renew the quote.
5. The ledger owner validates the original committed funding event using historical funding authority, posts any missing original journals idempotently, then posts compensating entries linked to the originals. Corrections never edit or erase posted journals. The proposed unwind reverses the original simulated USD funding/conversion and DEMOUSD allocation only. It creates no token mint, burn, transfer or gas entry when no chain operation occurred. Final journal templates and account directions must match ADR-015 and pass per-asset balance checks before implementation acceptance.
6. The payment owner restores the exact recorded simulated USD debit once through a service-owned compensating record, under account/execution locks and linked to ledger acknowledgements. Do not double-count the account restoration and ledger compensation as two refunds. No real bank refund is represented.
7. Only after both owner acknowledgements may the blockchain owner release that execution's pinned capacity once. Publish append-only recovery completion evidence. Use an explicit cancelled terminal outcome whose exact state/event/API schema must be reviewed before coding; do not overwrite the historical funding, claim, quote or approval records.
8. A later transfer requires a separate newly approved payment with a fresh quote and delivery deadline. Never replace the unique claim or silently reuse the old transfer authority. Keep the old payment available for audit.

## Scope and alternatives

Reuse the six services, existing authenticated customer/role checks, transactional outboxes and idempotent owner APIs. No new microservice or automatic recovery activation. Local/Codespaces is the initial acceptance scope; AWS deployment requires its separate review. Disabling first submission during operational diagnosis remains useful but is not a substitute for the durable fence.

Rejected: quote expiry extension, deletion/replacement of the execution claim, direct balance updates, manual PINNED release, blanket FAILED-to-PENDING reset, and signing with expired approval authority. Preserving the current state without an unwind is safe as an interim operational hold but does not complete the payment lifecycle.

## Required acceptance before enabling

- PostgreSQL concurrency: sign versus cancellation, concurrent recoveries, duplicate approvals, duplicate event delivery, and account/journal/release races.
- Recovery after crash at every owner boundary; missing acknowledgements never free obligations or report completion.
- Deny foreign customer, requester-as-approver, repeated approver, wrong fingerprint, stale recovery approval, and every signed/attempted/unknown/receipt-bearing execution.
- Exact-event redelivery keeps original identity and failure audit; malformed or altered payloads are rejected. Replay after unwind cannot recreate available allocation or sign the cancelled execution.
- Prove one simulated account restoration, balanced compensating journals for each asset, one qualified capacity release and immutable historical evidence.
- Authenticated UI shows original payment status, recovery approvals, current recovery stage, remaining obligations and a precise terminal outcome. Publish code first, pull/test in Codespaces, then rehearse with retained state under explicit authorization.

## Consequences and approval

This adds financial recovery behavior and a durable cross-owner cancellation protocol, so it requires owner acceptance under AGENTS.md section 17 before implementation. Acceptance of this design does not authorize a particular live cancellation or event replay; present exact runtime evidence and approved recovery instruction through the implemented controls. B10-A10/A11 remain open until their closure criteria are met.
## Implementation detail recorded with owner acceptance

The terminal payment state is CANCELLED, with immutable completion evidence and BesuCancellationCompleted audit notification. Operator requests expire after 24 hours; two distinct customer approvers must approve and the signing fence must commit within that original window. After the fence commits, its historical authorization permits the remaining compensation steps to finish after a restart without renewing transfer authority. The original PINNED row remains immutable; a separate owner release acknowledgement removes its capacity commitment after validated compensation and account restoration. New controls are local-profile-only and default off. Accepted implementation permission does not enable those flags or cancel a particular live payment.
