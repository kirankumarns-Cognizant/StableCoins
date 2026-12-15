# StableFlow demo standard operating procedure

> Remaining and deferred work is tracked only in the [consolidated implementation backlog](40-IMPLEMENTATION-BACKLOG.md).
> Dated checklists below retain historical context; update backlog IDs and closure evidence there.


Updated: 2026-11-25. Audience: demo operator, independent approvers and supporting engineers.
Environment for command examples: Bash, repository root in GitHub Codespaces.

For the ordered copy-and-paste UI/DB/testnet presentation, use
[the executable demo walkthrough](38-COPY-PASTE-DEMO-WALKTHROUGH.md). It includes
start, stop, restart recovery, SQL at every payment stage and receipt verification.

For staged Besu application build/start/stop/resume commands and the protected
terminal-variable file, use [the isolated Besu application guide](../infrastructure/besu/APPLICATION.md).
This is an engineering acceptance procedure: private customer instruction creation
remains disabled pending B07-B10 acceptance. It preserves the explicitly selected
public mode and must not be substituted for the accepted public-testnet walkthrough.

## 1. Context, purpose and scope

### Release and environment configuration rule

Owner clarification, 2 December 2026: reusable code, deployment definitions and
operating procedures are checked into GitHub first, pulled and validated in
Codespaces, then deployed from the reviewed GitHub revision to AWS with its
environment-specific configuration. A successful manual Codespaces edit is not
an AWS implementation. Capture accepted non-secret settings in versioned
deployment procedures; keep credentials and private runtime state outside Git.
AWS support must retain the explicit profile/security review under A01-A03.

### Explicit payment creation choices

The sidebar has New public testnet payment (Base Sepolia test USDC), New simulated
payment (MOCK, no blockchain transaction), and New private Besu payment (private
DEMOUSD). The first two share the legacy backend and only its declared deployment
mode has a creation form. The inactive choice explains its unavailability instead
of submitting through another mode. Besu retains its independent acceptance gates.
Supplier selection does not select an execution mode. B10-A7 still tracks three
concurrently executable modes and immutable backend mode binding.

The frontend declaration FRONTEND_LEGACY_PAYMENT_MODE is display-only and must
match deployment configuration; it is not a command to change a backend adapter
or evidence of a successful chain transaction. The Besu application helper derives
it from its saved public overlay selection. Normal local-workbench startup declares
MOCK, matching its base Compose startup. Unknown declarations disable legacy
creation. Restart the owned frontend after a declaration change. AWS frontend
build/deployment configuration must declare its own matching mode; it is not
inherited from Codespaces.

Demonstrate a corporate cross-border instruction progressing through controlled
routing, two independent approvals, stablecoin settlement, application accounting
and reconciliation. The primary business scenario is USD 10,000. The first
public-testnet connectivity/payment milestone is a separate 1-test-USDC run.

This SOP explains both what the operator does and why. It combines the functional
walkthrough with links to authoritative scripts, SQL and engineering runbooks.
It does not automatically run commands, change permissions or authorize a new
architecture. A procedure being documented is not proof it has executed.

| Boundary | Treatment in this POC |
|---|---|
| Corporate USD account and funding | Simulated fiat capacity and debit |
| KYC/KYB/AML/sanctions, FX and provider quote | Explicitly simulated |
| USD-to-USDC allocation | Simulated conversion; treasury must already hold test tokens |
| Payment APIs, stored approvals, events, ledger and reconciliation | Real application processing; verify runtime evidence |
| MOCK blockchain | Synthetic balances, hashes, blocks and receipts |
| REAL_TESTNET blockchain | Actual public-testnet transaction when deliberately configured and independently verified |
| USDC-to-fiat, Visa and beneficiary bank credit | Optional simulated payout |
| Runtime AI | Separate opt-in evidence gate; deterministic ranking is not an AI call |

The separate [Visa wallet provider simulator](39-VISA-WALLET-SIMULATOR.md) now
supports internal simulated token-wallet payouts alongside fiat simulation.
It is disabled by default and is not connected to customer routing/execution yet.
Its provider status never proves a blockchain transfer. Dedicated Besu credential
creation is an explicit operator step; see [checked setup](../infrastructure/besu/CREDENTIAL-SETUP.md).

A blockchain receipt is not the application ledger. Accounting must balance per
asset, and corrections use reversals/compensating entries. Posted entries stay
immutable. Test assets have no intended financial value.

## 2. Application architecture and processing boundaries

### 2.1 Current connected Codespaces deployment

~~~mermaid
flowchart TB
  Person[Operator or approver browser] --> UI[React and TypeScript UI]
  UI -->|Hosted sign-in and code exchange with PKCE| Cognito[Real AWS Cognito]
  UI -->|API calls with access token via Vite proxy| Payment[payment-service]
  subgraph Stack[Codespaces Docker Compose stack]
    Payment
    Compliance[compliance-quote-service]
    Chain[blockchain-service]
    Ledger[settlement-ledger-service]
    Reconcile[reconciliation-service]
    Visa[visa-simulator]
    Messaging[LocalStack EventBridge and SQS]
    DB[(PostgreSQL with service-owned tables)]
  end
  Payment <-->|Asynchronous events and commands| Messaging
  Compliance <--> Messaging
  Chain <--> Messaging
  Ledger <--> Messaging
  Reconcile <--> Messaging
  Visa <--> Messaging
  Payment --> DB
  Compliance --> DB
  Chain --> DB
  Ledger --> DB
  Reconcile --> DB
  Visa --> DB
  Chain --> Adapter[Configured blockchain adapter]
  Adapter --> Mock[MOCK synthetic evidence]
  Adapter -->|Explicit real-testnet configuration only| Base[Base Sepolia RPC and blockchain]
~~~

The adapter branches are configuration alternatives in the current implementation,
not simultaneous per-payment network routing. The existing service is configured
for one adapter/network. ADR-016 now accepts an additive private Besu path. Its isolated setup foundation
is documented in [the Besu setup guide](../infrastructure/besu/README.md); payment
integration and policy routing are not enabled yet. The dedicated Java adapter and
encrypted signer are implemented; [runtime checks and acceptance commands](../infrastructure/besu/RUNTIME.md)
separate local fixture tests from the outstanding live private-chain gate.
The internal [Besu quote/review and independent approval integration](../infrastructure/besu/APPROVAL-REVIEWS.md)
is implemented; private execution, accounting and reconciliation acceptance remain
required before activation.
The diagram summarizes messaging/data boundaries; internal authenticated HTTP
calls also exist. Cognito is external to the local stack.

### 2.2 AWS target deployment

~~~mermaid
flowchart LR
  Browser[React browser] -->|Sign in| Identity[Amazon Cognito]
  Browser --> Gateway[Amazon API Gateway]
  Gateway --> ALB[Application Load Balancer]
  ALB --> Services[Six application services on ECS Fargate]
  Services <--> Bus[Amazon EventBridge and SQS]
  Services --> Aurora[(Aurora PostgreSQL)]
  Services --> Secrets[AWS Secrets Manager and KMS]
  Services -->|Blockchain service RPC| Public[Base Sepolia public testnet]
~~~

This is the approved target, not a statement that AWS application deployment or
Secrets Manager/KMS-backed signing has been accepted. Current local signing supports a verified encrypted V3 keystore plus protected
password file through an explicit TESTNET overlay. AWS secret-backed signing
remains a separate work item. Application lifecycle commands here operate the local stack,
not AWS resources.

### 2.3 Financial journey and optional branch

~~~mermaid
flowchart TD
  Corporate[Corporate USD account - simulated] --> Instruction[Payment instruction and compliance - simulated checks]
  Instruction --> Review[Prepared route and quote plus two independent approvals]
  Review --> Allocation[Simulated USD to USDC allocation]
  Allocation --> Treasury[Prefunded treasury test-token wallet]
  Treasury --> Chain[MOCK adapter or deliberately enabled real Base Sepolia transfer]
  Chain --> Beneficiary[Beneficiary blockchain wallet]
  Beneficiary --> WalletEnd[USDC_WALLET outcome]
  Beneficiary --> OffRamp[Optional simulated USDC to fiat and Visa payout]
  OffRamp --> Bank[Simulated beneficiary USD or INR bank credit]
  WalletEnd --> Reconcile[Application ledger and reconciliation]
  Bank --> Reconcile
~~~

Ledger postings occur at defined processing stages; the final box represents
completion/evidence checks, not postponing all accounting until the end.
The beneficiary blockchain wallet is on the blockchain side of the boundary.
An on-ramp buys/converts fiat into crypto; our on-ramp remains simulated.
A real Base Sepolia transfer proves the settlement leg, not a real fiat purchase.

## 3. Entry prerequisites, roles and scenario choice

| Prerequisite | Why it is needed | Ready evidence |
|---|---|---|
| Current source and reviewed local changes | Avoid operating an older image or overwriting local edits | Pull succeeds; capture runtime revision/image when available |
| Docker, Compose, Node and existing private configuration | Start services and apply the intended environment | Lifecycle checks pass; no secrets printed |
| Customer/account/beneficiary configuration | Bind instruction to permitted records and recipient | Authorized UI shows expected customer and payment options |
| Operator login | Create and execute authorized instructions | Server verifies operator membership and role |
| Two distinct approver logins | Independent decisions on one reviewed version | Each identity has the server-assigned approval role |
| Valid future payment deadline | Permit a fresh execution within the confirmed instruction | Actual deadline is in the future |
| Mode chosen before preparation | Prevent confusing synthetic and on-chain proof | MOCK or explicitly configured real-testnet runtime is known |
| Real-testnet wallets and funds, for that scenario | Sign and pay gas/transfer tokens on the intended chain | Verified signing address, chain, contract, actual balances and gas readiness |

Operator: demo-a-operator. Approvers: demo-a-approver-one and demo-a-approver-two.
These labels do not grant roles; backend-verified identity and customer policy do.
Credentials are entered on Cognito's hosted page. Do not store passwords or tokens
in this SOP. For USD/INR bank payout choose the applicable simulated bank outcome;
for direct token delivery choose USDC_WALLET.

## 4. Functional execution procedure

Each step has a prerequisite, screen action, purpose, expected postcondition and
recovery rule. Complete one step's postcondition before continuing.

### 4.1 Open the application as operator

- **Prerequisite:** Start/check the stack using section 6; all nine components are ready.
- **Action:** Open the application URL printed by startup. Select Sign in securely;
  authenticate as demo-a-operator. Confirm the displayed identity/customer.
- **Why:** Establish a Cognito-authenticated operator session and server authorization.
- **Postcondition:** Authorized workspace/catalog loads for the intended customer.
- **Next/recovery:** Continue to creation. If sign-in fails, check the actual pool,
  browser client and endpoint; stack health does not prove correct login credentials.

### 4.2 Create the payment instruction

- **Prerequisite:** Authorized operator, configured sender account and beneficiary;
  intended amount, outcome and future deadline agreed. For the first live test use
  a NEW 1-test-USDC wallet instruction with sufficient funded capacity.
- **Action:** Select New payment/Create USD payment. Review the beneficiary wallet,
  amount, maximum fee, priority and delivery deadline; confirm and submit.
- **Why:** Persist an immutable, customer-authorized instruction with idempotent creation.
- **Postcondition:** Payment ID appears and journey records CREATED/COMPLIANCE_PENDING.
- **Next/recovery:** Retain its ID privately. If response is uncertain, inspect the
  existing operation before creating another instruction; do not duplicate it.

### 4.3 Wait for compliance approval

- **Prerequisite:** Payment created and background workers processing events.
- **Action:** Refresh displayed evidence and inspect the recorded payment state/journey.
- **Why:** Compliance gates routing/execution; the POC screening itself is simulated.
- **Postcondition:** COMPLIANCE_APPROVED recorded; rejection is not bypassed.
- **Next/recovery:** Prepare routing only after approval. For prolonged pending or
  failure inspect section 7 diagnostics; do not edit state directly in PostgreSQL.

### 4.4 Prepare the recommendation

- **Prerequisite:** Approved compliance, future payment deadline and configured flow.
- **Action:** Open Intent & routing; click Prepare / refresh recommendation once.
  Wait for READY / Preparation completed; inspect assessed candidates and reasons.
- **Why:** Capture provider quotes and treasury observations and create a versioned
  review. Deterministic eligibility/ranking is distinct from optional AI reasoning.
- **Postcondition:** New recommendation ID/version with usable, unexpired evidence
  and an eligible route. Preserve the exact reviewed version privately.
- **Next/recovery:** Check treasury. Do not repeat preparation just to refresh a
  screen: another preparation may replace the version and require fresh approvals.

### 4.5 Verify treasury readiness

- **Prerequisite:** Preparation complete for the intended review.
- **Action:** Open Treasury readiness. Inspect evidence mode, network/chain,
  treasury wallet, token contract, available USDC/ETH, gas reserve and expiry.
- **Why:** Treasury must already have the settlement asset and gas; simulated USD
  conversion cannot fund the chain wallet. Reserved capacity must be respected.
- **Postcondition:** READY for the intended amount and network, with no blocking
  reasons. For real acceptance, observations must be actual RPC-backed evidence.
- **Next/recovery:** Continue to quote review. If insufficient funds, fund the test
  treasury and obtain fresh evidence/review; do not override balances or reservations.

### 4.6 Inspect the proposed quote

- **Prerequisite:** Eligible recommendation and usable treasury evidence.
- **Action:** Open Quote & approvals. Review amount, provider, fees, outcome,
  version and actual expiry. Confirm the beneficiary/instruction in the review.
- **Why:** Both approvers must authorize the same material and version.
- **Postcondition:** PROPOSED review identified, normally 0/2 initially; no expiry.
- **Next/recovery:** Switch to approver one. Do not assume a fixed 15-minute window;
  use the actual displayed expiry and complete approvals AND execution before it.

### 4.7 Record the first independent approval

- **Prerequisite:** Same unexpired proposed review; approver one has verified permission.
- **Action:** Sign out/switch user to demo-a-approver-one. Open that payment's Quote
  & approvals; click Accept this quote, then Approve this version.
- **Why:** Acceptance and approval are separate persisted decisions.
- **Postcondition:** 1/2 approvals on the intended version; decisions show that actor.
- **Next/recovery:** Switch to approver two. Acceptance alone or repeated clicks by
  one actor cannot substitute for two independent approvals. Inspect recorded
  decisions and refresh evidence if the count does not match the expected action.

### 4.8 Record the second independent approval

- **Prerequisite:** First approval recorded; same unexpired recommendation/version.
- **Action:** Switch to demo-a-approver-two; accept that quote and approve that version.
- **Why:** Satisfy the distinct-approver policy without changing reviewed material.
- **Postcondition:** APPROVED, 2/2, same recommendation ID/version.
- **Next/recovery:** Return to operator for execution. If material/version changed
  or expired, obtain the required fresh review/approvals; do not transplant votes.

### 4.9 Authorize and execute once

- **Prerequisite:** APPROVED 2/2; unexpired instruction/review; correct network and
  sufficient treasury; operator permission. Testnet setup must be complete first.
- **Action:** Switch to demo-a-operator. Open Execution journey; read/check the
  authorization statement and click Execute approved USDC payment once.
- **Why:** Explicitly request backend execution of the approved instruction.
- **Postcondition:** Execution reference exists; PREPARING can be an intermediate
  state. Real-testnet mode submits a real public transaction with test assets.
- **Next/recovery:** Inspect this execution's progress. An acknowledged command
  is not completion. For an unknown outcome do not create a replacement payment
  or blindly resubmit; resolve the pinned execution/transaction first.

### 4.10 Verify blockchain settlement

- **Prerequisite:** Execution requested and asynchronous processing advancing.
- **Action:** Use the page's Refresh control near evidence metadata; inspect
  Execution references and Blockchain evidence. For real mode independently check
  the public hash/receipt, exact token Transfer and required confirmations.
- **Why:** Separate an internal UUID or synthetic hash from actual chain settlement.
- **Postcondition:** CONFIRMED execution plus matching confirmed chain evidence;
  for real acceptance, correct chain/contract/sender/recipient/amount and receipt.
- **Next/recovery:** Check accounting/reconciliation. PREPARING alone is not a
  transfer; diagnose validation, outbox and transaction records using read-only SQL.

### 4.11 Verify ledger, applicable payout and reconciliation

- **Prerequisite:** Confirmed settlement and downstream processing available.
- **Action:** Inspect Ledger & reconciliation and audited journey. For bank outcomes
  also inspect Optional fiat payout and its explicit simulated evidence.
- **Why:** Chain confirmation alone does not establish fee-complete balanced
  accounting, simulated beneficiary bank credit or matched reconciliation.
- **Postcondition:** SETTLEMENT_COMPLETED and RECONCILED with matched immutable
  receipt/journal/report references. Wallet outcome has no required bank payout.
- **Next/recovery:** Export evidence. A ledger discrepancy or failed payout requires
  investigation/approved compensation; never mutate posted entries to force success.

### 4.12 Preserve evidence and close the session

- **Prerequisite:** Terminal outcome known, or unresolved execution explicitly recorded.
- **Action:** Privately save mode, runtime revision/image, payment/correlation,
  review/version/decisions, execution/transaction, hash/receipt, journals and report.
  Update the redacted status and next action. Stop the application when finished.
- **Why:** Make the result reproducible and resumable without relying on chat history.
- **Postcondition:** Evidence location and remaining work documented; application
  stop verified if requested. Unresolved work remains clearly marked pending.
- **Next/recovery:** Retain completed payments as audit history. For a future run
  use a new instruction, not a duplicate execution of the completed one.

## 5. Current activity checkpoint

Read [POC activity status](36-POC-ACTIVITY-STATUS.md) before choosing the next action.
The owner supplied Nov 25 evidence of a new 1-test-USDC payment: two approvals,
encrypted treasury signing in REAL_TESTNET mode, LIVE/CONFIRMED database records,
a successful Base Sepolia explorer token Transfer, receipt-fee settlement and a
RECONCILED application journey. This is owner-provided runtime/explorer evidence,
not an independent agent rerun. The older USD 1,000 MOCK result remains historical
synthetic evidence and must not be presented as the real transfer.

Keep actual IDs, wallet addresses and raw evidence in the ignored private handover.
The completed payment is audit history: do not execute it again.
Use a fresh instruction for a new demonstration, following the
[copy-and-paste walkthrough](38-COPY-PASTE-DEMO-WALKTHROUGH.md).
Base Sepolia remains the current adapter; Besu requires an additive reviewed ADR.
AWS deployment, runtime AI, primary amount and optional payout retain separate gates.

## 6. Operational command reference

Wait for any lifecycle command to finish before pulling. Inspect local changes;
do not discard them to force an update.

~~~bash
git status --short
git pull --ff-only origin main
node --env-file=.env scripts/local-workbench.cjs status --show-failures
~~~

| Action | Command suffix after node --env-file=.env scripts/local-workbench.cjs | Effect |
|---|---|---|
| Start | start --show-failures | Build/start the stack; reuse unchanged backend containers; ensure React is available |
| Restart after pulled code/config changes | restart --show-failures | Build and force-recreate six backends sequentially; ensure infrastructure and React are available |
| Status | status --show-failures | Inspect existing stack and health/access boundaries; does not start or execute payments |
| Backend smoke | smoke | Repeat read-only backend health/access probes |
| Stop application | stop --show-failures | Stop owned React, six backends, LocalStack, then PostgreSQL; verify shutdown |

~~~bash
node --env-file=.env scripts/local-workbench.cjs start --show-failures
~~~

Use only the command needed, one lifecycle action at a time. Stop retains
containers and volumes and reports STOPPED only when all nine components are
confirmed stopped. A failure or unavailable inventory is not successful shutdown.
Starting services resumes normal workers and may continue pending work.

READY with 9/9 components is infrastructure/application readiness. It does not
prove successful Cognito login, an AI invocation or a completed real transfer.
Application stop leaves the Codespace running; gh codespace list may still show
Available. Stop a separate keep-alive terminal with Ctrl+C and stop the Codespace
separately when finished. LocalStack in-memory state persistence is not guaranteed
merely by retaining its container/volume. See the authoritative
[lifecycle details](33-LOCAL-FIRST-VALIDATION.md#rebuilding-a-running-application-2026-11-23).

~~~bash
gh codespace list
gh api "user/codespaces/$CODESPACE_NAME" --jq '{name: .name, state: .state, idleTimeoutMinutes: .idle_timeout_minutes}'
~~~

The personal GitHub Codespaces default timeout applies to newly created
Codespaces; inspect the existing instance rather than assuming the default is
its effective value. VS Code terminal/chat timeout settings are separate.


## 7. Read-only SQL and diagnostic commands

For the private Besu funded/pinned, failed-outbox and region-specific queue investigation, use [section 11](#11-private-besu-troubleshooting-funding-transport-and-expired-executions).

The reusable [inspection SQL](../scripts/demo/inspect-payment.sql) collects
execution, compliance validation, blockchain transaction and recent payment
outbox records in a read-only transaction. It is a SQL script, not a stored
procedure; it does not install database objects or repair records.

Set PAYMENT_ID to the payment being inspected, then run:

~~~bash
PAYMENT_ID='PAY-REPLACE-WITH-YOUR-PAYMENT-ID'
docker compose exec -T -e DEMO_INSPECT_PAYMENT_ID="$PAYMENT_ID" postgres sh -c 'exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v payment_id="$DEMO_INSPECT_PAYMENT_ID"' < scripts/demo/inspect-payment.sql
~~~

The script uses psql's quoted SQL variable form for the payment ID. Review
results privately. An internal transaction UUID differs from tx_hash. MOCK
hashes, explorer links and confirmed statuses remain synthetic evidence.

For infrastructure inspection:

~~~bash
docker compose --profile services ps
~~~

Health endpoint example (read-only; default payment-service port):

~~~bash
curl --max-time 5 -i http://127.0.0.1:8080/health
~~~

For bounded, redacted CLI failure excerpts use status --show-failures. Raw Docker
logs and stack reports can contain operational data; review/redact before sharing.
A previous COMPLIANCE_VALIDATION_PENDING error was transient in the completed
MOCK run; inspect current database evidence before diagnosing a new run from an
old log. The obsolete Compose version warning alone is not a failed payment.


## 8. Real Base Sepolia preparation and acceptance

Use this as setup/acceptance reference for subsequent runs. The observed first
real testnet checkpoint is recorded in section 5 and the activity status.

1. Use dedicated testnet wallets and privately retain encrypted keystores/passwords.
   Never use the known dummy MOCK signing key or real financial assets.
2. Fund treasury with Base Sepolia test ETH for gas and official Base Sepolia
   test USDC. Record faucet funding hashes separately from application hashes.
3. Read chain ID, token contract/decimals and actual on-chain balances via RPC.
   Expected chain ID is 84532. Positive ETH alone does not prove sufficient gas.
4. Configure the local encrypted-keystore signer and wallet-file location (see below).
   Keep secret input out of command arguments, terminal output, Git and PostgreSQL.
5. Prepare and review an explicit Compose/profile override for the intended
   containers. REAL_TESTNET plus TESTNET_ENABLED=true are required, and the local
   profile must be deliberately overridden. Setting .env alone is insufficient
   because the base Compose file forces MOCK/testnet-off. Use the explicit local overlay below. Verify effective runtime
   mode without dumping environment secrets. Do not use a fictional override file.
6. Verify on-chain treasury readiness and a new 1-test-USDC instruction. Complete
   the same two-person approval/execution flow above within the actual expiry.
7. Require persisted LIVE evidence and independently verify the chain ID,
   successful receipt, token contract, Transfer sender/recipient/amount, block
   and required confirmations. A wallet address or explorer URL alone is not proof.
8. Inspect actual network fee journals and terminal reconciliation. Record runtime
   commit/image, payment/correlation, review, execution, hash and report references.
9. Complete the primary USD 10,000 scenario separately after the small transfer,
   subject to sufficient test funds. Keep fiat funding/conversion labelled simulated.

### Read-only RPC funding check

The cross-platform preflight checks chain ID, official test-USDC contract code,
6 decimals, native ETH and token balance at one observed block. Replace the two
public-address placeholders; the amount defaults to 1 test USDC.

~~~bash
BLOCKCHAIN_RPC_URL=https://sepolia.base.org node --env-file=.env scripts/base-sepolia-preflight.cjs --treasury 0xYOUR_TREASURY --beneficiary 0xYOUR_BENEFICIARY --amount 1
~~~

RPC_BALANCES_READY means positive ETH and at least the requested token amount;
FUNDING_REQUIRED means one of those checks failed. FAILED means configuration or
RPC validation could not complete. Funding/validation failure exits with code 2.
This script never loads signing keys, changes runtime mode or submits a transfer.
It does not estimate complete gas fees or verify signing access; those checks
remain necessary in application treasury readiness before execution. The explicit
RPC environment variable above affects this command only, not Compose startup.
The default shared network/token tuple is validated; no unofficial token is substituted.

Reference [testnet setup](20-BLOCKCHAIN-TESTNET-SETUP.md),
[treasury controls](25-TREASURY-AND-EXECUTION-READINESS.md),
[connected flow and automated runner](30-PAYMENT-FLOW-INTEGRATION.md), and
[proof acceptance](35-HACKATHON-PROOF-PACKAGE.md).
The existing run-wallet-flow.cjs is a payment-mutating automated runner for its
specified USD 10,000 scenario; do not run it as a read-only balance check or as a
substitute for the separately planned 1-test-USDC UI run.
The existing PowerShell testnet-preflight.ps1 is read-only, but assumes its
variables are already loaded and does not unlock encrypted wallets or activate
Compose. Its PASS alone is not complete payment acceptance.

Public funding references (verify current network selection and contract):
[Base network](https://docs.base.org/get-started/connect-to-base),
[Base funding](https://docs.base.org/get-started/get-funds),
[Circle faucet](https://faucet.circle.com),
[Circle USDC contracts](https://developers.circle.com/stablecoins/usdc-contract-addresses).


## 9. Setup and recovery references

| Need | Authoritative reference |
|---|---|
| Shared connection settings | [Configuration](23-SHARED-CONNECTION-CONFIGURATION.md) |
| Cognito identity and approval permissions | [Identity setup](26-RECOMMENDATION-APPROVAL-AND-ACCESS.md) |
| Runtime AI/model configuration | [Agent runtime](27-RUNTIME-INTENT-AND-ROUTING-AGENT.md) |
| Accounting meaning and invariants | [ADR-015](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md) |
| Start/restart/stop and diagnostic reports | [Local operations](33-LOCAL-FIRST-VALIDATION.md) |
| Immutable evidence and acceptance gates | [Proof package](35-HACKATHON-PROOF-PACKAGE.md) |

Cognito login uses the hosted authorization-code + PKCE flow. The browser sends
user credentials to Cognito and uses its access token for application APIs.
Enabled/Confirmed does not prove a supplied password is correct. Check the
configured pool, browser client and sign-in endpoint before resetting credentials.
Never record credentials or access/refresh tokens in this SOP.

Administrative configuration helpers, seeding, password resets and payment runners
change state. Consult their runbooks and preview capabilities; they are not part
of routine startup. Do not reset balances, mutate posted journals, remove volumes
or bypass approvals to recover a demo. Inspect unknown submissions first.


## 10. Evidence recording and session handover

Conversation compaction summaries help continuity, but are not a guaranteed full
transcript or substitute for repository evidence. A new session must read
AGENTS.md, this SOP and the current activity status. On the owner's machine also
read available ignored .local/poc-status/ handover records; these are not pulled
into Codespaces and are not automatically available on another computer/session.
If a referenced private record is absent, ask for the missing public facts rather
than inventing a completed step or requesting secrets.

After an activity, record date/timezone, runtime commit/image when known,
environment/mode, action, observed result, evidence location, outstanding issues
and the exact next step. Distinguish owner-pasted output from independently
executed verification. Update shared summaries only with reviewed redacted facts;
keep customer IDs, wallet details and raw evidence private. Never mark code,
MOCK runs, real-model inference and public-chain acceptance as interchangeable.

Pending preparation/execution commands must be promoted into this SOP only after
the corresponding implementation exists and the command has been checked. Keep
authoritative commands in scripts or SQL files and link them here to avoid drift.

### Codespaces encrypted-keystore activation

This is the existing local testnet signer boundary, extended to accept an encrypted
Ethereum V3 keystore. It is not AWS Secrets Manager/KMS or institutional custody.
The file provider requires the local profile and rejects aws-dev. The legacy raw-key
provider remains available for existing test tooling; do not configure both sources.
The keystore and password are read only at process startup; changing either requires
a restart. Decrypted signing credentials remain in JVM memory for the process lifetime.

Before activation, inspect unresolved executions/queues using the read-only payment
inspection steps. Restarting consumers can resume prior work; startup is not a
promise that no previously authorized execution will be processed. Do not reuse a
MOCK review or expired instruction for the real test. Preserve payment history.

1. Upload the verified encrypted treasury file into ignored `.local/wallets/`.
   Confirm its public address and checksum privately. Keep mode 600, owned by the
   Codespaces user. The beneficiary keystore is not needed for sending to its address.
2. From the repository root in an interactive Codespaces Bash terminal, create
   the ignored password file using hidden input and confirmation:

~~~bash
bash scripts/prepare-testnet-password.sh
~~~

The helper refuses to overwrite an existing password file. It writes the password
exactly, without a newline, under `.local/secrets/` with owner-only permissions.
The helper explicitly applies and checks mode 600 after writing; umask alone does
not establish the resulting permissions on every filesystem. Before activation,
verify both secret files with `stat -c '%a %U %n'` and require mode 600. If an
existing password file has broader permissions, run
`chmod 600 -- .local/secrets/treasury-password` and verify it again; do not recreate
or print its contents.
Do not paste the password into command arguments, .env, chat, logs or Git. Compose
file-backed secrets are local protected files, not an encrypted secret store; anyone
with host/Docker administrative access can read them. Never run `docker compose config`
with secret contents interpolated into environment variables.

3. Export NONSECRET settings in the same terminal; substitute the expected public
   treasury address. These paths describe the uploaded file, not a new wallet:

~~~bash
export TESTNET_KEYSTORE_FILE="$PWD/.local/wallets/treasury-wallet.json"
export TESTNET_PASSWORD_FILE="$PWD/.local/secrets/treasury-password"
export TESTNET_TREASURY_ADDRESS=0xYOUR_VERIFIED_TREASURY_ADDRESS
export TESTNET_LOCAL_UID="$(id -u)"
export TESTNET_LOCAL_GID="$(id -g)"
export TESTNET_RPC_URL=https://sepolia.base.org
export COMPOSE_FILE=docker-compose.yml:docker-compose.testnet.yml

git check-ignore -- .local/wallets/treasury-wallet.json .local/secrets/treasury-password
docker compose --profile services config --quiet
~~~

The overlay explicitly selects local,testnet, REAL_TESTNET, TESTNET_ENABLED=true,
Base Sepolia chain 84532 and official six-decimal test USDC. Only blockchain-service
receives the two secret mounts; the raw-key environment input is cleared. Required
host UID/GID preserve owner-only file access under the non-root container process.
The expected address is checked against decrypted credentials, never trusted from
keystore JSON metadata alone. Incorrect secrets/configuration stop startup with
bounded error codes; no automatic fallback to another signing key occurs.

4. After reviewing outstanding work, rebuild/restart through the existing helper:

~~~bash
node --env-file=.env scripts/local-workbench.cjs restart --show-failures
~~~

Keep COMPOSE_FILE and the nonsecret settings exported for subsequent status/restart/
stop commands in this session. A new terminal needs the same exports. Normal startup
without this opt-in overlay still selects MOCK; do not alternate modes mid-payment.
The overlay overrides only blockchain-service; funding, compliance, FX and payout
simulation boundaries are unchanged. It does not enable disabled agent/operator
feature flags or bypass approvals.

5. Inspect only the relevant startup lines:

~~~bash
docker compose logs --no-color --tail 200 blockchain-service |
  grep -E 'keystore_signer_verified|mode_real_testnet|TESTNET_|PUBLIC_TESTNET_|FILE_KEYSTORE_'
~~~

Require keystore_signer_verified for the expected public address and
mode_real_testnet network=base-sepolia chainId=84532. Health alone does not establish
these facts. Then perform a fresh preparation, inspect non-MOCK treasury evidence,
validate fee coverage and continue the two-approver 1-USDC flow. Receipt verification
remains authoritative. Existing treasury readiness uses buffered gas plus a configured
allowance; it is not a measured complete Base L1/operator fee quote.

AWS execution remains a separate gate requiring the approved Secrets Manager/KMS
integration; do not mount this local password file into ECS or bake it into an image.

### Besu credentials and simulated Visa balance evidence

Use [dedicated credential setup](../infrastructure/besu/CREDENTIAL-SETUP.md) for
interactive Windows or Codespaces creation. The settings do not create files.
Preserve existing verified pairs and resume password setup without regeneration.
Use [calculated Visa balances](39-VISA-WALLET-SIMULATOR.md#calculated-balance-evidence)
for provider-only before/after totals, reservations, credits, queries and limits.
SIMULATED recipient credits are not external chain balances. This increment does
not activate customer Besu execution or create a public gateway endpoint.

## 11. Private Besu troubleshooting: funding, transport and expired executions

Added: 7 December 2026. Tracks B10-A10/B10-A11. Commands below target the existing
Codespaces LocalStack/Compose stack, from `/workspaces/StableCoins` in **Bash**.
Use **us-west-2 only** for this project's connected local queue checks. Do not run
these LocalStack commands against real AWS. Never paste credentials or signed bytes.
This is a troubleshooting path, not a script to run all at once or a complete list
of every possible failure. Inspect each result before continuing.

### 11.1 Preserve local edits before pulling a published repair

`git diff` may open a pager. `(END)` means press **q** to return to the shell before
entering another command. `Cannot write to ...` after typing shell text in that
viewer does not establish that a stash or other shell command ran.

~~~bash
git --no-pager diff -- docs/41-KNOWLEDGE-NOTES.md
git stash push -m "Preserve Codespaces startup knowledge note before transport fix" -- docs/41-KNOWLEDGE-NOTES.md
git pull --ff-only origin main
git log -1 --oneline
git stash list
~~~

Check that `stash@{0}` has exactly the message just created before applying it:

~~~bash
git stash apply 'stash@{0}'
git status --short
~~~

`apply` keeps the stash as a backup. Stop and resolve conflicts before proceeding;
do not discard the notes or blindly apply another person's stash. This scoped
stash does not preserve unrelated local edits. A pull failure means the repair
was not yet installed. `.vite/` and `.vscode/` are not a reason to broadly stage
untracked files. Use the reviewed publication revision; do not substitute inline
runtime edits for a source fix.

### 11.2 Build the repair, then use guarded resume for diagnosis

After source review/pull, these are **operational mutations**, not read-only checks:

~~~bash
node infrastructure/besu/application.cjs build
node infrastructure/besu/application.cjs resume
~~~

Build produces images; resume starts/recreates services. Resume suppresses new
acceptance creation, new funding workers and first submission for that invocation;
it leaves saved capability configuration unchanged. Existing authorized continuation,
receipt observation, accounting and closure workers may still run. Never describe
resume as a complete worker freeze. A healthy container does not prove transport,
consensus, token delivery or accounting completion. Restart does not requeue terminal
FAILED outbox events. Keep the original claim/payment/quote records.

~~~bash
node --env-file=.env scripts/local-workbench.cjs status --show-failures
node infrastructure/besu/activation.cjs inspect
node infrastructure/besu/cli.cjs status
node infrastructure/besu/cli.cjs preflight 1
~~~

Status/preflight inspect the existing stack/chain; they do not submit a payment.
`activation inspect` reads saved configuration, not every running container's
effective settings. Healthy Besu processes alone do not establish progressing blocks;
a failed RPC/progress preflight must be investigated without reset/redeployment.
For node diagnostics use, for example:

~~~bash
docker logs --since 5m --tail 120 stablecoins-besu-besu-validator-1-1
~~~

Review logs locally and redact sensitive content before sharing. Never print wallet,
password, credential files or raw signed-transaction payloads.

### 11.3 Inspect effective producer, ledger and signer gates

These commands print named nonsecret fields only. A flag in the saved file or in
ledger does not establish the same flag reached payment-service.

~~~bash
docker exec stablecoins-payment-service sh -c '
printf "BESU_FUNDING_EVENTS_ENABLED=%s\nAWS_REGION=%s\nQUEUE_NAME=%s\n" \
"${BESU_FUNDING_EVENTS_ENABLED:-UNSET}" \
"${AWS_REGION:-us-west-2}" \
"${SQS_BESU_LEDGER_FUNDING_QUEUE_NAME:-stablecoin-besu-ledger-funding-queue}"
'
docker exec stablecoins-settlement-ledger-service sh -c '
printf "BESU_ACCOUNTING_ENABLED=%s\nBESU_FUNDING_EVENTS_ENABLED=%s\nBESU_ACCOUNTING_WORKERS_ENABLED=%s\n" \
"$BESU_ACCOUNTING_ENABLED" "$BESU_FUNDING_EVENTS_ENABLED" "$BESU_ACCOUNTING_WORKERS_ENABLED"
'
docker exec stablecoins-blockchain-service sh -c '
printf "BESU_WORKERS_ENABLED=%s\nBESU_WORKER_SUBMISSION_ENABLED=%s\nBESU_FUNDING_WORKERS_ENABLED=%s\n" \
"$BESU_WORKERS_ENABLED" "$BESU_WORKER_SUBMISSION_ENABLED" "$BESU_FUNDING_WORKERS_ENABLED"
'
~~~

For repaired transport, expect producer funding-events true and ledger accounting/
funding-events/accounting-workers true. During guarded resume, expect first
submission and new funding workers false. Region/name values using shell defaults
show configured environment or the documented default, not a dump of resolved Spring
properties; custom mounted configuration still requires source/configuration review.
Do not enable submission just because the containers are healthy.

### 11.4 Check the dedicated queue and DLQ in us-west-2

~~~bash
docker exec stablecoins-localstack awslocal sqs get-queue-url \
  --region us-west-2 \
  --queue-name stablecoin-besu-ledger-funding-queue
~~~

Use the returned URL verbatim below. Example from the retained local deployment:

~~~bash
docker exec stablecoins-localstack awslocal sqs get-queue-attributes \
  --region us-west-2 \
  --queue-url 'http://sqs.us-west-2.localhost.localstack.cloud:4566/000000000000/stablecoin-besu-ledger-funding-queue' \
  --attribute-names QueueArn RedrivePolicy ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible

docker exec stablecoins-localstack awslocal sqs get-queue-url \
  --region us-west-2 \
  --queue-name stablecoin-besu-ledger-funding-dlq
~~~

The last DLQ lookup is an additional read-only diagnostic, not a claim it was run
in the recorded investigation. Inspect its attributes using its returned URL if
needed. Expected funding QueueArn is scoped to us-west-2; the RedrivePolicy names
the dedicated `stablecoin-besu-ledger-funding-dlq` and maxReceiveCount 3.

A lookup without `--region` can falsely suggest absence when the CLI's region
is different. The 7 December explicit lookup found the queue: no manual queue
creation was necessary. Source-owned local bootstrap already creates the dedicated
queue/DLQ when the producer funding-events gate is enabled. If explicit region/name
checks still fail, inspect initializer startup/profile/build errors and repair the
versioned procedure before pulling/restarting. Do not create an unreviewed ad hoc
queue or alter real AWS resources.

Queue counts are approximate. Zero waiting/in-flight messages does not prove
publication, consumption, journals or blockchain completion. A terminal FAILED
outbox row may never have reached SQS at all. Do not use receive-message, delete,
purge or redrive commands merely to inspect counts: those can change delivery state.

### 11.5 Inspect recent ledger transport failures

~~~bash
docker logs --since 20m --tail 500 stablecoins-settlement-ledger-service 2>&1 \
  | grep -Ei 'besu|ERROR|Caused by:' \
  | tail -40
~~~

No output means no match in that time window/tail, not successful processing.
Older terminal errors may live only in the retained outbox. Review longer bounded
windows when justified; redact credentials/provider URLs before sharing logs.

### 11.6 Query the original outbox and retained financial obligations

The payment identifier column in `payment_outbox_event` is **aggregate_id**, not
payment_id. Do not repeat the earlier invalid query. If the schema differs, inspect
its migration or `\d payment_outbox_event` before changing a query. These queries
use a read-only transaction and do not alter retry state.

Set the exact payment under investigation. The value below is the historical
funded/pinned example, not an instruction to execute it again:

~~~bash
PAYMENT_ID='PAY-B28926877012'
docker compose exec -T postgres sh -c \
'exec psql -X -P pager=off -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v payment_id="$1"' sh "$PAYMENT_ID" <<'SQL'
BEGIN READ ONLY;
SELECT event_id, event_type, status, retry_count,
       created_at, published_at, last_error
FROM payment_outbox_event
WHERE aggregate_id = :'payment_id'
ORDER BY created_at;
COMMIT;
SQL
~~~

Then inspect the same payment's current owner evidence:

~~~bash
docker compose exec -T postgres sh -c \
'exec psql -X -P pager=off -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v payment_id="$1"' sh "$PAYMENT_ID" <<'SQL'
BEGIN READ ONLY;
SELECT c.execution_id, p.status AS payment_status,
       r.expires_at AS quote_expiry,
       r.expires_at > now() AS quote_current,
       f.funded_at,
       l.status AS liquidity_status,
       s.status AS submission_status, s.tx_hash
FROM payment_settlement_execution_claim c
JOIN payment p USING (payment_id)
LEFT JOIN routing_recommendation r
  ON r.recommendation_id = c.recommendation_id
LEFT JOIN payment_besu_funding f USING (execution_id)
LEFT JOIN besu_liquidity_commitment l USING (execution_id)
LEFT JOIN besu_signed_submission s USING (execution_id)
WHERE c.payment_id = :'payment_id';
COMMIT;
SQL
~~~

Pass payment IDs with the psql quoted variable syntax above; do not interpolate
untrusted input directly into SQL. Copy one complete heredoc at a time. A trailing
`>` shell prompt means an unfinished quoted/multiline command; Ctrl+C cancels the
unfinished input so it can be pasted again. The terminating `SQL` must stand alone.

The older `bash scripts/demo/db-check.sh pending` inventory does not cover all
private execution claims, pinned liquidity or Besu funding. Zero rows there cannot
establish that private financial obligations are absent. Redact sensitive error
contents before sharing last_error; never query event payloads containing signing
or credential data for a routine diagnostic.

### 11.7 Interpret evidence before choosing the next operation

| Evidence | Meaning and next boundary |
|---|---|
| FUNDED; no saved transaction/receipt | Simulated funding is recorded; token delivery is not established. Check original funding notification and required ledger allocation. |
| BesuFundingAuthorized FAILED with No configured queue | Producer routing failed before successful publication. Check running producer gate, source mapping and dedicated region-qualified queue. |
| SettlementRecommendationExecuted has the same routing error | Execution audit notification also lacks a route in that runtime revision. It is not a transfer command. |
| Queue exists but both original rows remain FAILED | Transport repair did not retry terminal outbox rows. Preserve event IDs/payloads and failure evidence; exact-event audited recovery remains B10-A11. |
| Expired quote plus FUNDED and PINNED, no saved submission | Outstanding simulated funding and liquidity remain committed. Keep guarded resume, preserve the claim/hold and obtain reviewed B10-A10 recovery; there is no approved funded/unsigned cancellation path in this revision. |
| SIGNED, ATTEMPTED, UNKNOWN or SUBMITTED | Preserve the exact hash/nonce and inspect existing submission/receipt state. Never blindly sign or submit another transfer. |
| Verified canonical successful receipt and exact token transfer log | Continue ledger/closure/reconciliation verification. A receipt alone is not a RECONCILED application result. |
| Obsolete Compose version warning | Nonblocking compatibility cleanup tracked by B10-A9; it does not explain missing queues or failed accounting. |

The 7 December retained example has FUNDED/PINNED evidence and an expired quote
and delivery deadline. Blank joined submission fields mean no matching saved row
was returned, not a chain-confirmed failure. The initial routing fix is published
as 3c03ee0; it does not renew quote authority. Existing fresh-quote signer checks
remain mandatory.

No supported command is documented here to extend deadlines, delete claims,
release PINNED capacity manually, reset every FAILED event, refund balances by SQL,
or enable signing on the expired instruction. A proposed recovery ADR requires
owner review before implementation under AGENTS.md section 17. After a supported
recovery implementation is accepted/tested/published, add its exact authorized
procedure here; do not disguise a future operation as an executed diagnostic.
## 12. ADR-017 unsigned recovery validation checkpoint

Owner accepted ADR-017 for implementation on 7 December 2026. The default-off implementation is ready for Docker-capable validation, not live activation. See [the focused Codespaces procedure](../infrastructure/besu/UNSIGNED-RECOVERY.md) for the exact Maven command, required non-skipped PostgreSQL reports, configuration boundary and operator/two-approver UI path. Complete those checks before changing the retained payment. B10-A10/A11 remain open; cancellation must never be represented as token delivery or successful reconciliation.

## Private issuer implementation validation ? 8 December 2026

ADR-018/I01-I09 adds a separate zero-supply IDEMOUSD issuer workflow. Use the [issuer validation and setup guide](../infrastructure/besu/issuer/README.md) for the ordered local/CodeSpaces batch, service ownership, button/role path and retained-obligation states. This code addition does not establish a deployed issuer token or a completed mint. Run the disposable PostgreSQL suites before reviewing retained-chain setup; preserve DEMOUSD, private payment history and the existing public path. Use the issuer resume helper only after its reviewed setup exists; ordinary payment resume does not mount issuer configuration. Current gaps remain in the central backlog.


## Issuer environment preparation across Codespaces and AWS

Use [issuer environment preparation and AWS handover](AWS-ISSUER-ENVIRONMENT-PREPARATION.md) for dedicated wallet roles, explicit mint/supply limits, the versioned local command sequence and the required AWS preparation sequence. Application image deployment alone does not provision issuer identities, permissions or contract state. The existing setup helper is local-only; actual AWS commands and their fresh/retained-state rehearsal remain A03-I1 under A01-A03. Never commit wallet/password files or infer AWS readiness from disposable validation.


## AWS dedicated test network - A01-N1

Use [AWS network preparation](AWS-NETWORK-PREPARATION.md) for the separate versioned CDK entry point, explicit NAT choice, published Git revision, CloudShell pull/validation/diff/deployment procedure and teardown boundary. CDKToolkit bootstrap is deployment support only. Account-wide billing controls belong to the managed-account team; the owner authorized isolated project deployment under delegated access. Existing shared VPCs and retained Codespaces financial/chain state remain unchanged. Full application and issuer AWS readiness stay under A01-A03/A03-I1; do not invoke local issuer helpers in AWS tasks.


### AWS network: SSM bootstrap version denial

For an ssm:GetParameters denial on /cdk-bootstrap/hnb659fds/version from the CDK CloudFormation execution role, use the scoped repair and status inspection in [AWS network preparation](AWS-NETWORK-PREPARATION.md#bootstrap-version-read-prerequisite-and-recovery), tracked A01-N1-SSM. Pull the published fix, deploy only StableCoinsBootstrapVersionAccess using caller credentials, inspect StableCoinsTestNetwork status and then continue from observed state. Do not delete CDKToolkit or grant broad SSM/administrator access. Existing network and financial state must be preserved.


### AWS existing-VPC network path

For owner-created stablecoins-vpc in us-west-2, use the existing-owner-VPC section in [AWS network preparation](AWS-NETWORK-PREPARATION.md), tracked A01-N1-EXISTING. Pull the published code; validate, run network-existing:preflight, synthesize and review/deploy only StableCoinsExistingVpcNetwork. Do not run network:cdk to extend the manual VPC: that older path creates another VPC. Preflight is first-deploy/read-only, not a partial-deployment recovery/reset command. Preserve organization block-ingress, default VPC resources, original failed stack and shared EIPs.


### AWS private backend image registry

After network topology/NAT acceptance, use [AWS container registry preparation](AWS-CONTAINER-REGISTRY-PREPARATION.md), tracked A01-REG1. Pull published code, validate, verify account 640237069320, synth/diff/deploy only StableCoinsTestRegistry in us-west-2. Uses current caller credentials; do not broaden the VPC-only bootstrap role. Expected resources are six private retained ECR repositories, without IAM grants or runtime deployment. Inspect build disk/memory before any build batch; preserve unrelated repositories/images and never infer Besu/application readiness from empty ECR storage.


### AWS dedicated GitHub source connection

Use [source connection preparation](AWS-SOURCE-CONNECTION-PREPARATION.md), tracked A01-SOURCE1/A01-BUILD1. Pull and validate published code, review/deploy only StableCoinsGitHubSource, then complete the required pending-connection authorization in AWS/GitHub console. Select the repository owner and appropriate StableCoins repository access; preserve other project connections and installation grants. CloudFormation success is not an AVAILABLE source connection. CloudShell root is full from image packaging; do not repeat builds there or delete persistent home as a workaround. Actual CodeBuild configuration and image execution remain separate work.


### AWS managed backend builds

Use [managed backend build preparation](AWS-BACKEND-BUILD-PREPARATION.md), tracked A01-BUILD1/A03. Explain completed/current/next steps and issue commands one at a time. Pull published code and use home TMPDIR for CloudShell bootstrap checks; review/deploy only StableCoinsBackendBuild with its documented scoped IAM. Deployment starts no build. Run validation-only on an exact reviewed full Git revision first, then explicit publish mode. CodeBuild performs the configured infrastructure and Java test gates; Docker packaging and image pushes run there rather than on the full CloudShell root filesystem. Preserve existing connections, source credentials, projects and registry tags. Require actual resolved source/tests/digests and findings evidence before runtime deployment.


### Shared backend image package refresh

For A01-BUILD1-SEC1 follow the package-refresh section in [managed backend builds](AWS-BACKEND-BUILD-PREPARATION.md). Use a new full Git revision in the existing CodeBuild validation/publish path; no stack redeployment is required. Require logged Alpine/package inventory and pre-push smoke success, then assess all six fresh ECR scans before runtime deployment. Existing immutable tags remain evidence and must not be replaced.


### Docker Hub throttling during managed image builds

For A01-BUILD1-REG2 follow the Docker Hub pull-throttling section in [managed backend builds](AWS-BACKEND-BUILD-PREPARATION.md). Pull the published Dockerfile registry change and use the existing exact-revision validation/publish path. Do not introduce shared Docker Hub credentials, remove package updates, overwrite old tags or broaden IAM to resolve this failure. Actual public ECR pulls, runtime checks and fresh scan findings remain required.


### Dedicated StableCoins ECS cluster

Use [ECS cluster preparation](AWS-ECS-CLUSTER-PREPARATION.md), tracked A01-ECS1. Owner-selected name is stablecoins-testing-cluster; preserve agentic-testing-cluster. Pull published code, validate the exact revision in CodeBuild, review/deploy only StableCoinsTestCluster from CloudShell with home TMPDIR, then verify ACTIVE/FARGATE and zero tasks/services. The cluster is a logical foundation, not VPC-attached running services; no additional image publication is needed for this infrastructure-only change. Keep existing accepted image digests; later service networking, credentials, Aurora and Besu preparation stay A01-A03.


### Private Aurora database foundation

Use [Aurora preparation](AWS-AURORA-PREPARATION.md), tracked A01-DB1/A03. Preserve existing databases and the accepted image digests. Pull versioned code, validate the exact revision in CodeBuild (no image rebuild), recheck data subnets/routes, synth/diff/review the six resources and deploy only StableCoinsTestDatabase using authorized caller credentials. RDS manages the admin password; never print/commit secret values or inject the admin credential into every service. This step intentionally has no client ingress. Observe actual private writer/encryption/scaling/backup/protection/secret metadata before closure; later service-specific networking/users/migrations/restore acceptance remains separate.


### Runtime database network access and progress reporting

Follow [runtime network access preparation](AWS-RUNTIME-ACCESS-PREPARATION.md), A03-NET1 under stage 2. Pull and validate the published revision in the existing CodeBuild project, then review/deploy only StableCoinsRuntimeNetwork from CloudShell. Expect seven private client SGs and seven exact DB source-group TCP5432 rules; review HTTPS egress scope and exclude credentials/tasks/DB replacement. Existing DB outbound rules stay unchanged. Role/secret delivery, application configuration and migrations remain subsequent work.

Owner requests the eight-stage closure tracker be updated whenever a stage completes; its single current register is [the central backlog](40-IMPLEMENTATION-BACKLOG.md#aws-infrastructure-closure-tracker). Compilation or a network rule alone must not close runtime access or imply database connection success.

### Runtime identities and generated database credentials

Follow [runtime credentials preparation](AWS-RUNTIME-CREDENTIALS-PREPARATION.md), A03-IAM1. Pull GitHub, validate the exact revision in CodeBuild, then synthesize and review the full IAM diff before caller-credential deployment. Administrator access is reserved for the controlled migration task; never assign that role to ordinary service tasks. Inspect role policies/trust and secret metadata without printing values. SQL users and connected acceptance are stage 3. Every npm/CDK CloudShell command starts with cd "$HOME/StableCoins-AWS/infrastructure" && and uses the existing home TMPDIR; do not repeat mkdir. Keep the central eight-stage tracker current after observed acceptance.

### Controlled Aurora initialization

Follow [controlled database initialization](AWS-DATABASE-INITIALIZATION.md), A03-DBINIT1. Use exact-revision CodeBuild validation including the dedicated PostgreSQL Docker gate, then publish-init to build only the existing payment-service operational image. Review its immutable digest and scan before registering StableCoinsDatabaseInitialization. Registration creates no task or database changes. Explicit apply and later verify use the existing private application subnets/migration SG/role. Require stopped container exitCode=0 and fixed final JSON success for both runs. Do not substitute ordinary service startup, administrator credentials in runtime services, Flyway repair/clean or a shared database. Command blocks retain the owner-requested infrastructure cd prefix and home TMPDIR for npm/CDK. Runtime service configuration remains pending under stage 2.

### Fargate network-only database diagnostics

For A03-DBINIT1 use the connection-diagnostics section of [database initialization](AWS-DATABASE-INITIALIZATION.md). The platform is ECS with Fargate. CloudShell VPC psql success does not validate the Fargate JDBC path. After the reviewed diagnostic image/task update, use explicit network-check before verify; transport success is not TLS/login/migration acceptance. Preserve exact task identity and inspect the same operation on reruns; do not implicitly retry failed apply. Keep command output short or split it. Every npm/CDK block starts with cd "$HOME/StableCoins-AWS/infrastructure" && and uses the already-created home TMPDIR without repeating mkdir. The VPC CloudShell home is ephemeral; retain the persistent deployment checkout in the ordinary CloudShell environment.

### Resume after accepted Aurora initialization

A03-DBINIT1 and stage 3 were accepted on 11 December 2026 from separate successful apply and verify tasks at runtime source 86e93a0c89e70a4e7313760b58dad336b4dfa1d9, task-definition revision 2. Do not reinitialize on resume or reuse pre-initialization diagnostic failures as current state. Consult the central tracker and dated activity evidence. Next inventory EventBridge/SQS before preparing messaging; preserve runtime service identities and shared-schema permissions. Documentation-only status commits do not change the accepted image/task revision and require no image rebuild. The initialization launcher still requires checkout/stack/image revision agreement for any future new run; never weaken its guards to accommodate a documentation checkout.

### Dedicated testing messaging preparation

Follow [AWS messaging preparation](AWS-MESSAGING-PREPARATION.md), A03-MSG1. The observed account has only the default bus and no queues under stablecoin. Use the dedicated guarded StableCoinsTestMessaging app, not the broad legacy stack; validate the exact source in CodeBuild before reviewing its resource/security diff. No application Docker rebuild is needed. The stack owns scoped messaging policies on existing task roles, not trust/secret/execution-role changes. Deployment publishes no event and starts no services. After metadata acceptance, use messaging:check inspect, then the isolated probe with one explicit revision/attempt; repeat that same command to check cached/progress state rather than resubmitting. Preserve non-secret probe intent in ordinary CloudShell home. Close stage 4 only from deployed route/queue/policy acceptance and actual safe round-trip evidence; live business consumers remain stage 5. Retain the existing cd/home TMPDIR and combined ensure/status command conventions.


## Messaging accepted before service preparation

Messaging A03-MSG1/stage 4 accepted 12 December 2026: source 863320f12791427508ec5363fccc6953ac070e7e managed build SUCCEEDED, reviewed 93-resource stack CREATE_COMPLETE, isolated diagnostic inspection/round-trip passed, and actual sixteen rules/eighteen targets, 35 queue attributes/resource policies and six scoped service-role policies matched. No live service processing or financial journey acceptance is implied. Preserve successful probe state; no new probe or database initialization is required on resume.

## Staged backend service deployment

Follow [backend service preparation](AWS-BACKEND-SERVICES-PREPARATION.md), A03-RUN1. Validate the published exact source in CodeBuild and publish all six fresh images after the runtime CA packaging change. Resolve completed clean scans into a digest manifest with services:release; do not reuse older initialization-only images for this release. Review/deploy StableCoinsTestServices with workloadState=stopped first; six registered services at desired zero are not application acceptance. Explicit later running activation requires its cluster confirmation and a new reviewed diff, queue-content/configuration review and actual steady health/role/authorization acceptance. Keep ordinary CloudShell home, exact saved operation IDs, leading cd and existing TMPDIR conventions. Never rotate the existing Cognito secret to address the corrected token diagnostic, rerun Aurora initialization or activate private-chain features as a shortcut.


## Application access while runtime acceptance continues

Follow docs/AWS-APPLICATION-ACCESS-PREPARATION.md and A03-WEB1. Preserve accepted cf820760766e88553dc9fbad0c7045c339805d31 image manifest; validate the new infrastructure checkout separately. Reviewed regional access adds bindings to five existing services, never Visa. Retain apiAccess=regional/accessConfirmation on subsequent service deployments once accepted. Edge WAF/static hosting is an explicit us-east-1 stack, while compute/data stay in Oregon. Prepare frontend against actual deployed outputs before publishing assets or appending Cognito callbacks. Preserve Codespaces callbacks, public-client security settings and all feature defaults. Stage 6 hosting does not accept missing application functionality; A03-RUN1 retains workflow activation and service authorization. Do not weaken membership, enable local profile on AWS, reinitialize DB or run payments to make access checks green. Follow the owner combined-operation/status convention and record exact change-set/build/invalidation identity.


## Independent runtime checks during API policy review

While A03-WEB1 is blocked on the organization API Gateway policy, continue A03-RUN1 using the read-only runtime:inspect section of docs/AWS-BACKEND-SERVICES-PREPARATION.md. Preserve the accepted runtime image manifest; no new image build or AWS deployment is required for this inspection helper. Run from ordinary CloudShell, save only its sanitized output, and inspect current task IDs. Failed reads do not authorize creation or retries. Flow/membership settings remain subject to coordinated configuration and connected acceptance; do not flip flags, seed users/data or submit events merely to obtain startup evidence. Resume the access deployment only after an approved policy-compliant path is confirmed. Never delete the rolled-back services stack to work around the deny.


## Continue with unavailable Codespaces configuration

For A03-RUN1 follow the recorded-membership section of docs/AWS-BACKEND-SERVICES-PREPARATION.md. Six matching Cognito subjects support recovery of recorded demo memberships, not unavailable private routing/wallet/provider settings. Keep candidate files ignored. Exact-source managed validation precedes diff review and any task rollout. Use membershipConfig plus membershipConfirmation explicitly and preserve them in future service deployments. Do not enable financial workers, infer policy/customer data, recreate users or add issuer roles. Current API Gateway SCP blocker remains; no regional access retry is part of this work. Keep accepted runtime image manifest separate from the new infrastructure checkout revision.
