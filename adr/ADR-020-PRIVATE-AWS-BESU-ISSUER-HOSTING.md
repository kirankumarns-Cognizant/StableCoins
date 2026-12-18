# ADR-020: Private AWS Besu hosting for issuer minting

Status: ACCEPTED for implementation, 18 December 2026. No AWS Besu deployment established.

Owner acceptance: after reviewing the proposal and checking the older AWS
inventory, the owner instructed "OK, then lets go with next logical step" on
18 December 2026. This accepts implementation of this design; the staged
deployment and financial activation boundaries below remain in force.

Tracking: A02 and A03-I1 in the [central backlog](../docs/40-IMPLEMENTATION-BACKLOG.md).
Related: ADR-016, ADR-018 and proposed ADR-019.

## Context and decision boundary

The owner requested AWS deployment and connected acceptance of issuer minting,
with burning deferred. Release c922361 has passed managed validation, image
publication/scans, Aurora migration/verification and six-service runtime inspection.
Issuer execution remains disabled. These results do not supply a private chain.

Owner-supplied EC2 inventory at 2026-12-18T14:46:11Z returned no instances in the
existing StableCoins VPC. No other VPC, account or region was inventoried by that
command. Do not infer that there are no blockchain resources anywhere in AWS.

ADR-016 explicitly excludes AWS hosting from its local/Codespaces addition. A02
requires a deployment design review. This proposal extends hosting only; it keeps
the six Java services on ECS Fargate and the existing database/event ownership.
AGENTS.md section 17 requires acceptance before implementing this architecture.

## Accepted decision

### 1. A separate private demonstration host

Use one dedicated Linux x86-64 EC2 instance in an existing private application
subnet in us-west-2/account 640237069320. Start sizing at 4 vCPU/16 GiB RAM and
100 GiB encrypted gp3 data storage; select the exact supported AMI, instance SKU,
available capacity and measured cost in the reviewed deployment inputs. Preserve
the existing VPC, NAT, subnets, database, services and public-testnet history.

Run four QBFT validator containers and a distinct RPC container on this host.
This is a single-host demonstration of four validator identities, with one host
and Availability Zone failure domain. It provides no consortium resilience or
high availability. A later multi-host deployment requires another reviewed design.

Keep AWS chain tooling under infrastructure/besu/aws, separate from local Compose
operations. Reuse validated pure genesis/permissioning/identity logic where safe;
do not run the existing local-only setup helper unchanged in EC2, ECS or CloudShell.
Application startup and individual payments never provision blockchain resources.

Pin the Besu image to a reviewed immutable digest for the existing selected
release, after compatibility/security verification. AMI and toolchain identities
are also pinned; no floating latest references or curl-to-shell installers.

### 2. Private connectivity and administration

No public address, public ingress, SSH key pair or inbound SSH. Use scoped AWS
Systems Manager administration with reviewed operator/instance IAM and available
outbound HTTPS or approved private endpoints. SSM administration does not authorize
a browser tunnel or bypass the separate application access policy.

Keep validator P2P traffic on the isolated host container network. Expose only
the dedicated application RPC endpoint to blockchain-service's security group.
Do not allow the VPC CIDR, all application services or internet sources.

Use HTTPS on the RPC endpoint, an approved private hostname/certificate and
explicit trusted certificate delivery to the Java client. Validate hostname and
certificate chain; do not disable verification. Certificate provisioning and JVM
trust configuration are implementation prerequisites, not existing capabilities.
If the approved PKI/private-DNS path is unavailable, stop and report that dependency
rather than silently substituting cleartext HTTP. Bind network/genesis/validators,
contract/code and signer checks in addition to transport protection.

Retain Besu node/account permissioning, no unlocked accounts and the minimal
required RPC methods. Administrative/permission-changing RPC is not reachable
from the application endpoint. Private networking does not replace authorization.

### 3. Durable identity, chain state and recovery

Use a separately managed encrypted EBS data volume with retention safeguards,
including DeleteOnTermination=false, explicit CDK retention and guarded attachment.
Persist genesis, validator identities, node databases, permission files, setup
manifests and original setup transaction hashes there. Never format an existing
volume automatically or initialize a replacement chain because state is absent.
Mount/identity mismatch or missing required state fails closed before node startup.

Generate this AWS demo chain explicitly as a new network; it is not a silent copy
or reset of Codespaces. Retain chainId 20261125 but bind the actual AWS genesis
hash separately. Existing local DEMOUSD and public USDC remain unchanged. A legacy
DEMOUSD deployment on this new AWS chain is not a prerequisite to issuer minting.

Node identities stay in protected encrypted host storage. Issuer business wallets
are separate from validators and legacy payment signers. Store issuer encrypted
V3 keystores/passwords in separate Secrets Manager records under reviewed KMS
policies. Grant each runtime only its required identity; blockchain-service gets
the minter references, not administrator/policy/pauser/customer authority.

Record setup intent before signing, then nonce, exact signed transaction/hash and
attempt state before broadcasting. Serialize shared signer operations. Retry means
observe the saved hash; no automatic replacement, rebroadcast, regenerated wallet,
second contract or repeated gas funding after an unknown outcome. Durable data must
survive host/task restart, not just the caller's CloudShell session.

Retained EBS and seven-day Aurora backups are not a complete recovery solution.
Prepare a coordinated checkpoint of chain/setup identities, database, pending work
and secret recovery references; verify encrypted backup and isolated restore.
Do not roll back chain and application evidence independently to force a match.

### 4. Setup and activation remain distinct stages

1. Publish/validate reviewed CDK, bootstrap and operational tooling before AWS use.
2. Review the resource/security/cost diff; deploy only the isolated hosting stack.
3. Validate SSM, storage, private TLS/RPC, four validators, permissioning, genesis,
   sustained block progress and stop/start identity preservation.
4. Provision distinct issuer administrator/minter/policy/pauser/customer identities,
   explicit private gas and the separate zero-opening-supply IDEMOUSD contract.
   Proposed limits remain 100.00 per issuance and 1000.00 outstanding; bind exact
   values in deployment evidence. Do not grant BURNER_ROLE.
5. Verify contract bytecode, roles, limits, supply and approved customer wallet;
   bind existing authenticated subjects to explicit issuer roles without replacing
   their payment memberships. Keep fiat and screening labelled simulated.
6. Configure services in observer mode with first mint disabled; verify deployed
   identity, least-privilege secret delivery, private transport and owner APIs.
7. Explicitly enable one approved issuance path, record a qualified simulated
   deposit and two independent approvals, then verify one canonical mint, exact
   supply/customer delivery, immutable journals, actual gas and MATCHED report.
8. Rehearse restart/duplicate/unknown recovery and isolated restore before closing
   the corresponding connected-acceptance items.

Private browser access still requires ADR-019 acceptance and platform approval.
This host is not a frontend, API Gateway replacement or authorization shortcut.
Direct internal tests can establish only the exercised API/service boundaries;
they cannot close authenticated browser acceptance.

## Consequences and acceptance

This introduces a chargeable EC2 host, retained EBS, related logs/backup storage and
potential PKI/endpoint costs. Existing NAT charges remain. Review measured resource
cost and lifecycle separately; no idle-stop or resource deletion is automatic.

Accept this ADR before implementing the AWS hosting stack. Acceptance authorizes
implementation of this hosting design; actual resource deployment, key provisioning,
contract setup and issuance proceed as separately observable reviewed stages under
the owner's ongoing AWS minting objective. It does not establish organization
permission, an accepted private-browser architecture, production readiness, real
fiat backing or completed minting. Burning remains deferred.

Close A02/A03-I1 only against their central backlog acceptance criteria, including
private connectivity/security, durable original-hash recovery, provisioning replay,
connected financial evidence and restore. Local unit/synth checks are insufficient.

## Sources

- [ADR-016](ADR-016-BESU-MULTI-NETWORK-ORCHESTRATION.md), local-only hosting boundary.
- [ADR-018](ADR-018-STABLECOIN-ISSUER-LIFECYCLE.md), issuer controls and accounting.
- [Issuer environment preparation](../docs/AWS-ISSUER-ENVIRONMENT-PREPARATION.md).
- [AWS Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html), reviewed 18 December 2026: administration without inbound SSH.
- Existing infrastructure/besu/compose.yml and network.cjs for the five-node local
  topology; these are reference implementation, not an AWS deployment procedure.
