# Consolidated implementation and deferred-work backlog

Updated: 1 December 2026. This is the single authoritative register of unfinished
implementation, deferred product scope, validation gates and final deliverables.
README, activity status, delivery plans and runbooks link here. Their older dated
TODO/next-step statements are historical evidence, not competing work queues.

28 November 2026 clarification for E01: trace the observed spring-jcl/commons-logging classpath overlap through resolved dependencies (including shaded copies if necessary), apply the narrow justified dependency cleanup, and verify logging and affected tests. No direct commons-logging declaration was found in the service POM scan; its actual origin remains unconfirmed. Preserve the deferred enterprise-review order while Besu verification is running; do not manually delete cached jars or alter the active test run.

28 November 2026 evidence for D01: owner supplied full Java reactor BUILD SUCCESS at 2026-11-27T18:39:39Z, all nine modules successful, duration 19:43; final Visa suite reports 20 cases with zero failures/errors/skips. Await the final workbench result and fresh 19-suite database-evidence gate before closing D01. Separately retain a test-tool compatibility follow-up under D01 for the observed Java 21 dynamic Byte Buddy agent/class-sharing warnings: trace the requesting dependency and assess supported startup instrumentation when needed, without suppressing warnings or changing the active run. These warnings alone do not invalidate passing assertions.

28 November 2026 B09/B12/R08 evidence: isolated npm ci succeeded in Codespaces, but npm reports four vulnerabilities (1 low, 1 moderate, 2 high), pending advisory/path/applicability review under R08. Network state/manifest and default dedicated wallet directory are absent. Docker memory is 7.8 GiB, below the enforced 12 GiB setup/start floor; 8.2 GiB disk was free against the 6 GiB floor. Resize/recheck resources before provisioning. Do not bypass the resource gate, regenerate existing Windows wallets or force-update pinned packages. These observations do not close chain or credential acceptance.

28 November 2026 R08/B09/B12 update: targeted isolated Besu overrides now select tmp 0.2.7 under solc 0.8.30 and ws 8.21.0 under ethers 6.16.0, preserving direct versions and identical compiled contract artifacts. Local clean install/final audit report zero known findings; 30 Node tests passed, one existing Linux permission test skipped on Windows. Codespaces must install the published lockfile and repeat its audit/tests/compile. Broader R08 security/runtime review stays VERIFY. Owner now reports Docker memory 15.6 GiB after resizing; the memory prerequisite passes. Dedicated Codespaces wallets and network state remain to be provisioned and accepted under B12/B09; preserve earlier wallet generations and recheck disk before init.

28 November 2026 B09/B12/R08 evidence: Codespaces locked Besu install/audit reports zero known findings, all 31 Node cases passed without skips, and contract compilation succeeded. Dedicated Codespaces wallet pair unlocks and owner-only keystore files are verified; treasury password file remains absent. Live chain setup remains pending. The standalone wallet package build succeeded with tests skipped as requested, but shade output reports overlapping Netty classes alongside metadata resources; retain a scoped dependency-convergence review under R08. Packaging and wallet generation do not establish networking-path compatibility. Do not change the working utility merely to suppress warnings during setup.

29 November 2026 B09 update: owner container logs identify a fatal JNA native-library mapping failure under the temporary filesystem, with matching Netty noexec diagnostics. The isolated Compose mount now explicitly permits native code loading while preserving its size and other container restrictions. Local tooling suite: 32 cases, 31 passed, one Linux-only permission skip, zero failures. B09 remains VALIDATION REQUIRED: recreate existing containers without resetting chain/wallet state, verify sustained node operation, RPC, genesis pinning and subsequent network acceptance. B10 remains open; no live startup or payment acceptance is inferred from these tests.

29 November 2026 B09 follow-up: the owner RPC-node log separately rejects an empty domain during configuration parsing. New configs omit the empty CORS-origin list and retain default-deny browser access. An explicit existing-state repair backs up and atomically replaces only the exact generated legacy RPC config; unknown customization is preserved for review. Apply after stopping nodes and before container recreation; B09/B10 remain pending live runtime acceptance. Do not add a public Codespace hostname or wildcard RPC exposure as a workaround.

## How to maintain this file

- Record every new deferred decision here before ending an implementation turn.
  Reuse the existing ID when scope is the same; reference IDs from other files.
- Statuses: OPEN (implementation remains), IN PROGRESS, VALIDATION REQUIRED
  (code exists but acceptance is incomplete), DEFERRED (intentionally later),
  VERIFY (older finding needs current evidence), CLOSED (closure evidence linked).
- Preserve IDs and closed rows. Close only against executed evidence, with date,
  revision, tests/artifacts and limitations. Compilation is not runtime acceptance.
- An item may have several acceptance checks, but its status lives here. Detailed
  designs, commands and dated observations remain in their source documents.
- Do not copy ignored private handovers, passwords, encrypted wallet payloads,
  identity tokens or private environment values into this backlog.
- Accepted ADRs govern architecture. Future proposals below do not authorize a
  new rail, service, deployment or financial transaction by themselves.

## Current implementation order

Finish B01-B06, then B07-B10 in Codespaces with public-path regression. Complete
Visa wallet application integration V02 after its required asset/ledger contracts
are accepted and exercised. Stage B automatic multi-network routing B11 follows
Stage A private payment acceptance. Visa external API fidelity V03-V05 and broader
rails P01 remain deferred. AWS A01-A03 follows Codespaces acceptance.

A dated eight-dimension network comparison and sixteen-group issuer scope mapping are in
[the scope comparison](42-NETWORK-COMPARISON-AND-ISSUER-SCOPE.md). Those counts group
requirements; statuses and closure criteria remain exclusively in this file.

## Besu use-case completion checklist

Owner clarification, 26 November 2026: the intended Besu delivery covers all
seven capabilities below. Completing transfer-only Stage A (B10) is a milestone,
not completion of the expanded stablecoin lifecycle. Complete the existing private
payment path first, then the issuer lifecycle on Besu under I01-I09. Automatic
network selection remains B11 after B10; it does not substitute for issuer work.
The statuses and closure decisions remain in the referenced rows below; this
checklist groups their use cases without creating a second work queue.

1. **Minting â€” I01-I04, I08-I09.** Authorize an issuer, record a simulated fiat
   deposit, validate screening and mint the exact approved quantity to an eligible
   customer wallet. Prove unauthorized, duplicate, restricted-wallet and invalid
   amount requests cannot create supply; reconcile issued supply to simulated
   reserve records and immutable journals. A separately identified issuer token
   requires the I01 ADR; preserve existing fixed-supply DEMOUSD and public USDC.
2. **Burning and redemption â€” I02-I03, I05, I07-I09.** Accept an authorized
   redemption, establish token custody/lock or burn ordering, confirm the exact
   burn and perform simulated fiat settlement. Prove insufficient balance,
   restricted wallets, duplicate requests, rejected settlement and uncertain chain
   outcomes cannot cause duplicate burns/payouts or premature completion. Reconcile
   supply reduction, redemption liability and simulated reserve movement.
3. **Transfers â€” B01-B04, B07-B10; I02, I06, I08-I09.** Complete the independently
   approved private payment from the exact treasury to the approved beneficiary,
   with durable signing/submission, receipt and Transfer-event verification.
   Prove idempotent replay, restart recovery, insufficient funds, quorum/RPC loss,
   revert and unknown outcome handling. For the issuer token, also enforce agreed
   pause, wallet and transaction-limit policies. Never change chain after signing.
4. **Balance management â€” B02, B05-B06; I03, I07.** Query network/contract-scoped
   token and native-gas balances, held/pinned reservations and available capacity;
   expose issuer total supply and restricted/frozen status where applicable.
   Prove competing payments cannot overspend, conclusive outcomes resolve holds,
   uncertain outcomes retain commitments, and chain observations reconcile with
   asset-specific accounting without treating blockchain as the application ledger.
5. **Treasury operations â€” B01-B06, B08-B12; I03-I05, I07.** Complete dedicated
   credential provisioning, readiness/fee checks, approved liquidity reservation,
   nonce/signature ownership, submission/recovery, gas accounting and reconciliation.
   Add authorized issuer allocation, issuance and redemption operations after I01.
   Demonstrate repeatable start/stop/resume and per-step database/balance evidence
   through D06. Private development gas and simulated reserves imply no real USD
   backing; institutional custody remains the explicit later scope I10/A03.
6. **Compliance controls â€” B01, B09; I01-I03, I06, I08-I09.** Enforce operator,
   approver and issuer authorization; integrate labelled simulated KYC/AML/sanctions
   decisions, screening expiry and per-customer/operation limits. Implement agreed
   contract-level allowlisting/blocklisting, pause/unpause and emergency freeze,
   including role changes and denied-operation audit. Test restrictions across
   transfer, delegated transfer, mint and burn. Besu node/account permissioning
   does not replace token-level or business compliance controls.
7. **Blockchain transaction monitoring â€” B03-B06, B09-B10; I07-I09.** Track durable
   transaction identity, pending/submitted/confirmed/reverted/unknown outcomes,
   receipt/log identity, confirmations/finality and restart/redelivery recovery.
   Extend monitoring to mint, burn, pause/freeze, role and wallet-policy events;
   handle reorganization according to the accepted chain policy. Retain correlated
   audit evidence and reconcile exact token, gas, supply and reserve records.

Acceptance for this expanded scope requires executed Besu deployment and lifecycle
scenarios (I09), contract security/negative tests (I08), PostgreSQL concurrency and
rollback checks (B01/B02/D01), authenticated UI/API evidence (B07/D02), operational
documentation (D06/D07) and a separate public Base Sepolia regression (B10).
Compilation, unit tests, simulated screening or historical public success alone
cannot close the expanded Besu scope. Existing public functionality stays intact.

## Besu private rail

Source: [accepted ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[setup](../infrastructure/besu/README.md),
[runtime](../infrastructure/besu/RUNTIME.md),
[bindings](../infrastructure/besu/SETTLEMENT-BINDINGS.md),
[private quotes](../infrastructure/besu/QUOTE-DRAFTS.md),
[reviews](../infrastructure/besu/APPROVAL-REVIEWS.md).

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| B01 | IN PROGRESS | Durable execution-owner claim for exact canonical review/version, quote, preparation, instruction, independent acceptances/votes and current authorized identities. V16 claim code and unit regressions pass. The PostgreSQL persistence suite now has 13 cases, including the full payment migration chain through V17, JSONB replay, rollback/audit atomicity, concurrency, scoped foreign keys, immutability/integrity and the new execution projection. A further nine-case approval/claim IT exercises real JPA approval/decision repositories and the JDBC claim/audit store; only quote-owner reads use persisted fixtures. Both suites compile but have not executed because Docker/psql are unavailable locally. B02 adds the atomically written execution projection; claim alone grants no signing/submission authority. PostgreSQL approval/JPA/JDBC execution remains required for closure. |
| B02 | IN PROGRESS | Implemented the internal approved-claim to fresh Besu validation and atomic token/native-gas hold/pin/evidence boundary. Payment V17 projects exact execution material into the immutable owner claim; blockchain V9 stores immutable execution-time observation. READ_COMMITTED treasury locking, exact replay without RPC/lease renewal, current review/owner checks, fresh full execution-only fee coverage and rejection of partial prior reservations are covered by unit tests. Focused Java regression passed 153 tests on 26 November; full payment/blockchain/shared reactor then passed 745 tests with one optional model skip, zero failures/errors (16:20:57 Asia/Calcutta). The blockchain PostgreSQL suite now has 10 cases, including worker concurrency, competing capacity and hold/pin/evidence rollback; it compiled but is unexecuted. Complete B01 and real PostgreSQL cross-owner acceptance before closure. No HTTP/listener/customer activation or signing/submission; runtime wiring remains B08 and durable submission B03. Historical claims without the projection fail closed and are not backfilled. |
| B03 | IN PROGRESS | 27 November B08 adds a separately gated first-submission worker and explicit observation-only recovery API; saved SIGNED rows cannot first-broadcast through monitoring. Default-off behavior and restart use of one signature/hash are covered in the B08 focused/regression evidence.  26 November funding handoff increment: new signatures and first attempts now require FUNDED owner state, exact committed simulated funding/outbox proof and all three matching POSTED allocation journals, rechecked around slow RPC/signing work. Historical attempted/submitted recovery remains observation-only. See B08 validation and remaining integration gates.  Internal BesuSubmissionService now persists exact decoded signature/nonce/hash before a separately committed single-attempt marker and broadcast. V10 adds immutable signed material, unique treasury-scope nonce/hash, allowed submission transitions and append-only audit. Fresh owner/review/token/shared-gas checks precede signing and first attempt; retries recover the same hash read-only without re-signing, fee replacement, automatic rebroadcast or chain switching. Unknown/read failures retain PINNED funds; another signed treasury operation is blocked until the B04 receipt owner conclusively resolves it. Focused Besu tests passed 118; full payment/blockchain/shared reactor passed 773 with one optional model skip, zero failures/errors on 26 November at 18:43:53 Asia/Calcutta. Seven added PostgreSQL cases bring BesuLiquidityPersistenceIT to 17; all compile but none executed locally because Docker/psql are unavailable. Complete B01/B02 and PostgreSQL/live restart/timeout/unknown acceptance, then B04 reverted/final receipt integration and B08 runtime wiring before closure. No endpoint/listener/UI or customer activation is enabled. See settlement bindings for crash windows and conservative recovery limits. |
| B04 | IN PROGRESS | 27 November step 4 adds default-off conclusive-revert payment failure and explicitly authorized control recovery; runtime acceptance remains B06/B08-B10. 27 November B08 connects a default-disabled bounded recovery/receipt scheduler to the existing receipt owner; ledger continuation and payment-owner settlement/reconciliation closure are connected under B08; runtime acceptance remains pending. See B08 for current test evidence.  Internal BesuReceiptService now verifies the saved signed transaction against a canonical QBFT receipt, exact Transfer log and complete execution-only fees. V11 atomically persists immutable receipt, CONFIRMED/REVERTED submission and audit; the receipt resolves the historical pinned capacity commitment. Missing, invalid or unavailable evidence keeps capacity pinned. New balance observations must include every resolved receipt block; duplicate/restarted polling and terminal submission replay do not sign or broadcast. Five new PostgreSQL cases bring BesuLiquidityPersistenceIT to 22; they compile but have not executed because Docker/psql are unavailable locally. Focused Besu suite passed 145 tests; after the additional canonical-block-reread case, the full payment/blockchain/shared reactor passed 801 tests with one optional model skip, zero failures/errors, on 26 November at 19:17:29 Asia/Calcutta. Complete real PostgreSQL/live receipt/revert/restart acceptance and owner payment/outbox integration under B08, then B05/B06 journals/reconciliation, before closure or activation. No scheduler, endpoint or customer selection was enabled. Depends B03. |
| B05 | IN PROGRESS | 27 November step 4 adds an append-only, explicitly authorized DEMOUSD in-flight release with immutable source/actor/original/release linkage and deferred acknowledgement guard. Original USD/allocation/submission and gas journals remain POSTED. See B06/B08 for current regression and unexecuted PostgreSQL acceptance. 27 November B08 connects default-disabled ledger-owned discovery and submission/receipt continuation to the existing accounting service. Exact owner revalidation, ordering, replay and actual fee/revert semantics are retained; no owner payment closure is implied. Focused suite passed 73; full affected Java regression passed 1156 plus one optional model skip at 08:02:30 IST, zero failures/errors. Two new PostgreSQL discovery storage-fixture cases compile but have not executed. See B08 and docs/36 for acceptance limits. 26 November handoff increment: fundAndAllocate now rejects absent/mismatched payment-owner committed funding before posting. A default-disabled internal BesuFundingHandler validates the exact persisted qualified outbox command; the three immutable journals form the allocation acknowledgement for signing. The exact SIMULATED-BESU execution reference is supported alongside historical private evidence. See B08 for test evidence and runtime acceptance.  Implemented gated internal BesuAccountingService, separate adr016-control-v1 account mapping and ledger V9 migration. Simulated USD funding/conversion plus DEMOUSD allocation, saved-hash in-flight movement, exact successful receipt delivery and actual BESU_GAS fee journals use existing immutable balanced posting/locking. Every private journal retains canonical execution/chain/genesis/contract provenance; private token precision is six decimals and gas eighteen. Immutable receipt acknowledgement and confirmation/fee journals commit together; complete zero fees create no fabricated expense, and reverts post actual gas without successful token delivery or silent reversal. Existing public evidence serialization/fingerprint input is preserved. Full payment/blockchain/ledger/reconciliation/shared Java reactor passed 928 tests with one optional model skip, zero failures/errors on 26 November at 19:57:16 Asia/Calcutta; this includes 47 new private accounting tests and 126 total ledger tests. Eight new real-PostgreSQL ledger cases compile but have NOT executed because Docker/psql are unavailable locally; payment/chain reads in those ledger ITs are mocked. Execute migration/rollback/immutability/concurrency tests, then integrate the trusted payment-owner funding/debit and outbox commands under B08 and exact private reconciliation under B06; complete live/private/public acceptance under B09/B10 before closure or activation. No runtime migration, endpoint/listener/Compose activation, chain transaction or wallet change. Depends B04 and ADR-015/016. |
| B06 | IN PROGRESS | 27 November step 4 implements conclusive-revert failure and explicitly authorized CONTROL-book release under ADR-015/016. Shared BesuRevertEvidence verifies canonical execution, exact historical funding/allocation, REVERTED saved submission, QBFT receipt and complete actual fee accounting; UNKNOWN, successful or inconsistent evidence cannot authorize compensation. A current customer PAYMENT_APPROVER independent of the funding operator grants RELEASE_REVERTED_TOKEN_IN_FLIGHT for the exact failed execution/source hash. The ledger appends BLOCKCHAIN_REVERT_RELEASE linked to the original submission, preserving all original POSTED journals, simulated USD funding/conversion and actual gas; no USD refund, mint, transfer retry or successful delivery is implied. Payment stays FAILED. Exact current-source successful-settlement comparison and independent owner closure remain in place; reverted transfers never become MATCHED delivery. Full affected Java regression: 1256 cases, 1255 passed, 1 optional model skip, zero failures/errors at 2026-11-27T10:02:24+05:30. Six new PostgreSQL recovery guard/rollback cases compile but are unexecuted. Remaining closure criteria: execute real PostgreSQL migration/atomicity/immutability/concurrent replay plus actual cross-owner source validation and private revert/restart acceptance; expose the trusted authenticated recovery action/evidence through B07/B08; complete B09/B10 private/public acceptance. The three new ledger ITs use minimal foreign-owner storage fixtures and do not establish full cross-service acceptance. Customer funding disposition/refund is a separate accounting policy, not inferred by this in-flight control release. Details and dated evidence: docs/36 and settlement bindings. |
| B07 | IN PROGRESS | 27 November: staged customer-scoped private settlement API, DEMOUSD/BESU_GAS screens, exact review/quote acceptance and execution references, private receipt/ledger/recovery evidence, isolated application Compose overlay and protected variable-file/start/stop/resume helper implemented. The helper retains the explicitly selected public mode, verifies existing private chain identity, and suppresses private new funding/first submission on resume. Every private capability defaults off; new private instruction creation remains hard-gated pending acceptance. Frontend: 39 tests, production build and lint passed; lifecycle suite: 28 passed, one Windows permission-test skip. Authenticated API owner/controller checks: 12 passed. Remaining closure criteria: actual authenticated browser, Spring configuration/Compose binding, PostgreSQL owner transactions and complete private end-to-end acceptance B09 plus public regression B10. Operator guide: infrastructure/besu/APPLICATION.md. |
| B08 | IN PROGRESS | 27 November: steps 1-4 are code-integrated behind separate default-off gates. Canonical approved claims lead to fresh reservations and committed simulated funding/allocation; saved signing/submission and receipt evidence lead to ledger journals; successful settlement requires fresh exact evidence and independent current MATCHED reconciliation report before owner closure. Conclusive accounted reverts lead to atomic FAILED/history/audit/failure acknowledgement, followed only by explicitly granted source-bound control compensation. Payment V20 adds immutable failure/authorization records; ledger V10 links authorization, original/release journals and an immutable compensation acknowledgement, with a deferred guard blocking a generic unacknowledged release. Failure and compensation schedulers discover bounded canonical pages and delegate one owner transaction per item; no scheduler auto-authorizes recovery. BESU_RECOVERY_ENABLED and BESU_RECOVERY_WORKERS_ENABLED default false, as do existing private continuation gates. Focused first increment passed 44 tests; final full affected Java reactor: 1256 cases, 1255 passed, 1 optional model skip, zero failures/errors at 2026-11-27T10:02:24+05:30. All six added PostgreSQL recovery cases compile but did not execute. Step 5 staged application/UI and isolated lifecycle integration is now implemented under B07; final affected Java reactor: 1268 cases, 1267 passed, one optional model skip, zero failures/errors at 2026-11-27T10:59:41+05:30. Remaining: actual authenticated application/Compose acceptance and PostgreSQL cross-owner SQL/JPA-JDBC atomicity, migration, rollback and concurrency; live delivery/redrive/revert/restart acceptance under B09 and public Base Sepolia regression B10 before activation or closure. No runtime migration, wallet change, mint, chain transaction, deployment or customer activation. Base Sepolia remains the default. Logs and detailed boundaries: docs/36. |
| B09 | VALIDATION REQUIRED | Execute four-validator QBFT setup, genesis/token/code pinning, deployment/preflight and persistence checks on Docker in Codespaces. Verify permissioning, unauthorized-account rejection, validator loss/quorum failure and fail-closed readiness. Local source/unit checks and verified credentials are not chain acceptance. |
| B10 | OPEN | Provide and execute a reviewed staged acceptance/activation path without prematurely removing the private instruction hard gate; current UI code alone does not permit new private customer payments. 27 November acceptance tooling now requires 19 fresh Failsafe database suites, including all nine Besu persistence suites and Visa wallet persistence; suite-origin, duplicate, skip and source-inventory checks are implemented. Ordinary blockchain verify now selects BesuLiquidityPersistenceIT as well as the public treasury suite. Execute these checks in Codespaces; local tooling tests and Maven validation do not close database acceptance. Run complete authenticated private payment through two approvals, transfer, receipt, asset journals and reconciliation; collect per-step DB evidence and restart/duplicate/unknown recovery results. Run separate public Base Sepolia regression before activation. Requires B01-B09. |
| B11 | DEFERRED | Stage B measured/versioned multi-network signals and automatic policy choice: fees, availability, liquidity, expected latency, evidence quality/expiry and required outcome. Prove stale/no-eligible/unavailable cases and allowed preference changes. No cross-asset substitution or rerouting after signing/submission uncertainty. Begins after B10. |
| B12 | CLOSED | Closed 28 November on owner-reported Codespaces evidence: saved treasury/beneficiary keystores reopened (BESU_PAIR_VERIFIED), treasury password verified/saved (BESU_TREASURY_PASSWORD_VERIFIED_AND_SAVED), all three files regular/owner-only (BESU_CREDENTIAL_FILES_PRESENT), and git check-ignore printed all three protected paths. Status passwordVerified false is deliberate metadata-only behavior, not a failed unlock. Earlier Windows/public generations remain preserved. This closes credential provisioning only; live chain/payment acceptance is B09/B10. |

## Additional issuer-lifecycle intent captured 26 November 2026

Owner reconfirmed the full requirement on 3 December 2026: Solidity ERC-20 issuer mint/burn/transfer/balance operations, pause/unpause and wallet allowlist/blocklist/freeze, Java/Spring and ethers.js integration, qualified simulated deposit -> screening -> approval -> mint -> customer delivery, redemption -> authorized custody/burn -> simulated fiat settlement, issuer/treasury limits and reserve accounting, mint/burn/admin monitoring, custody/enterprise/screening adapter boundaries, Foundry or Hardhat automated/security tests, EVM deployment and architecture/API/contract/test/limitations documentation. Retain these requirements under existing I01-I10 and the full-lifecycle delivery sequence rather than creating a duplicate queue. ERC-721/ERC-1155 and a separate Quorum deployment require explicit additional use cases; they are not implied prerequisites for this ERC-20 issuer lifecycle. Current fixed-supply DEMOUSD/payment acceptance does not close issuer requirements. Owner requested finishing the current Besu payment demo first; resolve the expired execution claim and reproducible activation gap under B10-A10, then continue B10-A4/A5/A6 without bypassing freshness, funding, ownership or accounting controls.

The owner supplied a broader fiat-backed token lifecycle brief while Besu work
was continuing. These are additional requirements to assess and implement after
the applicable design decision; they do not describe existing functionality.
ADR-016 currently permits only a fixed-supply private DEMOUSD contract with no
later mint or redemption promise. I01 must precede conflicting contract changes.
The existing payment/Besu work continues under its accepted boundaries. External
fiat, reserve backing, KYC/AML and custody integrations must retain their explicit
simulation/integration-point labels until actually integrated and evidenced.

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| I01 | IN PROGRESS | Propose and accept the issuer-lifecycle and reserve-accounting ADR before code conflicts with ADR-016 fixed supply or ADR-015 payment CONTROL books. Define a separate issuer token and proposed zero opening supply, denomination/decimals, mint/burn authority, source-of-funds finality, redemption custody/burn/payout ordering, reserve and liability books, wallet/key ownership, limits, role/approval and emergency policies, deployment/upgrade/key-recovery choices and provider boundaries. Preserve existing DEMOUSD, all wallets and public USDC history; specify opening positions rather than relabel historical control entries as reserves. No real fiat backing or regulated status implied. Delivery sequence is in the full-lifecycle plan below. |
| I02 | IN PROGRESS | Implement the agreed Solidity ERC-20 issuer contract: controlled later mint, burn/redemption semantics, pause/unpause, wallet allowlist/blocklist and emergency freeze. Specify role separation, supply invariants, zero-address handling, privileged-operation events and exact behavior of transfers/approvals/mint/burn under each restriction. Depends I01. Existing constructor supply allocation is not an issuer mint workflow. |
| I03 | IN PROGRESS | Implement issuer/treasury Java Spring APIs and appropriate ethers.js tooling/SDK components inside the existing service boundaries. Cover issuance/redemption/admin operations, wallet onboarding and scoped token/gas/held/available balances, supply and operation status. Require verified customer/role scope, request fingerprints, exact units, approvals, limits, structured errors, durable operation IDs, signed transaction/nonce ownership and restart recovery. Define bank, custody, enterprise and screening adapters with labelled simulators/contract tests for the PoC; live provider integration remains I10. No new microservice by default. Depends I01/I02; accounting foundation I07 and screening I06 must precede live issuance. |
| I04 | IN PROGRESS | Implement fiat deposit -> screening -> independent issuer authorization -> controlled mint -> customer delivery -> receipt/accounting/reconciliation. Consume a qualified deposit reference once; record simulated reserve cash and pending-deposit liability before issuance. Rejected/stale screening or an unqualified/duplicate deposit cannot mint. Bind amount, wallet, contract and approvals; resolve mint only from exact confirmed chain evidence. Rejection/refund handling, concurrent/replayed calls, signed/unknown transaction recovery and gas costs must not create duplicate supply or reserve credit. Do not copy the legacy DEMOUSD opening allocation into issuer backing. Depends I01-I03/I06 and I07 accounting foundation; fiat/reserves remain SIMULATED absent evidenced live integration. |
| I05 | OPEN | Implement customer redemption -> screening/approval -> controlled token custody/lock -> confirmed burn -> simulated fiat settlement -> final accounting/reconciliation under I01 ordering. Define user authorization/allowance and supported custody model; an issuer role alone cannot seize arbitrary customer tokens. Reject invalid/insufficient/restricted/duplicate requests. Before burn, cancellation must safely release custody/holds; after confirmed burn, retain a redemption payable until settlement succeeds. Failed/unknown payout must not trigger another burn, premature completion, automatic remint or unapproved refund. Persist exact burn and bank/simulator references, bounded payout retry/status inquiry, gas fees and compensations. Depends I01-I03/I06 and I07 accounting foundation. |
| I06 | IN PROGRESS | Implement KYC/KYB status, AML/sanctions provider boundaries, expiry/re-screening and explicit pending/rejected/unavailable outcomes. Bind customer and network/token-qualified wallet onboarding to controlled allowlist/blocklist/freeze lifecycle. Enforce per-operation/customer amount and cumulative limits, authority separation, auditable privileged approvals and an explicit emergency pause/freeze and recovery policy. Evaluate direct contract calls and transferFrom as well as application transfer/mint/burn; decide which limits are on-chain versus application-only and disclose bypass boundaries. Screening and fiat stay labelled simulated unless actual provider evidence exists. Depends I01/I02; required controls precede issuance/redemption, rather than a final UI-only review. |
| I07 | IN PROGRESS | Establish issuer-specific immutable per-asset reserve, pending-deposit, issued-token/control and redemption-payable accounting under accepted I01 policy, with exact token/native-gas separation. Reconcile qualified fiat/simulator movements, supply, wallet/treasury balances, pending operations and paid/unpaid redemption obligations at coherent chain checkpoints; do not equate reserve cash with token supply during pending deposit/redemption. Extend durable chain monitoring/audit to mint/burn/pause/roles/allowlist/blocklist/freeze, correlated operation/event/transaction IDs, canonical log deduplication, restart/backfill and agreed finality/reorg handling. Exceptions require investigation and authorized correction, not mutation of journals or automatic creation of funds. Build the accounting/monitoring foundation before I04/I05 and complete their closure checks afterward. |
| I08 | IN PROGRESS | Establish Foundry or Hardhat contract unit/integration tests and basic security checks for agreed issuer contracts: access/authorization, privileged role changes, supply/amount invariants, business logic, pause/list bypass, relevant reentrancy/callback paths and integer/boundary conditions. Exercise negative cases and report tool versions/results/limitations; library reuse and compilation are not a security audit. Depends I01/I02. |
| I09 | IN PROGRESS | Deploy the separately identified issuer contract explicitly to retained local Besu without resetting legacy state. Verify roles, genesis, code hash, decimals and supply; execute authenticated UI/API deposit/mint/transfer/redemption/burn, admin/compliance, failed/unknown and recovery scenarios with exact database/chain/accounting evidence. Include customer balance views, treasury dashboard, issuer operations and exception visibility with role/customer isolation. Rehearse an end-to-end lifecycle from fresh documented prerequisites and an isolated restore. Extend architecture/OpenAPI/contracts/deployment/test-results/limitations and D06/D07; public testnet deployment/spend is separate and explicit, and Base Sepolia regression retains its own evidence. |
| I10 | DEFERRED | Planned connected-integration phase after functional issuer acceptance: select institutional custody/MPC/HSM, bank/settlement, screening and enterprise providers; establish access, supported jurisdictions/currencies, API/version/identity contracts and sandbox acceptance. Exercise signing-policy approvals, key/role rotation and recovery, authenticated deposit callbacks and payout inquiry, screening outages and correlated enterprise events, least privilege and reconciled failure recovery. PoC adapter interfaces and labelled simulators are delivered under I03/I06; live/sandbox provider connections close only with executed evidence, not interface stubs. Coordinate A03/E06 and AWS A01/A02/D11. Keep unavailable provider work explicitly open; encrypted files are not institutional custody. |

ERC-721/ERC-1155 remain the separate scope decision P02. Quorum framework
requirements are P03 below. Their appearance in the skills/framework list does
not establish that all frameworks and token standards are required deliverables.
## Visa simulation and external API compatibility

Source: [Visa architecture](07-VISA-SIMULATOR.md),
[wallet simulator](39-VISA-WALLET-SIMULATOR.md),
[ADR-003](../adr/ADR-003-VISA-SIMULATOR.md).
The current simulator uses the application's adapter contracts and internal HTTP
APIs. It is not a drop-in Visa Direct endpoint or a Visa-certified integration.

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| V01 | VALIDATION REQUIRED | Run wallet simulator PostgreSQL migrations, concurrent prefunding/reservation, arithmetic conservation, rollback, replay, decline and UNKNOWN resolution acceptance. Fiat pockets and calculated token provider/recipient simulation balances exist; persist exact before/after evidence and keep SIMULATED labels. Local Visa reactor previously passed 159 tests; database IT execution remains separate. |
| V02 | DEFERRED | Connect simulated wallet payouts to customer orchestration, approved quote/outcome, UI, application ledger and reconciliation. Exercise token/network-scoped capacity and beneficiary simulated credit end to end; provider success never substitutes for a real chain receipt. Resume after Besu quote/accounting contracts are exercised, per ADR-016. |
| V03 | DEFERRED | Visa Direct card AFT/OCT contract fidelity: select authorized/versioned reference contracts, map request/response/error bodies and status semantics, authentication/protocols, correlation/idempotency, status inquiry/notifications, timeouts and negative contract tests behind VisaPaymentAdapter. Owner agreed to defer this and continue Besu. Do not claim existing custom payloads match Visa APIs. |
| V04 | DEFERRED | Separately evaluate and map the applicable Visa wallet/stablecoin payout API. Card AFT/OCT compatibility alone does not establish wallet API compatibility. Confirm supported product, authorized specifications and simulator cases before implementation. |
| V05 | DEFERRED | Implement authorized VisaDirectAdapter and obtain sandbox access, credentials, provider verification/certification and reconciliation evidence if real integration is pursued. Current fiat and wallet payouts remain SIMULATED. Depends V03/V04 and external access. |
| V06 | VERIFY | Reconcile older proposed simulator endpoints/states with implemented contracts, especially cancellation, failure injection and status inquiry. Retain only evidenced gaps; do not reimplement capabilities already present in the later Step 8 or wallet simulator. |

## Demo, acceptance and final deliverables

Source: [delivery plan](21-AGENTIC-STABLECOIN-DELIVERY-PLAN.md),
[architecture](28-SOLUTION-ARCHITECTURE-AND-DESIGN.md),
[proof package](35-HACKATHON-PROOF-PACKAGE.md),
[SOP](37-DEMO-OPERATIONS-SOP.md),
[copy/paste walkthrough](38-COPY-PASTE-DEMO-WALKTHROUGH.md),
[activity history](36-POC-ACTIVITY-STATUS.md).

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| D01 | CLOSED | Closed 28 November 2026 for the reported Codespaces local verification run .local/validation/1795803467200-616589-verify/report.json on last-confirmed pulled source 5c5399d: owner supplied databaseGate PASSED, overall PASSED_WITH_SKIPS, LOCAL_ONLY and liveAcceptance false, completed 2026-11-27T18:39:41.829Z, following all nine Java reactor modules SUCCESS. Existing runner requires all 19 database suites with valid fresh integration evidence, no failed suites and no unexpected skips; its only allowed skipped class is RoutingAgentLiveTest. Owner summary reports one skipped suite without printing its case inventory; retain original reports. Focused Besu run separately passed 276 unit and 26 PostgreSQL cases with zero failures/errors/skips. This closes the local database gate only; live model D03, private chain B09, authenticated end-to-end/public regression B10 and security review R08 remain independent. Revalidate affected suites after future source changes. Detailed dated evidence is in activity status. |
| D02 | VALIDATION REQUIRED | Current-version authenticated UI/API walkthrough, independent operator/approvers, same-key replay, expired/superseded approval rejection and denied foreign-customer access. Prior public payment demonstrates a milestone, not every later regression. |
| D03 | VALIDATION REQUIRED | Actual configured OpenAI or Bedrock inference with permitted read-only tool trace, provider/model/usage and limits; deterministic ranking and fixture output are not an AI recommendation. Verify no financial/model approval authority. |
| D04 | OPEN | Complete second fictional customer and controlled simulated provider disruption demonstrations with comparable deterministic/model evidence, timing and cost measurements. Separate measured results, simulated inputs and commercial hypotheses. |
| D05 | VALIDATION REQUIRED | Preserve/export independently reviewable public receipt, exact Transfer log, fee components, per-asset journals and final reconciliation report for the successful public payment; verify bundle availability/redaction rather than declaring the transfer itself unimplemented. |
| D06 | OPEN | Extend the existing copy/paste SOP/walkthrough with the completed Besu branch and wallet-payout branch when activated: prerequisites, build/start/stop/restart, every state/DB query, expected balance movements, failures/recovery and receipt validation. Rehearse from clean documented prerequisites. |
| D07 | OPEN | Produce final StableCoins-Solution-Architecture-and-Design.docx from current Markdown/ADRs and actual evidence, including diagrams, contracts, security, data ownership, ledger, deployment, operations and limitations. Render and inspect every page. Markdown exists; final rendered Word artifact is not established. |
| D08 | DEFERRED | Complete published OpenAPI specification and contract checks for supported APIs; reconcile with implemented authentication, errors and idempotency. Original plan D7 explicitly deferred this deliverable. |
| D09 | VERIFY | Reconcile old delivery-plan checklist entries (wallet provisioning, identity setup, service tokens, account/Region selection, developer prerequisites and old test failures) with later activity evidence. Close evidenced items; retain only unresolved scope here. Do not use the historical 9/11 count as current acceptance. |
| D10 | VALIDATION REQUIRED | Conversation Word export validation: original chat messages/screenshots and available text attachments were exported on 26 November. Recover the two unavailable pasted-text attachments (message references 1565 and 1937 in the export) if available, and complete visual pagination review. Structural/text fidelity checks passed; packaged renderer lacked LibreOffice and native Word PDF/page-render attempts failed or stalled. This transcript is separate from the architecture deliverable D07. |

| D11 | IN PROGRESS | Whole-solution backup/recovery: owner selected S3 in us-west-2 on 27 November. Implement the [recovery design](BACKUP-AND-RECOVERY.md): verify AWS identity/authentication; provision private/versioned storage and least-privilege access; independently recoverable client-side encryption; inventory/preserve every wallet generation, secrets/configuration, correct Git history and uncommitted work; coordinated PostgreSQL, Besu identity/state and messaging checkpoint; Windows/Codespaces backup, failure reporting, scheduling/age monitoring and reviewed retention. Close only after independently restoring into an isolated environment and verifying chain/token identity, ledger/reconciliation and pending-transaction duplicate protection. The owner verified an authenticated assumed-role session. A separate retained/private/versioned CDK storage stack, Windows setup procedure and four storage assertions are implemented; TypeScript compilation, synthesis and all 19 infrastructure tests passed locally (full Jest rerun outside the sandbox). AWS deployment/permissions, scoped clients, encrypted captures, unattended authentication, monitoring and actual restore acceptance remain pending; no bucket, backup upload or restore was created. Preserve R07 retention boundaries; no automatic wallet cleanup. |

## AWS and later product scope

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| A01 | IN PROGRESS - AWS foundations | Owner authorized AWS test preparation and a dedicated VPC on 9 December 2026. Bootstrap success supplied; USD 2000/month project ceiling recorded. A01-N1 tracks the new network stage. Accepted Fargate/API Gateway/Aurora/EventBridge/SQS/CDK architecture remains; application runtime deployment, identity, alarms, DLQ and connected acceptance are pending. Existing IaC and bootstrap are not application acceptance. |
| A02 | IN PROGRESS | ADR-020 accepted on 18 December 2026. Implement the separate private EC2 hosting and validator/RPC setup under that decision; A02-H1 is the first host increment. Validate private networking, RPC authentication/authorization, permissioning, TLS, storage/backups, node identities, monitoring and quorum/recovery. Single-host demo is not institutional consortium resilience. Depends B10 and deployment design review. |
| A03 | DEFERRED | Validate deployed Secrets Manager/KMS/IAM credential delivery and rotation; avoid secrets in Git, config, logs or database. Institutional MPC/HSM/custody is a later production evolution, not a completed POC claim. |
| A04 | DEFERRED | Optional Kubernetes deployment evaluation, including Amazon EKS for AWS. ECS Fargate remains the accepted application deployment target under ADR-006; Kubernetes is excluded from the initial POC. Closure requires a documented decision to retain ECS Fargate or, if Kubernetes is selected, an accepted superseding ADR and updated repository contract before implementation, followed by deployment, security, persistence, recovery and operational acceptance evidence for the agreed scope. Recording this option does not authorize a platform migration. |
| P01 | DEFERRED | Future RTP/FedNow and ACH/Fedwire adapters behind scheme-independent payment interfaces. Define eligibility, settlement finality, evidence, failure handling and accounting before adding adapters. Do not assume these rails all run through Visa. Owner agreed expansion follows Besu. |
| P02 | DEFERRED | ERC-1155 / ERC-721: not implemented. Reiterated in the additional issuer brief on 26 November; confirm the business use case and whether these standards are mandatory deliverables or contextual skills. Closure requires an explicit scope decision: document that these standards are not required, or accept the applicable ADR and implement the agreed contracts, integration, tests and deployment evidence. This entry records the conditional gap; it does not authorize implementation or change the current ERC-20 scope. |
| P03 | DEFERRED | Quorum was named alongside Ethereum/Besu in the additional issuer brief. Determine whether it is an actual target or contextual framework experience. Any additional client/deployment scope requires a documented support decision, applicable ADR and executed compatibility/operations evidence; do not assume Besu testing establishes another client's acceptance. |

### P04: RWA tokenization intent - owner request, 8 December 2026

Status: DEFERRED. Record a future asset-tokenization extension after the current
Besu payment and stablecoin issuer-lifecycle priorities. Candidate assets include
bonds, gold, property interests, invoices and fund units; select the initial asset
and demonstration scope explicitly rather than assuming all five are committed.
Reuse existing service boundaries and stablecoin settlement foundations where
appropriate. Coordinate issuer/custody work I01/I03/I07/I10 and token-standard
decisions P02; neither a new service nor ERC-721/ERC-1155 is assumed necessary.

Requirements to define and then implement for the selected use case:

- The asset and the rights each token represents, including issuer obligations
  and the token's relationship to the underlying asset or claim.
- Asset verification, custody and the authoritative ownership record, including
  evidence sources and treatment of discrepancies or unavailable evidence.
- Issuance, investor eligibility and transfer restrictions, with appropriate
  roles, approvals, supply controls and idempotent operation handling.
- Valuation, income payments, maturity or redemption as applicable to the asset,
  including dated evidence and failure/recovery handling.
- Asset-specific accounting and off-chain/on-chain reconciliation, preserving
  immutable journals and distinguishing asset units from settlement tokens.
- Delivery-versus-payment if assets are purchased using the stablecoin, defining
  both settlement legs, finality, atomicity boundaries and incomplete outcomes.

Closure criteria: agree the chosen asset/rights model and applicable ADR before
conflicting architecture or contract changes; implement the agreed authenticated
UI/API, contract, accounting and integration boundaries; execute happy-path,
denied, duplicate, concurrent, stale-evidence and failure/restart scenarios with
correlated asset, chain, cashflow and reconciliation evidence. Label simulated
custody, valuation, registry and cashflow inputs explicitly. Completion for one
asset does not establish support for other asset classes or real-world ownership
and backing. This backlog intent does not authorize implementation, deployment,
real asset onboarding or financial transactions during the current demo.

## Enterprise foundations: review after current delivery

Owner direction, 26 November: preserve existing working implementation and
continue Besu. Consider the following at the end for reuse/refactoring where
needed. Audit existing implementations before proposing replacements. These
entries authorize recording the intent, not immediate framework/service changes.

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| E01 | DEFERRED | Inventory cross-cutting concerns and existing shared libraries/configuration/UI components; identify actual duplication and ownership boundaries. Propose incremental reuse only where it improves consistency without disrupting public/Besu/payment behavior. Preserve the six-service architecture; use an ADR if a boundary/platform change is required. |
| E02 | DEFERRED | Review reusable structured logging, correlation, redaction, audit and exception/error contracts. Keep diagnostic logs separate from durable business audit and immutable financial journals; verify authorization, retention, failure semantics and consistent safe API errors. Reuse existing implementations before refactoring. Owner clarification (1 December 2026): perform an application-wide exception-display review during final tightening. Display safe, actionable error text in existing inline message areas or banners where appropriate; no dedicated panel or right-hand-side placement is required. Retain useful error codes and correlation references, with authorization and redaction. Keep this broader review deferred while completing the insufficient-token-balance fix. |
| E03 | DEFERRED | Review reusable analytics/metrics and an app-corner model token-utilization display; reuse existing AgentReport inputTokens/outputTokens and provider usage records, using actual authorized provider usage and defined scope (run/session/customer), refresh behavior and unavailable/estimated labels. Distinguish model tokens from settlement tokens. Enforce customer isolation and avoid prompt/credential disclosure; surface monetary cost only with an explicit pricing basis. |
| E04 | DEFERRED | Evaluate reusable caching only for suitable reads, with explicit owner, key/customer scope, TTL, invalidation, observability and unavailable-cache behavior. Do not treat stale balance, approval, compliance, policy or receipt caches as fresh financial execution authority. Add caching only where justified by measured need. |
| E05 | DEFERRED | Review reusable notification contracts/adapters and existing event/outbox delivery: recipient authorization, preferences, templates, retry/DLQ, deduplication and status evidence. Notification success must not substitute for payment/chain/accounting evidence; external sending requires separately authorized setup. |
| E06 | DEFERRED | Review enterprise integration interfaces/adapters, authentication, versioning, idempotency, errors, retry/recovery and monitoring. Keep domain financial decisions in their owner services and simulated/external boundaries explicit. Define concrete integrations before implementing a generic integration framework. |
## Repository audit and retention work

Source: [25 November project audit](PROJECT-AUDIT-2026-11-25.md).
Findings below are not proof they remain unfixed today; recheck before changing.

| ID | Status | Remaining work and closure criteria |
|---|---|---|
| R01 | VERIFY | Audit A01: verify project Git root/remote and isolated publication checkout before publication. Ancestor repository risk was confirmed; never broadly stage this workspace. Close after a repeatable scoped publication procedure is verified. |
| R02 | VERIFY | Audit A02: services build-context .dockerignore and explicit root .local exclusion; inspect current files, preserve Maven inputs and validate all six image builds. |
| R03 | VERIFY | Audit A03: avoid stale emitted infrastructure JavaScript resolving instead of edited TypeScript; choose separate output/source resolution or enforced build-before-test, and verify CDK entrypoint/tests. |
| R04 | VERIFY | Audit A04/A05: check references to empty services/.vscode, retain significant dated diagnostic logs, review generated artifacts/prototype ZIP/archive usefulness. Make explicit retention decisions before deletion. |
| R05 | VERIFY | Audit A06: capture actual VS Code Problems entries and diagnostic source, correct project/import/classpath scope where needed. Folder colors alone do not establish build failure. Never edit dependency templates to hide diagnostics. |
| R06 | VERIFY | Audit A09: investigate Windows Git Bash timeout in scripts/demo/db-check.test.cjs and rerun target Linux/Codespaces suite; preserve diagnostics and determine cause before changing timeout. Audit recorded 131 passes and one failure, not an all-green suite. |
| R07 | DEFERRED | Review wallet provenance/backup inventory only if needed, with owner approval for any retention change. Preserve all intentional original/replacement/Besu generations and password history; no automatic deduplication, rename, overwrite or deletion. |
| R08 | VERIFY | Audit A08: current dependency/security review and runtime/container gates have not been established by the audit's successful local builds. Record scoped security checks and current acceptance evidence without calling the audit a comprehensive security review. |

Audit A07 is tracked by B01-B11; container/DB portions of A08 are D01/B09/B10.
No duplicate work items are needed in the audit itself.

## Completed milestones retained to prevent duplicate work

| ID | Status | Evidence and boundary |
|---|---|---|
| C01 | CLOSED | Session-reported public Base Sepolia payment PAY-7EC315B302DC reached CONFIRMED and RECONCILED; transaction 0xd3fb25b6dbd5eac9d2a4c1682c2dc7454450b2d027b0e02639fb56d3688c8e0e transferred 1 test-USDC. Historical successful execution; current-version regression and exported evidence remain D02/D05. See activity status and SOP. |
| C02 | CLOSED | Dedicated Besu pair and treasury password file verified locally on Windows on 26 November; both saved keystores unlocked and owner-only ACLs/Git ignore checked. No chain startup or Codespaces credential verification implied. See credential runbook and activity status. |
| C03 | CLOSED | Internal simulated Visa wallet payout engine and calculated provider/recipient before/after balance evidence implemented alongside existing fiat simulation. Prior Visa reactor run: 159 passed, zero failed/skipped. UI/customer integration, PostgreSQL acceptance and external Visa contract fidelity remain V01-V05. |

## Reconciliation of previous TODO sources

| Former source | Treatment now |
|---|---|
| Root README and docs/36 activity status | Entry points and dated observations; link here for remaining work. |
| docs/17 implementation plan and docs/21 delivery plan | Historical sequence/checklists; unfinished deliverables mapped to D/A items above. |
| docs/28 architecture and docs/35 proof package | Detailed design and acceptance definitions; closure tracked by D01-D09/A01-A03. |
| infrastructure/besu README/runtime/bindings/quotes/reviews | Technical implementation details; all outstanding gates tracked by B01-B12. |
| docs/07 and docs/39 Visa notes; session deferral | Simulator details and limitations; V01-V06 are the current queue. |
| Project audit findings A01-A09 | R01-R08 plus B/D cross-references; retain audit as a dated report. |
| Ignored .local/poc-status handovers | Private supporting evidence; never publish contents. Public backlog contains no secret payloads. |

No other authored file named backlog or TODO was found by the initial filename
scan outside dependencies, generated outputs and .local. Future discoveries must
be merged into this file, preserving their source and recording uncertain status
as VERIFY rather than inventing completion or reopening known completed work.


29 November 2026 B09 operator publication correction: configured host binding is inactive on the internal-only RPC network. Add an operator bridge to RPC only; validators remain internal and host publication remains loopback. Local 37-case tooling suite: 36 passed, one Linux-only skip, zero failures. B09 remains VALIDATION REQUIRED for runtime mapping, identity pinning and remaining network acceptance; B10 remains open. Do not reset or bypass payment gates.


29 November 2026 B09 owner evidence on 29e1bc6: Codespaces 37/37 tooling tests passed without skips; active loopback mapping confirmed; pin returned BESU_IDENTITY_PINNED without a transaction. B09 remains VALIDATION REQUIRED for token deployment, code/supply/balance/gas preflight, persistence and permission/quorum acceptance. B10 private payments and Base Sepolia regression remain open. K18 documents learning without creating a second task queue.


29 November 2026 B09 deployment evidence: owner recovery reports DEMOUSD_DEPLOYED at block 3518 with the original pending hash and verified fixed supply/code identity. B09 remains VALIDATION REQUIRED for balance/gas/block preflight, persistence and permission/quorum acceptance. Application integration remains NOT_ENABLED and B10 remains open.

30 November 2026 execution constraint for B09/B10: owner can run Codespaces commands on 1 December 2026 IST. Local review, targeted defect tests and D06 acceptance preparation can proceed using existing scope; remote preflight/live acceptance remains unexecuted. S3 upload alone is not an application runtime. A01-A03 remain deferred after Codespaces acceptance; no AWS environment switch or new resources were authorized by the illustrative S3 question. D11 backup readiness remains a separate existing item.
## 30 November 2026 - Priority 1 payment-path review evidence

B09/B10: local review and focused tests identified and corrected missing canonical
header-height checks during receipt resolution. Four regression cases failed
against the prior implementation; both reads now require matching number and hash.
Selected JDK 21 reactor compilation and 522 unit tests across 28 classes passed
with zero failures/errors/skips. Review record:
[Besu payment-path review](../infrastructure/besu/PAYMENT-PATH-REVIEW.md).
The specific receipt consistency defect is corrected and unit-verified; B09 remains
VALIDATION REQUIRED and B10 remains OPEN. No database/live payment/restart/public
regression acceptance is inferred. B07/D02/D06 retain the reviewed staged activation
and complete UI/API walkthrough requirements; BESU_PAYMENT_ACCEPTANCE_PENDING
remains enforced. AWS deployment and issuer lifecycle scope remain deferred.

1 December 2026 B09 preflight evidence: owner on b85b854 reports PRIVATE_CHAIN_PREFLIGHT_READY
against the existing genesis and DEMOUSD deployment, adequate one-token transfer
and gas capacity, and no submission. Five-node health and host RPC are observed.
B09 remains VALIDATION REQUIRED: negative permissioning/quorum and remaining
persistence acceptance are not established by preflight. B07/B10 private application
activation, complete payment/recovery acceptance and public regression remain open;
do not remove BESU_PAYMENT_ACCEPTANCE_PENDING. See dated activity evidence.

1 December 2026 B07/B10 startup defect: owner runtime identified permission denied
on payment-service's read-only protected Besu configuration mount. The isolated
overlay now maps its reader to the host non-root UID/GID, preserving mode 600 and
all private gates. New overlay regression fails before/fixes after; full local
tooling 38 tests: 37 passed, one existing Linux-only skip, zero failures. Codespaces
must run all tests and confirm payment/frontend health after container recreation.
B07 remains IN PROGRESS and B10 OPEN; runtime closure is not claimed. Base/public
Compose, Java code, images, wallet/password files and chain state were not changed.

1 December 2026 B07/D02 runtime evidence on 5b69402: owner ran 38/38 tooling
tests with no skips, configuration/start passed, payment-service and five peers
healthy, React ready, workbench PASSED 9/9 with expected 200 health and 401
anonymous/forged-token probes. The specific protected-mount startup defect is
resolved by observed container recreation/health. B07 remains IN PROGRESS and
D02 VALIDATION REQUIRED for authenticated operation; B09/B10 retain private-chain,
complete governed payment/recovery and public regression acceptance. No private
flags or instruction gate were enabled by startup. See dated activity record.

1 December 2026 B10 confirmed public-path error-handling gap: insufficient token
capacity can make gas estimation throw before treasury evidence is persisted,
leading to repeated SQS failures and generic PREPARATION_TIMEOUT instead of a
clear insufficient-USDC result. Implement typed, non-authorizing insufficient
capacity/failed-observation evidence and correct retry classification, preserving
unknown gas as unknown and retaining quote/approval/freshness gates. Do not invent
gas values, weaken transfer validation, fund automatically or rewrite historical
requests. Close against an insufficient-balance regression and adequate-balance/
RPC-failure checks, then affected public-path runtime acceptance. This is an
existing B10 regression finding, not a new rail or architecture authorization.

## Besu-only demo closure increments - owner priority, 1 December 2026

The owner requires a Besu demonstration and actionable application errors. Do not
substitute a public USDC demo for private acceptance. These are scoped children of
B07/B09/B10/D02/D06, not additional rails, issuer features or enterprise refactoring.

| ID | Status | Exact increment and closure criterion |
|---|---|---|
| B10-E1 | VALIDATION REQUIRED | Actionable capacity and request errors: capacity-first readiness records actual token/native balances and unknown gas as null when funds are insufficient; preparation records INSUFFICIENT_USDC before quote waiting or timeout; UI explains corrective action and retains code. Local Java compilation/92 tests and frontend 44 tests/build/lint passed. Runtime confirmation after deploying these sources remains; historic failed preparations are not rewritten. |
| B10-A1 | IMPLEMENTED; VALIDATION REQUIRED | Default-off, local-profile engineering POST /api/v1/besu-acceptance/payments now reuses authorized transactional payment creation, idempotency, history, outbox and immutable binding capture. Server gates require the named customer, configured enabled network, exact pinned context/recipient and TOKEN_WALLET; private intent records DEMOUSD, simulated funding and no fiat payout. Policy requires at least two approvals. Ordinary creation retains its hard gate; no runtime/Compose switches enabled. Local focused validation is recorded in activity history. Live PostgreSQL atomicity and Codespaces acceptance remain under B10-A5; reproducible catalog/configuration B10-A2 is next. |
| B10-A2 | IMPLEMENTED; VALIDATION REQUIRED | Added explicit demo-catalog prepare/apply/check tooling. A protected customer-policy snapshot produces stable customer/chain/token/treasury account and recipient-bound beneficiary IDs plus a disabled configuration candidate; public policy outcomes/providers are retained. Apply verifies live retained identity before a single locked PostgreSQL insert-and-validate transaction, preserves existing records/spent balances and rejects conflicts; check is read-only. No configuration is installed or workers enabled. Node and Java binding tests are recorded in activity history; five actual PostgreSQL cases are added for Docker/Codespaces execution under B10-A5. The catalog PostgreSQL suite is now mandatory in the strict verification inventory; actual Docker/PostgreSQL execution remains B10-A5. Compilation and inventory checks do not establish database execution. B10-A3 UI is locally implemented; controlled activation and live acceptance continue under B10-A4-A6. |
| B10-A3 | IMPLEMENTED; LOCALLY VALIDATED; LIVE ACCEPTANCE PENDING UNDER B10-A5/A6 | Added separate New Besu payment navigation and DEMOUSD/BESU_GAS labels; authenticated local-profile creation-options endpoint; designated customer/account/beneficiary and pinned network/token validation; exact positive amounts, confirmed intent and separate idempotency handling. Unavailable configuration prevents form creation; unresolved requests retain their original body/key. Existing private preparation/quote views remain separate from public USDC. Windows validation: frontend build/lint, 58 frontend tests including 9 creation safeguards and 5 rendering cases, and 65 focused backend tests passed across the recorded runs. Isolated tooling: 48 passed and one intentional Windows skip of Linux permission validation. No execution flags enabled. Live browser/payment acceptance and Linux permissions remain under B10-A5/A6; see activity history for evidence. |
| B10-A4 | IN PROGRESS; LOCAL SAFEGUARDS VALIDATED | Added explicit disabled catalog configuration handoff with retained backup, live identity/read-only catalog prerequisite, canonical configuration and full identity checks, worker dependency validation, and resume suppression of acceptance creation/new funding/first submission. Owner-executed Codespaces evidence on 2 December confirms the 20-suite strict database gate, retained identity/catalog checks and disabled STAGED_CATALOG installation. All 16 private gates remain false. First startup exposed a CLI circular-import failure before chain startup; the export-order correction now has real configuration/catalog loader regression coverage for start and resume (69 tooling tests passed; one intentional Windows permission skip). Connected application startup and controlled activation remain pending; pull the correction and retry start without rebuilding or reinstalling configuration. Local validation on 2 December: 588 focused Java tests, 67 isolated tooling tests plus one intentional Windows permission skip, and 16 strict database-inventory checks passed. The catalog PostgreSQL suite is now mandatory, not executed by inventory checks. Controlled activation must still demonstrate preparation -> captured readiness -> private quote -> two independent approvals -> claim/reservation -> simulated funding -> submission/receipt -> DEMOUSD/BESU_GAS journals -> reconciliation under B10-A5/A6. Close only after actual exact version/quote binding, sufficient/insufficient capacity, no first submission on resume and no chain change after signing; unit evidence is not live acceptance. |
| B10-A5 | OPEN | Execute Codespaces acceptance: fresh required PostgreSQL suites, authenticated operator and two approvers, a one-DEMOUSD payment, exact before/after balances, hash/receipt, balanced journals and RECONCILED. Exercise duplicate/restart/unknown/revert authorization cases and remaining B09 permission/quorum checks. Preserve a separate Base Sepolia regression requirement as a safety check, not the owner's Besu demo. Local unit tests do not close this row. |
| B10-A6 | OPEN | Publish and rehearse the Besu-only copy/paste SOP and bullet UI walkthrough using the actual accepted labels and commands. Include build/start/stop/resume, per-stage SQL, expected token/native/ledger changes, receipt evidence and actionable failure/recovery steps. Close only with a recorded rehearsal of that published revision. |

The demo milestone is the existing fixed-supply private DEMOUSD transfer lifecycle.
Mint/burn/issuer lifecycle, automatic rail selection and AWS deployment retain their
existing separate backlog scope; this list does not declare them completed.

AWS follow-up under A01-A03 (2 December 2026): the current Besu runtime explicitly rejects aws-dev and its engineering acceptance controller requires local. Codespaces flag edits are ignored environment configuration, not portable AWS enablement. Before AWS Besu acceptance, review the local-only boundaries, approved runtime/API authorization and custody/configuration adaptation, carry versioned non-secret configuration plus protected secret references through IaC, and validate deployed identity/state recovery. Do not bypass profile guards by using local in AWS. This remains deferred AWS work, not a reason to alter the accepted Codespaces setup.

### B10-A8: Owner snapshot deadline representation compatibility

Versioned activation follow-up under B10-A4, 3 December 2026: added activation.cjs inspect/funding/execution, explicit private-demo confirmation, recognized profiles, retained identity/catalog checks, shared installer lock, race rechecks, protected backup and atomic environment replacement. No process startup or financial mutation occurs in this helper. Funding keeps first submission false; execution requires funding first; recovery remains false. The earlier inline funding profile is recognized without rewriting it. Tests and connected activation evidence are recorded in activity history. Pull/test and connected adoption remain required; configured execution is not approved-to-RECONCILED evidence. B10-A10 remains open for audited same-payment expired-claim handling; preserving an expired claim does not require deleting it to create a separate instruction after checking for funding/holds/submissions.

Follow-up B10-A10 (OPEN; design review required): handle an expired private execution claim before signing without manual deletion or an unauthorized quote refresh. Observed PAY-5A1FA8CEDDDC claim 82ad1045-0d6a-4b6b-a90a-0f5e7b77025b remained COMPLIANCE_APPROVED after its review expired; no signed submission was recorded. Existing immutable/unique-per-payment claim constraints deliberately prevent replacement. First inspect payment_besu_funding, besu_liquidity_commitment, pinned reservation and submission/ledger evidence. Review an append-only terminal abandonment/cancellation and any safe successor-instruction design against ADR-016, service table ownership, concurrency, immutable history and independent authorization; propose an ADR amendment if needed. No direct SQL claim deletion, expiry extension or pin release is authorized. Closure requires concurrency and PostgreSQL tests proving funded/pinned/signed/unknown work cannot be abandoned unsafely, audited UI reasons and connected acceptance. Reusable funding-support activation must also be versioned, tested and published before further inline configuration scripts; the owner explicitly requires GitHub -> Codespaces -> environment-specific AWS deployment. The earlier inline environment change and subsequent restart already occurred and must not be silently repeated or rolled back over possibly acquired holds.

Related deferred tooling cleanup B10-A9 (OPEN, owner request 3 December 2026): remove the obsolete top-level version attribute from docker-compose.yml in the next iteration. Validate the resolved base and supported overlay Compose configurations without changing services, networks, volumes, ports, profiles or capability flags; confirm the warning is absent from normal Besu config/start commands. Do not interrupt current runtime acceptance or reset/recreate persistent state for this cosmetic warning.

Status: IN PROGRESS; CONNECTED RETEST REQUIRED. Codespaces private instruction creation and simulated screening reached COMPLIANCE_APPROVED, but readiness failed with SETTLEMENT_OWNER_INSTRUCTION_CHANGED. The owner snapshot stores deliverBy as numeric epoch seconds; the shared owner check previously parsed only ISO text. Correct the read comparison to accept the same exact instant in either supported representation, without rounding, changing persisted instructions, weakening ownership checks or enabling execution. Require regression coverage for fractional precision, altered timestamps, invalid types/ranges and unchanged fee/network binding. Close only after the validated correction is published, relevant backend images rebuilt from that revision, and a fresh authorized readiness request succeeds against the retained payment (subject to its original deadline). Never extend an immutable deadline to revive expired work. Full transfer acceptance remains B10-A5/A6.

### B10-A7: Three explicit demonstration modes

Additional deferred presentation requirements, owner request 3 December 2026: remove the top-right TEST ENVIRONMENT badge; move the existing Cross-border B2B payments header text to the right side. Preserve accurate in-context MOCK/public-testnet/PRIVATE_DEMO and simulation disclosures. Provide a dedicated workflow page showing the complete relevant execution path, recorded completed/current/pending/blocked/failed or unknown stages, and authorized audit details for the actor and role that acted at each stage, including timestamps and independent approval counts. Distinguish next required role from actual recorded actors; do not infer historic roles from current membership or invent audit evidence. Show available and unavailable rails with reasons, stablecoin networks and selected network from server evidence; automatic selection remains gated by the routing implementation and architecture review. Scope data to the authorized customer and preserve access to original records. Coordinate with the earlier scrolling reduction, progress summary and button-spacing requirements in this item; this request is deferred and does not change the active Besu runtime session.

Additional deferred UI refinement requested 3 December 2026: add consistent visible spacing between Accept private quote, Approve this version and Reject; give the destructive Reject action additional separation. Keep responsive wrapping and preserve existing authorization, confirmation and workflow behavior. Include this with the next UI amendment rather than changing the active Besu test session.

UI follow-up requested 3 December 2026, deferred to the next UI amendment: reduce repeated vertical scrolling in the main payment content area. Use available desktop width for responsive side-by-side summaries and action panels where useful, collapse long technical identity/evidence details by default, and keep the current stage and next action easy to find. Include the proposed rail/network selection and evidence-driven progress summary after architecture review; do not imply automatic routing already exists. Preserve readable mobile layouts, accessible keyboard navigation, clear simulation/error labels and access to full evidence. Validate at normal browser zoom on desktop and narrow screens; avoid hiding required approvals or forcing nested scroll areas. Do not interrupt current Besu runtime acceptance to redesign the UI.

Status: IN PROGRESS; THREE-CHOICE NAVIGATION IMPLEMENTED; CONCURRENT EXECUTION OPEN. Owner requested Public testnet, Simulated and Private Besu flows in the same session on 2 December 2026. Added three explicit navigation labels/descriptions and dedicated routes; a validated display-only deployment declaration gates legacy creation forms, with no fallback form for inactive/unknown modes. The application helper derives that declaration from its retained public overlay; ordinary workbench startup declares MOCK to match base Compose. Besu keeps existing acceptance authorization. This does not select a backend adapter or provide immutable execution-mode binding. Current legacy workflow still selects MOCK or REAL_TESTNET at backend startup; beneficiary selection does not choose its adapter. Pending: server-owned simultaneous capabilities and immutable per-payment execution-mode binding; preserve recipient/network isolation, independent approvals, evidence, reservations, accounting and replay/recovery. Review whether an ADR amendment is required before changing global adapter selection. Close only when all three choices reach their correctly labelled execution paths in one running environment with cross-mode/replay denial and end-to-end evidence. Browser/Codespaces rehearsal remains required. This is separate from finishing the currently gated Besu acceptance; do not enable a fake third choice or change mode for in-flight work.

## Full stablecoin issuer-lifecycle delivery plan - 1 December 2026

Owner request: cover controlled minting, redemption/burning, transfers, balance
management, treasury, compliance, chain monitoring, custody/wallets and enterprise
integration as one end-to-end stablecoin PoC. The current B10 payment milestone
alone is insufficient. This sequence references the existing IDs; their rows
remain the sole statuses and closure register, not a second task queue.

### Scope and preserved foundations

Retain React/TypeScript, Java 21/Spring Boot, Solidity/ethers.js, the six existing
services and Besu as the issuer demonstration network. Preserve Base Sepolia test
USDC and the existing fixed-supply DEMOUSD deployment, wallets, historical payments
and journals. A newly identified issuer contract is a proposed I01 design, not
permission to mutate/redeploy the existing token or mint Circle USDC.

For the functional PoC, blockchain operations, APIs, persistence, approvals,
accounting and reconciliation are real application behavior; fiat cash/reserves,
KYC/AML/sanctions decisions and bank payout remain explicitly simulated. Local
encrypted wallets are the initial custody implementation. Institutional custody,
live bank/screening and enterprise connections have their own connected milestone.
A demonstrated lifecycle is not a declaration of regulatory authorization.

### Delivery sequence and exit evidence

| Phase | Existing IDs | Implementation and dependency | Exit evidence |
|---|---|---|---|
| 1. Finish private payment acceptance | B10-A3-A6; B10-E1; B07/B09/B10; D02/D06 | Complete Besu creation/navigation and reviewed configuration activation, typed readiness/quote, two approvals, reservations, simulated funding, transfer, receipt, per-asset journals and reconciliation. Include pending catalog PostgreSQL/strict-suite classification, recovery and separate Base Sepolia regression. A1/A2 tooling is implemented, not live acceptance. | One authenticated 1-DEMOUSD journey reaches RECONCILED with exact balances/hash/log/fees/journals, replay/restart/unknown/revert cases and rehearsed UI/SOP. |
| 2. Agree issuer and accounting design | I01; ADR-015/016 | Propose issuer ADR, separate token identity and opening supply, backing model, deposit finality, mint/burn/payout ordering, custody/allowance model, role/approval/emergency rules, fees/limits/precision/dust, accounting books and provider boundaries. Select one Foundry/Hardhat toolchain and compatible pinned compiler/EVM targets. | Accepted decisions, operation/state/event/API and accounting matrices, threat assumptions and measurable scenarios before conflicting code changes. |
| 3. Build contract and privileged controls | I02/I06/I08 | Implement authorized mint/burn, ERC-20 transfer/transferFrom/balance/supply, pause/unpause, wallet allowlist/blocklist/freeze and role lifecycle. Enforce the agreed rules across every applicable operation, including direct contract calls. Preserve explicit emergency behavior and safe administration. | Contract positive/negative and invariant tests; unauthorized/duplicate/restricted operations cannot alter supply or bypass controls. Basic access, arithmetic, business-logic and applicable reentrancy checks begin here. |
| 4. Build issuer API, wallet and accounting foundation | I03/I06/I07; I10 adapter boundaries | Add issuance/redemption/admin APIs and ethers tooling; network-qualified customer wallet registry, customer/treasury transfers under the agreed custody/signer model, distinct signer/role permissions, scoped total/held/available/frozen token and gas balances, fresh policy/screening checks and operation/cumulative limits. Add durable operation/outbox/recovery, mint/burn/admin event collection and issuer accounting templates BEFORE financial lifecycle execution. Define custody, bank, screening and enterprise adapters with labelled simulators and contract tests. | Authenticated/denied customer and role tests, exact-precision/idempotency/concurrency tests, expired screening/provider failures, operation/event contracts and balanced accounting templates. No simulated provider result is presented as live. |
| 5. Deliver deposit-to-mint | I04 with I03/I06/I07 | Record a qualified simulated deposit, reserve/pending-deposit obligation, screen customer/wallet, obtain independent authorization, mint once, confirm the exact recipient/supply increase and post/reconcile issuance. Support agreed direct-customer or treasury-distribution model; internal distribution is not a second mint. | One deposit reference produces exactly one authorized issuance; replay/concurrency, duplicate bank event, rejection/expiry, revert and unknown transaction cases preserve cash/supply/liability consistency. |
| 6. Deliver redemption-to-fiat | I05 with I03/I06/I07 | Authorize and screen redemption, prove customer custody/allowance/lock, burn once, retain the resulting payable and complete simulated fiat settlement. Define cancellation before burn and explicit settlement-failure/status-inquiry recovery after burn. | Exact token/supply decrease and one payout; insufficient/frozen funds, duplicate request, burn revert, payout failure/unknown/retry and restart do not double-burn/pay or erase obligations. |
| 7. Complete treasury, monitoring and reconciliation | I07; I04/I05 closure | Complete treasury liquidity and issuance/redemption positions, controlled distribution/collections and gas budgets; correlate chain events with deposits, burns, cash/payout records and immutable journals. Add pending/aged/restricted states, checkpointed backfill, finality/reorg handling, discrepancies and authorized correction paths. | A single lifecycle report explains supply, issuer/customer wallets, reserves, pending deposits, redemption payables and gas at compatible observation points. Injected mismatches are detected and remain unresolved until evidenced correction. |
| 8. Complete product UI and issuer acceptance | I08/I09; D02/D06/D07/D08; E01-E06 review | Add role-appropriate customer balance/transfer/redemption and issuer deposit/mint/burn/treasury/compliance/admin views using server-owned authority. Test complete local Besu deployment/lifecycle and PostgreSQL rollback/concurrency, security, duplicate/outage/restart recovery and preservation of public behavior. Perform the deferred enterprise final-tightening review and implement justified agreed fixes. Publish API/contract/architecture/deployment/test/limitations docs and rehearsed runbooks. | Fresh revision-specific tests with no skipped required gates; signed/chain/accounting/audit evidence for happy and failure journeys; working UI, explicit simulation labels, access isolation and repeatable demo/recovery instructions. |
| 9. Connect external providers and deploy on AWS | I10/E06; A01-A03/D11; R08 | Once provider access and design are established, replace selected simulators with tested custody, bank, screening and enterprise sandbox/live adapters. Then validate application ECS Fargate/API Gateway/Aurora/EventBridge/SQS/CDK, separately designed Besu hosting, protected credential delivery, alarms, backups and isolated restore. Retain simulation labels for any unconnected provider. | Provider/version-specific contract and sandbox/live evidence, authentication/permissions, signed callback/deduplication/payout inquiry, custody policy/recovery and full deployed acceptance/restore. No provider, cloud or production readiness claim from IaC or adapters alone. |

Phases 3-8 are vertical increments: security, monitoring, durable recovery and
accounting are built with each operation, not deferred until a final test phase.
Phase 7 completes cross-workflow visibility; its minimum posting/reconciliation
foundation must already exist before deposit/mint or redemption/burn execution.
Phase 8's enterprise review does not defer essential earlier audit/security/error
behavior. It addresses reusable logging/audit/error consistency, justified
analytics/token-usage display, caching, notification and integration refinements
under existing E01-E06, preserving current working functionality.

### End-to-end acceptance scenarios

- Qualified deposit -> eligible screened wallet -> independent approval -> one
  exact mint -> supply/reserve/journal reconciliation.
- Customer/treasury transfer -> fresh token/gas capacity -> agreed approvals ->
  exact receipt/event -> balanced journals -> reconciliation.
- Redemption -> customer custody/authorization -> one burn -> redemption payable
  -> one simulated fiat settlement -> reserve/liability/supply closure.
- Denied/expired/unavailable KYC or AML/sanctions screening, unlisted/blocked/frozen
  wallet, paused contract, exceeded individual/cumulative limits, wrong issuer/
  customer/role and altered intent are rejected and audited at the proper boundary.
- Duplicate/concurrent requests, provider callbacks and queue deliveries; RPC/
  quorum loss; restart before/after signing; unknown mint/burn/payout; reverted
  operations and event backfill cannot produce duplicate economic effects.
- Reserve/supply/payout/journal mismatches, missing events and expired evidence
  remain visible as exceptions; correction is evidenced and authorized.
- Key/role changes, emergency pause/freeze and recovery use the approved authority
  model and cannot silently grant minting or customer-wallet seizure.
- Existing public Base Sepolia defaults, wallet history, receipt accounting and
  completed payments survive current-version regression.
- Exported evidence and isolated restore retain chain/token identity, financial
  history and unresolved transaction protection without publishing secrets.

### Completion boundaries and scope decisions

Functional PoC completion means phases 1-8 plus the adapter interfaces/simulators
in phase 4, with real Besu mint/burn/transfer evidence and explicitly simulated fiat
and screening. The connected enterprise milestone additionally requires phase 9;
if a named live provider is mandatory, its missing evidence remains an open scope
gap and must not be called completed. AWS is later deployment acceptance, not a
prerequisite for building the local issuer lifecycle.

The I01 proposal should consider a new issuer token starting at zero supply,
then create its opening position through an authorized, evidenced deposit/mint
rather than treating the old unbacked demonstration allocation as reserves.
Supply equality with reserve cash is not a universal intermediate-state invariant:
pending deposits/refunds and burned-but-unpaid redemption liabilities must be
accounted for explicitly. Never net token, USD and BESU_GAS journals together.

ERC-721/ERC-1155 and Quorum remain explicit business-scope decisions P02/P03,
not prerequisites for a fungible ERC-20 issuer PoC. Automatic multi-network
selection B11, additional payment rails P01 and Visa API fidelity V03-V05 remain
separate planned product capabilities; none substitutes for issuer acceptance.
No schedule or provider-access assumption is committed by this draft.

### B10-A11 - Private funding transport wiring and retained-event recovery

Status: IN PROGRESS. Connected evidence on 3 December 2026 identifies failed publication of BesuFundingAuthorized and SettlementRecommendationExecuted after five attempts. Fix the producer's missing default-off funding-events overlay flag and the omitted execution audit route. Close only after focused Java/tooling regression tests, GitHub publication, Codespaces rebuild/start with the effective producer flag, dedicated queue checks, and evidence that the original funding event reaches idempotent ledger allocation. Separately implement or document a reviewed, exact-event, auditable recovery for terminal FAILED outbox rows: preserve event identity and payload, capture previous failure evidence, reject unrelated/changed rows, and prove duplicate delivery cannot duplicate accounting or signing. No generic reset, payload rewrite, quote extension, claim replacement or blind transaction retry. Quote expiry and any pinned/funded obligations require explicit inspection; B10-A10 is not resolved by transport repair. Full transfer/receipt/reconciliation remains B10-A5/A6. No FAILED rows have been changed during diagnosis.
7 December 2026 B10-A10/A11 checkpoint: owner verified 3c03ee0 deployed in resume mode, producer funding transport enabled and dedicated funding queue/DLQ policy present in us-west-2. Original two outbox events remain FAILED. The retained execution is FUNDED with PINNED liquidity, expired quote/delivery deadline and no joined signed-submission evidence. B10-A11 transport wiring is connected-verified but event recovery/accounting remains open. B10-A10 now includes the funded, unsigned case; existing conclusive-revert recovery is insufficient. [Proposed ADR-017](../adr/ADR-017-EXPIRED-UNSIGNED-BESU-RECOVERY.md) is pending owner review for a durable signing/cancellation fence, independent recovery approvals, exact-event audit, service-owned simulated refund/compensating journals and qualified pin release. No new recovery behavior or live mutation is authorized by the proposal. Preserve the retained obligation and default-off safeguards pending design acceptance and implementation/validation.
### B10-A10/A11 unsigned recovery implementation checkpoint — 7 December 2026

ADR-017 is owner-accepted. The funded/unsigned branch now has local implementation for a scoped operator request, two independent approvals, a durable signing fence, exact-event replay audit, append-only compensation, one simulated principal restoration, qualified capacity release and terminal CANCELLED evidence. Configuration and workers default off. This is not acceptance or closure: PostgreSQL migration/concurrency/rollback and connected three-owner/UI recovery remain pending. Unfunded claim abandonment remains separate. See [Codespaces validation procedure](../infrastructure/besu/UNSIGNED-RECOVERY.md). Existing issuance/redemption I01-I10 scope is unchanged.

### B10-A10/A11 connected validation checkpoint - 8 December 2026

For published revision 4263df9, owner supplied a successful focused clean verify build and fresh Failsafe XML counts: payment cancellation 5, blockchain liquidity 29, ledger cancellation 3; all 37 passed with zero failures, errors or skips. Owner then reported all eight application containers healthy in resume mode and both unsigned recovery flags true in payment, blockchain and ledger. First submission and acceptance creation remain false. This supersedes the earlier unexecuted/default-off runtime statements for this connected recovery deployment only. B10-A10/A11 remain IN PROGRESS: no UI recovery request, two-approver completion, exact-event delivery, compensation/refund/release evidence or terminal CANCELLED result has yet been supplied. Do not reopen passed focused tests or treat them as full distributed, issuer or public regression acceptance. B10-A5/A6 and I01-I10 remain unchanged. Review the full requirement inventory before selecting the next implementation batch; no additional scope or activation is authorized by that inventory.

8 December 2026 B10-A10/A11 connected outcome: owner UI and audited history now show PAY-B28926877012 CANCELLED at 10:10:37 AM IST with the recorded recovery completion reason confirming simulated USD restoration and liquidity release. The funded unsigned recovery branch has reached its observed terminal UI outcome on 4263df9. Retain the request/approval, exact-event publication, compensation, refund and qualified-release evidence for final closure; those individual records were not separately supplied. Do not mark all B10-A10 closed: the older unfunded expired-claim branch remains separate. A fresh confirmed transfer, asset journals and successful payment reconciliation remain B10-A5/A6. No new functionality was authorized or implemented by this status update.

8 December 2026 B10-A10/A11 follow-up: final recovery card supplied with CANCELLED, 2/2 distinct PAYMENT_APPROVER actors separate from the PAYMENT_OPERATOR requester, approval timestamps, and explicit simulated USD restoration/liquidity-release completion text. Connected funded/unsigned recovery UI approval and terminal outcome are evidenced. Remaining scoped closure evidence is owner acknowledgement/journal and event publication verification via guarded profile exit/export; unfunded expired-claim handling remains separate. Fresh successful transfer/accounting/reconciliation acceptance is still B10-A5/A6.

8 December 2026 B10-A10/A11 follow-up: the owner successfully exited the cancellation profile using the versioned stopped-services completion/database guard, selected execution with live identity/catalog checks, and started healthy services with acceptance creation and first submission enabled. The exit guard checks completed cancellation acknowledgements and relevant event publication. Funded/unsigned recovery now has connected UI plus guarded-exit evidence; remaining B10-A10 unfunded-claim scope and B10-A5/A6 fresh successful transfer/accounting/reconciliation remain open. Retain/export recovery evidence with final demo artifacts.

8 December 2026 B10-A7 fee-default amendment: owner requested a 0.50 USD initial Besu form fee cap instead of copying the configured policy maximum (50 USD in the demo). Local form default now uses the lower of 0.50 USD and the server-provided policy maximum, with exact decimal units. Existing request edits/replay and policy enforcement remain in place. Fourteen existing creation/renderer tests passed; Codespaces deployment of this UI-only change is deferred to the next batch so the active payment is not interrupted. This sets an input default, not an actual fee or a policy-limit change.

8 December 2026 B10-A5/A6 connected happy-path milestone: owner supplied the full fresh 1-DEMOUSD audited journey through RECONCILED at 12:07:37 PM IST, after funding at 12:07:22 and confirmed receipt/accounting/settlement states at 12:07:32. Two independent approver decision records for recommendation 1cb60f52-3a88-4a00-bd29-3588dc1f7b7b were supplied. Record the private payment happy path as demonstrated rather than still awaiting its first successful run. Remaining acceptance includes retaining exact payment ID/hash/receipt/log/balance/journal/reconciliation artifacts, applicable negative/restart/quorum and current public regression evidence, and final SOP rehearsal/export under D05/D06. Broad B09/B10 closure is not established by this one successful journey; issuance/redemption I01-I10 remain separate.

8 December 2026 B10-A5/D05-D06 evidence follow-up: successful private payment now identified as PAY-3A537933D602, execution be2560d1-fe40-44d6-bd20-9e63bad9d14d, hash 0x79f9e06a6c98e7c2b7b48e3b526f2eea3c36904c2421e4dfde03524e5354426e. Owner supplied application CONFIRMED and successful QBFT_COMMITTED receipt evidence at block 43191, gas used 51584, fee 51584000 wei BESU_GAS, with payment RECONCILED. Retain this as connected private transfer evidence; remaining artifact collection includes exact asset journals, scoped reconciliation report, raw transfer log/balance observations and evidence export. D05 retains its separate public-payment evidence scope. No issuer mint/burn or remaining failure/quorum/public-regression closure is implied.

8 December 2026 B05/B06/B10-A5 accounting milestone: owner supplied all six expected private payment journals for PAY-3A537933D602 as POSTED and balanced separately in USD, DEMOUSD and BESU_GAS, with terminal RECONCILED. Successful payment's reverted-recovery arrays are empty as expected. Record successful transfer plus displayed accounting/reconciliation status as demonstrated; do not keep these as entirely unobserved capabilities. Detailed journal/source/reconciliation export and remaining negative/restart/quorum/public regression criteria still require their own evidence. No recovered failure or issuer reserve accounting is inferred from these CONTROL-book journals.

8 December 2026 B10-A5/A6 export evidence: downloaded PAY-3A537933D602 evidence JSON was inspected locally and passed bounded content-consistency checks for approvals, receipt/hash/execution, six balanced POSTED journals, MATCHED reconciliation with zero findings and closure linkage. This closes the missing downloaded accounting/reconciliation artifact observation for this successful private payment, not independent RPC verification or all acceptance scenarios. B10-A7 export clarity follow-up: explain the static comparator closureGate PAYMENT_OWNER_INTEGRATION_PENDING and ordinary-path acceptanceGate beside actual completed payment evidence; do not rewrite historical report contents/hashes or loosen gate verification. Preserve unresolved raw-log/balance, failure/restart/quorum/public regression and issuer scope separately.

8 December 2026 B10-A5 chain-balance follow-up: owner-supplied post-payment preflight shows treasury 999999 DEMOUSD and beneficiary 1 DEMOUSD, consistent with the completed 1-DEMOUSD transfer; reported treasury native balance decrease versus the earlier supplied preflight is exactly the receipt's 51584000 wei gas fee. Retain as post-transfer chain balance evidence rather than still entirely missing balance observations. Application 9/9 and five Besu nodes are healthy. Negative permissioning explicitly remains pending; failure/restart/quorum and current public regression scope are not closed.

8 December 2026 B10-A5 direct-chain evidence: owner supplied successful eth_getTransactionReceipt from the private Besu RPC, including the exact non-removed DEMOUSD Transfer log for 1000000 base units from the bound treasury to beneficiary. Hash, block 43191, block hash and 51584000 wei gas fee match the export. The raw-log observation gap for PAY-3A537933D602 is now satisfied; post-payment balances were separately supplied. This strengthens successful private payment acceptance and is not mint/burn evidence or closure of negative/restart/quorum/public regression requirements.

### I01 issuer design proposal - 8 December 2026

Status: IN PROGRESS; OWNER DESIGN ACCEPTANCE REQUIRED. Prepared ADR-018-STABLECOIN-ISSUER-LIFECYCLE.md for an additive zero-opening-supply issuer token, explicit server-custodied customer consent/operation-bound redemption escrow, independent issuer approvals, separated contract authority, per-asset issuer reserve/liability books, simulated bank/screening adapters, immutable operation/event evidence and local-first delivery batches. Existing DEMOUSD/public USDC and histories are preserved. Proposal covers I01-I09 and the additive non-payment issuer event envelope; no implementation/deployment/role or mint/burn permission follows before acceptance under AGENTS.md section 17. Initial mint/redemption uses whole-cent quantities with explicit dust handling. Record exact owner acceptance or requested changes before marking I01 accepted; full accounting/API/state matrices, implementation and executed acceptance remain scoped to the delivery batches. RWA P04 and external providers I10 stay deferred.

8 December 2026 I01 owner direction: owner instructed starting the minting-then-burning intent after funding clarification, with the successful Besu functional/backend walkthrough requested first. ADR-018 acceptance is recorded for local implementation under I01-I09; no runtime setup, contract deployment, roles/keys or financial operation is authorized by that acceptance alone. Start issuance as the first coherent local implementation batch after the walkthrough, preserving current DEMOUSD/public paths and later Codespaces batch validation. I01 remains IN PROGRESS for the detailed implementation contracts/matrices and acceptance; implementation/testing of I02-I09 is not claimed.

### I01?I09 issuance implementation batch ? 8 December 2026

IN PROGRESS. ADR-018 local issuance code now includes the zero-supply restricted IDEMOUSD contract, operation-bound future custody/burn primitives (burn role unprovisioned), explicit issuer roles, immutable qualified simulated deposits, independent approvals, simulated screening, durable mint signing/one-first-broadcast/original-hash observation, exact receipt/log/supply/delivery verification, separate issuer reserve/liability/unit/gas journals, scoped reconciliation, UI/evidence export, and reviewed local setup tooling. Existing DEMOUSD/public USDC paths are preserved. No live issuer deployment, role/key provisioning, gas funding or mint has occurred from this code work.

- **I04-A1 ? IN PROGRESS:** execute the complete UI deposit ? two issuer approvals ? exact confirmed mint ? four posted journals ? reserve/supply MATCHED report on the retained private chain. Close only with exact operation/hash/receipt/log/balance/journal/report artifacts at the tested revision.
- **I04-A2 ? OPEN:** authorized pre-mint simulated refund and controlled rescreening for rejected/expired instructions; prevent refund/signing races and consume the same qualified deposit at most once. Pending obligations remain visible; no manual edits or replacement deposit is an accepted refund.
- **I08-A1 ? IN PROGRESS:** execute the new PostgreSQL intake and ledger atomicity/concurrency/sealing suites without skips, then connected issuer restart/timeout/revert, changed authority, permissioning and current public/payment regression checks. Windows compilation or ephemeral contract tests do not close this gate.
- **I03-A1 ? IN PROGRESS:** review and validate dedicated encrypted wallets, account permission backups, existing-BESU_GAS allocation, artifact/immutable-code pinning and scoped memberships using the versioned issuer setup procedure. No live setup is implicitly authorized by implementation acceptance.
- **I05 remains OPEN:** contract custody primitives alone do not deliver redemption consent, two-approver burn orchestration, simulated payout, payable accounting or redemption reconciliation. I10 live providers/institutional custody and P04 broader RWA remain deferred.


### B10-FEE-01 - Explicit private-payment fee charging and total debit

OPEN - identified 8 December 2026 from sender-total clarification. Current SettlementFundingService debits sourceUsd only; the quoted simulated USD service fee is not added to the sender debit. Define the fee bearer and whether the fee is collected, then disclose principal, quoted fee, maximum fee cap and exact total debit before approval. Closure requires bound quote/approval terms, sufficient-balance checks for the authorized total, immutable separate fee journals, idempotent charging and defined cancellation/recovery treatment, plus end-to-end evidence. Keep actual treasury BESU_GAS expense separate from simulated USD and preserve historical instructions. This records a gap; it does not authorize charging existing payments or modifying financial records.


### B10-DELIVERY-01 - Sender-visible beneficiary delivery

IN PROGRESS - 8 December 2026. Besu creation now labels the token input Beneficiary receives and shows a live intended-delivery summary containing the exact DEMOUSD quantity, authorized destination wallet and network. The form distinguishes the fee cap, current principal-only simulated debit, treasury gas and intended delivery from confirmed receipt. Three new renderer checks pass, including independent source/token amounts, smallest token unit and invalid edits; all 74 frontend tests and the production build pass locally. Close after the updated form is observed in Codespaces with live edits and retained-request replay. B10-FEE-01 fee collection remains separate and OPEN; no backend or historic instruction changes.


8 December 2026 B10-DELIVERY-01 gas disclosure follow-up: the sender summary identifies treasury as the BESU_GAS payer, explains that the reserve is available only after readiness/quote preparation and actual expense only after receipt verification. Quote review explicitly labels the native reserve as estimated and identifies its payer; blockchain evidence explains the actual gas expense separately from simulated USD and DEMOUSD delivery. USD fee cap is not a native gas cap. All 75 frontend tests and the production build pass locally. Codespaces visual acceptance and publication of this follow-up remain pending; no charging or gas-authorization behavior changed.


8 December 2026 I08-A1 Codespaces failure: all four IssuancePersistenceIT cases errored on the issuer_operation customer foreign key because disposable migrations do not create a demo customer. Added explicit payment-owner customer fixtures after migrations in both IssuancePersistenceIT and IssuerLedgerPersistenceIT; the latter had the same missing parent. Production migrations and constraints are unchanged. The owner-reported batch stopped at payment-service, so downstream modules were skipped and no PostgreSQL acceptance is claimed. Docker rerun remains required before closing I08-A1.


8 December 2026 I08-A1 deferred constraint assertion follow-up: the next Codespaces run progressed beyond the missing customer fixtures and failed one issuer ledger assertion. The database correctly raised ISSUER_JOURNAL_UNBALANCED at commit, but the test inspected Spring's outer JDBC commit failed message. Correct the assertion to inspect the PostgreSQL root cause and prove rollback of the journal and both asset lines. No production constraint change. Keep I08-A1 IN PROGRESS until the complete disposable issuer batch passes without skips; downstream reconciliation validation was skipped in the supplied failed run.

8 December 2026 I08-A1 executed evidence: owner supplied the complete versioned issuer validation runner result, ISSUER_DISPOSABLE_VALIDATION_PASSED, report issuer-batch-1796740180227.json. All five required PostgreSQL suites passed 46 cases without failures/errors/skips, including issuance intake 4 and issuer ledger 5. The missing fixture and deferred-error assertion blockers are resolved in this executed run. Retained-chain acceptance is explicitly NOT_RUN. Keep I08-A1 open for connected issuer negative/restart/authority/permissioning/regression scenarios; I03-A1 retained setup and I04-A1 actual approved mint/accounting/reconciliation remain pending. Do not treat this as deployment, mint or redemption evidence.


### A03-I1 - Repeatable AWS issuer environment preparation

OPEN; AWS implementation deferred with A01-A03. Owner requirement, 8 December 2026: source deployment must include a versioned runbook and supported provisioning/deployment commands for dedicated issuer identities, Secrets Manager/KMS/IAM delivery, explicit per-mint and supply limits, chain/account permissions, private gas, exact contract artifact/deployment, verified issuer memberships, database/messaging/configuration, observer startup, approved mint acceptance and restart/restore. The 100/1000 values are demo deployment inputs; contract limits are immutable. [Environment preparation runbook](AWS-ISSUER-ENVIRONMENT-PREPARATION.md) now records existing local commands and the AWS acceptance contract. Current setup.cjs is local Compose only; do not relabel it as AWS support. Close only with implemented/versioned AWS commands executed in us-west-2 from fresh prerequisites and safely repeated against retained state, with least-privilege secret access, exact identity/limits, one mint, journal/reconciliation and isolated recovery evidence. Documentation alone does not close A03-I1 or authorize AWS resources, key generation, deployment or financial execution. Coordinate I03-A1, I04-A1, I08-A1, D06 and D11.


### A01-N1 - Isolated AWS test network and cost controls

IN PROGRESS, 9 December 2026. Owner supplied successful CDK bootstrap in us-west-2
and set a maximum USD 2000 monthly budget. Additive network stack/entry point and
routing tests prepared; AWS deployment is not yet observed. Close only after
published revision, selected account/CIDR and organization constraints, reviewed
NAT cost choice, budget alerts, deployed route/isolation and service connectivity
evidence, logging and teardown procedure. Account-wide VPC bootstrap policy is an
initial network-stage permission, not final resource-scoped application IAM.
Track broader runtime/issuer activation and state migration under A01-A03/A03-I1.
See [network preparation](AWS-NETWORK-PREPARATION.md).


### A01-VAL1 - Shared configuration resolution in infrastructure tests

OPEN, 9 December 2026. Two existing infrastructure Jest suites fail to resolve services/config/read-connections.cjs in the Windows checkout despite the file being readable. Dedicated network tests, TypeScript and offline network synthesis pass. Resolve and rerun the complete infrastructure suite before claiming broader infrastructure validation; do not change production routing to hide a test resolver failure.


### A01-N1-SSM - Bootstrap execution-role version read

IN PROGRESS, 9 December 2026. First live network change set failed because the initial AmazonVPCFullAccess execution policy omitted SSM version-parameter reads. Scoped additive CDK access stack and tests prepared/published; it uses caller credentials so the missing execution-role permission cannot block its own repair. Close only after owner supplies successful access-stack deployment, actual network status, successful network creation and expected route/isolation evidence. No AdministratorAccess, wildcard SSM read or bootstrap reset is required. Six targeted tests, TypeScript and offline access synthesis passed; these do not prove live IAM propagation or VPC creation.


### A01-N1-EXISTING - Child network in owner-created VPC

IN PROGRESS, 9 December 2026. Owner verified externally owned vpc-0280aee6a1fe315c2 / 10.1.0.0/16 in us-west-2. New StableCoinsExistingVpcNetwork manages only new child resources, with exact identity guards, six subnets across two AZs, isolated Data, one NAT for Application egress and no default-SG/ACL/organization-policy changes. Read-only first-deploy preflight checks empty subnet/IGW state, DNS, account/CIDR and EIP headroom. TypeScript, 16 dedicated tests and offline synthesis passed. Close only with published revision validated in CloudShell, initial preflight, reviewed child-only diff, CREATE_COMPLETE, output/route/isolation evidence. Live service access, flow logs and complete app deployment remain A01/A02/A03 work. EIP capacity now observed as quota six/allocated five; original failed new-VPC stack cleanup remains A01-N1-EIP. No adoption of shared resources or VPC ownership import is implemented.


A01-N1-EXISTING closure, 9 December 2026: CLOSED for bounded child-network requirement. Owner supplied successful c8c3e89 deployment, six subnet outputs, complete active route associations (Public to IGW, Application to NAT, Data local-only) and available public NAT in Public1. Actual workload connectivity, flow logging, application ingress, compute/database/Besu and dependency remediation remain A01/A02/A03/A01-SEC1; original failed-stack cleanup remains A01-N1-EIP.

### A01-REG1 - Private AWS backend image registry

VALIDATION REQUIRED, 9 December 2026. Implemented six project-only private repositories, immutable tags, explicit AES256, push scanning, retained deletion/replacement behavior and no expiry/force-delete. No IAM grants or runtime resources. Caller-credential deployment uses existing delegated rights without expanding bootstrap roles. Close with published revision validated in CloudShell, reviewed six-repository diff, successful deployment and observed exact repository settings. Subsequent image build capacity, source tags/digests, scan findings, packaging tests, lifecycle/storage management and runtime acceptance remain A01/A03; Docker daemon availability does not establish build capacity. Existing infrastructure full-suite resolution and dependency audit gaps remain A01-VAL1/A01-SEC1.


A01-REG1 closure, 9 December 2026: CLOSED for bounded registry requirement after owner observed six private project repositories, all IMMUTABLE, scanOnPush=true, AES256. Image packaging/push/scan/runtime acceptance remains separate.

### A01-BUILD1 - Repeatable AWS service image builds

OPEN, 9 December 2026. CloudShell payment image packaging failed with no space left on device; later root filesystem reports 100% used, separate home retains space. No final image exists. Use a reviewed versioned build environment with suitable compute/storage rather than repeat Docker builds in CloudShell. CodeBuild project/role/buildspec/exact-source-revision and ECR push/digest/scan evidence remain required. No CodeBuild project is implemented or deployed yet. Preserve unrelated build projects, repositories and caches. Close with repeatable six-service builds, immutable revision tags/digests, assessed image findings, appropriate executed tests and no embedded secrets.

### A01-SOURCE1 - Dedicated StableCoins GitHub connection

VALIDATION REQUIRED, 9 December 2026. Owner requested a new project connection instead of reusing an unrelated available connection. Code creates only retained StableCoins-GitHub in account 640237069320/us-west-2, no IAM grants, credentials or builds. TypeScript, six targeted suites/22 tests and offline synthesis passed. Close with published revision validated in CloudShell, reviewed one-connection diff, successful deployment, owner console authorization with appropriate repository scope and observed AVAILABLE status. Exact-revision repository fetch remains a separate builder acceptance check under A01-BUILD1. Retention requires explicit reviewed revocation/deletion later; destroying the stack alone does not revoke access. Existing A01-VAL1/A01-SEC1 gaps remain open.


A01-SOURCE1 follow-up, 9 December 2026: owner console shows the dedicated connection Available after provider authorization. Exact repository/revision access still requires the first managed download; keep VALIDATION REQUIRED until that source acceptance is observed.

A01-BUILD1 progress, 9 December 2026: IN PROGRESS. Added an on-demand medium Linux x86 builder, concurrency one, 60-minute run/15-minute queue limits, no webhook/schedule/runtime VPC, default validate mode and explicit publish mode. Scoped new role permits only dedicated connection token/read, six exact ECR image repositories, ECR authorization token and project log streams. No bootstrap-role expansion, secrets/signing/financial/deployment grants. Exact expected/full resolved/checked-out Git revision gates precede dependency install. Buildspec runs TypeScript, eight focused infrastructure/runner suites and Java 21 Maven test phase before optional six-image builds/pushes. All phases abort on failure. Immutable-tag reuse, observed digests and temporary Docker-auth cleanup are tested; Docker context excludes generated/local state. Local compilation, 33 tests, template synthesis and YAML gate validation passed. Close only after published code is validated/deployed in AWS, exact repository source download and remote configured tests pass, six revision tags/digests are observed and image findings assessed. No actual CodeBuild run, Java unit run or image build/push is claimed here. Report-file persistence/retention and full infrastructure/audit gaps remain separately recorded; logs alone are the initial build evidence.


A01-BUILD1-SEC1 progress, 10 December 2026: six supplied finding tables establish identical ten critical/high CVEs and package versions across all six images. Implemented configured-branch runtime package upgrades, fresh uncached base builds and offline pre-push Java 21/non-root/jar/tool smoke checks with package inventory. Local TypeScript and 12 focused tests passed. Keep OPEN: Docker unavailable locally, new remote builds and scans not yet executed; package update availability and branch-specific applicability must be observed, not inferred. No CVE is closed by these code checks.


### A01-BUILD1-REG2 - Remove Docker Hub throttling dependency for Java bases

VALIDATION REQUIRED, 10 December 2026. Publish build 44f56f70-2171-4330-b2eb-1c1eabaa2587 passed tests but failed at the first base metadata pull with Docker Hub 429. Six Dockerfiles now reference Docker's verified ECR Public Temurin Java 21 Alpine repository. Both exact tags expose linux/amd64 manifests; local TypeScript and 12 focused tests passed. Close with successful CodeBuild pulls/builds/smoke checks and six published revision digests. A01-BUILD1-SEC1 remains OPEN until fresh scans and findings assessment; no package fix was exercised by the failed run.


A01-BUILD1-SEC1 and A01-BUILD1-REG2 closure, 10 December 2026: owner supplied successful d61623e6bfb8857b1cd3dd0e9b012cb9809250f7 publication and six distinct digests with COMPLETE scans and empty severity counts. These bounded checks are CLOSED; broader infrastructure dependency security and runtime acceptance remain separate.

### A01-ECS1 - Dedicated empty Fargate cluster

VALIDATION REQUIRED, 10 December 2026. Owner selected stablecoins-testing-cluster after observing only another project's cluster and a 4,000-vCPU regional quota. Added one retained FARGATE-only cluster with caller credentials, account/region guards, tags, disabled Container Insights, termination protection and outputs. No running compute, task definitions, IAM or network mutation is synthesized. Local TypeScript, three suites/15 tests and final packaged synthesis passed after correcting local invocation/entry-file encoding. Close with published exact-revision managed validation, reviewed one-cluster diff, successful deployment and observed ACTIVE/exact name/FARGATE/zero services or tasks. Task networking, Aurora, IAM/secrets, API/identity and Besu runtime remain A01-A03, and the existing cluster is preserved. A01-BUILD1 remains IN PROGRESS for its remaining repeatability criteria; this cluster change does not require image rebuilding.


A01-ECS1 closure, 10 December 2026: owner observed stablecoins-testing-cluster ACTIVE/FARGATE-only, default weight 1/base 0, no running/pending tasks/services, Container Insights disabled and failures empty after successful reviewed deployment. CLOSED for empty-cluster scope only.

### A01-DB1 - Isolated Aurora PostgreSQL foundation

VALIDATION REQUIRED, 10 December 2026. Owner observed Aurora PostgreSQL 16.15 available/orderable as db.serverless in us-west-2 with supported minimum zero. Added guarded caller-deployed stablecoins-testing-db with one private writer, exact data subnet group, deny-client-access SG, forced TLS, encrypted storage, RDS-managed admin secret, retained logs/DB/supporting resources, deletion/termination protection, seven-day backups and 0-2 ACU/900-second pause settings. Local TypeScript, four suites/19 tests and final focused Aurora tests/packaged six-resource synthesis passed. Close with published managed validation, rechecked exact subnet metadata/isolation, reviewed scope, successful deployment, intended VPC/private writer/encryption/TLS parameter/scaling/secret metadata/backup/protection evidence. No IAM policy or running app changes. Client networking/users/least-privileged secret delivery, Flyway, accounting concurrency, connection/pause/resume behavior, upgrade maintenance, budgets/alarms and isolated restore remain A01/A03 runtime acceptance. Scaling cap is not a total cost cap; retained resources can continue costing after stack removal. No existing database adoption or Codespaces state migration is implied.


A01-DB1: CLOSED for Aurora infrastructure scope, 10 December 2026, after observed creation and all private-writer/encryption/backup/protection/scaling/managed-secret/TLS/SG metadata acceptance. Runtime connections/users/migrations/restore remain separate. A01-COST1 remains PROPOSED for reviewed idle/resume controls, with preservation of DB/chain/wallet/release-image state and repeated resume/quota/cost evidence required before closure; no idle resources have been removed.

### A03-NET1 - Private database client security groups

VALIDATION REQUIRED, 10 December 2026. Implemented guarded caller-deployed StableCoinsRuntimeNetwork: seven closed-inbound client groups (six services and one controlled migration-task identity), outbound TCP5432 only to accepted Aurora SG plus any-IPv4 TCP443, and seven DB ingress rules restricted to exact source SGs/TCP5432. No IAM, secret grants, DB users/tasks or replacement. Local TypeScript, five focused suites/22 tests and packaged 14-resource synthesis passed. Close with published exact-revision managed validation, actual expected diff/deployment, seven source/destination group pairs and observed no public DB ingress or extra access. Future tasks must attach the intended SG; service/ALB ports, IAM/secrets and SQL grants remain reviewed runtime work. Stage 2 stays IN PROGRESS until all its access/configuration acceptance passes; stage 3 remains NOT STARTED.


## AWS infrastructure closure tracker

Owner-requested progress view, 10 December 2026. Keep these eight stages updated after observed completion, and show the updated tracker to the owner when a stage closes. This is a summary of existing A01-A03 work and acceptance records in this central backlog, not an additional implementation queue. Compilation, synthesis and deployment alone do not close stages that require connected verification.

| Stage | Outstanding activity / closure scope | Status | Existing backlog reference |
| --- | --- | --- | --- |
| 1 | Aurora deployment and infrastructure verification: private writer, encryption, managed credentials, backups, scaling and TLS settings. | COMPLETED | A01-DB1; observed metadata, TLS and SG checks passed. Application connections/restore remain stages 3/8. |
| 2 | Runtime access: service security groups, IAM roles, Secrets Manager access and application configuration. | IN PROGRESS | A01/A03; A03-NET1 network rules deployed and verified. A03-IAM1 IAM/credential foundation deployed and verified; application configuration and task integration remain pending. |
| 3 | Database initialization: application users, permissions, Flyway migrations and connection tests. | COMPLETED | A03-DBINIT1; controlled apply and independent verify passed with six service TLS/login/grant and migration checks. |
| 4 | Messaging: EventBridge, SQS, dead-letter queues and service permissions. | COMPLETED | A03-MSG1 CLOSED, 12 December 2026; deployed metadata/policies and isolated delivery accepted. Live service processing remains stage 5. |
| 5 | Six backend services: Fargate definitions, health checks, service communication and logs. | IN PROGRESS | A03-RUN1; six running healthy tasks and matching digests observed. Connected runtime, workflow and authorization acceptance remain. |
| 6 | API, authentication and frontend access. | BLOCKED | A03-WEB1; API Gateway creation explicitly denied by organization SCP; update rolled back. Platform policy review pending. |
| 7 | Besu on AWS: persistent chain storage, protected wallets, private RPC and required AWS runtime adaptations. | IN PROGRESS (implementation; not deployed) | A02/A03, including issuer environment preparation A03-I1; implementation and connected acceptance remain. |
| 8 | Operational acceptance: alarms, budget alerts, backup/restore, restart recovery and an end-to-end application journey. Issuer/minting acceptance follows dedicated setup. | NOT STARTED | A01-A03/D11/A03-I1; include tracked A01-COST1 cost-control disposition without implying idle automation already exists. |

Stage labels express verified progress rather than estimated effort. Preserve the eight-stage scope; explain any new dependency or scope change through the authoritative backlog/ADR process.

A03-NET1: CLOSED for network configuration acceptance, 10 December 2026. Owner verified all 22 expected rules across the seven runtime clients and Aurora SG: paired TCP5432 client egress/DB ingress, seven TCP443 egress rules and the existing DB outbound placeholder; no extra ingress or IPv6. No task connection executed.

### A03-IAM1 - ECS identities and generated service database credentials

CLOSED for deployed foundation scope, 10 December 2026. Added guarded caller-deployed StableCoinsRuntimeCredentials with fourteen ECS-only account/region-restricted roles, six retained generated service database credentials and seven retained 14-day log groups. Per-service execution grants restrict image pulls, logs and secret reads; ordinary task roles have no AWS grants yet. Controlled migration task can read only the observed administrator secret and six generated service credentials; migration execution has no secret access. No runtime PassRole/deployment, secret write or signing grants. Local compile, six focused suites/27 tests and packaged 27-resource synth passed. Closure requires published exact-revision CodeBuild validation, reviewed expected IAM diff, actual successful deployment, fourteen trust/policy checks and six secret metadata checks without disclosing values. Task attachment/configuration, coordinated service-secret rotation, SQL user grants and connected TLS/migration tests remain required under A03/stage 3 before runtime access is accepted. Stage 2 IN PROGRESS; stage 3 NOT STARTED.

A03-IAM1: CLOSED for foundation metadata/policy acceptance, 10 December 2026. Owner verified the deployed expected trusts, scoped inline documents, empty runtime managed attachments, six secret metadata records and seven 14-day log groups. This does not prove SQL users or task credential delivery.

### A03-DBINIT1 - Controlled private database initialization and migrations

CLOSED for database initialization scope, 11 December 2026. Exact-revision managed validation/publication succeeded for source 86e93a0c89e70a4e7313760b58dad336b4dfa1d9. Reviewed image scan reported no findings and task definition revision 2 was deployed. Controlled apply f7b22b8989db4977a3998b35cd3f72e6 and independent post-apply verify a16f853f51a84628b86387045a3c59af both stopped with exitCode=0 and their final DATABASE_INITIALIZATION_SUCCEEDED/apply or verify messages. The implemented acceptance path checks all six migration histories/checksums, no pending migrations, the complete table manifest, six real service logins over verify-full TLS, owner-write/shared-read grants and absence of runtime DDL/TRUNCATE privileges. Stage 3 is COMPLETED. Stage 2 remains IN PROGRESS for normal application configuration/task integration; restore, rotation, running services, messaging and full operational acceptance remain separate. Earlier SQLSTATE_08001 attempts remain historical evidence with no proven root cause; they did not recur in successful accepted runs.

A03-DBINIT1 connection diagnostics, 11 December 2026: original apply and read-only Fargate verify both returned SQLSTATE_08001 before PREFLIGHT, while a migration-SG CloudShell VPC client authenticated with verify-full TLSv1.3 and found zero public tables. Root cause remains unproven. Added safe fixed-category cause/type/SQL-state diagnostics and explicit DNS/TCP-only network-check mode, which exits before secrets or JDBC. Local Java 21 compilation/10 tests and TypeScript/two suites/9 infrastructure tests passed; no local Docker/Aurora execution. Pending: exact-revision managed validation and publish-init, fresh scan and digest review, task-definition update, actual network-only result, JDBC verify diagnostic, then separately approved/reviewed apply and successful full verification. Existing closure criteria and IN PROGRESS status remain unchanged.

A03-DBINIT1 closure evidence, 11 December 2026: exact runtime source 86e93a0c89e70a4e7313760b58dad336b4dfa1d9 and task-definition revision 2 completed controlled apply f7b22b8989db4977a3998b35cd3f72e6 and independent verify a16f853f51a84628b86387045a3c59af with exitCode=0 and final mode-specific success. Connected checks include six owner migration histories/no pending migrations, manifest, six TLS logins and scoped runtime grants. CLOSED for initialization; tracker stage 3 COMPLETED. Stage 2 remains IN PROGRESS and stages 4-8 remain NOT STARTED. Next read-only messaging inventory before scoped CDK preparation under existing A01/A03; no new competing queue or architecture change.

### A03-MSG1 - Dedicated AWS messaging and scoped consumer access

CLOSED for messaging infrastructure scope, 12 December 2026. Messaging A03-MSG1/stage 4 accepted 12 December 2026: source 863320f12791427508ec5363fccc6953ac070e7e managed build SUCCEEDED, reviewed 93-resource stack CREATE_COMPLETE, isolated diagnostic inspection/round-trip passed, and actual sixteen rules/eighteen targets, 35 queue attributes/resource policies and six scoped service-role policies matched. No live service processing or financial journey acceptance is implied. Actual application identity/configuration/processing remains stages 2/5/8. See docs/AWS-MESSAGING-PREPARATION.md.

A03-MSG1 preparation evidence, 11 December 2026: TypeScript compilation, five focused suites/30 tests and standalone 93-resource synthesis passed locally. Tests compare default business routes with the existing stack, bind every non-Besu Java listener to its actual owner, restrict each task policy and queue delivery policy, and exercise diagnostic reuse/ambiguous-request safety. No AWS deployment, managed validation or connected probe has yet executed. Next exact-revision CodeBuild validate and reviewed deployment/acceptance from the linked guide; stage 4 remains IN PROGRESS.


### A03-RUN1 - Six-service ECS runtime and configuration acceptance

IN PROGRESS for readiness review, 12 December 2026. Owner observed serviceArns=[] in stablecoins-testing-cluster. Prepare guarded CDK definitions/configuration for the existing six services, exact reviewed image digests, existing execution/task identities, own service secrets, private application subnets and correct service SGs. Preserve Aurora verify-full TLS and shared-schema ownership; disable runtime Flyway execution because initialization is already accepted and runtime users lack DDL. Bind the accepted dedicated bus/queue names and real AWS credential chain rather than localhost endpoints. Review Cognito identity and private HTTP discovery requirements before binding; preserve ADR-009 and internal-only Visa, default-off Besu/issuer and explicit simulated blockchain mode until separate acceptance. Closure requires exact-source managed validation, scan-reviewed release manifests, reviewed actual resource/security diff, deployed private services, steady health/log checks, actual service-role DB/messaging access and required authenticated internal communication. No deployment, financial journey, public testnet or AWS Besu acceptance is established by preparation. Coordinate stage 2 configuration and stage 6 identity/access dependencies; do not bypass authorization to make health checks pass.


A03-RUN1 identity readiness, 12 December 2026: existing candidate pool/client metadata shows separate browser authorization-code and internal client-credentials/scope configuration. Browser callbacks remain Codespaces URLs. Review hosted domain, protected outbound token acquisition/refresh and exact internal addressing before acceptance; no ownership adoption or auth bypass. Coordinate browser callback configuration with stage 6. No Cloud Map namespace exists in the observed inventory; choose reviewed private service addressing under the accepted architecture before deployment.


A03-RUN1 credential readiness, 12 December 2026: existing stablecoins/demo/cognito-service-client metadata is confirmed; documented JSON keys are clientId/clientSecret. Inbound Cognito validation is implemented, but outbound service-token acquisition remains an implementation/acceptance gap per the shared configuration guide. Reuse the existing protected reference after redacted shape/client agreement validation; provide least-privilege retrieval and in-memory expiring token handling for actual required callers, with no credential logging or copied plaintext configuration. Close only on authenticated runtime evidence, not secret existence.


A03-RUN1 prepared implementation, 12 December 2026: guarded 21-resource stopped-by-default ECS/Cloud Map stack, explicit private role/SG/secret/messaging/JWT bindings, bundled public CA for all six images and runtime migration disablement are implemented locally. Exact-six-digest release helper blocks incomplete scans and any finding; manifests are non-secret and are not silently overwritten. TypeScript and five suites/22 tests passed; managed exact-source validation, fresh image publication/scans, reviewed deployment and connected acceptance remain. The explicit running switch starts existing consumers/workers and is a separate reviewed action, not automatic acceptance. Protected outbound HTTP token acquisition remains open; existing token issuance/decoded claims passed without signature verification. Guide: docs/AWS-BACKEND-SERVICES-PREPARATION.md.


### A03-WEB1 - Authenticated AWS application access

IN PROGRESS, 14 December 2026; owner explicitly authorized stage 6 alongside A03-RUN1. Prepare, validate and publish dedicated access definitions under ADR-009: private ALB/VPC Link/five API targets, existing Cognito JWT, private S3/CloudFront/WAF frontend and safe public-client callback merge. No new business microservice or secret, no browser credential secret, no Visa exposure, no migration or feature activation. Preserve exact scanned runtime images and service ownership including nested payment ledger/reconciliation routes. Closure requires managed exact-source validation, reviewed resource/SG diff, healthy five ALB targets, deployed edge/static assets, TLS, preserved callback/client settings, working PKCE browser login, missing/invalid/expired token rejection, correct customer/role access and required API routing. Feature implementation/activation remains A03-RUN1 and full journey/recovery stage 8. Track edge-only ingress explicitly: the regional execute-api endpoint remains reachable to valid JWT callers and bypasses CloudFront WAF; do not claim WAF covers direct regional API requests. Review/accept or implement appropriate origin enforcement before declaring this security boundary complete. CloudFront WAF/static stack us-east-1 needs deployment permissions; do not alter organization VPC controls or bootstrap new permissions as a shortcut. Existing Codespaces callback URLs must remain. Guide: docs/AWS-APPLICATION-ACCESS-PREPARATION.md. Local preparation is not AWS/browser acceptance.


A03-WEB1 blocking evidence, 14 December 2026: regional access creation was explicitly denied by an organization SCP for apigateway:POST on the regional /apis resource; stack UPDATE_ROLLBACK_COMPLETE. Owner contacted the admin team. Do not retry or use an unapproved topology/principal/region to evade policy; resume after an approved deployment path is confirmed. Six existing services remain at expected counts after rollback. Edge/static hosting is not deployed.

A03-RUN1 independent evidence tooling, 14 December 2026: validated read-only runtime:inspect follows current tasks and compares approved digests, roles, own secret references and TLS/migration/profile/bus settings, with bounded sanitized log summaries. Two suites/9 tests and TypeScript passed locally, helper and Bash guide syntax passed. No managed/deployed inspection claimed. Connected SQL/messaging/authorization, membership configuration and coordinated workflow activation remain open. The helper needs no new image or resource deployment. Guide: docs/AWS-BACKEND-SERVICES-PREPARATION.md, read-only inspection section.


A03-RUN1 membership preparation, 15 December 2026: owner confirmed all six recorded Oregon subjects exist and are enabled/confirmed, and prepared an ignored membership-only candidate for two customers. Optional CDK binding accepts only exact recorded memberships/payment roles, rejects unrelated Spring overrides and requires explicit cluster confirmation. Default has no membership injection; configured deployments roll six task definitions without changing images, IAM, networking, migrations or feature flags. Remaining closure: managed exact-source validation, reviewed diff/deployment, fresh health/bindings and connected customer/role rejection/acceptance tests. Unavailable private routing/wallet/provider overrides and customer prerequisite data are not recovered by the membership candidate; review before capability activation under this same item. No AWS changes or business events performed locally. A03-WEB1 remains blocked pending the platform decision. Guide: docs/AWS-BACKEND-SERVICES-PREPARATION.md, recorded demo memberships section.


Validation, 15 December 2026: installed TypeScript compilation passed; three infrastructure suites/19 tests and five existing Codespaces configuration tests passed. Recorded subject data now has one shared JSON source, preserving the previous Codespaces helper exports. Initial direct helper import failed under Jest resolution and was replaced with the shared metadata dependency; final suites passed. No AWS validation/deployment or connected authorization acceptance executed locally.


Standalone membership-enabled CDK synthesis and Bash guide syntax passed. Synthesized 21 resources and six membership bindings with workflow flags unchanged. Local fixture image digests were synthetic; no AWS resource or runtime image change was performed.


## 16 December 2026 - A03-I1 signer separation and managed gate

A03-I1 is IN PROGRESS (superseding its earlier OPEN/deferred status following the
owner's explicit AWS mint implementation request). Optional default-off AWS
runtime/signing configuration is prepared. Java requires a reviewed nonzero
legacy-payment-signer reference and rejects issuer/payment signer reuse before
secret access; local runtime behavior remains isolated. CDK requires explicit
simulated screening outcome and cluster/contract activation confirmations.
Focused Java tests passed20 with no skips; five affected infrastructure suites
passed28; TypeScript and three validation-runner tests passed. These are local
checks only. Versioned customer-only setup has four compiled Docker integration
cases, not locally executed. Managed validation must execute these and existing
issuer database/security gates before application activation. Documentation:
AWS-ISSUER-RUNTIME-CONFIGURATION.md and AWS-MINTING-ACCEPTANCE.md.

Remaining closure: managed exact-source tests, complete pre-mint refund/rescreening
under I04, durable AWS Besu/provisioning/setup, permissions/secret/key review,
private browser access under proposed ADR-019, real connected mint/accounting/
reconciliation and restart/restore evidence. No burning, mint or AWS resource
change was performed. Do not mark I04/A03-I1 complete from this adapter increment.


## 16 December 2026 - Managed PostgreSQL image pull failure

A03-I1 managed validation build8c59e4fb-9651-4029-8e29-be7d423886a7 FAILED in
PRE_BUILD at exact431be43. Owner log shows Docker Hub HTTP429 unauthenticated
pull-rate limit for postgres:16-alpine. Affected payment DB suites could not
start; downstream reactor modules were skipped, so no integrated acceptance is
established. Build ran06:34:33-06:40:03UTC (12:04:33-12:10:03IST), about5m31s.
Change the six issuer-gate PostgreSQL fixtures to the ECR Public Docker Official
Image compatible substitute already used by DatabaseInitializationIT. Preserve
all test selection, assertions, report freshness and zero-skip gates. Do not
blindly restart the failed build or weaken validation. No runtime image, Aurora,
issuer activation or financial operation is changed by the test-fixture repair.

16 December 2026 fixture-fix validation: Java test-compile passed across payment,
blockchain and settlement-ledger modules after switching six disposable Postgres
fixtures to the existing ECR Public-compatible image source. Tests were not run
locally because Docker is unavailable; this is compilation evidence only. Initial
sandbox compiler-resource failure and a PowerShell option-quoting mistake were
resolved before the successful 1m31s compilation. Publish the narrow fixture fix
and run a fresh exact-source managed validation attempt; prior failed build is
retained as failure evidence. No business runtime code or acceptance gate changed.


## 17 December 2026 - I04-A2 unsigned mint recovery implementation

Owner requested completion of minting implementation/testing without another
approval pause. Implemented append-only simulated refund requests with two
independent approvals, operation-level signing/refund fences, exact confirmation,
immutable ledger compensation and refund reconciliation. Added controlled
screening reviews with fresh approval sets; preserve original instruction deadline
and all earlier evidence. No signed/unknown/reverted submission is refunded by
this branch; retain the original obligation/hash under I04. Historical unsigned
refunds can settle after issuance-limit/policy changes without reauthorizing mint.
Guide: ISSUER-UNSIGNED-RECOVERY.md. Burning remains excluded.

I04-A2 remains IN PROGRESS until fresh managed PostgreSQL race/migration/atomicity
and source-binding tests pass, then connected UI/accounting/reconciliation evidence
is collected. Eight mandatory DB suites now require minimum74 cases, and five
explicit unit reports must pass with zero skips. A03-I1 provisioning/private AWS
acceptance remains unfinished; source implementation is not a deployed feature.

## 17 December 2026 - I04-A2 managed regression follow-up

I04-A2 remains IN PROGRESS. Managed validation of a54c8ed exposed shared corrupt-evidence test state and stale payment migration version assertions. Correct fixture isolation with rollback plus absence assertions and advance all three payment migration expectations to V23, preserving the complete migration-chain checks. Closure still requires all eight fresh zero-skip DB suites, subsequent connected acceptance and existing I04/A03-I1 gates.


## 18 December 2026 - c922361 AWS release acceptance update

Owner supplied managed validation e3d2dfd5-d914-499e-a830-cc249337a93f and publication f14efccc-73e6-4b30-b9ff-0d876ef165e9 SUCCEEDED at exact c9223617449cd32564bea37f18e2d5526891f98d. All six scans/digest pins passed; Aurora apply and independent verify completed STOPPED/exit0 with final mode-specific success. StableCoinsTestServices UPDATE_COMPLETE and six steady healthy tasks with exact images/configuration/no bounded-log findings are observed. I04-A2/A03-RUN1 remain IN PROGRESS for authenticated processing and connected mint/refund/rescreening acceptance; issuer disabled, MOCK remains declared and membership reference is not authorization acceptance. A03-I1 AWS Besu/setup/TLS/private-access requirements remain. Stage3 remains COMPLETED for this release; stages2/5/7 remain IN PROGRESS and stage6 blocked under proposed ADR019. Burning deferred.

## A02-H1 - Private AWS Besu host foundation (18 December 2026)

CLOSED for the empty host foundation, 18 December 2026, from exact8003527 managed validation, reviewed deployment and connected EC2/IAM/SG/EBS/SSM/boot/provenance acceptance. The authorized SSM session exited, and the exact100-GiB data volume remains unformatted/unmounted. Following ADR-020 acceptance, implemented the isolated host preflight,
CDK stack and runbook under infrastructure/besu/aws. Existing six application
services/images/memberships and Aurora remain unchanged; issuer remains disabled.
Closure requires exact-source local and managed validation, reviewed eight-resource
security/cost diff, actual deployment, private-instance/IMDSv2/termination protection,
least-privilege SSM connectivity and actual retained encrypted root/data attachment
checks including DeleteOnTermination=false. No chain or issuer acceptance follows
from this host-only milestone. A02/A03-I1 retain node/bootstrap, TLS/private PKI/DNS/
JVM trust, permissioning, state recovery, issuer identities/contracts, original-hash
setup replay and connected mint/accounting/reconciliation/restore. No autoformat,
reset or destructive replacement; track runtime evidence in activity history.

18 December 2026 A02-H1 local validation: TypeScript noEmit passed; four focused suites40 tests and final host-only rerun20 tests passed, zero failures/skips. Standalone npm/CDK synth passed with synthetic local AMI/source inputs. Managed validation, actual AMI/SSM/resource permissions/cost and AWS hosting acceptance remain unexecuted; no chain, mint or service-image change. A02/A03-I1 remain IN PROGRESS; no closure from local results alone.

18 December 2026 A02-H1 source publication: exact 13-file commit800352796fc005af2e1e21a201b1c27fc53ebe0d published non-force, tree/commit/remote verified. Local compile/tests/synth passed; managed validation and AWS preflight/diff/deployment/SSM/storage acceptance pending. A02-H1 remains VALIDATION REQUIRED; A02/A03-I1 IN PROGRESS. Preserve deployed c922361 images/database, issuer disabled, burning deferred.

18 December 2026, 15:39:12 UTC A02-H1: owner confirmed managed validation dfd2b2d9-6aa7-4145-bfce-015b1d187631 SUCCEEDED at exact800352796fc005af2e1e21a201b1c27fc53ebe0d. Gate passed; host live preflight, reviewed resource/security/cost diff, deployment and SSM/storage checks still required. A02-H1 stays VALIDATION REQUIRED; A02/A03-I1 remain IN PROGRESS. No new application images or migration rerun required.

18 December 2026, 15:47:50 UTC A02-H1: owner confirmed StableCoinsTestBesuHost CREATE_COMPLETE at8003527, HOST_FOUNDATION_ONLY/issuer disabled. Host foundation now deployed; actual EC2/SSM/SG/IAM and retained encrypted attachment acceptance remains required before closure. A02/A03-I1 chain/issuer/TLS/restore criteria unchanged. No Besu startup or mint established.

18 December 2026,16:10:44 UTC A02-H1: actual EC2 health/private placement/IMDSv2/termination protection, both expected-key encrypted retained volumes, closed-inbound SG and SSM Online passed in owner output. Remaining host closure: actual IAM/profile scope and authorized scoped administration/provenance checks. Chain/issuer/TLS/restore acceptance remains A02/A03-I1; no mint or burning activation.

18 December 2026,16:16:32 UTC A02-H1: actual host instance profile, EC2-only trust, exact regional SSM-only inline policy and empty managed attachments verified. Remaining foundation closure: authorized SSM session and boot/provenance/storage inspection. No chain/issuer/mint activation; A02/A03-I1 remain IN PROGRESS.


## A02-H2 - Guarded AWS storage and node bootstrap

IN PROGRESS (preparation). A02-H1 accepted only the empty host. Inventory installed
Python/Node/container/storage tools before selecting pinned artifacts. Implement
versioned explicit initialization/mount and bootstrap tooling that binds exact
instance/provenance/EBS identity, refuses existing signatures/unexpected state,
retains filesystem/chain/setup identity across restart and never resets or blindly
recreates. Pin reviewed runtime packages/Besu image and verify artifacts before
execution. Closure requires published source and tests, managed validation,
reviewed explicit setup, actual mount/toolchain/node identity/block progress and
safe restart/replay evidence. Fresh-volume formatting is an explicit reviewed
operation; read-only inventory does not authorize an unversioned installer.
TLS/private PKI/DNS/JVM trust, scoped RPC exposure, issuer identities/contracts,
original-hash recovery and connected financial/restore acceptance remain A02/A03-I1;
issuer execution remains disabled and burning deferred.

18 December 2026,16:25:08 UTC A02-H2 inventory: host has Python3.9, util-linux and xfsprogs, but Docker/Node absent. Query locked AL2023 release and available exact runtime RPM versions before preparing reviewed bootstrap. No install/update/format/start performed; A02-H1 CLOSED and A02-H2 IN PROGRESS.

18 December 2026 A02-H2: locked AL2023 release2023.12.20261217 and exact Docker/Node22
candidates observed through exited SSM session. Versioned toolchain plan/install
helper prepared with identity guards, explicit confirmation, durable journal,
persistent Docker masks and no blind transaction retry. Portable tests15 passed;
Linux-specific tests2 pending managed execution. Publication/managed validation,
actual host package verification, npm/locked JS dependencies and Besu digest,
guarded storage, node startup and restart evidence remain required. No formatting,
daemon startup or issuer activation; A02-H2 remains IN PROGRESS.

18 December 2026,16:47:22 UTC A02-H2: guarded toolchain seven-file revision
f2adf459dd53fd2d5e2126cbd10eb8b78bd9dd96 published and remote verified.
Local Python15/CDK24 tests passed; two Linux tests pending managed validation.
Managed build not started/reported and host installer not executed. Next ordinary
CloudShell exact-revision validate, then inspected host plan. No item closure.

18 December 2026,17:02:48 UTC A02-H2: managed build593e4ab1-fd24-44bb-bfb1-9b6657137f02
SUCCEEDED at exactf2adf459. Configured managed gate accepted; host plan/installation
not executed. Next exact-blob SHA256-verified plan via authorized SSM, review actual
context/fingerprint/versions before install. Storage/node/TLS/issuer/restore gates
unchanged; IN PROGRESS, no chain or financial acceptance inferred.

18 December 2026,17:08:00 UTC A02-H2: exact-revision/hash-connected host plan passed;
expected identity/release/package pins and no installed runtime/journal confirmed.
Session closed. Next fingerprint-confirmed guarded runtime installation, then
actual verified result; no installation result yet. A02-H2 remains IN PROGRESS;
chain/storage/TLS/issuer and recovery criteria unchanged, mint disabled.

18 December 2026 A02-H2: connected install halted EXECUTABLE_VERSION_MISMATCH.
Published ordering indicates RPM inventory and inactive/masked unit checks passed,
but actual executable outputs/which mismatch are unknown. Preserve STARTED journal;
no automatic or manual reinstallation. Inspect both client versions/RPMs/current
units/processes/journal before classifying or designing a reviewed repair.
Toolchain NOT ACCEPTED; A02-H2 IN PROGRESS, no chain/issuer activation.

18 December 2026,17:48:56 UTC A02-H2: RPMpins match; Docker CLI25.0.14 build0bab007
versus RPM25.0.18; Node22 matches. Docker units masked/inactive, no matching package/
container process reported, STARTED journal preserved. Require RPM integrity,
owner/vendor/signature/file digests and daemon version inspection before classifying
packaged variation or altered executable. No version allowlist relaxation or repair
yet; toolchain not accepted and A02-H2 IN PROGRESS.

18 December 2026,18:00:45 UTC A02-H2: vendor RPM integrity/file ownership/header
hashes match actual binaries; package intentionally contains CLI25.0.14 and
engine25.0.18. Fixed verifier assumption with separate exact outputs/hashes,
both-package integrity and ownership. Added locked explicit complete action with
full original journal context/fingerprint, package-activity checks and preserved
completion evidence; no DNF/service mutation. Local/managed validation and connected
completion remain separate required gates. No host repair result yet; IN PROGRESS.

Component verifier correction local validation:28 portable tests passed,3 Linux
checks skipped locally, no failures. Historic fingerprint preserved. Managed
Linux validation and explicit connected complete still required before accepting
toolchain; A02-H2 remains IN PROGRESS for storage/node/bootstrap/restart criteria.

Component-verifier correction2af56eb2e26d10a1af0a7fb273fa6f5a3faa581e published,
exact source/commit/remote verified;28 portable tests passed,3 Linux checks pending
managed run. Host remains STARTED/masked with no connected complete result. Next
CloudShell exact-revision validate; then explicit complete, not reinstallation.
A02-H2 IN PROGRESS; no image publication or database migration needed for this fix.

19 December2026 IST A02-H2: owner confirmed managed build72e20dd0-ad48-4891-86af-c0bf074140c0
SUCCEEDED at exact2af56eb2. Configured managed correction gate accepted; actual
host complete not executed. Next open SSM, then separately verify-existing complete
under original fingerprint/journal. A02-H2 remains IN PROGRESS; no toolchain or
chain/issuer closure from build alone.

19 December2026 IST A02-H2: new2af56eb2 complete stopped at rpm -V nodejs22.
Detailed findings omitted by wrapper's stderr-only error rendering; inspect raw
verification stdout/exit before classifying. Preserve journal and masks; no DNF
or restart. Include actionable command-failure diagnostics in the reviewed fix;
reject unreviewed integrity differences. Completion remains unaccepted.

19 December2026 IST A02-H2: Node verification reports only mode/type difference
on ghost-marked /usr/lib/node_modules. Inspect actual root-owned alternatives
link chain/target and RPM metadata before any narrowly reviewed treatment; do not
suppress RPM mode checks globally or mutate alternatives. Completion unaccepted.

19 December2026 IST A02-H2: supplied exact root-owned Node22 alternatives chain and
RPM ghost directory metadata explain isolated M finding. Prepared v3 exact-report
and independent link/ancestor/ownership/writability verification; all other RPM
findings fail. Fixed omitted stdout diagnostics.36 portable tests passed,4 Linux
checks pending managed run. Publication/managed validation/connected complete
required; no host journal completion or chain/issuer acceptance yet.

19 December2026 IST A02-H2: six-file Node alternatives/diagnostic correction
419d8ecefc4fd1194b129a2248a35c794551457e published and remote verified.36 portable
tests passed,4 Linux checks await managed gate; no managed ID/result or new host
complete yet. Next one-action-at-time exit SSM, exact source update, managed
validate, then explicit corrected complete. No toolchain/chain/issuer closure.

19 December2026 IST A02-H2: managed build322bdc9d-3e68-4b7d-a61c-465c7b048b5d
SUCCEEDED at exact419d8ece. Node alternatives/verifier code gate accepted. Host
complete not yet executed for this source; no runtime-tools acceptance from build
alone. Next one-step SSM open, then separately hash-verified complete. A02-H2
remains IN PROGRESS for toolchain completion/storage/node/restart acceptance.

## A02-H2-T1 - AWS runtime tools (bounded milestone)

CLOSED, owner evidence18 December2026,19:29:21UTC (19December00:59:21IST).
Exact419d8ece source/managed gate and connected TOOLCHAIN_EXISTING_INSTALLATION_VERIFIED
accept installed pinned Docker/Node RPMs, separate binary identities/digests,
strict package integrity with independently verified exact Node alternatives,
original context/fingerprint, atomic COMPLETE journal and inactive/masked Docker.
No repeated package transaction. This does not close parent A02-H2 or establish
Docker daemon, container/node/chain, TLS, issuer or financial functionality.

## A02-H2-S1 - Guarded AWS chain storage (within existing A02-H2 scope)

CLOSED, bounded storage milestone accepted20 December2026. Published/managed and
connected stages established retained100-GiB volume identity/root exclusion,
explicit non-forcing XFS creation with durable UUID intent, independent on-disk
verification, protected mount/marker, stable EBS links and enabled exact boot unit.
Actual host reboot followed by exact2d7f611 verifier returned rebootObservedtrue
with the same UUID99be4cee-b185-4471-a76c-fc5533b5c97d and accepted volume/marker/
options. Source/unit and partial-operation guards remain; no reset or repeated
format occurred. Detailed dated evidence is in docs/36 and ignored local records.
This closes storage only. Parent H2, runtime startup guard SG1, Besu/TLS/issuer/
mint acceptance and coordinated backup/restore remain open. Historical updates:

19 December2026 IST A02-H2-S1 inventory: exact data serialvol008eb90fe37e59666
currently /dev/nvme1n1,100G with no listed partitions/FSTYPE/UUID/mountpoint; root
serialvol0729bdc484e474c9e is separate nvme0n1. Next read-only signature probe;
blank lsblk is not authorization to format or evidence that the disk is empty.
Storage initialization remains unimplemented/unexecuted; IN PROGRESS.

19 December2026 IST A02-H2-S1: wipefs --no-act on exact mapped data device returned
no signatures/exit0 at19:36:49UTC. No erasure or initialization. Next machine-readable
serial/byte-size/type/read-only/parent/filesystem/UUID/mount inventory for real
storage-helper fixtures, then versioned guarded implementation/test/review before
any format. No recognized signatures is not proof that all disk contents are zero.


19 December2026 IST A02-H2-S1: captured full live lsblk JSON as regression fixture.
Read-only storage preflight prepared;54 portable tests passed,4 Linux-only skipped.
No formatting/mounting capability implemented. Proposed XFS/mount path/options
require live preflight review before separately guarded initialization. Source
publication/managed validation/live preflight pending; storage closure criteria
unchanged. Runtime-tool T1 remains CLOSED; S1/parent H2 remain IN PROGRESS.


19 December2026 01:30IST A02-H2-S1: read-only storage preflight commitb72259f
published and remote verified.54 portable tests passed,4 Linux-only skipped.
Exact-source AWS managed validation and connected read-only preflight pending.
No build/host operation running; no formatting/mounting capability in this commit.


19 December2026 01:44IST A02-H2-S1: managed buildf10b138e-690d-4727-90a0-eae114b65fbd
SUCCEEDED/COMPLETED at exactb72259f. Code-validation gate accepted; connected
read-only preflight remains pending. No storage initialization/activation occurred.
S1/parent H2 remain IN PROGRESS; next one action opens SSM, then separate preflight.


19 December2026 01:53IST A02-H2-S1: exactb72259f connected read-only preflight
PASSED; bound host/data/root identities and fingerprintf03cc186ac49fe28cb4253f7062753e0541a7a91835dce82803c948e10151da3.
No filesystem/mount/daemon change. Guarded filesystem creation implementation
next; explicit format review and exact-source managed validation precede execution.
Mount/persistent identity/restart acceptance remain separate pending closure gates.


19 December2026 IST A02-H2-S1: bounded filesystem-only initialize/verify/complete
source prepared with durable UUID intent, no-force single mkfs, replay refusal,
identity/probe/formatter checks and observation-only completion.73 portable tests
passed;6 Linux-only checks skipped. Publication and managed validation pending;
no connected format/mount or persistence acceptance. S1/parent H2 remain open.


19 December2026 02:16IST A02-H2-S1: guarded filesystem-only creation revision677118d
published and remote verified.73 portable tests passed;6 Linux-only skipped.
Managed validation, explicit host format review/creation and independent verify
remain pending. Mount and restart acceptance remain unimplemented/unexecuted.
No build or host operation running. Parent H2/S1 remain IN PROGRESS.


20 December2026 A02-H2-S1: exact677118d managed validation passed; owner-approved
connected initialization returned FORMAT_COMPLETE/XFS UUID99be4cee-b185-4471-a76c-fc5533b5c97d.
Creation accepted only; independent verification, guarded mount/ownership/identity
markers and restart/persistence acceptance remain pending. Parent H2/S1 IN PROGRESS.

## A02-REDEPLOY-1 - Repeatable deployment in another AWS account

DEFERRED by owner20 December2026 to continue the working prototype. Preserve the
current versioned scripts and deployment guidance; do not expand portability now.
Current Besu helpers bind exact accepted account/region/AMI/instance/root/data IDs
and preflight fingerprint. Closure requires reviewed environment inputs without
weakening identity guards, a complete ordered runbook including bootstrap/IAM,
images/stacks/storage/chain/secrets/configuration/browser access and acceptance,
and demonstrated deployment/recovery in a separate authorized account. A source
archive is a reference copy, not evidence of redeployment or a live-state backup.


20 December2026 A02-H2-S1: independent low-level blkid verification passed
for exact expected UUID99be4cee-b185-4471-a76c-fc5533b5c97d, labelsc-besu-data,
TYPExfs, USAGEfilesystem, block4096. Filesystem creation/independent probe accepted;
mount/identity markers and persistence/restart acceptance remain pending. Read the
saved initialization journal before guarded mount implementation. S1/H2 remain open.


20 December2026 A02-H2-S1: saved FORMAT_COMPLETE record matches accepted UUID,
context/fingerprint and timestamps. Guarded mount/marker source prepared,92 portable
tests passed,8 Linux-only skipped. Publication/managed validation and connected
mount/marker/verification pending. Automatic remount/restart acceptance remains
pending under existing S1 criteria. S1/H2 IN PROGRESS; portability/burning deferred.


20 December2026 10:07IST A02-H2-S1: guarded mount/marker source7f3a066 published and
remote verified.92 portable tests passed,8 Linux-only skipped. Exact-source managed
validation, connected plan/mount/marker acceptance and independent verification
pending. Existing automatic-remount/restart closure criteria remain pending. No
AWS build or host process running; S1/H2 IN PROGRESS. Portability/burning deferred.


20 December2026 A02-H2-S1: managed build8040c223-c5c7-4193-9e6d-126b74ef1da7
SUCCEEDED/COMPLETED at exact7f3a066. Code gate accepted. Connected mount plan,
mount/marker verification and persistence/restart acceptance remain pending.
Next one action opens SSM, then separate read-only plan. S1/H2 remain IN PROGRESS.


20 December2026 A02-H2-S1: connected7f3a066 plan and explicit mount passed for exact
accepted UUID/volume/target/options. No format repeated; no boot configuration or
Docker/Besu/issuer startup. Independent kernel/marker evidence next, then existing
automatic remount/restart closure criteria. S1/H2 remain IN PROGRESS.


20 December2026 A02-H2-S1: independent kernel mount/marker, stable EBS by-id/UUID
links and active mount without a persistent unit verified. Storage-only boot-unit
helper prepared;105 portable tests passed,10 Linux-only skipped. Publication,
managed validation, connected boot configuration and explicit reboot persistence
acceptance pending. S1/H2 remain IN PROGRESS; portability/burning deferred.

## A02-H2-SG1 - Runtime storage identity before Besu startup

OPEN, within accepted A02-H2 node bootstrap/restart scope. Before every Besu start,
verify expected EBS volume, real mount, filesystem UUID/options and protected
on-volume identity plus the initialized chain identity. Fail before writing when
the mount is absent, wrong, stale or falls back to the OS disk. No formatting,
identity regeneration or chain reset. Runtime checks must support Docker already
active; do not weaken or silently reuse the setup-only inactive-Docker verifier.
Close with node startup and stop/start failure-path evidence under parent H2.


20 December2026 17:37IST A02-H2-S1: boot-mount configuration source2d7f611 published
and remote verified;105 portable tests passed,10 Linux-only skipped. Managed gate,
connected plan/install/verification and explicit reboot acceptance pending. No AWS
build or host configuration operation running. Current manual mount accepted;
S1/H2 remain IN PROGRESS; runtime guard A02-H2-SG1 OPEN. Portability/burning deferred.


20 December2026 A02-H2-S1: exact2d7f611 managed and connected boot configuration passed.
Independent loaded/active/enabled unit and BOOT_MOUNT_COMPLETE verified. Pre-reboot
bootID643e95a7-5631-4bce-9ba8-f3a17f7aca37 saved. Controlled reboot and same-storage
identity/marker/options verification remain pending; S1/H2 IN PROGRESS, SG1 OPEN.
No reboot or chain activation yet; portability and burning deferred.


## A02-H2-R1 - Besu container image provenance

CLOSED — bounded image-provenance/readiness scope accepted for Besu Version 2.
The selected private ECR digest is recorded in infrastructure/besu/aws/besu-v2-image-acceptance.json.
Application preservation, ECR Basic zero-findings and isolated launcher/native/storage acceptance passed.
Version 1 remains retained with its three medium findings; it is not approved for runtime use.
Chain bootstrap, storage startup guards, private RPC/TLS and issuer acceptance remain separate.

## A02-H2-D1 - Guarded Docker engine activation

CLOSED — guarded Docker activation and connected engine verification accepted.
DOCKER_ENGINE_VERIFIED retained fingerprint 5d2113a85678f47ca1234491b63a20468c8e482194ab0b264d0c9ac7c9df8025.
Docker uses its private Unix socket; boot autostart remains disabled.
This closure does not authorize chain startup. Retain the original activation journal.

### A02-H2-D1-F1 — Docker runtime directory verification
- Status: CLOSED — AWS validation and connected engine verification passed; recorded 2026-12-20 18:52:39 UTC.
- Parent: A02-H2-D1.
- Scope: narrowly verify Docker-created directory-mode changes without weakening other RPM or executable checks.
- Evidence: six focused tests passed; full root suite 133 tests, zero failures, zero skips.
- Closure: published exact revision passes managed AWS validation, and connected verification/completion accepts the existing Docker engine while preserving the original activation intent and starting no containers.
- Remaining runtime and image acceptance stays under A02-H2-D1, A02-H2-R1 and A02-H2-SG1.

- Closure evidence: Revision 2f490b24af33c61f41edaf3dfd92ea30bcec5e4f; CodeBuild c7fb6674-018b-47cc-8f08-3fbc4a275dbc SUCCEEDED. Connected completion returned DOCKER_ENGINE_VERIFIED with original fingerprint 5d2113a85678f47ca1234491b63a20468c8e482194ab0b264d0c9ac7c9df8025. Private Unix socket verified; boot autostart disabled. No image or container started; chain and mint remain disabled.

### A02-H2-R1-SCAN1 — Pinned Besu image scanning
- Status: CLOSED — dedicated repository/manual scanning capability accepted; selected Version 2 passed the ECR Basic zero-findings gate. Version 1 remains retained and blocked.
- Parent: A02-H2-R1.
- Scope: dedicated Besu ECR repository, narrowly scoped mirror/scan job, and digest-bound Basic scan evidence. Existing six application repositories remain unchanged.
- Acceptance: tested and reviewed infrastructure; deployed scan job; pinned image/config identity verified; completed ECR scan with zero findings at every reported severity, otherwise explicit review remains required.
- A scan-gate pass alone does not approve chain startup or minting. Remaining runtime acceptance stays under A02-H2-R1 and A02-H2-SG1.

- Source validation: 154 Python tests passed with zero skips in root AWS CloudShell at 2026-12-20 19:39:13 UTC; TypeScript compilation passed; two CDK/build suites passed all 13 tests. Focused coverage includes nine gate tests and twelve worker tests. No scanning resources have been deployed and no ECR dependency scan has run.

### A02-H2-R1-SCAN2 — Scan-record readiness handling
- Status: CLOSED — bounded readiness handling source-tested, deployed and exercised by build 114ea1ee-89a0-41c8-9e9c-2c521a12048d; completed findings reached the gate without the original ScanNotFound waiter failure.
- Observed: the initial waiter stopped on ScanNotFoundException; the same image scan subsequently completed.
- Closure: bounded readiness polling with a deadline; preserve fail-closed handling of permission and terminal scan errors; tests and connected validation; no duplicate push or scan request during readiness recovery.

### A02-H2-R1-IMG1 — OS-patched Besu candidate
- Status: SUPERSEDED — Ubuntu-patched Version 1 is retained with three medium findings. The owner-selected Corretto-based Version 2 was accepted under A02-H2-R1-IMG1-F6; its Java runtime intentionally differs.
- Parent: A02-H2-R1. Preserve the reviewed 26.11.2 application/JRE file contents while updating OS packages from a fixed, signature-checked Ubuntu snapshot.
- Closure: tested build integration; published and managed-validated source; reviewed deployment; recorded candidate config/digest and package inventory; unchanged application/JRE file manifest; completed scan satisfying the existing zero-findings gate; isolated compatibility evidence. Chain startup remains separately gated.

### A02-H2-R1-IMG1-F1 — Embedded BuildSpec size
- Status: CLOSED — compressed embedding and size guard tested, managed-validated and deployed; subsequent accepted deployment used a 21,876-byte BuildSpec.
- Parent: A02-H2-R1-IMG1.
- Cause: CodeBuild rejected the inline BuildSpec above its 25,600-character limit; CloudFormation completed rollback.
- Closure: exact embedded-source recovery and hash verification tested; managed validation passed; reviewed deployment accepted by CodeBuild. Image scan acceptance remains under the parent item.

### A02-H2-R1-IMG1-F2 — Diagnose patched-image build failure
- Status: CLOSED — diagnostic logging exposed the underlying build failures; Version 1 subsequently built, published and completed its scan without bypassing the gate.
- Parent: A02-H2-R1-IMG1.
- Failed build: 5cf9f656-58ea-436d-856b-e5d9a0ba0a87.
- Closure: retain Docker build failure output, identify and correct the observed cause, and complete the candidate build and scan without weakening package verification.

### A02-H2-R1-IMG1-F3 — Bootstrap image HTTPS trust
- Status: CLOSED — CA bootstrap and portability corrections validated; connected Version 1 build successfully fetched HTTPS snapshot indexes.
- Parent: A02-H2-R1-IMG1.
- Observed cause: build 1b58630e-5b1f-47b3-b2d8-798a22a42990 reported no system certificates and failed HTTPS verification for the Ubuntu snapshot.
- Correction: validate and copy the managed worker system CA bundle into the build context, record its hash, then install ca-certificates from the signed fixed snapshot.
- Closure: bootstrap and rejection tests pass; managed build completes with HTTPS and package-signature verification enabled; candidate scan acceptance remains under the parent.

### A02-H2-R1-IMG1-F4 — Isolate APT snapshot sources
- Status: SUPERSEDED FOR SELECTED RUNTIME — exclusive snapshot sources were verified by the successful Version 1 build; final image acceptance uses the alternative Version 2 path under F6.
- Parent: A02-H2-R1-IMG1.
- Evidence: build b80e1301-3bee-4d99-8402-8618575c7460 successfully fetched HTTPS snapshot indexes but also fetched inherited live archive/security indexes; the guard stopped it.
- Correction: explicit dated HTTPS snapshot sources, Ubuntu archive signing key, inherited source discovery disabled for every apt-get invocation, and stale indexes removed.
- Snapshot redirection is disabled only on already date-pinned source URLs; signature and TLS checks remain enabled.
- Closure: source isolation tests and managed validation pass; connected image build uses only the fixed snapshot and passes existing scan acceptance.

### A02-H2-R1-IMG1-F5 — Remaining patched-image findings
- Status: CLOSED VIA REPLACEMENT — Version 2 passed the zero-findings gate and isolated compatibility. The three Version 1 findings remain recorded; Version 1 is retained, not declared fixed.
- Parent: A02-H2-R1-IMG1.
- Findings: CVE-2026-127040, CVE-2026-127039 and CVE-2026-120666.
- Next: assess supported package fixes or runtime packaging with dependency and compatibility evidence.
- Closure: replacement candidate passes the existing scan gate and isolated compatibility checks.

### A02-H2-R1-IMG1-F6 — Evaluate alternative Java runtime base
- Status: CLOSED — Version 2 image readiness accepted; private-chain and business acceptance remain under the parent.
- Parent: A02-H2-R1-IMG1.
- Closure: verified immutable image identity, supported scanner coverage, accepted findings, unchanged Besu application files, native-library and isolated compatibility acceptance.

- A02-H2-R1-IMG1-F6 update: released Expat fix identified in ALAS2023-2026-3657; separate candidate recipe written, not tested or built. Require unchanged Java files and unchanged non-Expat package inventory before scan acceptance.

- A02-H2-R1-IMG1-F6 update: clean alternative base accepted by the ECR Basic gate; launcher/native inventory reviewed. Version 2 recipe written, not tested or built. Preserve /opt/besu contents and Version 1; validate Corretto/native compatibility and the complete image scan before acceptance.

### A02-H2-P1 — Reusable session prerequisite checks
- Status: IN PROGRESS — 10 focused tests and live CloudShell check passed; verified host-bundle deployment and connected host execution pending.
- Parent: A02-H2.
- Scope: distinguish CloudShell/host, check required tools and saved acceptance, reuse the existing protected host/storage guard, and report prerequisites without automatic installation, initialization or startup.
- Closure: focused tests, published source, CloudShell execution and connected host execution; document the repeatable resume command.

### A02-H2-R2 — Accepted image delivery to the Besu host
- Status: IN PROGRESS — TypeScript compilation and nine focused infrastructure/build tests passed; publication, managed validation, reviewed deployment and image delivery pending.
- Parent: A02-H2.
- Scope: add region-restricted ECR authentication and repository-scoped pull permissions to the existing host role. No role trust, EC2, volume, security-group or signing permissions change.
- Closure: tested/published source; reviewed IAM-only deployment; accepted image pulled by immutable digest with an ephemeral Docker authentication profile; local config identity and host preflight pass. No chain startup through this item.

### A02-H2-C1 - AWS chain initialization tooling
- Status: IN PROGRESS. Offline planner implemented; 15 focused tests passed in CloudShell.
- Parent: A02-H2; startup identity acceptance remains A02-H2-SG1.
- Scope: validate pinned host/storage/image/network and explicit public setup-account/gas inputs without host changes, key generation or startup.
- Remaining: publication and exact-revision managed validation; complete dependency delivery; reviewed dedicated setup identity/gas intent; explicit durable initializer and connected acceptance.
- Existing public payment wallets remain unchanged. Metadata inventory found no matching issuer/setup/wallet records under searched StableCoins prefixes in us-west-2; this is not proof of absence elsewhere.
- Closure: tested/published/managed-validated tooling; explicit initialization on verified storage; protected identities, interruption/concurrency guards and retained-state evidence. No financial activation.
### A02-H2-TLS1 - Private Besu application RPC transport
- Status: OPEN under A02/A03-I1 and accepted ADR-020.
- Closure: approved private DNS/certificate provisioning, TLS termination and renewal, Java hostname/chain verification, blockchain-service-only ingress and restricted application RPC methods, with connected acceptance.
- No cleartext substitution or administrative RPC on the application endpoint.

### A03-I1-KMS1 — Separate AWS issuer credential encryption key

- Parent: A03-I1 under ADR-020. Dedicated key deployment and live configuration verification are complete. See the 2026-12-22 activity entry for build and deployment evidence.
- Pending under A03-I1: demonstrate least-privilege credential delivery and verify issuer signer readiness. This deployment created the encryption key and alias only.
- Next decision for A02-H2-C1: approve the private-demo setup identity and its opening native-gas allocation in wei. Wallet provisioning, runtime grants and chain startup require separate approval.
