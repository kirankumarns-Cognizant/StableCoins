# AWS chain initialization and startup review

Reviewed: 22 December 2026. Authority: accepted
[ADR-020](../../../adr/ADR-020-PRIVATE-AWS-BESU-ISSUER-HOSTING.md), extending
ADR-016 and ADR-018. Current work and closure criteria belong to
[A02-H2-C1, A02-H2-SG1 and A02-H2-TLS1](../../../docs/40-IMPLEMENTATION-BACKLOG.md).
This review is not an executable initialization or startup procedure.

## Source and evidence boundary

The owner-supplied CloudShell export represents source revision
`94bf8c767fc2a8cb53dfa9e9ce2d812b4747ed4b`. Windows contains older runtime-guard
code and activity/backlog entries. Preserve both histories; do not deploy this
Windows copy as though it were that revision. No fresh AWS inventory was performed.
Owner-shared image-delivery and seven-check host evidence establish prerequisites,
not an initialized chain, current host health, HTTPS access or issuer activation.

The export omits `host-toolchain.py`, a transitive storage-guard dependency. Its
local LF-normalized digest matches the storage planner's expected
`20dfbdbd7f64823396d3da78ae774c7ff24b9bf8dc510860f8fe3051526961dc`.
This verifies source content only. A deployable bundle must verify exact bytes
for every dependency; line-ending changes alter hashes.

## Reuse and adaptation

| Component | Review conclusion |
|---|---|
| Published `runtime-storage-guard.py` | Reuse active-Docker host/storage/tool verification. Its header explicitly excludes initialized-chain startup verification. Windows lacks the later Docker directory-verification correction. |
| `session-preflight.py` | Reuse prerequisite observation; success must not authorize chain initialization, startup or minting. |
| Storage helpers and `host-toolchain.py` | Preserve their verified dependency chain. Normal node lifecycle must not invoke formatting or automatic storage repair. |
| Local `network.cjs` | Reference pure genesis/permissioning logic. Its local paths, wallet prerequisites and `hyperledger/besu:26.9.0` image make unchanged AWS use unsuitable. |
| Local `compose.yml` | Reference five-node topology. Adapt image, paths, permissions, native extraction settings and restart behavior for AWS. |
| Version 2 acceptance record | Bind approved image/config identities and runtime requirements. Keep image readiness distinct from runtime activation authorization. |

The accepted image digest is
`sha256:ad26b3a30d9dd3fd001cac390a1a58b7c0104fd86c1ea1a5b303745980e0713c`.
This review justifies no image rebuild. Retain Version 1.

## First implementation: a read-only initialization plan

The portable offline planner is now implemented in `chain-bootstrap-plan.py`.
It validates declared inputs only; it has no host observer or apply operation.
The example request deliberately leaves the setup account unset. Source tests
are not publication, Linux host verification or approval to initialize.

Before implementing apply, prepare a plan binding accepted image, host, volume
serial, filesystem UUID, mountpoint, AWS network identity, chain ID, topology and
explicit public setup-account/gas intent. Fingerprint the proposed inputs and
report missing inputs. Reject unknown or inconsistent values. Distinguish saved
acceptance from a fresh host observation. Planning must not create directories,
generate keys, install packages, retrieve secret values or run containers.
Rerun the existing storage observer on the host before any later apply or start.

## Later explicit initialization contract

Persist intent on verified retained storage before generating identities. Use a
protected single-writer lock, exclusive creation and durable journal updates.
Refuse existing or partial chain state, symlinks, wrong owners and host/storage/
image mismatches. Preserve interrupted state for inspection; never regenerate it
on retry. Generate four validator identities and one non-validator RPC identity
with reviewed tooling. Validate outputs and key/public-identity/validator/genesis
correspondence before marking initialization complete. Do not print private keys.
Protect node files while granting the fixed `1000:1000` runtime only required access.

Retain chain ID `20261125` but bind a distinct AWS network and genesis. A genesis
file SHA-256 checks file integrity; it is not the Ethereum block-zero hash.
Pin the observed block-zero hash and expected validator set during connected
verification. Store identities, configuration and databases on retained storage.

The local helper allocates native gas to local treasury/beneficiary wallets.
AWS needs an explicitly provisioned dedicated setup account's public address and
reviewed gas allocation. Credential custody belongs to A03-I1. Do not invent an
address, reuse local/public payment wallets or silently create an unfunded
positive-gas chain. Native gas allocation is not IDEMOUSD issuance; deploying
legacy DEMOUSD is unnecessary on this new chain.

## Startup and transport boundaries

A02-H2-SG1 must verify complete initialization, genesis/configuration, all node
identities, protected paths and actual storage before every start. Missing state
must fail before writes; restart reuses existing databases. Review automatic
restart paths explicitly: copying `restart: unless-stopped` must not bypass these
checks. Preserve the accepted Docker boot-disablement policy.

Use an isolated validator network, read-only container roots, dropped capabilities,
no-new-privileges, bounded logs and resource limits. Keep general `/tmp` and
persistent storage noexec. Native extraction requires a separate bounded exec
temporary mount with nosuid/nodev and the exact Java/native settings established
by compatibility acceptance. Validate the real accepted image's operator command,
flags, filesystem access and genesis handling; source checks alone do not do this.

A02-H2-TLS1 must establish approved private DNS/certificates, TLS termination,
renewal/reload, hostname/chain verification, Java trust delivery and narrowly
scoped blockchain-service SG access. These capabilities are not established by
the reviewed records. Do not substitute cleartext application RPC. Administrative
and permission-changing RPC must not reach the application endpoint. SSM does not
authorize a browser tunnel. Four validators on one host are not high availability.

## Validation and logical break

Build a complete dependency manifest instead of a manual partial source list;
verify all files and exact hashes before execution. Exclude keys, keystores,
passwords, chain databases and private journals from publication.

Test wrong identities, existing/partial state, path escape, concurrency,
interruption, command ordering, disabled financial activation and secret-free
errors. Linux-root ownership/durability checks and actual-image compatibility are
separate from portable Windows tests. Publish and managed-validate the exact
revision before deploying tooling to the host.

Connected acceptance must observe expected validators, sustained blocks,
permission rejection, restricted RPC, unchanged genesis across stop/start and
failure before writes for missing/mismatched storage or identity. Parent A02 and
A03-I1 additionally retain their financial and coordinated-restore criteria.

The logical break is after source review, tests, publication and managed
validation of a bounded tooling increment, before persistent key generation or
node startup. No financial operation belongs to that increment.

Sources: accepted ADR-020 sections 2-4; ADR-018; owner-supplied source export;
[Besu QBFT configuration](https://docs.besu-eth.org/private-networks/how-to/configure/consensus/qbft),
reviewed 22 December 2026, for genesis, validators and native-account allocation.
