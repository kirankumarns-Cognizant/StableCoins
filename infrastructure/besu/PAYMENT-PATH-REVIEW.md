# Besu payment-path review

Reviewed: 30 November 2026. Scope: the staged private payment path authorized by
[ADR-016](../../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md). This review
does not authorize customer activation or expand the fixed-supply DEMOUSD contract.

## Workflow and evidence boundaries

| Stage | Reviewed owner | Required behavior |
|---|---|---|
| Intent and network identity | ExplicitSettlementService; PaymentIntentService | Server-selected registry identity and immutable intent. Private creation retains BESU_PAYMENT_ACCEPTANCE_PENDING. No public USDC reinterpretation. |
| Quote and approval | SettlementPreparationService; RecommendationService; SettlementExecutionClaimService | Exact review/quote/version, current policy and compliance, at least two distinct eligible approvers, bounded validity and immutable execution claim. |
| Treasury capacity | BesuExecutionReservationService; BesuLiquidityStore | Serialized treasury reservations, fresh token and native-gas balances, claim recheck after waiting, pinned holds and receipt-block freshness floor. |
| Simulated funding | SettlementFundingService; SettlementClaimedFundingService | Same-customer active simulated USD account; debit, history, funding receipt and outbox commit together. Replay does not debit again. |
| Signing and submission | BesuSubmissionService; BesuSubmissionStore; BesuSignedTransfer | Verify exact approved payload; persist signed bytes and attempt before broadcast. Treasury nonce scope spans token contracts. Uncertainty retains original hash and reservation. |
| Receipt confirmation | BesuBlockchainAdapter; BesuReceiptService | Bind canonical receipt, transaction, Transfer event and fees to the saved transfer. Receipt, terminal state and audit commit atomically. |
| Accounting and revert recovery | BesuAccountingService; BesuPaymentFailureService; BesuCompensationService | Separate simulated USD, DEMOUSD and BESU_GAS journals. Conclusive revert retains gas costs. Independently authorized control-position release does not automatically refund USD. |
| Reconciliation and closure | BesuReconciliationService; BesuPaymentClosureService | Compare exact owner evidence and journals. Only the matching current reconciliation report can close the payment as RECONCILED. |

Source directories:
[payment settlement](../../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/),
[blockchain Besu adapter and workers](../../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/),
[ledger Besu accounting](../../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/),
[reconciliation](../../services/reconciliation-service/src/main/java/com/cognizant/stablecoins/reconciliation/),
[shared evidence contracts](../../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/).

## Confirmed receipt-validation defect and correction

Both canonical-block reads compared the returned hash with the receipt's hash,
but did not compare the returned header number with the receipt's block number.
An inconsistent RPC response could therefore pass this portion of validation.

Four new regression cases supplied a correct hash with a wrong or absent number
on either the initial or final header read. All four failed against the previous
implementation because no exception was raised. Both reads now require a present
matching number as well as the expected hash, before a receipt can resolve funds.
No signing, retry, network-selection or public Base Sepolia code was changed.

This is response-consistency validation against the configured RPC trust boundary;
it is not independent cryptographic verification of validator signatures.

## Validation and limitations

Executed locally with JDK 21 on 30 November 2026: Maven compiled the selected
reactor and ran 522 tests in 28 focused classes across shared workflow contracts,
payment, blockchain, ledger and reconciliation. All passed; zero failures, errors
or skips. The four new regression cases were first observed failing against the
previous code (four failures, zero errors), then passed with the guard in place.

Ignored local evidence: .local/validation/besu-priority1-red.log and
.local/validation/besu-priority1-green.json / besu-priority1-green.log.
The red-run helper initially failed to count XML reports because of a filename
pattern error; the Maven log independently records all four expected failures.
The helper was corrected before the green run, which checks fresh XML reports and
requires every selected class to be present.

The review combines source tracing with focused unit tests. It does not establish
live PostgreSQL transaction behavior, Docker networking, customer UI operation,
real private-chain payments, restart recovery on that chain or current public
Base Sepolia regression. Earlier owner-supplied deployment evidence belongs to
the activity history; it is not evidence that this revision passed acceptance.

## Acceptance handoff

Current work and closure criteria remain in the
[central backlog](../../docs/40-IMPLEMENTATION-BACKLOG.md), particularly B07,
B09/B10, D02 and D06. This document is a review record, not another task queue.

The staged API and workers have default-off controls; private customer creation
still rejects with BESU_PAYMENT_ACCEPTANCE_PENDING. Existing UI/API code alone
does not provide completed private acceptance. B10 requires a reviewed staged
activation path and executed authenticated approval-to-reconciliation evidence.

When Codespaces access returns, preserve the existing pinned network, deployment,
wallets and pending transaction records. The next runtime observation is the
existing-state read-only preflight, followed by the backlog's staged acceptance
work and a separate Base Sepolia regression. Do not reset or redeploy merely to
resume validation. AWS deployment remains a later phase.

## 1 December 2026 addendum: controlled creation entry point

B10-A1 adds a separate local-only engineering acceptance route while retaining
ordinary private creation rejection. It resolves only server-owned configuration,
pins the exact customer/context/recipient, requires TOKEN_WALLET and a policy with
at least two approvals, and reuses PaymentService owner writes and replay rules.
The saved private intent identifies DEMOUSD rather than USDC.

This is not an RPC probe or execution switch. It cannot replace the subsequent
live observation, compliance, two independent approvals, reservations, signed
submission, receipt, accounting or reconciliation evidence. No Compose flags
were changed. Catalog/configuration, UI and end-to-end acceptance remain the
existing B10-A2 through B10-A6 items in the central backlog.

Sources: [acceptance gate](../../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/BesuAcceptanceGate.java),
[creation endpoint](../../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/api/BesuAcceptanceController.java),
[application boundary](APPLICATION.md).
