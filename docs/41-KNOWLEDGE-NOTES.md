# Personal learning knowledgebase: blockchain and stablecoins

Created: 26 November 2026. Dates use Asia/Calcutta (IST).

This is my personal learning reference, built from the questions I ask while
working on the POC and the explanations that help me understand the answers.
Entries retain plain-language definitions, examples, comparison tables and
sources so I can revisit a concept without searching the conversation.

Examples of questions to capture: "What is EVM?", "How do ERC-20, ERC-721 and
ERC-1155 differ?" and "Can EVM run on AWS?" The goal is understanding concepts.
Implementation coverage, completion percentages, test results and task status
belong in project documents, rather than in these learning entries. See the
[implementation backlog](40-IMPLEMENTATION-BACKLOG.md) and
[activity history](36-POC-ACTIVITY-STATUS.md) for those records.

Standing owner authorization, reaffirmed 26 November 2026: review every project
conversation and retain useful learning about functional domains, technology and
tools without asking each time. Summarize concepts with dates, accessible examples
and sources; enrich existing topics instead of repeating them. Routine progress
counts and operational exchanges remain in the project records.

## Scope of this learning reference

Clarified: 26 November 2026. Capture explanations of POC functionality and its
place in the stablecoin value chain, domain workflows, tools, technology,
deployment and enterprise foundations as well as definitions. A functional
explanation can describe implemented behavior with dated source references and
clear real/simulated/future boundaries. Operational instructions, current work
queues and validation results remain in their existing project records.
## K01: How does payment settlement differ from stablecoin issuance?

Captured: 26 November 2026, from the supplied role/specification comparison.

A payment platform uses an existing token to settle payments. A stablecoin issuer
also manages token creation, circulation, redemption and the relationship between
outstanding tokens and fiat reserves.

| Journey | Meaning |
|---|---|
| Payment settlement example | A business pays a supplier by transferring existing stablecoins from its treasury wallet, then records and reconciles the payment. |
| Issuer lifecycle example | An issuer accepts a fiat deposit, validates compliance, authorizes minting, delivers tokens to a customer, and later handles redemption, burning and fiat settlement. Fiat steps can be simulated in a POC if clearly labelled. |

Transferring prefunded treasury tokens does not demonstrate minting. An optional
simulated fiat payout does not demonstrate redemption and burning. A successful
blockchain receipt proves a chain operation; it is not the application's
double-entry accounting ledger or proof of fiat backing.

An easy way to remember the distinction: a payer moves existing token units;
an issuer also manages their creation and redemption. One platform may support
both roles, but demonstrating one role does not establish the other.

Sources: [demo SOP](37-DEMO-OPERATIONS-SOP.md),
[test-USDC decision](../adr/ADR-011-TEST-USDC.md),
[Besu decision](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[DEMOUSD source](../infrastructure/besu/contracts/BesuDemoUSD.sol).

### Why does the issuer use a separate zero-supply token, and why plan redemption before deployment?

Learned: 8 December 2026. A prefunded payment token demonstrates moving existing units; starting a separate issuer token at zero makes each supply increase traceable to an authorized deposit-driven issuance without rewriting the payment demo's history. A non-upgradeable contract cannot acquire new functions after deployment, so operation-bound custody and burn capabilities must be designed into its artifact before it is deployed, even when the redemption application workflow is delivered later. Having a burn primitive alone does not establish customer consent, simulated fiat payout or full redemption reconciliation.

Minting credits the customer wallet directly; a later distribution transfer must not be counted as another mint. Accounting first recognizes simulated reserve cash against a pending deposit liability, then reclassifies that liability to outstanding tokens only after verified mint evidence. An expired or uncertain operation retains its obligation until an authorized resolution is evidenced. A balanced journal and a chain receipt serve different purposes; their comparison provides the reconciliation evidence. These controls do not prove real fiat backing or regulated status.

Sources: [accepted issuer decision](../adr/ADR-018-STABLECOIN-ISSUER-LIFECYCLE.md), [issuer token source](../infrastructure/besu/contracts/BesuIssuerUSD.sol), [issuer accounting contract](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/IssuerContract.java).

### Does ERC-20 or a private chain automatically provide a regulated stablecoin lifecycle?

Learned: 27 November 2026.

No. ERC-20 defines a token interface: balances, transfers, delegated spending and events. A stablecoin issuer also needs explicit authority and workflows for creation/redemption, reserve records, compliance decisions, privileged controls and reconciliation. Burn and pause are additional components/policies, not mandatory ERC-20 operations. A deployment-time supply allocation creates initial units but does not implement an ongoing deposit-to-mint business process.

| Layer | Example responsibility |
|---|---|
| ERC-20 contract | Token balance and transfer rules; explicitly added mint/burn, pause or wallet controls. |
| Issuer application | Validate deposit/redemption references, screening and authority; coordinate replay-safe operations. |
| Reserve/accounting | Reconcile outstanding supply, reserve records and redemption obligations. Simulated reserves do not establish real backing. |
| Custody | Protect keys and enforce signing governance; encrypted files alone do not establish institutional custody. |

A permissioned blockchain controls participation; a token allowlist controls contract operations. These protect different layers. A wallet allowed to use a Besu node is not thereby KYC-approved for every issuer token. Conversely, an application rejection cannot stop a direct contract call unless the relevant restriction is also enforced at the appropriate contract/network boundary.

Sources checked 27 November 2026: [ERC-20](https://eips.ethereum.org/EIPS/eip-20), [OpenZeppelin ERC-20 extensions](https://docs.openzeppelin.com/contracts/5.x/api/token/erc20), [Besu permissioning](https://docs.besu-eth.org/private-networks/concepts/permissioning). Project example: [fixed-supply DEMOUSD](../infrastructure/besu/contracts/BesuDemoUSD.sol), distinct from a future issuer-lifecycle design.


### Why can reserve cash differ from token supply during redemption?

Date learned: 1 December 2026.

Burning tokens and settling fiat are different operations. Confirmed burning
removes the redeemed units from supply; the issuer can still owe fiat to the
customer until the payout is confirmed. That outstanding amount is a redemption
payable. A failed payout does not undo the burn or erase the payable.

Proposed PoC example, assuming one simulated USD per issuer token and no fees:
a qualified deposit of 1,000 USD followed by minting leaves 1,000 tokens and
1,000 simulated reserve USD. Burning 100 tokens leaves 900 tokens, a 100 USD
redemption payable and still 1,000 reserve USD until settlement. Paying the
100 USD reduces reserves to 900 USD and clears the payable. Before the payout,
comparing reserves only with token supply would miss a real workflow obligation.
Pending deposits and refunds introduce other positions that an agreed accounting
policy must handle explicitly. This is a design example, not an existing reserve
book, actual fiat backing or completed issuer implementation.

A database transaction cannot atomically commit a remote blockchain operation
and an external bank payout. Persisted operation identity, durable events,
idempotent owner actions, confirmed receipts/provider references and explicit
pending/failure states allow recovery without guessing that an uncertain operation
failed. Retrying a payout must not burn the same redemption again, and a failed
payout must not automatically trigger an unapproved remint.

Project sources: [full lifecycle design scope I01/I04/I05/I07](40-IMPLEMENTATION-BACKLOG.md),
[current payment CONTROL-book boundary](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md),
[fixed-supply versus issuer boundary](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## K02: What is EVM?

Captured: 26 November 2026.

EVM means **Ethereum Virtual Machine**. It executes smart-contract bytecode and
applies the contract's rules to blockchain state. Solidity contracts can be
compiled for an EVM-compatible environment, subject to that network's supported
features and configuration.

EVM is different from an EC2 virtual machine. EC2 supplies a computer on which
blockchain node software can run; the EVM is the contract execution environment
inside that software. EVM compatibility does not mean two networks share token
balances, transaction history or assets.

| Term | Meaning |
|---|---|
| Base Sepolia | A public EVM-compatible test network in the Base ecosystem. |
| Hyperledger Besu | Blockchain client software that can run a private EVM-compatible network. |
| Ethereum Sepolia | A separate public Ethereum test network. |
| Solidity | A programming language used to write smart contracts. |
| ERC-20 | A standard interface for fungible tokens. |

For example, a Java application sends a token-transfer request to a Besu node.
The node's EVM executes the token contract's rules, such as checking the sender's
balance and updating balances when the transaction succeeds.

Besu is software; Base Sepolia and Ethereum Sepolia are networks. The POC uses
Besu for an additional private network. Sharing EVM compatibility does not make
that private network part of either public testnet.

Sources: [AWS explanation of Ethereum/EVM](https://docs.aws.amazon.com/managed-blockchain/latest/ethereum-dev/managed-blockchain-ethereum-overview.html),
[Besu private networks](https://docs.besu-eth.org/private-networks),
[ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

### Does Solidity make migration easier than Java?

Captured: 2 December 2026.

Solidity is used for on-chain contract rules and compiles to EVM bytecode. Java
can implement the off-chain application that calls those contracts. Besu itself
is a Java Ethereum client; its implementation language does not make its EVM
contracts Java programs. These are separate layers rather than competing choices
for the entire application.

Solidity contract logic can often be reused across compatible EVM networks,
provided the compiler target and contract dependencies match the destination.
This reduces contract rewriting, but does not automatically migrate a running
platform. Deployments, contract addresses, chain identity, fees, permissions and
confirmation rules need review and testing. Token balances and transaction
history remain on their original chain unless an explicit migration mechanism
is designed. The Java application can remain Java while its network integration
is adapted.

Project example: `BesuDemoUSD.sol` uses Solidity 0.8.30 and OpenZeppelin ERC-20;
Java/Spring services handle payment orchestration and accounting. Its constructor
allocates a fixed demonstration supply. This is distinct from Circle's existing
test-USDC contract used by the public path and grants no authority over USDC.

Sources: [private demonstration token](../infrastructure/besu/contracts/BesuDemoUSD.sol),
[Besu client and Java integration](https://docs.besu-eth.org/),
[Solidity EVM compiler targets](https://docs.soliditylang.org/en/latest/using-the-compiler.html#setting-the-evm-version-to-target),
[accepted network architecture](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

### What should be shared between settlement networks, and what belongs in an adapter?

Captured: 27 November 2026.

A payment has business rules that remain useful across networks: customer scope,
the approved amount and recipient, independent approvals, duplicate prevention,
balanced accounting and reconciliation. These are candidates for shared domain
components. A shared rule does not require identical database records or one
large implementation for every network.

Network adapters handle differences such as RPC calls, chain and token identity,
fee calculation, signing formats and receipt/finality interpretation. The shared
workflow must retain the selected network and asset throughout execution; it
cannot switch networks after signing or submission to recover from uncertainty.
Tokens with the same decimals or symbol on different networks are still separate
assets with separate balances and accounting evidence.

More detailed settlement safeguards do not imply a more complete stablecoin
issuer product. Issuance, fiat backing and redemption are additional business
capabilities; operating a private blockchain does not supply them automatically.
In this POC, prefunded token payment settlement and fixed constructor supply are
different from deposit-driven minting and redemption-driven burning.

Sources: [accepted network architecture](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[settlement binding model](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/SettlementBinding.java),
[blockchain adapter contract](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/service/BlockchainAdapter.java),
[private demonstration token](../infrastructure/besu/contracts/BesuDemoUSD.sol).

## K03: Can EVM run on AWS?

Captured and AWS service notice checked: 26 November 2026.

Yes. Blockchain software such as Besu can run on AWS compute and execute EVM
contracts. AWS supplies the hosting infrastructure; Besu supplies the blockchain
node and its contract execution environment.

The following example uses the POC's intended hosting arrangement to explain
where the different parts sit:

| Component | Planned location | Purpose |
|---|---|---|
| Java/Spring business services | ECS Fargate | Payment orchestration, APIs, ledger and reconciliation. |
| Private Besu validators/RPC node | EC2 instances running containers | Private blockchain, consensus and EVM execution. |
| Solidity ERC-20 contract | Deployed on the private Besu network | Token balances and transfers. |
| Public Base Sepolia integration | Application connects through an RPC endpoint | Access to public-testnet settlement; the public network is separate from our AWS deployment. |

This table is an architecture example, rather than a claim of deployment.
The EVM is inside the node software; the Solidity contract executes there,
while the Java application communicates with the node through RPC calls.

AWS's published notice says Amazon Managed Blockchain stopped accepting new
customers on **29 October 2026** and ends support on **29 September 2027**.
AWS identifies self-managed nodes on EC2 and third-party RPC providers as
replacement options. This is a time-sensitive service fact; recheck before
making a deployment decision. Besu-on-EC2 does not depend on that managed service.
[AWS end-of-support notice](https://docs.aws.amazon.com/managed-blockchain/latest/hyperledger-fabric-dev/managed-blockchain-end-of-support.html)

### Is blockchain-service itself a blockchain node?

Follow-up learned: 18 December 2026. No. In this application, blockchain-service
is a Java service that validates instructions, manages signing/submission and
observes transaction evidence through an adapter. A Besu node is separate software
that maintains chain state and executes consensus/EVM rules. The Java service can
run in MOCK mode without a private chain. Its health check therefore cannot prove
that Besu, an issuer contract or a real mint exists.

Likewise, ECR stores images, CodeBuild runs build/test jobs and a Fargate cluster
hosts the declared tasks. Those resources do not create validators unless explicit
node deployment/configuration is supplied. A database credential authorizes SQL;
it is not an issuer wallet key or contract minting role. Network foundations can
be reused by later chain hosting while node identity, storage, permissioning and
issuer authority remain distinct responsibilities.

Sources: infrastructure/lib/testing-services-stack.ts; the existing Java
blockchain adapter boundary; infrastructure/besu/compose.yml; ADR-016/ADR-018.
The topology explanation does not assert live-chain deployment.

### Can uploading the working application to S3 make the whole solution run there?

Date learned: 30 November 2026.

Amazon S3 is object storage. It can retain source archives, release files and protected backup objects, and can serve static website assets. A built React application can be served as files while its JavaScript executes in the browser. That does not start Java APIs, a PostgreSQL engine or Besu validators inside S3. Uploading a JAR, container package or Solidity source does not execute it.

In this project's intended AWS architecture, application containers run through ECS Fargate, the application database uses Aurora PostgreSQL, and private Besu nodes are planned on EC2. Those are runtime/deployment responsibilities distinct from artifact storage. Moving execution to AWS requires its networking, identity, secrets and stateful recovery configuration; S3 alone is not an alternate integration-test environment. A local folder backup also cannot capture chain/database state that exists only in an inaccessible Codespace.

Sources: [S3 static website hosting](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteHosting.html), [AWS server-side limitation](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/RoutingToS3Bucket.html), [ECS Fargate container runtime](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html), [accepted Besu architecture](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md), [backup and recovery](BACKUP-AND-RECOVERY.md).

### How do source archives, container releases and state backups differ on AWS?

Learned: 30 November 2026.

A recoverable application has three distinct layers. Git history and a
commit-labelled source archive preserve how it was built. A container registry
such as Amazon ECR preserves the executable images; deploying by image digest
identifies exact bytes rather than a movable tag. State backups preserve what
happened while the application ran: database history, private-chain identity and
data, wallet generations and separately protected secrets. Rebuilding containers
does not recreate that history.

A release manifest connects these layers using the Git commit, image digests,
contract and network identity, configuration version and database schema version.
It contains references and checksums, not passwords or private keys. Reverting an
application image does not reverse a posted ledger entry, database migration or
confirmed blockchain transfer; those require compatible recovery or compensating
workflows.

Use separate access boundaries for private source releases, public-facing frontend
assets and encrypted recovery snapshots. S3 versioning helps recover overwritten
objects but is not an independent restore test. CDK's deployment asset bucket is
also distinct from a deliberately retained recovery repository. Moving an existing
Besu network requires preserving its genesis, node identities, deployed contract
and consistent state; creating another network creates a separate history even
when its token uses the same symbol.

Follow-up learned: 2 December 2026. A feature flag changed in an ignored Codespaces
environment file is deployment configuration, not a source-code change. The Git
commit and built application retain the capability; an AWS deployment must supply
its own reviewed flags, endpoints, identity and secret references through its
deployment definitions. Local files are not automatically copied or committed.
The current Besu adapter explicitly rejects the aws-dev profile, and the scoped
acceptance controller requires the local profile. Consequently, setting equivalent
flags in AWS is insufficient: AWS support needs a reviewed security/configuration
adaptation and deployed acceptance. Running the local profile in AWS to evade
these guards is not that adaptation.

Sources: [Besu runtime profile guard](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuConfiguration.java),
[acceptance endpoint profile](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/api/BesuAcceptanceController.java),
[ECS image references and digests](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html),
[S3 Versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html),
[CDK bootstrap assets and roles](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html),
[project recovery design](BACKUP-AND-RECOVERY.md),
[accepted AWS API path](../adr/ADR-009-API-GATEWAY-ALB-FARGATE.md).

## K04: How do ERC-20, ERC-721 and ERC-1155 differ?

Captured: 26 November 2026. ERC means **Ethereum Request for Comments**.
These standards define interfaces that contracts, wallets and applications use.
Fungible means interchangeable within the same token type.

| Aspect | ERC-20 | ERC-721 | ERC-1155 |
|---|---|---|---|
| Purpose | Interchangeable units | Individually identifiable assets, commonly called NFTs | Multiple token types in one contract |
| Token model | Fungible | Non-fungible | Fungible, non-fungible and semi-fungible designs |
| Analogy | Money: equivalent monetary units | A deed identifying one particular property | Inventory with quantities of different products and unique items |
| One contract manages | One token type | A collection of unique tokens | Multiple types, distinguished by token IDs |
| Holdings recorded | Quantity per wallet | Owner of each token ID | Quantity per wallet and token ID |
| Transfer example | 125.50 tokens, using the token's configured scale | Token #1001 | 50 units of type #10 |
| Standard batch transfer | No | No | Yes, multiple token IDs and quantities |
| Illustrative financial use | Stablecoins, payment tokens, interchangeable asset units | A token identifying a specific invoice or certificate | Multiple voucher classes or asset series |
| Relevance to this POC | Direct fit for the settlement token | Optional unique-asset representation | Optional multi-token business use case |

ERC-20 and ERC-721 contracts can be extended with batching; it is not a function
specified by their base standards. ERC-1155's batch operation transfers multiple
IDs/quantities from one address to one destination, rather than automatically
providing a payment to many recipients.

An illustrative B2B scenario could use ERC-20 tokens to pay an invoice and an
ERC-721 token to identify the invoice. ERC-1155 could manage several voucher or
asset classes. These examples describe possible designs, not implemented POC
features or proof of legal ownership of underlying assets.

All three standards are not required for a stablecoin lifecycle. ERC-20 fits the
token itself. Fiat backing, redemption, authorized mint/burn, KYC restrictions,
pause and freeze require additional design and implementation; selecting a token
standard does not supply those controls automatically. ERC-1155 can support
fungible types but uses a different interface, so ERC-20 integrations cannot be
assumed to work unchanged.

Sources: [ERC-20 specification](https://eips.ethereum.org/EIPS/eip-20),
[ERC-721 specification](https://eips.ethereum.org/EIPS/eip-721),
[ERC-1155 specification](https://eips.ethereum.org/EIPS/eip-1155).

## K05: Do application controls and blockchain controls do the same thing?

Captured: 26 November 2026.

They protect different layers. A rule enforced only by one application does not
automatically become a rule of the token contract or the blockchain network.

| Control | What it establishes | What it does not establish by itself |
|---|---|---|
| Application authentication/approval | Who may instruct or approve an application payment | That every transfer through the token contract is restricted |
| KYC/AML decision | Screening result used to gate a business workflow | Token-contract allowlisting or completed external screening when the decision is simulated |
| Besu node/account permissioning | Which participants/accounts may use the private network under its rules | A portable ERC-20 wallet freeze/blocklist or confidentiality from validators |
| Adapter recipient allowlist | Which destinations the application's adapter permits | Restrictions on every other route to the contract |
| Token pause/freeze logic | Contract-enforced restrictions designed for particular operations or holders | Fiat reserve backing or completed regulatory compliance |
| Encrypted wallet/signing boundary | Protection and controlled use of local signing material | Institutional custody, MPC or HSM integration |
| Compilation and library reuse | Valid source/build interface and use of an existing implementation | Executed contract security tests or a security audit |

For example, creating a fixed initial supply in a contract's constructor is an
initial mint. An issuer-controlled function that can create more tokens later
is a separate capability. Neither capability proves that fiat reserves exist.

### Does minting happen before simulated payment funding?

Follow-up learned: 27 November 2026.

In this private demonstration, deploying BesuDemoUSD creates a fixed supply of
1,000,000 DEMOUSD directly in the configured treasury wallet. Minting directly to
treasury does not require a second transfer from a separate issuer wallet. This
is a one-time chain setup action, not a per-payment activity or proof of fiat backing.

The payment workflow uses those existing treasury tokens. A reservation earmarks
capacity; simulated USD funding records a customer debit and conversion/allocation
in application accounting; the subsequent signed ERC-20 transfer moves tokens to
the beneficiary. Accounting allocation does not increase on-chain total supply.
A different issuer workflow would validate a deposit and compliance before an
authorized mint, then supply customers or treasury. That is a separate lifecycle
design, rather than something implied by calling a payment FUNDED.

Project sources: [constructor mint directly to treasury](../infrastructure/besu/contracts/BesuDemoUSD.sol),
[payment funding boundary](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementFundingService.java),
[accepted private token design](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).


Sources: [security design](14-SECURITY.md),
[Besu runtime boundary](../infrastructure/besu/RUNTIME.md),
[ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## K06: How do ECS Fargate, Kubernetes and EKS relate?

Captured: 26 November 2026.

ECS and Kubernetes are container orchestration approaches: they help deploy and
run containerized applications. Amazon EKS is AWS's managed Kubernetes offering.
Fargate is a compute option for running containers without managing the underlying
servers. The phrase ECS Fargate means using ECS orchestration with Fargate compute.

For example, the POC's Java services can run as ECS tasks on Fargate. A Besu node
can run as a container on an EC2 instance. Packaging both as containers does not
require that they use Kubernetes or the same hosting arrangement.

Sources: [Fargate decision](../adr/ADR-006-FARGATE.md),
[AWS ECS launch types](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/launch_types.html),
[Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html).

## K07: What are PostgreSQL migration, rollback and concurrency tests? Why migrate?

Captured: 26 November 2026.

A database schema is the structure of tables, columns and rules used to store
application records. A schema migration is a versioned change to that structure,
for example adding a table for a new feature. It need not move the database to
another server or transfer existing records. Migration tools track applied
versions so an upgrade applies the changes that are still missing.

Short project example: the Besu execution-claim migration adds a table linking a
payment to its exact approved review, quote and preparation. It also adds rules
that reject inconsistent references and duplicate claims, and a trigger rejecting
updates/deletes of captured claims. This record is application workflow evidence;
it is not a blockchain transaction or a ledger posting.

| Check | Question it answers | Example |
|---|---|---|
| Migration | Can the versioned schema changes be applied and validated? | Create the new claim table and verify its references and constraints. |
| Transaction rollback | Does an incomplete database operation leave no partial committed result? | If writing the audit entry fails, the claim inserted in that same transaction must also disappear. |
| Concurrency | Do overlapping requests preserve uniqueness and consistency? | Two workers requesting the same claim leave one claim and one audit entry; conflicting execution IDs cannot both win. |

Transaction rollback here means cancelling uncommitted database writes. It does
not mean undoing a completed blockchain transfer or automatically reverting a
schema migration. A committed financial entry requires the application's defined
compensating/reversal process; a submitted blockchain transaction requires its
own receipt and recovery handling.

Testcontainers can create a separate disposable PostgreSQL instance for these
checks using fictional records. That test instance is separate from the running
application database. Applying migrations to the application database is a
separate upgrade operation; tests do not establish that an existing populated
database has already been upgraded or that every production upgrade case passed.

Sources: [execution-claim migration](../services/payment-service/src/main/resources/db/migration/V16__settlement_execution_claim.sql),
[claim persistence tests](../services/payment-service/src/test/java/com/cognizant/stablecoins/payment/settlement/SettlementExecutionClaimPersistenceIT.java),
[local test strategy](../adr/ADR-010-LOCAL-DEVELOPMENT.md).
### Why must missing or skipped integration tests block acceptance?

Captured: 27 November 2026.

A unit test can verify a rule using substitutes for storage. A PostgreSQL integration
test checks whether real database behavior also preserves that rule: locks prevent
competing payments from overspending, constraints reject invalid records and a failed
transaction rolls back its related writes together. These are different kinds of evidence.

A passing test command does not prove every intended test ran. Build configuration can
exclude a suite, Docker-dependent tests can be skipped, and an old successful report can
remain on disk. Acceptance therefore checks fresh reports from the correct test phase
and service, requires actual execution without failures/skips and checks that required
suites are present. Database acceptance still does not establish network consensus,
wallet signing, real token delivery or an authenticated end-to-end customer journey.

Sources: [verification tooling](../scripts/local-workbench.cjs),
[database evidence regression tests](../scripts/database-evidence.test.cjs),
[network acceptance boundaries](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## Maintaining these notes

For future learning questions, retain the question as a heading and explain the
answer in plain language. Include an example or comparison table when it helps,
the date learned and supporting sources. Capture useful conceptual follow-ups,
including corrections to earlier misunderstandings. Expand existing topics
rather than repeating them. Preserve the learner's question wording when useful.

Capture learning questions such as "what is", "how does it work", "why" and
"how do these differ", including conceptual clarification embedded in another
discussion. Exclude project status, coverage scores, task lists, routine
acknowledgements, tool output, credentials, private handover contents and sensitive
personal information. Keep project-specific examples short and clearly label
them as examples. Current tasks and decisions remain in their authoritative
project documents. These notes explain concepts; they do not change architecture.


## K08: When can a blockchain receipt release a payment reservation?

Captured: 26 November 2026.

A reservation prevents two payments from promising the same treasury funds while
a transfer is pending. A transaction hash or a timeout alone does not show whether
the transfer succeeded. The application needs a receipt tied to the exact signed
transaction, correct network/token and expected transfer event, plus that chain's
finality policy. Uncertain evidence keeps the funds reserved for investigation.

A reverted transaction did not complete its token transfer, but it may still have
consumed gas. Token delivery and network-fee accounting therefore have different
outcomes. A receipt is evidence for accounting; it is not the accounting ledger.

After resolving a reservation, balances must be observed at or after the receipt's
block. Otherwise an older balance can make already-spent funds appear available
again. For example, a treasury balance of ten tokens read before a one-token payment
cannot be reused as the post-payment balance merely because the hold was removed.

Follow-up captured: 26 November 2026. These safeguards also explain recovery
and database consistency:

| Concept | Plain-language meaning | Why it matters |
|---|---|---|
| Approved-transfer binding | Check that the receipt describes the exact authorized network, token, sender, recipient and amount. | A successful receipt for another transfer must not complete this payment. |
| Durable transaction identity | Save the exact signed transaction, nonce and expected hash before attempting submission. | A restarted worker can investigate the same transaction instead of creating another payment. |
| Idempotent recovery | Repeated processing preserves the original operation and result. | A retry or restart must not cause a second transfer or duplicate financial posting. |
| Conclusive outcome | Use verified success or revert evidence under the network's finality rules. | A timeout or missing receipt leaves the outcome uncertain and funds reserved. |
| Balance freshness | Read balances from a chain state that includes the resolved transaction's block. | Removing a reservation must not expose an older, higher balance as spendable funds. |
| Atomic database commit | Store the verified receipt, terminal status and audit record together, or store none of them. | A crash or audit-write failure must not leave a payment marked resolved without its supporting evidence. |

Saving a signed transaction does not prove it was broadcast or confirmed. Its
hash identifies the transaction to investigate. In this POC's conservative recovery
policy, an uncertain submission is checked using the original hash; it is not
automatically replaced or sent through another network. Signed transaction bytes
can authorize broadcast and must be protected even though they are not a private key.

Database atomicity covers the application's local records. It cannot undo a
transaction already committed on the blockchain. If the chain transaction completes
while the application is unavailable, recovery must retrieve its evidence and
complete the missing application records safely.

QBFT has immediate finality under its validator and trust assumptions. A canonical
committed receipt can therefore use a different finality policy from a public
proof-of-stake network. Trusting a configured node's receipt is different from
independently verifying all consensus signatures.

Sources: [Besu proof-of-authority consensus](https://github.com/besu-eth/besu-docs/blob/main/docs/private-networks/concepts/poa.md),
[accepted Besu decision](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[per-asset accounting decision](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md),
[receipt owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuReceiptService.java),
[durable submission owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuSubmissionService.java),
[atomic receipt constraints](../services/blockchain-service/src/main/resources/db/migration/V11__besu_final_receipt.sql).


Follow-up learned: 30 November 2026. A receipt identifies a block by both its
number (height) and hash. For example, when a receipt says block 100, the header
returned for block 100 must actually report number 100 and the same hash. Checking
only a matching hash field misses an internally inconsistent RPC response.
Repeating these checks after reading transaction, event and fee evidence helps
detect changes during the observation. Missing or inconsistent evidence must not
release a reservation or establish settlement. These checks rely on the configured
node's trustworthiness; they do not independently prove consensus or eliminate
all malicious-RPC risks.

Project example: the private Besu adapter checks header height and hash before and
after assembling receipt evidence. Source:
[Besu receipt validation](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuBlockchainAdapter.java).

### Why can all services be healthy while a payment recommendation times out?

Learned: 1 December 2026.

Health endpoints establish that configured health checks respond; they do not
prove that every external dependency or asynchronous business operation completes.
A recommendation can require both provider quotes and treasury observations.
Receiving quotes alone is insufficient: the coordinator must wait for the
required independent evidence or reject the incomplete preparation.

Inspect each evidence owner's saved result, not only the final timeout. No saved
result can mean delivery never occurred or processing failed before persistence;
it does not by itself identify an RPC, authentication or balance problem.
A resource snapshot taken later also cannot prove the absence of earlier pressure.
Public test-USDC funds and a private demonstration token balance belong to
different networks and cannot fund one another.

Project example: public treasury observation follows transfer validation and RPC
gas/balance checks before its owner stores the result. Sources:
[public observation consumer](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/flow/BlockchainFlowConsumer.java),
[treasury readiness](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/service/BlockchainTransactionService.java),
[preparation coordinator](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/flow/PaymentFlowService.java).

### Why can gas estimation fail when the treasury lacks tokens?

Learned: 1 December 2026.

An ERC-20 transfer gas estimate simulates executing the contract call against a
chain state. If the sender lacks the requested token amount, the contract can
revert during that simulation instead of returning a gas estimate. The caller
cannot assume estimation always succeeds just because it is a read-only step.
Token capacity and native-gas capacity are separate requirements.

A failed estimate is not a submitted transfer and does not itself spend on-chain
gas. A simulator's insufficient-balance result describes that observation; it is
not an exact current balance or proof of an attempted payment on-chain. Read
balances explicitly and require fresh readiness again before signing.

In an asynchronous application, throwing before saving an observation can leave
the coordinator waiting for evidence that never arrives. Distinguish a known
business constraint such as insufficient funds from an uncertain external-service
failure. Preserve an explicit unknown fee when no valid estimate exists; a zero
or fabricated fee would misrepresent readiness.

Follow-up learned: 1 December 2026. A completed observation can truthfully say
that a wallet is not ready to pay. Observation status and execution authority are
different concepts. When token capacity is insufficient, record the actual
balance and a precise reason while leaving unmeasured gas fields unknown. Do not
supply zero gas merely to make a quote calculation possible.

Project example: public treasury readiness reads balances/reservations before
simulating the transfer and returns insufficient-capacity evidence with null fees.
Its consumer can therefore store a complete negative capacity observation; payment
preparation rejects it with the specific reason before constructing a quote.
Sources: [public treasury readiness](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/service/BlockchainTransactionService.java),
[observation consumer](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/flow/BlockchainFlowConsumer.java),
[separate network and asset identities](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## K09: How do token transfers, gas fees and application accounting fit together?

Captured: 26 November 2026.

A token transfer and its gas payment use different assets. Sending nine DEMOUSD
on a private Besu network changes token balances; executing that transaction may
also spend the network's native BESU_GAS. Each asset needs its own balanced
accounting entries. A debit in DEMOUSD cannot balance a credit in BESU_GAS or USD.
Token symbols alone also do not identify an asset: the network, genesis and token
contract distinguish one token deployment from another, including after a chain reset.

The POC uses a CONTROL subledger to record the payment lifecycle: allocation,
in transit and delivered. These are application accounting categories. Recording
an allocation does not mint tokens, purchase stablecoins or prove fiat reserves.
Its simulated USD leg must remain labelled simulated even when the later private
blockchain transfer actually executes.

A provider's quoted USD fee and the blockchain's actual native-asset fee are
separate observations. For the accepted plain Besu execution-only model, actual
network cost comes from verified receipt gas used multiplied by effective gas
price. A successful zero-price transaction has zero actual network cost; the
application can retain receipt evidence without inventing an expense. A reverted
transaction may consume gas while delivering no tokens, so gas expense and token
delivery must be assessed separately. Unresolved accounting needs investigation
or an explicit compensating entry; committed financial records are not edited away.

A receipt acknowledgement records that accounting consumed a particular verified
receipt, including a zero-fee outcome. Saving that acknowledgement and its related
journals in one database transaction helps retries recover safely: either all are
committed, or none are. It does not roll back an already completed chain operation.

Follow-up learned: 27 November 2026. A blockchain submission and an accounting
posting are separate durable operations. An attempted transfer with an uncertain
outcome can remain in the in-flight control account; it is not evidence that the
beneficiary received tokens. When a verified terminal receipt arrives, accounting
can record delivery and actual gas, or gas alone for a revert. A background worker
can recover after a crash by rediscovering the original execution and repeating
idempotent owner commands. Even if it first sees an already-mined transfer, it
records the submission leg before consuming the receipt. Posted journals and the
receipt acknowledgement, rather than a worker's memory, prevent duplicate effects.
This control-book recovery does not itself authorize payment-owner reconciliation.
Project source: [ledger evidence continuation](../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/BesuAccountingWorker.java).

### Does compensation after a reverted transfer mean a customer refund?

Follow-up learned: 27 November 2026.

A conclusive revert means the intended token transfer did not complete. It can
still have consumed gas. The application's earlier in-flight entry records an
attempt, so a separately authorized compensating entry can move that token
CONTROL quantity back from in transit to treasury. The original journal remains
posted and the new journal links to it. Actual gas expense remains recorded.
This changes the control ledger; it does not send tokens or undo a blockchain
transaction.

A refund is a separate business operation. Releasing a DEMOUSD in-flight control
position does not credit a customer's simulated USD account, reverse its funding
and conversion records, or prove that fiat was returned. Those outcomes need their
own authorized policy and evidence. In this POC the failed payment remains FAILED
even after its token control position is released; it must not appear as successful
supplier delivery or a reconciled successful settlement.

Recovery authorization should identify the exact failed execution and the evidence
being accepted. A source fingerprint binds that authorization to the receipt and
original accounting material. An independently authorized customer approver grants
the action; a background worker can then consume the durable grant after a restart.
The worker does not grant itself approval. A timeout or missing receipt is not a
conclusive revert and must not trigger this release.

Project sources: [failed-payment owner and authorization](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/flow/BesuPaymentFailureService.java),
[append-only control release](../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/BesuCompensationService.java).

Sources: [control-book accounting policy](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md),
[private network and asset policy](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[private accounting command](../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/BesuAccountingService.java).


### Why can balanced journals still fail reconciliation?

Learned: 26 November 2026.

Balanced entries prove that debits equal credits within an asset. They do not prove
that the right customer, payment, asset, recipient or quantity was used. For example,
a debit and credit of ten DEMOUSD balance perfectly even if the approved transfer
was nine. Reconciliation therefore compares accounting to the approved instruction
and independent transaction evidence, including identifiers and exact quantities.
A correctly recorded gas expense also does not prove token delivery: a reverted
transaction can consume gas without transferring tokens.

Project example: a private-chain comparison can match its receipt and accounting
while the payment owner still needs to validate its funding and complete the
workflow. A component's successful check and completion of the whole payment are
different claims. Recording the scope of each check keeps that distinction clear.

Follow-up learned: 27 November 2026. In the private transfer workflow, the
payment service checks the exact committed simulated funding and allocation,
then independently compares the current receipt and journals with the saved
reconciliation report. A report identifies the evidence it compared with a
canonical fingerprint: object key order and equivalent decimal formatting do not
create different evidence, while a changed journal or receipt does. Reusing an old
report after the sources change cannot prove the new sources match. The report
service owns the comparison; the payment service owns the final payment state.
The final status, business audit, outbox notifications and immutable closure
acknowledgement belong to one payment-owner database transaction. This avoids
recording only part of the completion after a crash. Simulated funding remains
simulated even when the private-chain transfer and accounting are real.

Sources: [reconciliation ownership](../adr/ADR-008-RECONCILIATION-DIRECT-READ.md),
[control-book accounting](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md),
[private settlement comparison](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/BesuClosureEvidence.java),
[payment-owner closure](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/flow/BesuPaymentClosureService.java).


### Why are treasury reservations, simulated USD debits and blockchain transfers separate steps?

Learned: 26 November 2026.

A treasury reservation sets aside existing token and gas capacity for one approved
payment. It prevents other payments from promising the same capacity. A reservation
does not send tokens, create money or prove that the customer's funding was accepted.

A simulated USD debit reduces the customer's demonstration account balance. It is
an application record representing funding; no bank deposit, actual foreign exchange
or token mint takes place. Accounting separately records the funding and allocation
using balanced journals. The blockchain transfer then uses a signature to move
existing tokens from treasury to the beneficiary. Its receipt supplies evidence of
success or failure and actual gas consumed. Each step answers a different question.

Project example: an approved five DEMOUSD payment can reserve five existing tokens,
reduce a simulated USD account from twenty to fifteen, and later transfer five
DEMOUSD on the private network. The debit itself cannot increase the treasury's
on-chain balance. This example is a demonstration convention, not proof of fiat
reserves backing a regulated stablecoin.

### How do retries avoid charging the same payment twice?

Learned: 26 November 2026.

A stable execution identifier connects one approved instruction to its results.
Before performing a debit, the payment owner checks whether that execution already
has a committed funding acknowledgement. A retry returns that original result
instead of debiting again. Concurrent requests must also serialize their balance
updates, so an application-level check alone is insufficient.

The debit, its acknowledgement and an outgoing event can commit together in one
database transaction. The outgoing event is first saved in an outbox; a separate
publisher delivers it. This prevents a crash from leaving a committed debit with no
recorded instruction for the next service. Event delivery can still repeat, so each
receiving service must independently recognize duplicate commands. Database atomicity
does not undo a blockchain transfer that has already been broadcast.

An old acknowledgement is evidence of what happened, not fresh permission for a new
transfer. Before new financial work, the system must verify the approved terms,
current permissions, compliance state and sufficiently recent treasury evidence.

Sources for these project examples: [logical ownership](../adr/ADR-007-SHARED-SCHEMA-LOGICAL-OWNERSHIP.md),
[private network policy](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[payment funding boundary](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementFundingService.java),
[financial accounting policy](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md).


### Why must funding and accounting be acknowledged before signing a token transfer?

Learned: 26 November 2026.

Funding answers whether the customer's payment has been accepted and charged.
The ledger answers how that funding and the token allocation are recorded in
balanced accounts. A signature authorizes a blockchain operation that may be
broadcast later. Checking a wallet balance alone cannot establish either funding
or accounting authority: a treasury can hold tokens intended for other customers.

An outgoing event is a delivery instruction, not sufficient proof by itself.
The receiving service can check the payment owner's committed funding record and
outbox before posting its own journals. Committed, immutable journals then provide
durable accounting acknowledgement. All required legs must match the same approved
execution, amounts, currencies and references. An incomplete or reversed set cannot
authorize new signing. Simulated funding remains labelled simulated even when the
later token transfer actually happens on a blockchain.

Project example: for five DEMOUSD, simulated USD funding and conversion are recorded
in USD accounts, while treasury allocation is recorded separately in DEMOUSD.
These records authorize use of existing treasury tokens; they do not mint tokens
or prove that real fiat reserves were deposited.

### Why is recovery different from starting another transfer?

Learned: 26 November 2026.

Before signing or making a first broadcast attempt, current funding, accounting,
approval expiry, recipient and treasury evidence must satisfy the execution rules.
After an attempt may have reached the network, the saved transaction hash identifies
the operation being investigated. A later expired quote does not prove that operation
failed. Recovery observes that same transaction and its receipt; creating another
signature or releasing its reserved funds could cause duplicate payment or overspending.
A saved but never attempted signature still needs the first-attempt checks before
broadcast. Database rollback cannot retract a broadcast blockchain transaction.

Sources: [logical ownership](../adr/ADR-007-SHARED-SCHEMA-LOGICAL-OWNERSHIP.md),
[accounting policy](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md),
[private network policy](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[committed funding and journal checks](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/SettlementFundingReads.java),
[transaction submission and recovery](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuSubmissionService.java).


Follow-up learned: 27 November 2026.

A background worker must distinguish **SIGNED** (bytes were saved but the app has
not committed a broadcast attempt) from **ATTEMPTED/UNKNOWN/SUBMITTED** (a network
outcome may already exist). A pause on new submissions should prevent the first
group from being broadcast while allowing the second group to be monitored. This
is why submission permission and recovery monitoring need separate controls.
Recovery should discover saved transactions independently of today's payment or
quote status: a transaction may have completed while the application was stopped.

A scheduler's memory is not the payment's durable state. On restart it can scan
again because the database retains the execution, signed transaction, attempt and
receipt identities. Database uniqueness and locks protect concurrent workers;
a single scheduler thread alone cannot protect multiple application instances.
Bounded pages and a moving cursor let later executions be examined even when an
earlier one needs investigation. These scheduling details never replace the
funding, authority and receipt checks performed by the owning services.

Sources: [private execution worker](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuExecutionWorker.java),
[submission and observation boundary](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuSubmissionService.java),
[receipt owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuReceiptService.java).


### How do an outbox, a message queue and a dead-letter queue protect a payment workflow?

Learned: 27 November 2026.

An **outbox** stores the instruction to notify another service in the same database
transaction as the business change. If that transaction rolls back, neither the
change nor its notification is committed. A publisher later sends the saved event
to the **message queue**, which lets the receiving service process it independently.
A successful send means transport accepted the message; it does not mean the
receiver has finished its accounting work.

Delivery can repeat, for example if a receiver commits its journals but loses the
acknowledgement. **Idempotency** makes that repeat refer to the same operation and
journals instead of debiting or paying again. The receiver should acknowledge only
after its required database transaction commits. Processing failures cause retries;
a **dead-letter queue (DLQ)** holds messages that exceed the configured receive
limit for investigation. A DLQ does not undo a debit or prove a blockchain transfer
failed, and replaying one must preserve the original operation identity.

Follow-up learned: 3 December 2026. A business status such as FUNDED can commit
while its outgoing notification remains undelivered. Producer routing and consumer
processing must both be configured. A terminal FAILED outbox row differs from a
message in an SQS DLQ: the publisher may have failed before sending anything to
SQS. Restarting a publisher that only selects PENDING rows does not retry FAILED
rows. Recovery should preserve the original event identity so receiver idempotency
still protects the accounting operation; it does not grant fresh execution authority
or extend an expired quote. Source: the outbox dispatcher and private funding handler
linked below.
Project example: private DEMOUSD funding has a separate message route from public
USDC funding. A ledger receiver checks the incoming event against the committed
funding record before allocating tokens in the application ledger. Accounting
allocation is separate from the actual on-chain token transfer.

Follow-up learned: 11 December 2026. EventBridge selects destinations by event source/type; each owner SQS queue buffers delivery for independent processing. An EventBridge delivery DLQ captures failures before a target queue accepts the event, while a consumer DLQ captures messages that repeatedly fail after receipt. These are different failure boundaries. TLS-only queue policies, producer permission to put an event on a specific bus/source, and consumer permission to poll only owned queues are separate controls. A successful isolated diagnostic route proves transport for that lane, not application processing, accounting or blockchain execution. Standard queues can redeliver, so receiver idempotency remains necessary. Sources: [EventBridge delivery DLQs](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rule-dlq.html), [SQS DLQs](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html), [EventBridge queue policies](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-use-resource-based.html).

Sources: [transactional messaging ADR](../adr/ADR-004-EVENTBRIDGE-SQS.md),
[outbox dispatcher](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/outbox/OutboxDispatcher.java),
[private funding handler](../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/BesuFundingHandler.java),
[transport binding](../infrastructure/besu/SETTLEMENT-BINDINGS.md).


### What is a sandboxed build, and is it related to a blockchain testnet?

Learned: 27 November 2026.

A build compiles source code and runs the configured checks, such as Maven's Java
unit tests. A sandbox is a restricted execution environment around that process.
It can limit filesystem writes, network connections and other access to the host.
For example, a build may need to write generated classes under `target` or access
a local dependency cache. Whether either action is allowed depends on the actual
sandbox policy. A generic compiler failure alone does not identify a permissions
problem; compare diagnostics before attributing the cause.

Running the same build outside the sandbox gives the process the normal access
allowed by the local account and approved command. This changes its execution
permissions, not the application source. The configured build and test actions
still matter: a normal unit-test command does not itself mean an application was
deployed or a blockchain transfer submitted. External integration tests can have
additional prerequisites and effects, which must be assessed separately.

A blockchain testnet is different: it is a blockchain network for test
transactions. A build sandbox restricts a local process. A private Besu network
is also a blockchain deployment, not the build sandbox. Neither a successful
build nor unit tests alone establish live-chain end-to-end acceptance.

Sources: session execution-policy explanation, 27 November 2026;
[project Maven configuration](../services/pom.xml),
[Maven lifecycle](https://maven.apache.org/guides/introduction/introduction-to-the-lifecycle.html).


### Are backend workers the same as AI agents?

Learned: 27 November 2026.

A **worker** here is an ordinary scheduled Java/Spring backend job. When its explicit feature
switches are enabled, Spring calls it periodically. It reads durable outstanding records and
asks the responsible service to perform its narrowly defined next action. It does not use a
language model or independently invent a payment decision.

| Component | Example responsibility | Authority boundary |
|---|---|---|
| Receipt worker | Poll a saved transaction hash and verify its canonical receipt | Cannot choose another chain or sign a replacement transfer |
| Accounting worker | Continue posting from verified funding/submission/receipt evidence | Must use balanced immutable journals and exact source provenance |
| Closure worker | Advance settlement after required owner acknowledgements | Cannot infer success from a hash alone |
| Recovery worker | Continue an already-authorized CONTROL release after a conclusive revert | Cannot grant its own approval or refund customer USD |
| Routing AI agent | Explain permitted routing evidence through bounded read-only tools | Cannot approve, sign, submit or post accounting entries |

**Project example:** after a transaction is submitted, a scheduled receipt worker can keep
checking its status while the browser is closed. A restart does not itself authorize another
payment: the job discovers saved execution/signature/hash records and applies idempotency and
owner checks. An unknown outcome remains unresolved until sufficient evidence exists. Automatic
scheduling is automation of a fixed workflow, not financial discretion or AI authorization.

Sources: [Besu execution worker](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuExecutionWorker.java),
[accounting worker](../services/settlement-ledger-service/src/main/java/com/cognizant/stablecoins/ledger/besu/BesuAccountingWorker.java),
[payment failure owner](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/flow/BesuPaymentFailureService.java),
[ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

### Why do Base Sepolia and private Besu need different fees, tokens and evidence?

Learned: 27 November 2026.

Both support EVM contracts, but each network has its own state, token deployments and consensus. Moving the application between RPC URLs does not move token balances. In this POC, public test USDC/test ETH and private DEMOUSD/BESU_GAS are separate assets. A public faucet funds public test balances; a private development chain uses its explicit genesis and deployed token supply. Neither action establishes real fiat backing.

The Base path accounts for execution and applicable L1 data fees; the private Besu configuration uses execution-only fees. A USD provider quote fee is a separate business-pricing observation. Confirmation policy and evidence must follow the selected network: a private QBFT receipt is meaningful private-chain evidence, but cannot be looked up on BaseScan or described as a public Base transaction. Payment identity must retain the selected chain/genesis/contract across retries.

Sources: [accepted network/asset decision](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md), [private receipt/accounting bindings](../infrastructure/besu/SETTLEMENT-BINDINGS.md), [public receipt verifier](../scripts/demo/verify-receipt.cjs). These describe the POC design and do not claim any new runtime demonstration.


## K10: How do I preserve the application if a Codespace is deleted?

Date learned: 27 November 2026.

A Codespace is a replaceable development computer. A remote Git repository preserves committed changes that have been pushed to it; deleting the Codespace does not delete that repository. Uncommitted edits and commits that exist only inside the Codespace are not protected by the remote copy. GitHub currently documents automatic deletion of inactive Codespaces after a retention period (30 days by default), including Codespaces with unpushed changes. Organization policies can impose a shorter period.

Source control and application recovery protect different things:

| Asset | What a recovery copy must preserve |
| --- | --- |
| Source, documentation, migrations and deployment definitions | Git history, branches and tags in the primary remote plus an independent protected backup; include Git LFS objects if used. |
| Encrypted wallet keystores | Protected encrypted backups of all intentionally retained wallet generations. Passwords need separately secured recovery; a wallet address cannot recover its signing key. |
| Environment settings and credentials | Approved secret storage and a recoverable configuration inventory. Never commit passwords, private keys or secret environment files, even to a private repository. |
| PostgreSQL financial records | Consistent database backups containing payments, approvals, ledger, audit and transaction recovery records. Recreating tables from migrations does not restore business data. |
| Private Besu network | Genesis/configuration, validator identities and keys, deployment/token identity and consistent chain state. Reinitializing a new network is different from recovering the existing network. |

A practical design keeps the primary repository, a local clone and a versioned encrypted backup in an independent approved location. A second folder on the same disk is not independent protection. Synchronization alone can propagate accidental deletion; recoverable historical versions matter. A full Git mirror preserves repository history, whereas a downloaded source archive does not provide the same recovery coverage.

Restoration must be rehearsed. For a financial application, restoring code alone does not restore balances or pending transaction knowledge. Database and chain recovery must be coordinated, and pending transaction evidence reconciled before payment workers resume. Avoid copying a running database or chain directory as though it were an ordinary document folder.

Permanent hosting is separate from source backup. In this project's accepted direction, application hosting belongs on AWS ECS Fargate with PostgreSQL on Aurora, and private Besu nodes are planned on EC2. Codespaces supports development and demonstrations; hosting still needs its own persistence, backups and recovery design. This explanation does not assert that those backups or deployments have already been configured or tested.

Sources: [GitHub Codespaces retention](https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces), [Codespace lifecycle](https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle), [Backing up a repository](https://docs.github.com/en/repositories/archiving-a-github-repository/backing-up-a-repository), repository [AGENTS.md](../AGENTS.md) sections 8-10 and 19, and backlog AWS deployment scope A01-A03 in [40-IMPLEMENTATION-BACKLOG.md](40-IMPLEMENTATION-BACKLOG.md). Asset separation and coordinated recovery are engineering recommendations applied to this POC.


### How do S3 and an encrypted backup tool preserve a whole application?

Follow-up learned: 27 November 2026. S3 is durable object storage; a backup tool such as Restic organizes encrypted, recoverable snapshots in it. Client-side encryption protects file contents before upload. S3 versioning adds protection against accidental overwrite/deletion; neither replaces an independently recoverable encryption password or a restore drill. A backup stored in a Codespace that disappears with that Codespace is not an independent recovery copy.

One application's state may live on several machines. A Windows folder backup cannot capture a PostgreSQL Docker volume or private-chain state that exists only in Codespaces. Recoverability requires an inventory and a coordinated checkpoint across the database, blockchain and queued events. A database dump can be internally consistent while being out of step with another system. Public-chain transactions continue independently; recovery must query their current outcome before allowing retries.

A practical PoC solution uses a protected S3 destination, encrypted snapshots from each source environment, separate secret/password recovery, retained historical versions and a tested restoration into an isolated environment. Scheduling, retention and recovery-time targets are operating decisions; storage alone does not establish recoverability. Sources: [Restic S3 repository documentation](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html), [S3 Versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html), [PostgreSQL consistent exports](https://www.postgresql.org/docs/16/app-pgdump.html), [Besu backup/restore](https://docs.besu-eth.org/private-networks/how-to/backup).


### Does a successful AWS login mean backups are protected permanently?

Follow-up learned: 27 November 2026. Authentication establishes which AWS identity is making requests; authorization determines which operations that identity can perform. A successful STS identity response does not prove permission to create or read a backup bucket. An assumed-role session uses temporary credentials: after expiry, a new authorized session is needed. An unattended backup therefore needs an approved credential-renewal mechanism and failure/age alerts; a one-time interactive login is insufficient.

Long-term recovery also depends on continued access to the account and the independent encryption password. Organization-managed account access can change with role assignments or retention policy. Agree recovery ownership and access with the account administrator, and test that an authorized recovery operator can restore using independently secured credentials.

Storage controls have different jobs: public-access blocking prevents public exposure; TLS protects transport; server-side encryption protects stored objects; client-side encryption protects contents before upload; versioning retains older object versions; infrastructure retention keeps resources when their deployment stack is removed. None alone proves that a complete, readable backup exists. For a deduplicating backup repository, indiscriminate age-based deletion can remove data still referenced by retained snapshots.

Sources: [AWS temporary security credentials](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_temp.html), [STS identity API](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html), [CDK S3 bucket controls](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_s3.Bucket.html), [Restic repository preparation](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html).


### Does exhausting Codespaces quota erase the application or reset Besu?

Date learned: 30 November 2026.

Quota exhaustion restricts access; it is different from deleting a Codespace. Included compute renews at the account billing-cycle boundary, which should be checked rather than inferred from local midnight. Compute and storage are separate allowances. A larger machine consumes compute allowance faster: a four-core instance uses twice the included compute of a two-core instance for the same running time. Reducing machine size must still respect the application's actual memory needs.

Stopping a Codespace stops compute consumption while retained storage continues to count. Closing the browser or stopping only application containers does not necessarily stop the Codespace. Stopped workspaces remain subject to their retention/deletion policy; quota renewal is not a backup strategy. Preserve the existing workspace and independently protect ignored keystores, passwords, chain identity/data and database records. Restarting retained state differs from creating a fresh network.

Sources: [GitHub Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces), [lifecycle](https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle), [retention](https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces).
## K12: Why can Java tests report a missing class when its source exists?

Date learned: 27 November 2026.

Java source files are inputs to compilation. Maven normally writes application bytecode to target/classes and test bytecode to target/test-classes; it also copies application configuration resources into the build output. The test runner uses a runtime classpath to locate these outputs and dependencies. A source file existing in Git does not prove its compiled class is available to that runner.

NoClassDefFoundError can have several causes, including a missing runtime class or a previous failure to initialize a class. Inspect its cause rather than treating every instance as missing source. A ClassNotFoundException cause specifically indicates that the relevant classloader could not locate the requested class. Files found after a test failure establish their presence at inspection time, not necessarily their earlier presence or inclusion on the failing classloader's path.

A clean rebuild regenerates Maven build outputs and is useful for investigating inconsistent generated files. It does not by itself prove why the earlier run failed. Under this project's current Maven configuration, clean removes generated build directories; it is separate from database migration, deleting Docker volumes or reinitializing wallets and blockchain state. Passing focused tests establishes only their scope, not complete payment or chain acceptance.

Sources: [Maven standard directory layout](https://maven.apache.org/guides/introduction/introduction-to-the-standard-directory-layout.html), [Surefire test classpath](https://maven.apache.org/surefire/maven-surefire-plugin/examples/configuring-classpath.html), [Maven Clean directories](https://maven.apache.org/plugins/maven-clean-plugin/clean-mojo.html), and [project Maven configuration](../services/pom.xml).

### Why can test database cleanup fail after adding a foreign key?

Follow-up learned: 27 November 2026.

A foreign key preserves a relationship between records. For example, a funding record can reference the exact outbox event that authorized it. PostgreSQL normally refuses to truncate a referenced table unless the same statement includes its referencing tables; emptying those tables in an earlier statement does not remove the relationship. In a disposable test database, deliberate cascading cleanup can reset that related fixture together. It is destructive test preparation, not a recovery operation for application financial records. Production corrections still require authorized compensating entries and preserved audit evidence.

Also distinguish the initiating SQL error from a later cleanup error. If an SQL operation fails and its connection is then closed, rollback can fail too. The final exception may therefore describe rollback rather than the first fault; inspect preceding structured logs and nested causes before changing connection settings. A failure in a test's setup method means its business assertions have not yet been exercised.

Project example: a Besu funding record links to its durable outbox event. That relationship requires the older public-flow test fixture to reset related test data consistently; it does not require weakening the production foreign key. Sources: [PostgreSQL TRUNCATE semantics](https://www.postgresql.org/docs/16/sql-truncate.html), [funding schema](../services/payment-service/src/main/resources/db/migration/V18__besu_simulated_funding.sql), [isolated persistence fixture](../services/payment-service/src/test/java/com/cognizant/stablecoins/payment/flow/PaymentFlowPersistenceIT.java).

### Why can a database safety check work while its test reports failure?

Follow-up learned: 27 November 2026.

Some database constraints are deferred until commit so related records can be written within one transaction. For example, a final receipt, matching terminal submission status and audit record must exist together when the transaction commits. Inserting just the receipt can succeed initially, while committing that incomplete transaction must fail. Spring may wrap the PostgreSQL reason in a general transaction exception. A negative test should verify the database cause and resulting rollback, rather than assume the outer exception repeats the database message. Retain the constraint while correcting an assertion that inspects the wrong exception layer.

Synthetic fixtures must also satisfy unrelated input rules so a test reaches the behavior it intends to exercise. An EVM address has 40 hexadecimal digits after 0x; repeating a two-digit seed 40 times creates 80 digits. A fixture-length correction does not justify relaxing production address validation. Sources: [deferred receipt constraints](../services/blockchain-service/src/main/resources/db/migration/V11__besu_final_receipt.sql), [liquidity persistence tests](../services/blockchain-service/src/test/java/com/cognizant/stablecoins/blockchain/besu/BesuLiquidityPersistenceIT.java), [address validator](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/SettlementNetwork.java).

## K13: How should we evaluate the business case for stablecoin payment orchestration?

Date learned: 27 November 2026.

A payment orchestration product translates a customer's required outcome into an eligible, approved and traceable payment path. Its business case depends on the customer's full journey: funding, currency conversion, liquidity, compliance, settlement, beneficiary access to funds, exception handling and reconciliation. Blockchain gas is only one cost component. Fast token confirmation does not by itself establish fast delivery of spendable fiat to a beneficiary.

For product discovery, ask which buyer and payment corridor have a measurable problem, which alternatives they use, and what evidence would justify changing providers. Compare total delivered cost, time to usable funds, prefunding, availability, controls and recoverability. Treat demand and economic advantage as hypotheses to validate with customers and independent industry research.

Separate the product's orchestration responsibilities from those of issuers, custodians, banks, payment schemes and liquidity/on-off-ramp providers. A wallet transfer, a card payout and a bank-account credit can require different partners and controls. An analyst inquiry should clarify adoption opportunities, defensible differentiation, decision criteria and partnership dependencies. It supplies market input; it does not establish regulatory authorization or partner API access.

Project example: Base Sepolia and private Besu demonstrate different technical settlement environments. They are not evidence of commercial demand, production fiat backing or production rail availability. Shared approvals, accounting and reconciliation illustrate product capabilities whose commercial value still needs validation.

Sources: owner product-vision and analyst-inquiry discussion, 27 November 2026 (questions and product-discovery reasoning, not Gartner findings); [system objective and simulation boundaries](../AGENTS.md), [accepted network scope](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md). No Gartner or Visa engagement or endorsement is asserted.

### How can crypto be stolen if blockchain records are secure?

Follow-up learned: 27 November 2026.

Blockchain consensus checks transactions against protocol rules, including signatures. It does not establish that a human understood or intended the signed action. An attacker can target signing keys, wallet interfaces, application credentials, software dependencies or contract privileges. A transaction induced by deception can be valid on-chain, confirmed and accurately recorded in an accounting system. Reconciliation detects mismatched evidence; matching records alone do not establish legitimate authorization.

A dated example is the February 2025 Bybit theft, which the FBI described as approximately USD 1.5 billion. Ledger's published analysis describes a supply-chain attack affecting the Safe wallet signing interface. This example is not presented as the latest incident or as evidence that Ethereum consensus was defeated.

For payment orchestration, evaluate independent verification of the exact chain, token contract, recipient, amount and permitted contract action before signing; custody/key isolation; privileged-operation separation; recipient and value policies; software delivery controls; monitoring and incident response. Multiple approvals are useful only when approvers have trustworthy transaction details and suitable independence. Encrypted keystore files protect stored keys but do not prevent misuse by a compromised process that can unlock them. A private Besu network still needs application, signer and validator protection. Pausing future activity does not automatically undo a finalized transfer.

Project example: immutable approved instructions, pinned network identity and receipt matching are relevant design foundations. Their presence does not certify production security. Production custody and security validation remain distinct from functional demonstration acceptance; this learning entry does not activate new scope or assert new controls have been implemented.

Sources: [FBI Bybit notice](https://www.fbi.gov/investigate/cyber/alerts/2025/north-korea-responsible-for-1-5-billion-bybit-hack), [Ledger incident analysis](https://www.ledger.com/blog-learning-from-the-bybit-safe-attack), [project security rules](../AGENTS.md), [network separation decision](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md). Control implications are engineering reasoning applied to the product vision.

### What does the October 2026 Binance incident teach about signing authority?

Follow-up learned: 27 November 2026.

The owner supplied the October 29, 2026 Binance incident as a more recent example. Binance's preliminary report describes approximately USD 6.34 billion impacted and unauthorized access to an internal wallet signing service, including use of EIP-7702 delegation on Ethereum. A November 23 US government forfeiture complaint also alleges approximately USD 6 billion stolen. These sources describe compromised authorization infrastructure; they do not establish that Ethereum or Bitcoin consensus was defeated. Investigation findings should remain attributed to their sources.

EIP-7702 is an Ethereum account code-delegation mechanism, not itself a multisignature protocol. It permits a signed authorization to assign execution code to an externally owned account. A compromised signing service can therefore be dangerous even without exporting a private key. Binance reports that stopping its withdrawals did not invalidate already established on-chain delegations; separate on-chain revocation was needed. The specification likewise treats delegation changes as security-critical.

Replenishing customer backing is different from recovering stolen assets. Binance reported 98% replenishment as of November 3 and separately reported approximately USD 2.85 billion frozen or intercepted. Frozen, recovered and replenished amounts should not be treated as interchangeable.

The owner also supplied [The Crypto Times explainer](https://www.cryptotimes.io/insights/binance-hack-explained/). Its discussion of repeated incoming funds illustrates a further general risk: treasury automation can increase losses if it continues funding a compromised wallet. Engineering implications include bounded hot-wallet exposure, separate reserve authority, and coordinated suspension of automated replenishment and signing when compromise is suspected. These are security design considerations, not claims about controls implemented in this POC. For incident mechanics, prefer the attributed preliminary Binance report and EIP specification above; a secondary report's inference that multiple genuine signatures prove a particular key-compromise mechanism is not conclusive by itself.

For this product vision, the engineering implication is to evaluate controls at the signing boundary, including permitted transaction types, exact targets and calldata, amount/recipient policies and delegation restrictions, plus an incident procedure for existing on-chain permissions. Application approval screens and encrypted keystores alone do not prove that a compromised signer cannot bypass normal workflows. A private Besu deployment also requires signer and administrative protection. This is conceptual security guidance, not a code audit or a claim that these controls were added or tested.

Sources: [Binance preliminary incident report](https://www.binance.com/en/square/post/384328127385979), [US forfeiture complaint filed November 23, 2026](https://www.justice.gov/usao-dc/media/1473936/dl?inline=), [EIP-7702 specification and security considerations](https://eips.ethereum.org/EIPS/eip-7702). Product implications are engineering inference.

## K14: What does the spring-jcl Commons Logging warning mean?

Date learned: 28 November 2026.

Spring supplies spring-jcl, a bridge that connects Commons Logging calls to the configured logging system. The standard commons-logging library contains overlapping classes. When both implementations are visible to the JVM, Spring warns about potential conflicts. A dependency can bring the extra library indirectly (a transitive dependency), or package a copy inside its own jar (shading).

The classpath is the collection of compiled application classes and libraries available to a running Java process. Overlapping logging classes can make behavior depend on which implementation is loaded. This warning alone does not establish that a test, payment, database operation or blockchain transfer failed. Repetition can occur because separate test JVMs or services each initialize logging.

The usual cleanup is to inspect the resolved Maven dependency tree and exclude the redundant commons-logging dependency at its source, while preserving Spring's bridge and the intended logging backend. A shaded copy may require a different dependency-level remedy. Deleting jar files manually from Maven's cache is not a durable dependency fix. Project example: the warning appeared during PostgreSQL integration tests; no direct commons-logging declaration was found in the service POM scan, and the resolved source has not yet been established. Dependency cleanup remains E01 in the central backlog.

Source: [Spring Framework maintainers: warning for overlapping Commons Logging implementations](https://github.com/spring-projects/spring-framework/issues/30575). Project reference: [service dependencies](../services/blockchain-service/pom.xml).

### Why does Java warn that Byte Buddy loaded an agent dynamically?

Date learned: 28 November 2026.

A Java instrumentation agent can modify loaded classes. Testing libraries such as Mockito use Byte Buddy instrumentation to create certain kinds of mocks. Java 21 warns when an agent is attached to an already-running JVM, in preparation for tighter defaults in a future release. Seeing byte-buddy-agent in a test log establishes agent loading; Mockito is a common explanation, but the warning alone does not identify which library requested attachment. An instrumentation agent is a JVM tool, not an AI agent or a payment worker.

The suggested EnableDynamicAgentLoading flag explicitly permits dynamic attachment and suppresses its warning; it does not repair an application defect or prove tests passed. The instrumentation trace option helps identify callers. A durable test configuration can attach the supported Mockito agent at JVM startup instead, after checking compatibility with the project's actual version. The separate bootstrap-classpath sharing warning concerns reduced class-data-sharing optimization after the bootstrap search path changes; it is not itself a test failure. Multiple forked test JVMs can repeat these messages. Assess the actual test results and verification gates rather than warning presence alone, and avoid changing the JVM configuration during an active acceptance run.

Sources: [Mockito instrumentation guidance for Java 21+](https://javadoc.io/static/org.mockito/mockito-core/5.14.1/org/mockito/Mockito.html), [OpenJDK JEP 451](https://openjdk.org/jeps/451). Future test-tool compatibility review is tracked under D01 in the central backlog; no JVM flag or dependency change is implied by this explanation.

### How does Docker build cache differ from images and application data?

Learned: 1 December 2026.

Build cache stores reusable intermediate build results, which can make later
container builds faster. Container images are the packaged software used to
create containers; volumes and explicit host-mounted directories can hold
persistent database or chain state. These categories serve different purposes.

Removing unused builder cache sacrifices reuse and can require downloading or
recompiling dependencies later. It is not a database backup, a chain reset or a
way to add RAM. A cache-only prune targets build-cache records; broad system or
volume cleanup has different scope and must not be substituted. Reported
reclaimable cache is an estimate: recheck actual filesystem free space afterward.

Sources: [Docker builder cache pruning](https://docs.docker.com/reference/cli/docker/builder/prune/),
[project persistent-state boundaries](../infrastructure/besu/APPLICATION.md).


### Why can a container report permission denied for an existing bind-mounted file?

Learned: 1 December 2026.

On a Linux host, ordinary file access checks compare numeric user/group IDs and
permission bits. A file with mode 600 is readable and writable by its owner only.
A read-only bind mount prevents container writes; it does not grant a different
container user permission to read the host file. Identical-looking user names
inside and outside an image do not establish matching numeric IDs.

For an owner-only local configuration mount, running the intended container
reader under the host owner's non-root UID/GID can preserve access restrictions.
This grants that process the owner's access to files actually mounted into it;
mount only the required files. It is not a substitute for runtime IAM, managed
secret delivery or production identity design. Making the file world-readable
or using root unnecessarily broadens access.

Project example: the separate Besu application overlay maps payment-service's
configuration reader and blockchain-service's protected-file reader to the
Codespaces owner. The properties mount remains read-only. Sources:
[isolated overlay](../infrastructure/besu/application.compose.yml),
[identity calculation](../infrastructure/besu/application.cjs),
[protected file creation](../infrastructure/besu/network.cjs).


## K15: How can another coding-agent session understand this project and inspect large logs?

Date learned: 28 November 2026.

A coding agent running in a Codespace can inspect files and tools in that environment directly. That access does not automatically reproduce the full conversation history or local memories of an agent on a different computer. OpenAI documents local Codex memory as host-specific state and recommends keeping required guidance in AGENTS.md or checked-in documentation. Signing in to the same account is not a substitute for an explicit project handover.

A useful handover identifies the current revision, architecture decisions, latest observed evidence, unresolved questions and next validation gate. Repository instructions, activity history, the central backlog and conceptual knowledge notes have different purposes and together support continuity. Runtime logs and private handovers may exist only in one checkout; another session must verify their presence rather than assume Git transferred them. Preserve credentials separately from such context.

Large diagnostic files can be analyzed in place or downloaded and attached as files rather than pasted into a chat. Analyze the final machine-readable report and fresh test reports alongside raw logs. Tests that deliberately reject invalid operations may log exceptions while passing, so an ERROR line alone does not prove a defect; conversely, a successful build alone does not establish an independent acceptance gate or a real blockchain transfer. Classify findings by evidence and preserve original logs.

Sources: [Codex CLI](https://developers.openai.com/codex/cli/), [OpenAI: local Codex memories and required repository guidance](https://learn.chatgpt.com/docs/customization/memories), [project verification runner](../scripts/local-workbench.cjs). Codespaces use follows from running the Linux CLI in its terminal, subject to organization policy, network access and account availability.

## K16: Why can Java verification pass while Besu setup reports a missing Node dependency or wallet?

Date learned: 28 November 2026.

The Java services and isolated Besu setup tooling use different dependency systems. Maven resolves Java artifacts; the setup component's package.json and lockfile define its Node libraries, including ethers for EVM interaction. A successful Java build does not install every Node component's dependencies. A Node MODULE_NOT_FOUND error during module loading can stop a status command before any blockchain connection is attempted; it therefore does not establish that the chain is down or defective. npm ci installs the locked Node dependency set in the selected component. It does not provision wallets or deploy contracts.

Git transfers tracked source and lockfiles, while ignored node_modules and private wallet/password files are normally absent in another checkout. Missing credential files at default paths do not prove that a previously created wallet or private network no longer exists. For an existing chain, restoring the matching wallet and preserving its password is different from generating a new wallet: a new key has a different address, may lack permission and holds none of the original address's assets. Inventory existing chain identity and retained wallet generations before choosing restoration or fresh development setup. The source-code backup and recoverable runtime-state backup therefore serve different purposes.

Project references: [isolated Node dependencies](../infrastructure/besu/package.json), [credential setup](../infrastructure/besu/CREDENTIAL-SETUP.md), [network setup and preserved identity](../infrastructure/besu/README.md). These describe project behavior; missing-file observations and operational commands remain in activity status/SOP rather than this learning note.

### How do network initialization, startup, identity pinning and token deployment differ?

Date learned: 28 November 2026.

These are separate responsibilities. Initialization generates validator/node identities and a genesis definition, the starting rules and allocations of a new private blockchain. Starting containers launches node processes against that retained identity and state. A running container does not by itself prove responsive RPC, peer connectivity or validator agreement: application readiness and actual block production need their own evidence. A Docker health indicator reflects its configured probe, not complete payment readiness.

Identity pinning checks and retains the genesis block hash and expected validator identity. A chain ID alone is insufficient because a reset could reuse the same numeric chain ID while creating a different history. Preserving the pinned identity prevents a previous payment's references being silently reinterpreted on another private chain. Initializing again is therefore different from restarting existing nodes.

Token deployment is a signed on-chain operation that creates the contract; in this fixed-supply DEMOUSD design the constructor allocates the demonstration supply to treasury. Preparing/compiling a contract is not deployment, and genesis native gas allocations are not the ERC-20 token supply or fiat reserves. Deployment evidence, including its contract address and receipt, must remain tied to the pinned chain. A later read-only preflight checks the configured chain/token, balances, gas and block progression; it neither approves a customer payment nor submits a transfer.

Sources: [private network setup](../infrastructure/besu/README.md), [initialization and pinning](../infrastructure/besu/network.cjs), [durable contract deployment](../infrastructure/besu/deploy.cjs), [fixed-supply token](../infrastructure/besu/contracts/BesuDemoUSD.sol).

### Why can credential status say passwordVerified false after a successful password setup?

Date learned: 28 November 2026.

File readiness and cryptographic verification answer different questions. A metadata-only status tool can confirm that encrypted keystores and a password file exist with restricted permissions without reading their contents. It cannot establish that the password unlocks the intended key, so it must not assert password verification. An interactive setup helper can establish that separately by decrypting the saved keystore, checking its public address, and only then saving the verified password file.

Project example: credential-status deliberately returns passwordVerified false even when all files are present. PrepareBesuPassword's success message is evidence of an actual unlock during that helper invocation. Neither result proves RPC availability, chain identity, sufficient treasury funds or authorization to submit a payment; those checks belong to later, separate boundaries. Sources: [metadata-only status](../infrastructure/besu/credential-status.cjs), [interactive password verification](../infrastructure/besu/PrepareBesuPassword.java), [credential guide](../infrastructure/besu/CREDENTIAL-SETUP.md).

### Why can a machine pass tests but be too small to run the complete Besu demo?

Date learned: 28 November 2026.

Tests can launch temporary databases sequentially and replace external services with mocks. The integrated demo instead runs validators, an RPC node, application services, database and messaging processes concurrently. Memory limits and Java heap limits apply to individual processes; their aggregate demand and native-memory overhead still compete on the same host. Passing a test build therefore does not prove sufficient capacity for the full topology. This project's provisional resource floor is a conservative setup guard, not measured production sizing. Free disk must also accommodate images, build artifacts and growing chain/database state.

Docker's reported memory is RAM available to its daemon host, which may be a Codespace or virtual machine; it is not the Docker image's disk size. A per-container memory limit caps that container and cannot create additional host RAM. Project example: the Besu topology has four validators and one RPC node, each capped at 1.5 GiB with a 768 MiB Java heap. Those limits are distinct from actual usage and from the host's memory requirement. The host must also accommodate the operating system, Docker, native JVM memory and the other application processes; adding up heap sizes alone is not capacity planning.

The setup's provisional minimum is 12 GiB of Docker-reported memory, separate from its 6 GiB free-disk prerequisite. `df -h` describes filesystem space, whereas `free -h` describes memory visible to that Linux environment and `docker info` describes the Docker daemon's host resources. Those views can differ when the daemon runs remotely or inside another virtual machine. Illustrative example: 8.2 GiB free on a 32 GiB filesystem clears the documented disk floor but says nothing about available RAM. Likewise, Docker reporting 7.8 GiB describes an approximately 8 GiB memory environment, not an image-size problem. Raising Compose limits or adding disk cannot satisfy a host-RAM minimum.

Codespaces machine types determine the remote host's resources independently of the laptop used to access it. Changing the existing Codespace's machine type and restarting it is different from creating a new workspace; preserve work and private state rather than deleting/recreating the Codespace as a sizing shortcut. Available machine types and their billing differ by account/policy. After resizing, inspect the resources visible to Docker because those are what the setup guard checks. An absent setup manifest is a separate initialization condition, not proof of an unhealthy blockchain.

Sources: [Besu setup prerequisites](../infrastructure/besu/README.md), [GitHub: changing Codespaces machine type](https://docs.github.com/en/codespaces/customizing-your-codespace/changing-the-machine-type-for-your-codespace), [project resource check and status preconditions](../infrastructure/besu/network.cjs), [Besu topology and limits](../infrastructure/besu/compose.yml). Follow-up incorporated from the owner's Codespaces learning notes on 28 November 2026; the duplicate K14 heading was consolidated into this existing topic.

### Why can a Java blockchain node fail to load native libraries inside a container?

Date learned: 29 November 2026.

Java applications can use native shared libraries for operating-system information, networking and cryptography. JNA and Netty may extract those libraries to a temporary directory before loading them. A writable directory is not enough: a filesystem mounted noexec can prevent executable mappings of a shared object, producing UnsatisfiedLinkError or failed to map segment from shared object. A later NoClassDefFoundError can be the consequence of that earlier initialization failure; it does not necessarily mean a Java dependency is absent.

Container hardening must accommodate these runtime needs explicitly. An executable temporary mount is a limited exception, not a reason to make the entire filesystem writable or grant privileged mode. Keep the mount bounded and retain nosuid/nodev, a non-root process, dropped capabilities and no-new-privileges. The exception still allows native code in that mount, so it belongs in the documented security configuration. Container recreation applies changed mount settings; preserved external chain data and node identities are separate from the disposable container filesystem.

Project example: Besu uses a bounded temporary mount for native libraries. Restart loops indicate repeated process exits; a container inventory and passing mocked tests alone do not prove successful native initialization or blockchain consensus. Sources: [Besu container configuration](../infrastructure/besu/compose.yml), [Docker tmpfs mounts](https://docs.docker.com/engine/storage/tmpfs/), [JNA native loading](https://github.com/java-native-access/jna/blob/master/src/com/sun/jna/Native.java).

### Does a Codespace hostname belong in a blockchain node's CORS configuration?

Date learned: 29 November 2026.

CORS governs browser cross-origin access. A React frontend calling an application API and that Java backend calling a Besu node are separate connections. Backend-to-node calls do not need the browser's origin added to the node. Keep the node endpoint private and allow only the application's required access rather than expose node RPC to make a browser URL work. CORS is not authentication and does not prevent non-browser callers from sending requests.

Configuration syntax also matters: an omitted setting, an empty string and an empty array can have different meanings to a command-line/TOML parser. Besu documents a default of no permitted browser origins when the origins option is omitted. The project's empty-origin parsing failure is addressed by using that default, not by permitting every domain. Host allowlisting, network binding and CORS serve different purposes and should not be treated as interchangeable access controls.

Sources: [Besu CORS and host options](https://docs.besu-eth.org/public-networks/reference/options#rpc-http-cors-origins), [project node configuration](../infrastructure/besu/network.cjs), [guarded existing-config repair](../infrastructure/besu/repair-rpc-config.cjs).

### Why does a private blockchain produce empty blocks when no payment is running?

Date learned: 29 November 2026.

QBFT consensus can advance the chain with zero transactions in each block. Increasing block numbers demonstrate chain progression, not successful token transfers or settlement. Peer count describes connected nodes, not verification of the expected validator set. A payment needs its own transaction hash, receipt and transfer-event checks, followed by application accounting and reconciliation. Container health, chain progression, pinned identity and an approved transfer each establish different facts.

Project example: the generated Besu genesis uses a two-second QBFT block period. Sources: [genesis and identity checks](../infrastructure/besu/network.cjs), [operational evidence](36-POC-ACTIVITY-STATUS.md).
## K17: How can we patch an indirect dependency without changing a deployed token?

Date learned: 28 November 2026.

A direct dependency is named by the application; its dependencies are transitive. A vulnerable transitive package can cause an audit to flag both that package and its parent. The package-level audit count therefore need not equal the number of distinct advisory records or prove a vulnerability is exposed by a particular application path. Assess the installed versions and actual usage, and verify the patched tree rather than infer compromise from an audit warning.

npm overrides let a project select a reviewed transitive version, including a selection scoped to a particular parent. An override can cross the parent's declared version range, so compatibility must be tested; it is not automatically safe just because an audit becomes clean. The lockfile records the resolved versions and integrity information. A clean locked installation checks that another checkout can reproduce that selection. Forced automatic remediation can instead replace a pinned compiler or other direct dependency, which requires a broader review.

For blockchain tooling, a compiler change can alter deployment bytecode, metadata or runtime identity even when Solidity source is unchanged. Compare the compiler, ABI, deployment bytecode and runtime-code hash before and after a dependency repair. An unchanged artifact preserves that identity, but does not establish smart-contract security, receipt acceptance or a live deployment. Preserve existing chain manifests and deployed contract identities separately.

Project example: only the isolated setup component's solc -> tmp and ethers -> ws selections were changed; the fixed-supply Solidity source, compiler and top-level libraries remained pinned. This is a dependency remediation pattern, not new mint/burn functionality. Sources: [npm overrides](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#overrides), [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/), [Besu dependency configuration](../infrastructure/besu/package.json), [contract compilation](../infrastructure/besu/compile.cjs). Advisory-specific references are in the Besu setup guide.

## K11: Why can a test work from one folder and fail from another?

Date learned: 27 November 2026.

The current working directory belongs to the command that started a program; it is not necessarily the folder containing its source file. A test launched inside frontend and the same test launched by a repository-level verification tool can therefore resolve the same relative path differently. Resources tied to a module should be located relative to that module (for example, import.meta.url), while intentionally user-selected input may be relative to the working directory. This distinction makes automation portable across local terminals and CI/Codespaces.

Tests that create servers, watchers or child processes also need a defined setup and cleanup lifecycle. An exception during top-level module loading can leave resources open before the test runner can report an ordinary test failure. Setup hooks keep failures inside the test lifecycle; teardown hooks close resources that were successfully created, including when later setup fails. A periodic heartbeat proves only that a supervising process is alive, not that a test is advancing. A timeout is a failure boundary, not evidence that assertions passed.

Project example: a Vite rendering fixture locates frontend from its own test file and closes its test-owned server after execution. This affects test infrastructure, not blockchain confirmation or payment settlement. Sources: [settlement rendering tests](../frontend/tests/settlement.test.mjs) and [verification runner](../scripts/local-workbench.cjs).


### How can a Docker port be configured but still unreachable?

Date learned: 29 November 2026.

Image-exposed ports, requested host bindings and active published ports are different. Docker can record a requested binding without activating host publication for a container attached only to an internal bridge. Healthy peers and block progression do not prove host RPC reachability. One compatible topology keeps validators internal and attaches only RPC to a second operator bridge with a loopback host mapping. This gives RPC an operator route, so it is not air-gapped. Network isolation, node permissioning, host allowlisting and browser CORS remain separate controls. Recreating a container applies changed network attachments while its retained bind mounts preserve chain data and identity.

Sources: [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/), [Moby internal-only publication discussion](https://github.com/moby/moby/discussions/53256), [project topology](../infrastructure/besu/compose.yml), [ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## K18: How is our Besu network installed, initialized and brought into service?

Date learned: 29 November 2026.

### What are we installing?

Hyperledger Besu is an Ethereum-compatible blockchain client: it maintains chain data, checks transactions and executes EVM smart contracts. Our setup runs a pinned Besu Docker image rather than manually installing a Besu executable into the laptop or Codespace operating system. An image is the reusable software package; a container is a running instance. The same image starts several nodes with different identities, configurations and persistent data. Docker Compose describes and launches that collection. Node setup tools prepare configuration and call RPC; the Java wallet utility creates/verifies encrypted wallets. These are separate from Besu itself and the Java payment services.

Sources: [Docker images and containers](https://docs.docker.com/learn/content/what-is-a-container/), [project topology](../infrastructure/besu/compose.yml), [setup tools](../infrastructure/besu/network.cjs), [wallet setup](../infrastructure/besu/CREDENTIAL-SETUP.md).

### Why four validators plus one RPC node?

There are five Besu processes in this topology. The four configured validators participate in QBFT consensus. The fifth node verifies/imports the chain and serves application/operator JSON-RPC requests; it is not in the validator set. Sending a transaction to RPC does not authorize that node to commit a block alone.

```mermaid
flowchart LR
  App[Application or setup client] --> RPC[RPC node: no validator vote]
  subgraph Q[Internal validator network]
    V1[Validator 1] <--> V2[Validator 2]
    V2 <--> V3[Validator 3]
    V3 <--> V4[Validator 4]
    V4 <--> V1
    V1 <--> V3
    V2 <--> V4
  end
  RPC <--> V1
  RPC <--> V2
  RPC <--> V3
  RPC <--> V4
```

The diagram shows logical peer relationships, not separate physical machines. All five containers share one Codespace host; a host failure can affect them together. Production resilience requires independently managed failure domains and key protection. Project sources: [ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md), [peers and keys](../infrastructure/besu/network.cjs), [networking](../infrastructure/besu/compose.yml).

### What is QBFT and how does four-node validation work?

QBFT is a proof-of-authority consensus protocol using approved validators. They take turns proposing blocks and validate the transactions and proposed block before agreeing to commit it. In this four-validator configuration, three validators must participate. It tolerates one unavailable or faulty validator under the protocol assumptions; losing two prevents progress. The RPC node cannot provide a missing validator vote. This is Byzantine fault tolerance, not proof-of-work mining.

| Available validators out of four | Meaning for this topology |
|---|---|
| Four | Sufficient for normal agreement. |
| Three | Sufficient with one unavailable, subject to communication and protocol assumptions. |
| Two or fewer | Insufficient quorum; new block commitment stalls. |

Finality depends on the consensus trust assumptions. Three containers under one administrator are not three independent institutions. Source: [Besu QBFT](https://docs.besu-eth.org/private-networks/how-to/configure/consensus/qbft).

### What does each setup stage accomplish?

This is the conceptual sequence. Executable commands remain in the linked setup guide.

| Stage | What it establishes | What it does not establish |
|---|---|---|
| Prepare host and dependencies | Sufficient Docker-visible resources, tooling and pinned image. | A running chain or payment. |
| Provision dedicated wallets | Treasury/beneficiary identities with encrypted keys and protected password handling. | Validator membership, token supply or real USD funding. |
| Initialize once | Generate node keys, genesis, validator set, static peers, permissioning and per-node settings. | Running consensus or a deployed token. |
| Start containers | Launch nodes against retained configuration/data. | Readiness merely because a process starts. |
| Check readiness/connectivity | Observe stable processes, block progression and a usable RPC connection. | The expected chain identity or a successful payment. |
| Pin identity | Check chain ID and generated validator identity, then retain the observed genesis hash. | A token deployment, transfer or customer authorization. |
| Deploy explicitly | Sign contract creation and verify receipt, address and runtime code. | A regulated issuance workflow or completed transfer. |
| Read-only preflight | Verify the retained chain/token, balances, gas and block progression. | Signing, submission or application settlement. |
| Run governed payment | Apply intent, approvals, reservation, transfer evidence, accounting and reconciliation. | Real fiat/Visa operations where those steps are simulated. |

Project sources: [ordered setup and commands](../infrastructure/besu/README.md), [application operations](../infrastructure/besu/APPLICATION.md), [central SOP](37-DEMO-OPERATIONS-SOP.md).

### What is genesis, and why is initialization different from restart?

Genesis defines starting rules: chain ID, EVM activation settings, initial validator information and native-account allocations. Nodes use the same genesis but have distinct node keys and data directories. Native BESU_GAS allocated to demonstration wallets is private-chain gas currency; it is not USD, public ETH or ERC-20 DEMOUSD.

Bind mounts retain identity and chain data outside disposable containers. Restarting or recreating containers reuses those files. Reinitializing creates a new network definition/identity; it is not an ordinary startup repair. Recovery must preserve matching genesis, node keys, chain data and deployment records. Git source alone cannot reconstruct an existing private network history. Sources: [generator](../infrastructure/besu/network.cjs), [persistent mounts](../infrastructure/besu/compose.yml), [Docker bind mounts](https://docs.docker.com/engine/storage/bind-mounts/).

### How do node keys differ from treasury and beneficiary wallets?

| Identity | Purpose |
|---|---|
| Validator node key | Peer identity and consensus authority for a configured validator. |
| RPC node key | Non-validator peer identity; no validator vote. |
| Treasury wallet key | Signs permitted treasury deployment and payment transactions. |
| Beneficiary wallet key | Controls the recipient account; receiving tokens does not require sharing it with the sender. |
| Password file | Unlocks an encrypted keystore for the authorized signing process; not a Besu username/network login. |

An address is public; private keys authorize signatures. Permissioning, transaction authorization and encryption at rest are separate controls. Protect the signer/password as well as keystores. Preserve intentional wallet generations: a newly generated key does not restore the previous address or balance. Project sources: [credentials](../infrastructure/besu/CREDENTIAL-SETUP.md), [identities](../infrastructure/besu/network.cjs), [deployment signing](../infrastructure/besu/deploy.cjs).

### How do nodes communicate and why is RPC a separate boundary?

Validators exchange blocks and consensus messages on the internal peer network. Application and setup clients use the RPC node. Only RPC has an additional operator-network attachment for the loopback host mapping; it has an operator route and is not air-gapped. Validators retain internal-only attachments. Loopback publication, CORS, host allowlisting and node/account permissioning solve different problems. None alone establishes production security or confidentiality from validators.

Earlier topics explain native-library temporary mounts, empty CORS settings and requested-versus-active host ports. These runtime settings can prevent working connections despite passing mocked tests. Container health and peer count also do not verify payment settlement. Sources: [topology](../infrastructure/besu/compose.yml), [RPC policy](../infrastructure/besu/network.cjs), [Docker internal-only publication](https://github.com/moby/moby/discussions/53256).

### What does pinning protect, and why is it not a transaction?

A numeric chain ID can be reused after a reset. Retaining the genesis block hash and verifying expected validators provides a stronger network reference. This project compares the running chain with generated local expectations and saves the observed hash in protected identity/manifest files. Later operations require that identity. This explicit local trust bootstrap does not turn an arbitrary remote RPC into a trusted source.

Pinning reads chain information and writes local metadata; it does not sign/broadcast a transaction, consume gas or transfer tokens. Empty blocks show consensus progression. Token deployment is different: the fixed-supply DEMOUSD constructor assigns the initial token units to treasury. This is separate from an ongoing deposit-to-mint issuer workflow, real fiat reserves and redemption. Sources: [identity checks](../infrastructure/besu/network.cjs), [durable deployment](../infrastructure/besu/deploy.cjs), [DEMOUSD](../infrastructure/besu/contracts/BesuDemoUSD.sol).

Use [the setup guide](../infrastructure/besu/README.md) for execution/recovery commands. Current acceptance remains in [the single backlog](40-IMPLEMENTATION-BACKLOG.md); dated results belong in [activity history](36-POC-ACTIVITY-STATUS.md).

### Why can deployment be pending immediately after a successful submission?

Date learned: 29 November 2026.

A transaction hash identifies signed transaction bytes; it is not a success receipt. A node can accept a deployment before validators include it in a committed block. An immediate receipt lookup can therefore return no receipt. A missing receipt can also leave an uncertain outcome after connection or process failure, so retain the transaction identity and investigate it rather than create a replacement deployment.

Project example: the deployment helper saves signed state before broadcast. A later invocation validates that saved state and checks the same hash without signing or resending. Once a receipt exists, it checks success status, sender, created address, canonical block and runtime code, then verifies token identity/supply before recording deployment completion. Merely waiting does not prove success. Source: [durable deployment and receipt checks](../infrastructure/besu/deploy.cjs).
## Why separate engineering acceptance from ordinary customer activation?

Date learned: 1 December 2026.

A staged integration can offer a narrowly authorized way to exercise the real
application path before making that path generally available. The restriction
belongs on the server: hiding a browser option alone cannot prevent direct API
requests. Authentication identifies the actor; server-managed membership grants
a role and customer scope; a separate acceptance gate limits the network, asset
and recipient available for that exercise.

For a private chain, an address or numeric chain ID alone is insufficient
identity. A retained genesis hash distinguishes a reset chain; contract address,
runtime code hash and decimals identify the token; the treasury and native gas
asset complete the execution context. Comparing configuration with a retained pin
checks consistency. It does not prove that a running chain is reachable or has
current spendable balances. Fresh RPC observations must establish those facts
later, before financial execution.

Project example: the Besu engineering creation endpoint uses the ordinary payment
owner transaction and idempotency rules, but requires an explicitly configured
customer and full DEMOUSD/BESU_GAS context. The instruction records DEMOUSD and
simulated funding; creating it does not transfer tokens or settle fiat. Subsequent
independent approvals, capacity checks, blockchain receipts, journals and
reconciliation provide different evidence and cannot be inferred from creation.
Keeping the normal customer gate in place makes these boundaries explicit.

Sources: [ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md),
[acceptance gate](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/BesuAcceptanceGate.java),
[payment owner](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/service/PaymentService.java),
[network identity model](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/SettlementNetwork.java).

## Why must repeatable demo setup preserve spent balances?

Date learned: 1 December 2026.

Catalog provisioning creates the customer/account/beneficiary references needed
to express a payment. It is separate from payment funding, token minting and
ledger posting. A simulated USD opening balance is demonstration data; the Besu
treasury's existing DEMOUSD and native gas balances are separate blockchain facts.

An idempotent setup converges on the same intended records when repeated. Stable
identifiers prevent duplicate catalog records, but a conflict must still be checked:
an existing ID belonging to another customer or recipient cannot be accepted.
Using an insert-only conflict rule preserves records; validating all resulting
rows in the same transaction prevents partially creating a conflicting catalog.
A scoped lock coordinates concurrent setup attempts.

Resetting an existing balance on every startup would silently erase the effect
of earlier payments and conceal accounting mistakes. A setup can assign a clearly
simulated opening amount only when it creates a new account; subsequent runs must
preserve the current balance. A read-only check should report disagreement rather
than repair or fund it automatically.

Project example: Besu catalog setup prepares a disabled configuration candidate
and binds deterministic IDs to the private network/token/treasury and recipient.
It adds the private outcome/provider to the supplied policy while retaining its
public entries, fee cap and approval minimum. A policy snapshot is configuration
input, not authorization: current authenticated membership and all later payment
controls still apply. Live identity checks, database catalog checks and completed
payment evidence answer different questions.

Sources: [catalog helper](../infrastructure/besu/demo-catalog.cjs),
[catalog transaction](../infrastructure/besu/demo-catalog.sql),
[existing customer workbench](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/workbench/WorkbenchService.java),
[ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

## Why can a Besu payment creation form be available while execution stays disabled?

Date learned: 1 December 2026.

Creating a payment intent records a customer's instruction. It does not itself reserve treasury funds, sign a blockchain transaction or move tokens. A server may therefore authorize a specifically configured customer to create a private-network instruction while later execution remains disabled.

Configuration availability and live readiness answer different questions. Configuration availability checks customer membership, designated account and beneficiary, policy and pinned token/network identity. Live readiness additionally requires fresh observations of the actual chain, balances and gas, followed by the required approval and execution controls. Showing a form is not evidence that those later conditions are satisfied.

An uncertain creation response also differs from a rejected instruction. If the connection fails after the server accepts a request, a new request identifier could create another payment. Retaining the original idempotency key and exact body lets the client resolve the original request. The backend must enforce idempotency and authorization independently of the UI.

Project example: the separate Besu creation branch labels DEMOUSD and BESU_GAS explicitly. USD funding remains simulated; DEMOUSD is a private demonstration token, not Circle USDC or evidence of real fiat backing.

Follow-up learned: 2 December 2026. Preparing a configuration candidate, installing it and enabling its capabilities are separate operations. A controlled handoff can verify the retained deployment and catalog, preserve the original configuration, and install a false-by-default switch without starting workers. This makes the configuration reviewable before activation. A backup of configuration does not replace a database or chain-state backup.

Worker switches also have dependencies. For example, first submission needs the accounting and reconciliation path as well as the signer; merely starting a blockchain worker does not establish a complete payment workflow. Resume can apply stricter in-memory settings than a normal start, keeping historical observation/continuation available while suppressing new instructions, funding and first submission. These checks complement the owners' fresh approval/capacity/evidence checks; they do not grant financial authority themselves.

Sources: [creation controller](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/api/BesuAcceptanceController.java), [creation availability](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/BesuAcceptanceOptions.java), [Besu creation helper](../frontend/src/lib/besu-creation.ts), [idempotency helper](../frontend/src/lib/safety.ts), and [disabled configuration handoff](../infrastructure/besu/CONFIGURATION.md).

## How can a fast shell command still produce a slow Codex tool response?

Date learned: 2 December 2026.

A command's reported execution time and the total wait for its tool response measure different intervals. The total wait can also include dispatch, runtime or sandbox startup, and result delivery. A short reported execution time with a long total wait is a reason to investigate those surrounding stages; it does not identify the precise cause by itself.

An ordinary editor terminal and an agent's execution environment can use different process identities, startup paths and permissions. Success in one does not prove the other is healthy. Compare minimal read-only probes, avoid loading shell profiles when isolating startup behavior, and use runtime or sandbox diagnostics before changing application code or permission settings. A missing log at one documented path does not establish that no other IDE diagnostics exist.

Restarting the Codex host is a troubleshooting step rather than proof of a repair. Retest after restart. On managed Windows devices, policy or logon-right changes require evidence and the appropriate IT process; do not infer them solely from slow responses.

Source: [official OpenAI Windows sandbox troubleshooting](https://learn.chatgpt.com/docs/windows/windows-sandbox#troubleshooting-and-faq). Project example: these timing observations concern the coding tools and do not establish anything about Besu consensus, transaction confirmation or payment settlement.

### Why can a CommonJS CLI fail when imported tests pass?

Captured: 2 December 2026.

CommonJS exposes a module while its top-level code is still running. If module A loads B and B loads A before A assigns its final exports, B can retain an incomplete object. Assigning a new exports object later does not repair that retained reference. A CLI can trigger this when it starts asynchronous work before publishing its shared interface: the synchronous portion still runs immediately, before the first await. Publish the interface before invoking the CLI, or remove the dependency cycle. Tests that import the module only after initialization, or mock the dependent configuration reader, can miss this difference. Include a loader/entry-point test using actual dependent modules while replacing external side effects.

Project example: Besu startup reads staged configuration through helpers that reuse the application configuration interface. This is a Node.js initialization issue, independent of validator consensus or on-chain transactions.

Sources: [application helper](../infrastructure/besu/application.cjs), [entry-point regression](../infrastructure/besu/test/application-entrypoint.test.cjs).

### Why do reusable changes go through GitHub before Codespaces and AWS?

Captured: 2 December 2026.

GitHub records a reproducible source revision and its deployment procedures.
Codespaces tests that revision in a development environment. AWS then deploys a
reviewed revision with its own endpoints, identity, secrets and infrastructure.
A manual development-environment flag edit is local runtime configuration; it
neither changes the release source nor automatically configures AWS. Capture
reusable non-secret behavior in source/deployment definitions, validate it, and
keep credentials and chain/database recovery state under separate protection.
For example, a frontend mode declaration describes how the environment is
configured; it does not grant payment authority or switch the backend adapter.

Sources: [release/environment rule](37-DEMO-OPERATIONS-SOP.md),
[shared public configuration allowlist](../services/config/read-connections.cjs),
[frontend environment handoff](../scripts/local-frontend.cjs).

### Does selecting a beneficiary select MOCK, public testnet or private Besu?

Captured: 2 December 2026.

A beneficiary identifies the recipient; it does not necessarily choose the execution engine. In this project's legacy USDC workflow, the backend selects its adapter at startup from blockchain mode and the testnet enablement gate. The testnet Compose overlay supplies REAL_TESTNET; base Compose supplies MOCK. The same New payment form calls the legacy payment API in either deployment. Choosing a recipient named Base Sepolia or Fictional Demo Supplier does not change that configuration. The Besu creation form separately binds a server-authorized private network, token and recipient.

MOCK produces simulated blockchain evidence. Public testnet execution produces a real transaction using test tokens; private Besu execution produces a real transaction on the private demonstration network. Fiat funding and compliance remain simulated in these PoC paths. To expose all three concurrently, the backend must enforce an immutable execution-mode identity for each new payment and keep mode-specific approvals, signer/capacity checks, evidence and accounting consistent. Adding a button or changing a recipient name alone cannot provide that routing. Backend restarts to switch a global mode are operational mode changes, not an in-page choice, and require review of pending work.

Follow-up learned: 2 December 2026. Concurrent demonstration modes can share the existing business services while dispatching each authorized payment to the appropriate adapter. The server must persist the selected mode before financial execution, bind it to the quote and approvals, and carry it through events, reservations, transaction recovery, accounting and evidence. A browser-supplied mode is a request, not authorization. A failed testnet or private transaction must never fall back silently to MOCK. Historical payments retain their original mode even when deployment defaults change. This is a design proposal, not currently available concurrent execution.

| Meaning | MOCK | Public testnet | Private Besu |
| --- | --- | --- | --- |
| Transaction | Simulated result; no blockchain submission | Real submission on a public test chain | Real submission on the dedicated private chain |
| Asset in this project | Simulated USDC representation | Circle test USDC on Base Sepolia | Custom DEMOUSD, with no demonstrated fiat backing |
| Consensus | No blockchain consensus | Public network operators | Four configured QBFT validators; the RPC node is separate |
| Fees and evidence | Simulated fees/status; no genuine receipt or explorer proof | Test ETH fees and actual public receipt/explorer evidence | Native BESU_GAS fees and actual private receipt/network identity evidence |

Running four validator processes in one Codespace demonstrates consensus software, but does not provide four independent organizations or fault domains. Real blockchain execution proves the recorded chain operation, not real bank funding, regulatory compliance, reserve backing or production suitability. The PoC continues to simulate fiat and screening in all modes. MOCK remains useful for repeatable demonstrations and controlled failures; successful MOCK runs do not prove live chain integration.

### Why can the same deadline look different in JSON?

Date learned: 3 December 2026.

An instant can be serialized as ISO 8601 text or numeric seconds since the Unix epoch, including fractional nanoseconds. A writer and reader must agree on units and preserve precision. Treating a seconds value as milliseconds changes the instant; converting it through floating point can lose nanoseconds. An integrity check should compare exact instants across explicitly supported representations while still rejecting changed values, excess precision and invalid types. Representation compatibility does not authorize extending a deadline or rewriting an approved instruction. Project example: private settlement owner checks must understand the application's numeric date snapshots as well as ISO text. Sources: [owner snapshot comparison](../services/platform-flow/src/main/java/com/cognizant/stablecoins/flow/SettlementPreparationReads.java), [deadline regression tests](../services/platform-flow/src/test/java/com/cognizant/stablecoins/flow/SettlementOwnerDeadlineTest.java).

### What do the Besu payment amount, fee cap, deadline and priority mean?

Follow-up learned: 8 December 2026. A fee cap limits the quoted fee; it is not itself debited. In the current private payment funding implementation, the simulated sender account is checked and debited for source USD only. A quoted simulated service fee is recorded but is not added to that debit. For example, a source instruction of 1.00 USD with a quoted fee of 0.10 USD and cap of 0.50 USD currently debits 1.00 simulated USD. A sender-pays-fee design would instead disclose and authorize 1.10 USD, with separate immutable fee accounting. Native execution gas is paid from the treasury BESU_GAS balance and cannot be added directly to a USD amount. The current form default is the lower of 0.50 USD and the server policy maximum; it is separate from the policy ceiling and actual quote. Sources: [funding debit and receipt invariant](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementFundingService.java), [quote construction](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementQuoteService.java), [form defaults](../frontend/src/lib/besu-creation.ts).

Date learned: 2 December 2026.

Follow-up learned: 3 December 2026. The current Besu quote service copies the configured simulated USD service fee into a versioned quote; it does not derive that fee from the customer's maximum or a live market. The setup helper's default is 0.10 USD, subject to the installed runtime configuration. Live readiness evidence supplies a separate native gas reserve. A quote within the customer's cap is eligible for further acceptance and approvals, not a guarantee of successful execution. Sources: [quote construction](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementQuoteService.java), [setup defaults](../infrastructure/besu/application.cjs).

Source USD records the simulated fiat funding instruction; transfer amount records the separate DEMOUSD quantity delivered on-chain. Setting both to one expresses a demonstration scenario, not a real conversion, mint or evidence of a dollar peg. Six token decimals permit quantities such as 1.000001 DEMOUSD.

The maximum simulated USD fee is a customer limit for quote acceptance, not an actual charge, recommended fee or the Besu gas amount. The initial default is the lower of 0.50 USD and the configured customer policy maximum. A large policy ceiling can be valid yet make a poor default for a small payment: a five-dollar cap on a one-dollar instruction permits a fee five times the principal. A realistic customer-selected cap must still cover the offered quote; setting it below the quote should prevent acceptance. Actual private execution gas is measured separately in BESU_GAS and must not be represented as real USD without a justified valuation.

Deliver by expresses the customer's requested deadline as an unambiguous instant; a trailing Z denotes UTC, which is five hours thirty minutes behind IST. It is a constraint, not a guarantee that validators or services will finish on time. Routing priority expresses a preference such as LOWEST_COST or MEET_DEADLINE among eligible choices; it does not override approvals, fee caps, network identity or execution gates, and is not a gas-price or validator-priority control.

Sources: [Besu creation form](../frontend/src/components/NewBesuPayment.tsx), [instruction defaults and validation](../frontend/src/lib/besu-creation.ts), [server-authorized policy options](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/BesuAcceptanceOptions.java).

Sources: [adapter configuration](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/config/BlockchainConfig.java), [base Compose](../docker-compose.yml), [public-testnet overlay](../docker-compose.testnet.yml), [payment form](../frontend/src/components/Workspace.tsx), [accepted network architecture](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

### How do production systems recover a funded payment that cannot proceed?

Date learned: 7 December 2026.

A common approach uses controlled operations APIs or screens, durable workflow evidence and risk-based authorization. Logs and read-only database queries support investigation; ad hoc financial row edits should not become the normal recovery interface. Two independent approvers are this PoC's policy, rather than a universal industry requirement.

Before an irreversible action, cancellation can release an obligation once the system proves it cannot still execute. After committed steps, recovery usually needs explicit compensating actions rather than deletion of history. An uncertain blockchain submission must first be resolved; retrying it as a new transfer risks duplicate delivery. Compensation itself can fail, so each step needs durable progress, idempotency and a resumable outcome. Simulated fiat restoration must remain labelled simulated and is not a blockchain reversal.

Sources: [AWS transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [Microsoft compensating transaction pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/compensating-transaction), [Microsoft saga pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/saga).

### Is the stablecoin PoC also an RWA tokenization platform?

Date learned: 8 December 2026.

Tokenization represents an asset or a claim through tokens on a programmable platform. A fiat-backed stablecoin can represent a monetary claim, but creating an ERC-20 balance alone does not establish real backing, ownership rights or redemption. Project example: current fixed-supply DEMOUSD is a demonstration token with simulated funding, not a redeemable claim on actual USD. Planned issuer work I01-I09 adds a stablecoin lifecycle with simulated deposits/reserves; it does not establish real asset backing.

Broader RWA use cases include bonds, fund units, invoices, gold and property interests. They require a defined asset and holder entitlement, an authoritative ownership/custody source, issuance/transfer restrictions, asset servicing and redemption, plus reconciliation between chain supply and off-chain records. ERC-20, ERC-721 and ERC-1155 describe token interfaces, not proof that these business obligations are implemented. The correct standard follows the agreed asset and rights model. A payment token can be a settlement leg for an asset purchase without the application implementing the asset leg or delivery-versus-payment.

The existing project scope covers stablecoin payments and planned issuer issuance/redemption. Generic RWA tokenization is not an accepted implementation scope; P02 separately defers the ERC-721/ERC-1155 business-use-case decision. This explanation does not authorize a new asset workflow or contract.

Sources: [BIS tokenisation continuum](https://www.bis.org/publications/bulletin-72-tokenisation-continuum), [BIS monetary-system blueprint](https://www.bis.org/publications/aer-2023/blueprint-future-monetary-system-improving-old-enabling-new), [project backlog I01-I10 and P02](40-IMPLEMENTATION-BACKLOG.md), [ADR-016](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).

Follow-up learned: 8 December 2026. Broader asset tokenization needs both a common platform foundation and asset-specific servicing. Reusable payment foundations include authentication, approvals, durable transaction identity, events, immutable accounting and reconciliation. The asset extension needs a registry of asset identity and holder rights, linked documents and custody/ownership evidence, investor eligibility and transfer restrictions, controlled asset-token issuance, dated valuation evidence and asset-specific journals. Existing foundations are reusable code, not proof of completed RWA acceptance. A proposed delivery-versus-payment design exchanges the asset token for the settlement token with consistent completion or neither leg; off-chain payout cannot be assumed atomic with an on-chain transfer.

| Asset example | Additional domain behavior in an illustrative PoC |
|---|---|
| Bond | Issuer and instrument terms, principal, coupon schedule, holder entitlement snapshots, interest obligations, maturity redemption and default handling. |
| Gold | Weight/purity units, allocated-bar or pooled claim model, vault/custodian attestations, outstanding-claim coverage and physical/cash redemption tracking. |
| Property interest | Property and title references, explicit direct-interest or holding-entity-share rights, ownership restrictions, rent/expense distributions and sale proceeds. A token transfer alone does not establish a land-title change. |
| Invoice receivable | Seller/debtor and invoice identity, eligibility/acceptance evidence, duplicate-financing checks within the supported registry, assignment, due dates, partial collections, disputes and default. |
| Fund unit | Fund/share-class terms, dated approved NAV, subscription/redemption cutoffs, units and rounding, fees/distributions, dealing restrictions and investor register reconciliation. |

Token standards follow the rights model. ERC-3643 supplies a permissioned ERC-20-oriented standard worth evaluating for eligible securities designs; it does not supply asset backing or legal compliance by itself. ERC-4626 standardizes vault shares over one underlying ERC-20 asset, not a general off-chain fund-administration or NAV standard. ERC-721 can identify a unique record without making fractional ownership automatic. A narrow illustrative asset lifecycle can simulate custodians, registries, valuations and cashflows while real chain operations remain demonstrable. A complete demonstration for one asset does not establish support for all five. This discussion is conceptual and does not add implementation scope.

Additional sources: [BIS/CPMI tokenisation report](https://www.bis.org/publications/tokenisation-context-money-and-other-assets-concepts-and-implications-central-banks), [ERC-3643](https://eips.ethereum.org/EIPS/eip-3643), [ERC-4626](https://eips.ethereum.org/EIPS/eip-4626).

### What does recovery of an expired, funded but unsigned payment do?

Date learned: 8 December 2026.

A payment may have committed simulated fiat funding and reserved token liquidity without ever signing a blockchain transfer. If its quote and delivery deadline expire, recovery is a separately authorized cancellation of that retained obligation. An operator records the reason and exact execution; two distinct approvers, separate from the requester, authorize recovery. The blockchain owner fences future signing, the ledger appends compensating entries while retaining the original journals, the payment owner restores the exact recorded simulated principal once, and the blockchain owner acknowledges capacity release. The payment becomes CANCELLED with its original history intact. This is not a burn, an on-chain reversal, a real bank refund or successful token delivery. A signed or uncertain transaction requires its own resolution path. The connected demonstration's recovery card and audit history report completion with independent approvals; they do not by themselves establish every outage or crash scenario.

Sources: [accepted ADR-017](../adr/ADR-017-EXPIRED-UNSIGNED-BESU-RECOVERY.md), [recovery procedure](../infrastructure/besu/UNSIGNED-RECOVERY.md), [dated operational evidence](36-POC-ACTIVITY-STATUS.md).

### Which smart contracts are actually written in this application?

Date learned: 8 December 2026.

The authored Solidity source inventory contains one contract: BesuDemoUSD, compiled with Solidity 0.8.30. It extends the imported OpenZeppelin ERC20 implementation, names the token Besu Demo USD (DEMOUSD), uses six decimals and mints a fixed one-million-token opening allocation to a nonzero treasury in its constructor. Standard transfer, allowance and balance operations come from the inherited ERC-20 implementation. There is no public later-mint function, redemption/burn workflow, owner role, pause or wallet allowlist/blocklist in this current contract. The private demonstration transferred existing tokens rather than minting per payment.

OpenZeppelin ERC20 is reused third-party Solidity code, not a second custom business contract authored for the PoC. Public Base Sepolia USDC is an external deployed token used through integration; this repository does not implement Circle's token. Payment approvals, funding simulation, application accounting, recovery and reconciliation reside in Java/Spring services rather than separate smart contracts. Issuer and asset-token contracts discussed in the backlog remain future scope.

Sources: [BesuDemoUSD.sol](../infrastructure/besu/contracts/BesuDemoUSD.sol), [pinned tooling](../infrastructure/besu/README.md), [backlog I01-I09 and P04](40-IMPLEMENTATION-BACKLOG.md).

### Does a private Besu network have an explorer website or login page?

Date learned: 8 December 2026.

Besu is an Ethereum execution client. Its JSON-RPC endpoint is an API, not automatically a browser dashboard or login website. A private blockchain can execute real transactions without publishing them to a public explorer. Viewing them requires an explorer connected to that specific chain or direct read-only JSON-RPC calls. This project's application provides a Blockchain evidence view; its isolated Besu topology has a loopback RPC endpoint and no separately deployed explorer service. A Developer Quickstart explorer shown in Besu documentation is a separate component, not proof that our custom network contains it. Keep the project's Codespaces RPC forwarding private.

A transaction receipt contains execution status, block identity, gas and event logs. For an ERC-20 transfer, the transaction destination is the token contract; the actual token recipient and quantity are decoded from the Transfer event or transaction input. Reading RPC receipt evidence directly is distinct from inspecting an exported application report, although neither operation creates a new transaction.

Sources: [project topology](../infrastructure/besu/compose.yml), [operator RPC guidance](../infrastructure/besu/README.md), [Besu explorer documentation](https://docs.besu-eth.org/private-networks/how-to/monitor/besu-blockchain-explorer), [Ethereum JSON-RPC reference](https://ethereum.org/en/developers/docs/apis/json-rpc/).

Follow-up learned: 8 December 2026. Providing explorer visibility for a private network does not usually mean writing an explorer from scratch. An existing compatible explorer can be privately deployed and connected to that network's RPC endpoint; some products index data into their own database, while the documented Besu Blockchain Explorer reads RPC directly. Its access control and RPC permissions need to match the functions exposed: a development explorer may include validator-management actions as well as viewing. Keep ordinary viewers read-only where supported and administrative actions separately restricted. Public explorer websites do not automatically index a private network. The explorer explains blocks, transactions and logs; application screens explain business intent, approvals, simulated funding and financial journals; node monitoring explains health, peers and consensus. These are complementary views, not substitutes. The existing project's successful transaction would remain visible through an added explorer without submitting it again. This is conceptual guidance, not authorization to deploy an explorer.

### Is the application's blockchain evidence screen sufficient for the private Besu demonstration?

Date learned: 8 December 2026.

Yes, a payment-linked blockchain evidence view can demonstrate the application's private-chain integration when it shows the bound chain/token identity, exact transaction hash, confirmed receipt, block, sender/recipient and token amount, gas/fee evidence and linked accounting/reconciliation. The evidence should be explained as persisted, verified application evidence; refreshing the application does not necessarily mean every field is freshly fetched directly from RPC. Corroborating the same hash, receipt, Transfer log and balances directly against the retained Besu node strengthens the demonstration beyond a screen alone. This project's successful payment has those matching owner-supplied checks.

A general explorer adds arbitrary transaction/address/block lookup and network-wide browsing, but those are not necessary to explain an authorized payment's chain execution. Demo navigation can be Overview -> payment -> Blockchain evidence -> Ledger and reconciliation -> Export evidence. A separate explorer remains an optional visibility enhancement, not a prerequisite for the successful payment demonstration or issuer lifecycle. No explorer implementation was requested by this clarification.

Sources: [payment evidence view](../frontend/src/components/PrivatePaymentViews.tsx), [application evidence assembly](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/PrivateSettlementApplication.java), [Besu receipt owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuReceiptService.java). Dated execution evidence is retained in activity history, not repeated in this learning note.

### What does the successful Besu payment screen sequence mean functionally?

Date learned: 8 December 2026.

The payment operator represents the corporate sender and submits intent; the operator identity is not itself the blockchain treasury wallet. The server supplies authorized account, beneficiary, network and policy configuration. A customer fee cap is an editable willingness-to-pay limit, not a gas quote or a market-pricing calculation. The form previously copied the policy ceiling; the requested lower default is a separate local UI change. Private Stage A explicitly selects Besu rather than using automatic network or AI routing. Server-priced quote terms and the separate native gas reserve are produced after fresh treasury observation.

Creation persists the exact instruction and starts simulated compliance. A readiness observation reports current chain identity, token/gas capacity and estimated fees but grants no transfer authority. A prepared immutable review binds the exact quote, instruction and expiry. Accepting the quote records consent to its terms; two independent approvals satisfy the configured policy, but neither action signs a transfer. Explicit execution authorization captures the approved operation; workers validate capacity, reserve it, record simulated funding and establish the required immutable allocation journals before signing.

A saved signature/hash is not a confirmed transfer. Submission broadcasts the authorized transaction; the receipt owner checks canonical block identity, success and the exact token Transfer event. Accounting distinguishes simulated USD movements, DEMOUSD control movements and actual BESU_GAS fees. The payment owner closes settlement only against exact verified evidence and completes reconciliation after a scoped matching report. This produces a traceable corporate instruction-to-chain-to-books explanation while preserving failure and unknown states. A wallet-delivery outcome ends at the beneficiary token wallet and does not authorize fiat payout, minting or redemption.

Sources: [creation form](../frontend/src/components/NewBesuPayment.tsx), [quote terms](../infrastructure/besu/application.cjs), [private settlement application](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/PrivateSettlementApplication.java), [submission owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuSubmissionService.java), [receipt owner](../services/blockchain-service/src/main/java/com/cognizant/stablecoins/blockchain/besu/BesuReceiptService.java), [accounting policy](../adr/ADR-015-PER-ASSET-POC-ACCOUNTING.md). Operational click sequences and dated results belong in the SOP/activity record.


### Why should a sender see the beneficiary amount separately from the source amount?

Date learned: 8 December 2026. The source amount describes funding, whereas the delivery amount describes what the beneficiary is intended to receive in a named asset at a named wallet/network. They should be shown separately because currencies, conversion and fee allocation can differ. A fee cap is a limit, not an automatic deduction from delivered tokens. An intended amount becomes confirmed delivery only when the matching transaction receipt and transfer evidence have been verified. In the private demo, DEMOUSD delivery is not fiat bank credit, and simulated USD funding does not establish a real exchange rate. Sources: [sender form](../frontend/src/components/NewBesuPayment.tsx), [funding boundary](../services/payment-service/src/main/java/com/cognizant/stablecoins/payment/settlement/SettlementFundingService.java), [accepted private-network boundaries](../adr/ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md).


Follow-up learned: 8 December 2026. A gas reserve is a pre-execution capacity estimate, not a collected USD service fee or the final gas expense. The canonical receipt supplies actual gas used and effective gas price; their product is the native network expense. For private Besu the treasury pays BESU_GAS separately, and a sender USD fee cap does not impose a native gas limit. Show unavailable estimates as pending until readiness and quote evidence exist; never display a fabricated zero or infer a USD exchange rate. Sources: [private quote and receipt display](../frontend/src/components/PrivatePaymentViews.tsx), [sender summary](../frontend/src/components/NewBesuPayment.tsx).


### Why does an issuer deployment need environment preparation in addition to application code?

Date learned: 8 December 2026.

The same source code can run in different environments, but wallet authority, chain identity, deployed contracts, permissions, secret references and customer memberships belong to a specific environment. A repeatable deployment therefore needs both versioned software and an explicit preparation procedure. A normal restart reuses those identities and observes saved transaction hashes; generating new wallets or deploying a fresh token on every restart would lose continuity.

Project example: the local issuer setup can provision five dedicated encrypted wallets with an approved limit of 100 IDEMOUSD per mint and 1000 maximum supply. Those are demonstration parameters, not evidence of real fiat backing. Limits encoded in a non-upgradeable contract cannot be changed by editing an application environment variable. The application limit must stay consistent with the verified contract. AWS needs its own protected secret delivery and durable state integration rather than assuming Codespaces filesystem paths exist in ECS tasks. Runbook/tooling belong in Git; keys, passwords and protected runtime records belong in controlled secret/recovery storage.

Sources: [ADR-018](../adr/ADR-018-STABLECOIN-ISSUER-LIFECYCLE.md), [issuer setup](../infrastructure/besu/issuer/setup.cjs), [environment handover](AWS-ISSUER-ENVIRONMENT-PREPARATION.md), [backup and recovery](BACKUP-AND-RECOVERY.md).


### Does technical AWS permission make a user the account administrator?

Date learned: 9 December 2026.

An IAM permission check establishes whether a specific API request is technically authorized. A successful EC2 dry run returns DryRunOperation without creating a resource; it does not prove subnet permissions, deployment readiness or an organizational job role. A delegated user may be permitted to create project infrastructure while account teams retain responsibility for shared networking, billing and guardrails. Service control policies and session policies can still restrict broad identity permissions. Keep project deployment and account governance responsibilities distinct. CDK bootstrap provisions artifact storage and deployment roles, not the application. Its CloudFormation execution policy is a separate authority from the operator role.

Cost budget notifications track actual or forecasted spend; they are not a hard cap and may be delayed. Account-wide budgets include unrelated workloads, whereas project filters depend on activated allocation tags and tagged resources. A project budget ceiling therefore still needs sizing, ownership and operating/teardown procedures.

Sources: [EC2 dry run](https://docs.aws.amazon.com/cli/latest/reference/ec2/create-vpc.html), [CDK bootstrap policy](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-customizing.html), [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html).


### Why can an AWS deployment fail when the signed-in user has permission?

Date learned: 9 December 2026.

The signed-in operator authorizes deployment initiation, while CloudFormation may assume a separate execution role to provision resources. That execution role needs each required permission itself; it does not inherit the operator policy. Even a VPC-only template can have a non-network prerequisite: CDK templates can read an SSM bootstrap-version parameter. A suitable correction grants the missing read on the exact parameter to the correct role. It does not imply access to application secrets or require a broad administrator policy. A repair that uses the same broken role can encounter a circular dependency; a small separate stack can use explicitly authorized caller credentials to configure the prerequisite while keeping the ordinary deployment role restricted.

Sources: [CloudFormation service roles](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html), [CDK bootstrap customization](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-customizing.html), repository network-bootstrap-access-stack.ts.


### Does creating a VPC also create the application network?

Date learned: 9 December 2026. A bare VPC provides an address space with default components such as a main route table, security group and network ACL. It does not automatically supply application subnets or internet/NAT gateways. Subnet routing determines connectivity; a name such as private does not make a subnet private. A separate CloudFormation stack can manage new child subnets/routes/gateways while the original VPC remains externally owned. This is distinct from importing ownership of the VPC into CloudFormation; destroying the child stack can remove its networking without deleting the VPC itself.

Organization-managed VPC Block Public Access ingress-only mode permits NAT-initiated outbound connections and return traffic while blocking direct internet ingress. It does not prove that DNS, routes, security groups, service endpoints or application access are configured. DNS resolution and DNS hostnames are separate VPC attributes. An increased Elastic IP quota provides allocation headroom, not a working NAT gateway.

Sources: [VPC basics](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html), [VPC BPA modes](https://docs.aws.amazon.com/vpc/latest/userguide/security-vpc-bpa.html), [VPC DNS attributes](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-dns.html).


### What does a container registry do in an AWS deployment?

Date learned: 9 December 2026. Docker builds an application image; a private ECR repository stores the image for a runtime such as ECS Fargate to pull. Creating a repository does not build an image or start the application. Separate repositories preserve service ownership. An immutable tag prevents replacing the artifact behind that tag; an image digest identifies its content and supports reproducible deployment. Scanning can report known vulnerabilities after upload but is not a security guarantee or a substitute for tests. Retaining a repository preserves artifacts when its infrastructure stack is removed; storage continues to need cost and lifecycle management. Runtime roles and network access are separate from image storage.

Sources: [ECR repositories](https://docs.aws.amazon.com/AmazonECR/latest/userguide/Repositories.html), [immutable image tags](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-tag-mutability.html), [ECR image scanning](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-scanning.html).


### Why does a GitHub connection need a console authorization after CDK creates it?

Date learned: 9 December 2026. A CodeConnections resource provides an AWS-side connection identity. Creation through CloudFormation or CLI leaves it PENDING until the repository owner completes the provider installation handshake in the console. This separates infrastructure creation from GitHub permission to access code. AVAILABLE indicates a completed provider connection, but the installation still needs access to the particular repository and the build role needs scoped permission to use the connection. A dedicated connection improves ownership separation; its name alone does not restrict which repositories the GitHub installation permits. Prefer appropriate selected-repository access and preserve any existing shared installation permissions. Retaining a connection on stack deletion also retains the external authorization relationship until explicitly revoked.

Sources: [CloudFormation connection lifecycle](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-codeconnections-connection.html), [GitHub connections](https://docs.aws.amazon.com/dtconsole/latest/userguide/connections-create-github.html), [CodeConnections authorization](https://docs.aws.amazon.com/service-authorization/latest/reference/list_codeconnections.html).


### Why should a build role be separate from an application runtime role?

Date learned: 9 December 2026. A managed build needs source access, permission to publish images and a place for build logs. Those permissions do not imply access to customer databases, signing keys or application deployment APIs. Separate scoped build and runtime roles reduce the effect of an erroneous build command or dependency. Docker image building may require a privileged temporary build environment; this is distinct from running production application containers with elevated privileges. Bind a build role trust policy to the expected AWS account and project. Scope ECR writes to project repositories and connection access to its specific ARN. Some APIs, such as ECR GetAuthorizationToken, require Resource *; that API alone does not grant repository writes.

A validation-only build can check source and tests before a separate image-publication run. Publishing several images is not atomic: if later packaging fails, earlier immutable tags can remain. Observing and reusing their digests makes retries explicit without overwriting artifacts. A source commit identifies application code; mutable build/base images mean it does not alone prove byte-identical rebuilds. Image digests record what will actually be deployed.

Sources: [CodeBuild service roles](https://docs.aws.amazon.com/codebuild/latest/userguide/setting-up-service-role.html), [ECR identity policies](https://docs.aws.amazon.com/AmazonECR/latest/userguide/security_iam_id-based-policy-examples.html), [buildspec reference](https://docs.aws.amazon.com/codebuild/latest/userguide/build-spec-ref.html).


## Why does a security rebuild need both fresh packages and a new image digest?

Learned: 10 December 2026. Pulling a newer base image refreshes the starting filesystem; package upgrades obtain updates available within its configured distribution release. Bypassing Docker's build cache ensures the upgrade command executes again. These actions do not guarantee a fix exists for every finding. Record the resulting distribution release and installed versions, then scan the produced digest. Preserve older immutable revision tags as evidence and publish changed source under a new revision. Using mutable upstream tags/package repositories also means a Git revision is not a promise of identical image bytes on every rebuild.

Sources: [Docker build reference](https://docs.docker.com/reference/cli/docker/buildx/build/); services/payment-service/Dockerfile; infrastructure/scripts/backend-images.cjs; [Alpine branch-specific package fix example](https://security.alpinelinux.org/vuln/CVE-2026-140044).


## Why can an image build fail with HTTP 429 after all tests pass?

Learned: 10 December 2026. Tests and image packaging are separate steps. A Docker build must obtain its base images from a registry. HTTP 429 means the registry is throttling requests; it can prevent base metadata downloads before Docker runs any application build or package-update command. A successful Maven reactor therefore can coexist with a failed container build.

An alternative is an official publisher's verified repository on another registry. Verify the publisher, exact tags and required platform rather than choosing an arbitrary mirror. This changes where base images are obtained; it does not prove vulnerability remediation. Build, runtime checks and scans must still execute against the resulting image digest.

Sources: [AWS CodeBuild pull-throttling guidance](https://www.repost.aws/knowledge-center/codebuild-docker-pull-image-error); [Docker verified ECR Public Temurin repository](https://gallery.ecr.aws/docker/library/eclipse-temurin); owner-supplied failed CodeBuild log (10 December 2026).


## What does creating an empty ECS Fargate cluster achieve?

Learned: 10 December 2026. An ECS cluster is a logical grouping for container tasks and services. Creating it with the FARGATE capacity provider establishes where later managed workloads can run; it does not itself start application containers or provision EC2 hosts. A service/task definition supplies the image, CPU/memory, runtime roles, secrets and networking. Fargate task networking must explicitly select subnets and security groups; a cluster name alone does not attach the application to a VPC.

A regional vCPU quota is a ceiling, not capacity reserved for the project, measured current usage or an automatic bill. Project example: stablecoins-testing-cluster is the owner-selected grouping; the existing agentic-testing-cluster remains another project's resource. Container Insights is a separately configurable monitoring feature; workload logs and alarms need their own runtime setup.

Sources: [ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html); [CloudFormation cluster resource](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ecs-cluster.html); [ADR-006](../adr/ADR-006-FARGATE.md).


## Does Aurora Serverless scaling to zero stop all database costs?

Learned: 10 December 2026. A supported Aurora Serverless v2 engine can pause compute after an idle interval when its minimum is zero. It resumes when needed, adding connection latency. Open connections, including idle application pools, can prevent a pause. A maximum ACU setting limits instance compute capacity; it is not a currency budget or a cap on storage, I/O, backups, logs and secret-management costs. A single writer also does not provide a reader failover target merely because its subnet group spans two zones.

Project configuration example: one private writer with minimum 0, maximum 2 ACU and 900-second idle pause. This is a versioned configuration candidate, not observed AWS runtime behavior. Later pool/startup/retry tests must account for pause/resume.

Sources: [Aurora auto-pause](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html); infrastructure/lib/aurora-stack.ts.

## Why keep a database administrator secret separate from service credentials?

Learned: 10 December 2026. RDS can generate and rotate its master password through Secrets Manager, encrypted with KMS, so the value need not appear in deployment code. A secret ARN is a reference, not the password. Administrative credentials support controlled provisioning; application access should have reviewed database privileges and scoped secret delivery. A database security group governs network reachability, TLS protects transport, and database grants govern data operations: none replaces the others. Provisioning a private encrypted database alone therefore does not prove a service can connect or that accounting/migrations are correct.

Sources: [RDS-managed credentials](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/rds-secrets-manager.html); [ADR-007](../adr/ADR-007-SHARED-SCHEMA-LOGICAL-OWNERSHIP.md); docs/AWS-AURORA-PREPARATION.md.


## Does KmsKeyId=null mean a Secrets Manager secret is unencrypted?

Learned: 10 December 2026. No. DescribeSecret omits KmsKeyId when a secret uses the AWS-managed aws/secretsmanager key. A query can display that omitted field as null. The call returns metadata, not the secret value. RDS ownership and enabled rotation describe lifecycle management; they do not grant service access or prove database users exist.

Source: [AWS DescribeSecret API, KmsKeyId](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_DescribeSecret.html).

## What does allowing a source security group into Aurora authorize?

Learned: 10 December 2026. A destination SG rule referencing a client SG permits matching private network traffic from resources using that client group, on the specified protocol/port. It does not grant a database password, IAM permission or SQL privilege. Task SG attachment, routes, TLS and database authorization must also be correct. A TCP443 rule to any IPv4 address restricts the port, not the remote domain or AWS account. Project example: per-service TCP5432 rules provide the network foundation; separate secret delivery and database users still require acceptance.

Sources: [AWS security-group referencing](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html); docs/AWS-RUNTIME-ACCESS-PREPARATION.md.

## How do ECS execution roles differ from application task roles?

Learned: 10 December 2026. The execution role lets ECS pull a private image, send container logs and inject configured secrets at startup. Application code uses the task role for its own AWS API calls, such as consuming a queue. A generated database secret does not create a PostgreSQL user or SQL permissions. Project design: service execution roles read only their own DB secret; a separate controlled migration task identity can read the administrator credential for future SQL provisioning. This foundation alone is not a working database connection.

Secret environment variables are populated when a task starts. Rotation does not refresh a running container; coordinate SQL password updates and replacement tasks. JSON-key injection on Linux Fargate needs platform 1.4.0 or later. Never log process environments. Sources: [execution roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html), [task roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html), [secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html).

## Why separate database migration credentials from runtime users?

Learned: 10 December 2026. Migrations need schema-changing privileges; ordinary services primarily need reads and owner-scoped row changes. Keeping application logins separate from table ownership prevents them from replacing schema objects or dropping immutable-accounting triggers. In this POC shared schema, a controlled administrator task runs each owner migration history, then gives each service shared SELECT and only its own table writes. PostgreSQL triggers still enforce financial immutability even where the owner service has UPDATE/DELETE privileges. This is an implemented preparation design; connected AWS acceptance is separate. Source: ADR-007 and [PostgreSQL privileges](https://www.postgresql.org/docs/16/ddl-priv.html).

## Does encrypted PostgreSQL transport verify the server identity?

Learned: 10 December 2026. Encryption and identity verification are distinct. pgJDBC sslmode=verify-full checks a trusted CA and the server hostname; requiring TLS only at Aurora does not prove the client performed those checks. A reviewed CA bundle belongs in the image as public trust material, while database passwords stay in Secrets Manager. Sources: [pgJDBC TLS](https://jdbc.postgresql.org/documentation/ssl/), [Aurora TLS](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/UsingWithRDS.SSL.html).

## Why use a version-zero Flyway baseline cautiously?

Learned: 10 December 2026. Separate service histories in a shared schema encounter a non-empty schema after another owner migrates. An explicitly authorized version-zero baseline lets that service V1 run; it must not be used to adopt arbitrary pre-existing data. A dedicated-database provenance marker, expected-object checks, checksums and no automatic repair/clean make reruns reviewable. A migration failure can leave earlier services successfully committed, so retry must preserve their evidence. Sources: ADR-007 dedicated local bootstrap note and docs/AWS-DATABASE-INITIALIZATION.md.

## What does a successful TCP database probe prove, and how does it differ from a SQL connection?

Learned: 11 December 2026. A DNS lookup resolves the database hostname; a TCP connection establishes transport to its port. Neither proves a TLS handshake, database password acceptance, schema availability or permission to run SQL. A client can pass DNS/TCP and still fail JDBC certificate checks or authentication. Test these layers separately and preserve each client location: a successful CloudShell VPC connection is evidence for that shell, while an ECS task also needs the intended network attachment and working Java configuration. Safe diagnostics can log exception class names, validated SQL state and fixed descriptions without printing raw messages or stack traces that may contain sensitive connection details. Project example: a network-only probe sends no SQL and reads no secrets. Sources: [pgJDBC TLS](https://jdbc.postgresql.org/documentation/ssl/), [Java Socket.connect](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/net/Socket.html), services/payment-service/src/main/java/com/cognizant/stablecoins/payment/bootstrap/DatabaseInitialization.java.

The project runs Amazon ECS with Fargate: ECS orchestrates task definitions/services, while Fargate supplies managed container compute. EKS is AWS managed Kubernetes and is not used by this POC. Source: accepted ADR-006 and infrastructure/lib/ecs-cluster-stack.ts.


## Where does Cognito return the scope for a machine-to-machine token?

Learned: 12 December 2026. A Cognito client-credentials success response contains an access_token, token_type and expires_in; do not require a separate top-level scope field. Authorized scopes are carried in the access token JWT scope claim. The client authenticates with its confidential client credential and requests a new access token when needed; this grant does not issue a refresh token. Keep credentials and bearer tokens in memory and out of logs. Decoding a JWT payload only reads its contents; authorization still requires signature verification with the issuer signing keys, trusted issuer/client binding, access-token type, expiry and the required scope. Sources: [Cognito token endpoint](https://docs.aws.amazon.com/cognito/latest/developerguide/token-endpoint.html), [Cognito access tokens](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-access-token.html).


## How do an ECS task definition and a stopped ECS service differ?

Learned: 12 December 2026. A task definition is a versioned container recipe: image digest, resources, IAM identities, environment, secret references and health check. An ECS service maintains a requested number of tasks from that recipe. A service with desired count zero registers the deployment configuration but runs no containers; a successful infrastructure deployment in that state does not prove the application starts or can access its dependencies. Cloud Map can supply private service DNS names within the VPC, while security groups and application authentication still control access. Private DNS alone does not make every service reachable or authorized. Project example (prepared AWS configuration, not connected acceptance): the six testing services are staged at zero and only the payment SG is allowed to initiate Visa port 8086. Sources: [ADR-006](../adr/ADR-006-FARGATE.md), [backend service preparation](AWS-BACKEND-SERVICES-PREPARATION.md), infrastructure/lib/testing-services-stack.ts.


### How do a private backend and a public React application connect in AWS?

Learned: 14 December 2026. The browser downloads static React JavaScript from CloudFront backed by private S3. Requests to the same site's /api/ path go through CloudFront to an API Gateway HTTP API. API Gateway verifies access-token signatures, issuer, intended client and required scopes; the Java services still enforce customer ownership and roles. A VPC Link reaches an internal ALB, which selects a private Fargate service by the actual controller route. This HTTP API integration uses the ALB listener ARN directly; it does not need an NLB or a PrivateLink endpoint service. Visa remains private to its authorized caller.

Use separate cache behavior for API responses: forwarding bearer credentials without disabling inappropriate caching can disclose one caller's response to another. A static sign-in callback may rewrite to index.html; API authorization failures must keep their original status. Public browser configuration contains client IDs and URLs, never a client secret. CloudFront WAF resources are managed in us-east-1 even when backend compute is in Oregon. WAF on CloudFront covers requests through that distribution, not a separately reachable regional API hostname; API authorization and origin-access controls are distinct layers. A Codespaces environment file is not automatically applied to a deployed frontend build.

Sources: [HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html), [JWT authorizers](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html), [S3 origin access control](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html), [managed origin request policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html), ADR-009 and frontend/vite.config.ts. Hosting supplies the execution environment; incomplete or disabled application capabilities still require implementation and functional testing.


## How can the same application use different access configuration in Codespaces and ECS?

Learned: 15 December 2026. The application image can stay the same while each runtime supplies its server-side configuration. Spring Boot supports a structured SPRING_APPLICATION_JSON environment variable and binds its properties to typed configuration. This is useful for a map from verified identity subjects to customer IDs and roles, whose keys are awkward to express as individual environment variables. Because JSON configuration has high precedence, accepting arbitrary JSON could also override unrelated application controls; validate and limit its structure.

Cognito authentication establishes who signed in. The application's server-owned membership mapping separately determines which customer and actions that identity can access. Finding a confirmed Cognito user does not reconstruct a missing customer/role mapping. Recovering memberships also does not recover private routing policies or create business records. Deployment configuration remains an authorization boundary and must not be supplied by browser requests.

Sources: [Spring Boot externalized configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html); [project verified access design](26-RECOMMENDATION-APPROVAL-AND-ACCESS.md); scripts/configure-oregon-demo.cjs; services/platform-security CustomerMembershipProperties/VerifiedCustomerAccess.


## Why separate issuer signing authority from a payment wallet?

Learned: 16 December 2026. A payment wallet authorizes spending tokens it owns;
a minter authorizes creation of new supply under a token contract's rules. These
powers have different consequences. Reusing one key broadens what a compromise
can do. Separate keys and narrowly scoped task roles allow the application to
assign each capability explicitly. A configured public address identifies the
expected signer; it does not contain or prove possession of its private key.

AWS Secrets Manager can hold an encrypted keystore and its password as separate
secrets. IAM limits who can fetch them, and KMS policies can restrict decryption
to Secrets Manager with the expected secret encryption context. This protects
secret delivery but an application that decrypts the keystore still holds signing
material in memory. Institutional MPC/HSM/custody is a separate production design,
not something that ordinary Secrets Manager storage automatically supplies.

Sources: [AWS Secrets Manager best practices](https://docs.aws.amazon.com/secretsmanager/latest/userguide/best-practices.html); [AWS secret encryption](https://docs.aws.amazon.com/secretsmanager/latest/userguide/security-encryption.html); ADR-018.


## Why can database integration tests fail before any assertion runs?

Learned: 16 December 2026. Testcontainers first obtains a database container image
and starts a disposable database. Registry authentication, download limits or
network errors can stop that setup before the test code executes. HTTP429 from
a registry is a rate-limit response; it does not establish that SQL, migrations
or business rules failed. A failed setup is still a failed validation gate.

A compatible image from another approved registry can remove that dependency on
the original registry. The project already uses the Docker Official PostgreSQL
image through ECR Public with Testcontainers' explicit compatibility declaration.
Keep the same PostgreSQL version and all assertions, then rerun the real database
tests. Compilation alone does not demonstrate container startup or SQL behavior.

Sources: project DatabaseInitializationIT; Testcontainers PostgreSQLContainer and
DockerImageName.asCompatibleSubstituteFor API usage in the versioned test fixtures.


## How do a pre-mint refund and token burning differ?

Learned: 17 December 2026. Before a token is issued, a qualified deposit can remain
a pending obligation. An authorized simulated refund settles that obligation by
debiting pending-deposit liability and crediting simulated reserve cash. It does
not destroy tokens, because this operation has not issued them. Burning belongs
to the later redemption lifecycle and requires evidence about existing token
custody, supply reduction and the resulting fiat payable. Never label an unsigned
refund as a burn or reverse a real blockchain fee merely because issuance failed.

A signature changes the recovery boundary: signed transaction data may already
be usable for broadcast. A timeout is not proof of no execution. Retain and
observe the original hash instead of automatically refunding or minting again.
The project's unsigned recovery takes a common transaction lock with signing so
only one path can win; a deposit reference is not recycled after refund.

Rescreening refreshes a compliance decision, not the customer's mint instruction.
Earlier decisions and approvals remain evidence. An amount, wallet or deadline
must not change silently; a new screening review requires fresh approval of the
same still-valid instruction. An expired authorization stays expired.

Sources: ADR-018 sections3/5/6; IssuerRecovery/IssuerReads contract types and the
versioned owner migrations; ISSUER-UNSIGNED-RECOVERY.md. Fiat/screening examples
above describe labelled POC simulation, not live bank settlement.


## Do four blockchain validators on one server provide high availability?

Learned: 18 December 2026. Validator count and independent failure domains answer
separate questions. Four QBFT validator processes let a demo exercise consensus
and the effect of losing one validator. If they share one server, stopping that
server removes all four together. Separate containers do not supply independent
power, host or Availability Zone resilience. Such a topology is a useful private
lab, not a highly available consortium network.

Persisting chain data on an encrypted retained volume addresses another problem:
keeping identities and history across compute replacement. It does not keep
consensus available during a host outage, and it does not prove that a backup can
be restored coherently with application accounting and unresolved transactions.

Project example (accepted design): ADR-020 separates a single-host AWS demo from
future multi-host resilience. It also keeps SSM administration distinct from
browser access: an authorized terminal session does not by itself provide an
approved application network path. This note explains the accepted design;
it does not describe deployed Besu infrastructure.

Sources: ADR-016 sections2/acceptance gates; ADR-020, 18 December 2026;
[AWS Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html).


## Why pin both a Linux AMI and its package repository version?

Learned: 18 December 2026. An AMI fixes the starting operating-system image;
packages installed afterward also depend on the repository selected by the package
manager. Amazon Linux2023 normally locks its repository to a version associated
with the image. An explicit releasever override can select another repository.
Using a dated repository release and exact package versions makes a later setup
more repeatable than requesting whatever latest contains on that day. Pinning
alone is not a security review: updates still require advisory review and testing.

Project example: the AWS Besu host image and installed disk tools are separate
from the Docker/Node runtime that later bootstrap needs. Inspecting available
packages is not an installation, node startup or permission to erase a volume.

Sources (reviewed 18 December 2026):
[AWS deterministic upgrades](https://docs.aws.amazon.com/linux/al2023/ug/deterministic-upgrades.html),
[repository version selection](https://docs.aws.amazon.com/linux/al2023/ug/deterministic-upgrades-usage.html);
ADR-020 and infrastructure/besu/aws/README.md.

### Why use node-22 instead of the generic node command on Amazon Linux?

Learned:18 December 2026. AL2023 can install several Node.js major versions side
by side. Names such as node-22 and npm-22 select a particular major version;
the generic node/npm commands follow alternatives and can change when another
version becomes active. Pinning an RPM and using its namespaced executable makes
the runtime choice explicit. Node and npm are separate packages, so installing a
Node runtime does not by itself establish a working dependency-install toolchain.
Docker's command-line client and its daemon are also separate: a client version
check does not establish a running container or a functioning blockchain.

Source: [AWS AL2023 Node.js documentation](https://docs.aws.amazon.com/linux/al2023/ug/nodejs.html).


Follow-up learned:19 December2026. RPM verification compares installed paths
with stored package metadata. M means a permissions or file-type difference;
5 means a content-digest difference. A g marker identifies a ghost path: its
metadata is recorded, but its contents are not part of the package payload.
These findings need different investigations. AL2023 manages generic Node paths,
including /usr/lib/node_modules, through alternatives. Inspect the actual link
chain, ownership, selected target and package metadata before deciding whether a
mode/type finding is an expected managed link or an unexpected change. Do not
ignore all mode or ghost-path findings merely because one may be explainable.

Sources: [RPM verification output](https://rpm.org/docs/latest/man/rpm.8),
[RPM ghost-file specification](https://rpm.org/docs/latest/manual/spec.html),
[AWS AL2023 Node.js](https://docs.aws.amazon.com/linux/al2023/ug/nodejs.html).

## Why can a Docker package, client and daemon report different versions?

Learned:18 December 2026 (IST). Docker uses a client/server design: docker is the
command-line client, while dockerd is the daemon that manages containers. They
are separate executables. A distribution package is another versioned artifact
and can bundle components with different upstream version strings. Its version
must not automatically be treated as every bundled executable's own version.

Verify each layer independently: intended distribution package/release, package
file integrity and ownership, expected client and daemon identities, and any
reviewed binary digest pins. A file matching its installed package metadata does
not by itself prove absence of vulnerabilities or replace trusted package origin.
A client --version check does not establish a running server, container or chain.
A stopped setup can preserve its durable intent while an explicit recovery action
verifies existing state; repeating an installation is a separate operation.

Sources: [Docker client/server architecture](https://docs.docker.com/engine/);
project verification design in infrastructure/besu/aws/README.md (18 December2026).


## Why save a filesystem UUID before formatting a cloud disk?

Learned:19 December2026 (IST). An EBS volume ID identifies the cloud disk; a
filesystem UUID identifies the filesystem created inside it. An NVMe device name
is a host mapping, so project setup binds the accepted volume serial rather than
assuming a device name will always identify the same disk.

Saving an intended UUID before formatting gives recovery a specific identity to
look for if the command result is lost. If the disk already contains that expected
filesystem, the operator can inspect it and record the observed completion. An
uncertain result alone is no reason to format again. A saved intent is not proof
that formatting succeeded; an independent disk probe supplies that evidence.

XFS supports choosing the new filesystem UUID. Its formatter normally refuses
recognized existing filesystem/partition metadata; forcing overwrite defeats that
additional safeguard. Formatting creates filesystem structures. Mounting is a
separate operation that attaches the filesystem to a directory. Neither action
alone establishes a working blockchain or durable application recovery.

Project example (design): a guarded one-time XFS creation saves a UUID before
writing and compares on-disk UUID/type/label afterward. Actual environment
acceptance remains in the activity history and A02-H2-S1, not this learning note.

Sources: [xfsprogs mkfs.xfs manual](https://man7.org/linux/man-pages/man8/mkfs.xfs.8.html);
[util-linux blkid manual source](https://kernel.googlesource.com/pub/scm/utils/util-linux/util-linux/+/master/misc-utils/blkid.8.adoc);
project ADR-020 and infrastructure/besu/aws/README.md.


## What are an AWS volume, formatting and mounting?

Learned:20 December2026 (IST). An EBS volume is an AWS disk attached to an EC2
server. A separate data volume can hold blockchain files independently of the
operating-system disk. Encryption and retention do not replace backup/recovery.

Formatting writes a filesystem, such as XFS, so files can be organized on the
disk. Formatting an existing filesystem can destroy access to its data. Mounting
is a separate step that makes the filesystem accessible through a Linux folder;
after a restart, mounting must be arranged and verified again. Neither operation
starts a blockchain, issues tokens or proves application recovery.

Project example: the private Besu design has a30-GiB OS disk and a100-GiB separate
chain-data disk. Its guarded format targets the accepted data-volume identity;
it does not format the OS disk. Operational evidence stays in activity history.

Versioned deployment source and an account-independent installer are different.
Reusing code in another account still requires correct resource inputs, access,
configuration and connected acceptance. A source archive does not contain live
Aurora data, blockchain state or ignored secret/runtime records.

Source: [AWS: make an EBS volume available for use](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-using-volumes.html);
project ADR-020 and infrastructure/besu/aws/README.md.


### Does opening a new CloudShell session require formatting again?

Follow-up learned:20 December2026. No. Ordinary CloudShell is an AWS administration
terminal. SSM opens a remote shell on a selected EC2 host. The shell connection
and that host's persistent EBS storage have separate lifetimes: ending the shell
does not undo filesystem creation. Host disk commands belong in the selected
host's SSM session, not on CloudShell's own disks.

Formatting is a one-time explicit storage setup operation. Reopening a terminal
is not a reason to initialize storage again. Read-only filesystem inspection may
be requested for verification; it is not a per-CloudShell requirement. Mounting
and persistence across a host reboot are separate configuration/acceptance steps.
Project runtime identities and completion evidence stay in the activity history.

Source: [AWS EBS filesystem preparation](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-using-volumes.html);
project infrastructure/besu/aws/README.md and ADR-020.


### Why can a mount be active without being configured for the next boot?

Learned:20 December2026. systemd monitors mounts made manually and can report an
active mount even without a persistent unit file. Activity describes what is
mounted now. Persistent configuration describes what the host should mount on a
later boot. Enabling a mount unit arranges boot-time activation; it does not by
itself prove that a reboot restored the right storage.

A useful acceptance check records the current boot identity, then verifies after
a deliberate reboot that the boot changed while the volume, filesystem identity,
mount options and private data marker still match. Storage recovery alone does
not prove blockchain/database recovery. Mounting storage also does not authorize
starting the blockchain or minting tokens.

Sources: [systemd.mount](https://www.freedesktop.org/software/systemd/man/latest/systemd.mount.html)
(runtime mount monitoring); project storage acceptance design in ADR-020 and
infrastructure/besu/aws/README.md.

### Why can a reviewed application image still need OS package updates?
Learned: 20 December 2026.

A container bundles an application with operating-system packages and often a language runtime. Reviewing the application release and its upstream advisories does not establish that every bundled dependency is patched. An immutable image digest continues to identify the original contents after vendors publish fixes. Updating those contents creates a new image and digest that need their own validation.

A dated Ubuntu archive snapshot fixes package selection for a repeatable update workflow. This does not guarantee byte-identical rebuilt images or protection against vulnerabilities discovered later. Package inventories and application-file checks help explain what changed.

Sources: https://snapshot.ubuntu.com/ ; https://ubuntu.com/security/notices/USN-9884-1

### Does corporate OpenAI access necessarily mean unlimited usage?
Learned: 20 December 2026.

Corporate workspaces can have shared credit balances, individual or group usage limits, and workspace spending controls. The agreement and administrator settings determine the applicable allowance. Feature permission and remaining allowance are separate concepts; a connection or local-tool error alone does not establish quota exhaustion.

Sources: https://help.openai.com/en/articles/20001001-manage-usage-limits-and-overages-in-chatgpt-enterprise-and-edu ; https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan
