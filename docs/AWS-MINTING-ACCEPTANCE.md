# AWS issuance acceptance intent (burning excluded)

Owner instruction: 15 December 2026. Minting is part of the requested AWS end-to-end
scope. Complete and validate its implementation before connected acceptance;
source presence is not a completed financial journey. Burning/redemption (I05)
is excluded from this phase. Existing ADR-018 authority, token identity, accounting,
simulation and original-hash recovery boundaries remain authoritative.

This document defines test scenarios. Current work/status and closure criteria
remain exclusively in docs/40-IMPLEMENTATION-BACKLOG.md under I03/I04/I06-I09,
A03-I1 and I04-A1. It is not a second implementation backlog.

## Scenario and financial meaning

Use the separate zero-opening-supply IDEMOUSD token on an explicitly identified
private Besu network. A qualified simulated deposit of USD 100,000 may authorize
100,000 IDEMOUSD at the agreed demonstration valuation only after the actual
contract/application operation and supply limits have been reviewed to allow it.
Existing example limits of 100/1000 must not be silently raised or bypassed.
Use a smaller bounded initial verification if the approved limits remain smaller.

The fixture in scripts/seed-issuer-customer.sql creates only the fictional
Customer A reference record. It creates no payment account balance, bank deposit,
issuer reserve journal, token allocation or financial instruction. Repeat execution
preserves the existing customer and rejects an inactive/wrong-type binding.
Do not run the separate payment seed as evidence of issuer bank funding.

The application records a confirmed SIMULATED deposit reference; no live bank
transfer is implemented by that confirmation. DEPOSIT posts Dr simulated reserve
cash / Cr pending deposit liability. Confirmed mint posts Dr pending deposit /
Cr outstanding token liability. It does not credit reserve cash a second time.
Token units and actual private native gas have their own balanced control books.
The existing DEMOUSD payment journey remains separate; this phase does not silently
substitute IDEMOUSD into its asset-bound execution and historical evidence.

## Preconditions and execution boundary

Deploy reviewed source through managed validation and scanned immutable images.
Prepare private Besu/persistent recovery, issuer-specific keys and authority,
contract/code/genesis/validator identity, exact approved limits, customer wallet
policy, explicit issuer memberships, owner migrations/permissions, private access
and UI/API authentication. Existing payment wallet addresses/roles must not be
silently promoted to issuer signing authority. Preserve prior application/chain data.

Start observer mode with first submission disabled. Readiness alone must never
record a deposit, provision a wallet, deploy a token or mint. Setup/gas/contract
operations need retained IDs/hashes and ensure/status behavior on reruns.
The API Gateway SCP restriction remains a real access blocker; do not work around
it through an unapproved topology. Live wallet/secret values never go in Git.

## Acceptance scenarios

| ID | Scenario | Required observable result |
| --- | --- | --- |
| MINT-01 | Observer startup | Correct network/code/roles/limits, zero opening supply for a new token; no first signing/broadcast |
| MINT-02 | Customer reference | Correct customer scope without a prefunded payment account or invented issuer reserves |
| MINT-03 | Qualified simulated deposit | One stable reference, immutable amount/identity, simulated label and balanced DEPOSIT journal |
| MINT-04 | Issuer authorization | Payment-only, wrong-customer and requester self-approval rejected; two distinct current issuer approvers required |
| MINT-05 | Approval and execution gate | Exact fingerprint/expiry/policy; approved instruction cannot first-mint while submission is disabled |
| MINT-06 | Actual controlled mint | One signed hash, one attempt, canonical successful receipt, exact mint events and supply/customer balance increase |
| MINT-07 | Issuer accounting | DEPOSIT, ISSUANCE, TOKEN_ISSUANCE and MINT_GAS journals POSTED; USD/token/gas balanced separately |
| MINT-08 | Reconciliation/export | Reserve/pending/outstanding/supply/customer delivery agree; scoped MATCHED report and reproducible evidence export |
| MINT-09 | Duplicate/replayed commands | Same operation/deposit/key cannot duplicate deposit, signature, supply or journals; changed replay rejected |
| MINT-10 | Changed or false evidence | Wrong recipient/quantity/code/chain/policy, removed log or fabricated receipt cannot qualify as a mint |
| MINT-11 | Restart/unknown outcome | Recover original hash without re-signing, blind rebroadcast or a second mint; unresolved obligations remain visible |
| MINT-12 | Screening/expiry/review | Rejected, unavailable or stale screening blocks mint; any recovery requires reviewed fresh authority and preserved deposit obligation |
| MINT-13 | Reverted mint | Actual gas accounted; no successful issuance/supply credit; simulated deposit liability retained |
| MINT-14 | Pre-mint refund/recovery | Only explicitly authorized evidenced recovery can settle a pending deposit; no SQL edits, second deposit or automatic remint |
| MINT-15 | Customer/role isolation | UI/API allowed and denied cases use real verified tokens; role removal before signing blocks execution |
| MINT-16 | Secret/signing boundaries | Scoped secret references, exact signer, private chain only; denied or corrupt secret fails without leaking data |
| MINT-17 | Isolated restore rehearsal | Retain contract/wallet identity, original hashes and books; restart creates no replacement token or duplicate economic effect |

Contract unit tests, disposable PostgreSQL tests and mocked RPC tests establish
different facts from a connected AWS run. Record executed versus unavailable or
skipped checks honestly. I04 recovery obligations and I09 connected evidence remain
required even though burning is excluded. No scenario is marked passed by this document.
