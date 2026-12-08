# ADR-018: Private Besu issuer lifecycle with simulated fiat reserves

Status: ACCEPTED for implementation by owner on 8 December 2026 ("lets start building the current intent of minting and burning there after"); the requested functional walkthrough precedes code work. Runtime setup, deployment and financial operations still require their explicit controls.
Date: 2026-12-08.
Backlog: I01-I09; external providers remain I10, broader asset tokenization P04.
Amends: ADR-016's fixed-supply exception additively and ADR-015's accounting boundary for a separate issuer book.
Preserves: existing DEMOUSD, public test USDC, all wallets, payments, journals and private chain state.

## Context

The private payment happy path and expired funded/unsigned recovery have connected
evidence. They transfer existing DEMOUSD; they do not implement deposit-driven
issuance or redemption. ADR-016 deliberately prohibits privileged later minting
on that token. AGENTS.md section 17 requires an accepted architecture decision
before implementing a different issuer model. Remaining payment negative,
quorum/restart and public regression checks remain tracked independently.

## Proposed bounded decision

Implement an additive local-private issuer demonstration using the existing six
services, React/TypeScript, Java 21/Spring and Solidity/ethers foundations.
There is no new business microservice, public deployment, real bank connection,
regulated-status claim, external custody connection or generic RWA platform.
Fiat deposits, reserve cash, screening and payouts are explicitly SIMULATED.
Contract operations, authorization, persistence, audit and journals are real PoC
behavior. Live providers require separate connected acceptance under I10.

### 1. Token and custody identity

- A new non-upgradeable ERC-20 contract, proposed name `Besu Issuer Demo USD`,
  symbol `IDEMOUSD`, six decimals and zero opening supply. Its identity is always
  qualified by network, genesis, chain, contract and runtime code hash.
- Existing DEMOUSD and public USDC retain their identities, behavior and history;
  no migration, supply relabelling or deployment-per-operation is permitted.
- Dedicated issuer administration, mint/burn authority and customer wallet
  credentials; no implicit reuse of existing payment signing authority. For the
  PoC, customer wallets use an explicitly disclosed server-custodied encrypted
  keystore adapter; customer application consent is required before signing.
  Keys never enter the database, browser, logs or Git. Institutional custody is I10.
- Nonce ownership and submission locking apply across all operations sharing a
  chain and signer, not separately per token. Role provisioning and gas allocation
  are explicit setup operations with retained evidence, not silent startup work.

### 2. Authority and token restrictions

- New explicit customer-scoped issuer operator, issuer approver, customer and
  issuer administrator permissions; existing payment membership grants none of
  these automatically. An issuer operator requests work; two distinct current
  issuer approvers approve the exact operation; requester self-approval is denied.
- Contract mint, burn, pause and wallet-policy administration use separated,
  least-privilege roles. Business approvals are enforced by services; possession
  of a contract role alone does not prove a qualified deposit or two approvals.
- Token-level eligible-wallet checks, blocklist/freeze and emergency pause cover
  transfer, transferFrom, mint, custody movement and burn. Pause blocks token
  movement, including cancellation release, until controlled recovery/unpause.
- No privileged arbitrary customer-wallet seizure or unrestricted public burn.
  Administrative role changes, restrictions and emergency recovery are audited.
- Define immutable operation identifiers/fingerprints on privileged mint and
  redemption transitions so duplicate commands cannot repeat economic effects.
  Application screening, per-operation/cumulative limits and expiry must be
  revalidated before signing; document which controls direct calls can bypass.

### 3. Issuance workflow

1. Record a unique qualified simulated deposit reference and reserve/pending-deposit journal.
2. Screen the customer and network-qualified wallet; reject stale/rejected/unavailable decisions.
3. Request issuance binding deposit, quantity, wallet, token, policy and deadline.
4. Obtain two independent issuer approvals and atomically consume deposit capacity once.
5. Persist signing/nonce identity, submit once and verify successful canonical mint
   receipt, zero-address Transfer event, exact recipient and supply increase.
6. Mint directly to the approved customer wallet; no second distribution mint.
7. Post issuer liability and token-unit control journals, actual gas, reconcile
   deposit/reserve/supply/customer delivery and complete only against exact evidence.

Rejected pre-mint operations retain a visible refundable deposit obligation until
an authorized simulated refund is evidenced. SIGNED/attempted/unknown outcomes
retain obligations and are resolved against the original hash; never mint again
because a request or worker timed out.

### 4. Redemption workflow

1. The customer requests redemption; screen wallet, quantity, limits and consent.
2. Obtain two independent issuer approvals for the immutable operation.
3. An operation-bound custody function, signed by the customer's authorized wallet,
   locks the exact tokens in contract escrow with an immutable customer/quantity
   record. Direct untracked transfers to escrow are rejected.
4. Authorized burn can destroy only that operation's locked balance once. Verify
   the exact successful burn receipt, Transfer-to-zero event and supply decrease.
5. Record the redemption payable, then issue an idempotent simulated payout with
   a stable reference, bounded retry/status inquiry and an explicit unknown state.
6. Settle the payable and reconcile token supply, reserve movement, custody,
   payout and actual fees before reporting completion.

Before burn, authorized cancellation releases only the operation's locked tokens
to its recorded customer, subject to token restrictions; it cannot race a burn.
After burn, payout failure/unknown retains the payable and cannot trigger another
burn, automatic remint or invented successful payout. Frozen/paused cancellation
stays blocked until separately authorized administrative resolution.

### 5. Separate issuer accounting and precision

Use versioned issuer-specific accounts and immutable balanced journals. Never
reinterpret historical payment CONTROL entries as issuer cash or reserves.

| Issuer USD event | Debit | Credit |
|---|---|---|
| Qualified simulated deposit | Simulated reserve cash | Pending deposit liability |
| Confirmed mint | Pending deposit liability | Outstanding token liability |
| Confirmed burn | Outstanding token liability | Redemption payable |
| Confirmed simulated payout | Redemption payable | Simulated reserve cash |
| Authorized pre-mint simulated refund | Pending deposit liability | Simulated reserve cash |

The initial scenario uses an explicit one-USD-per-token demonstration valuation,
no interest, FX or USD service fee. Issuance/redemption quantities must be whole
USD-cent equivalents; six-decimal transfers may leave dust that stays outstanding
until aggregated into a redeemable quantity. No silent rounding or dust deletion.
Token-unit memorandum/control postings balance independently of USD; BESU_GAS
fees retain their own actual-receipt-based control book and signer identity.

At a coherent completed checkpoint, simulated reserve cash equals pending-deposit
liability plus outstanding token liability plus unpaid redemption payable.
Outstanding token liability corresponds to confirmed token supply at the agreed
valuation, including escrowed unburned tokens. Signed/unknown and unposted receipt
boundaries are explicit pending reconciliation items, not fabricated balance fixes.
Custody balances and issuer token-unit controls are distinct from USD backing.

### 6. Ownership, APIs and evidence

Payment-service owns issuer operation/customer/deposit/payout orchestration;
compliance-quote-service owns labelled screening; blockchain-service owns signing,
nonce/custody submission and verified chain evidence; ledger owns postings;
reconciliation-service owns comparisons. Reuse adapter boundaries without
presenting a simulated payout as Visa or real banking. No cross-owner writes.

Use distinct issuer operation IDs/state machines rather than fake payment rows.
Issuer events retain eventId, eventType, eventVersion, correlationId and timestamp,
add mandatory operationId and retain a nullable paymentId field when no payment
is linked. This additive non-payment envelope must be documented and validated
alongside the repository event contract upon acceptance; payment events remain
unchanged. APIs require idempotency keys, exact fingerprints and customer scope.

Role-appropriate deposit/mint, balance/custody, redemption/burn, treasury and
exception views show recorded actors, stages, simulation labels and exported
transaction/journal/reconciliation evidence. General explorer deployment is optional.

### 7. Delivery batches and acceptance

- Batch 1: agreed design, issuer contract/controls, screened deposit/approvals,
  complete mint/customer-delivery/accounting/reconciliation UI/API and tests.
- Batch 2: customer custody, burn, simulated payout, accounting/reconciliation,
  cancellation and payout-failure recovery UI/API and tests.
- Batch 3: cross-lifecycle/security/operational acceptance and documentation.

Use an isolated pinned Hardhat toolchain with compatible Solidity/OpenZeppelin
versions verified before installation. Include contract unit/invariant/access,
restriction and applicable reentrancy tests, real PostgreSQL migrations/concurrency/
rollback, exact-precision/idempotency and cross-owner failure/restart tests.
Custody-versus-burn/cancellation races and unknown mint/burn/payout outcomes must
not duplicate supply, payout or release. Reconcile injected mismatches visibly.

Finish local code, available tests, docs and publication before a bounded Codespaces
validation batch. Docker-dependent checks and retained-Besu deployment execute
there with collected logs. Default-off capabilities require separate explicit
activation; acceptance of this ADR does not itself deploy a contract, provision
keys, grant roles, mint/burn, move funds or reset existing state. Retain legacy
payment/public-path regression and an isolated restore rehearsal.

## Owner acceptance and execution boundary

Owner accepted proceeding with this additive issuer/custody/accounting design
under I01-I09 on 8 December 2026 after the funding clarification. A different
custody model, backing promise, provider, token identity or approval policy
requires revising the design before implementation. This acceptance authorizes
local implementation batches, not live deployment, role provisioning, key
generation, mint/burn or external financial operations. The owner's immediate
request is the functional/backend walkthrough of the completed payment demo.
