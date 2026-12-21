# AWS private Besu host foundation

Architecture: accepted [ADR-020](../../../adr/ADR-020-PRIVATE-AWS-BESU-ISSUER-HOSTING.md).
Current acceptance: A02-H1/A02/A03-I1 in the [central backlog](../../../docs/40-IMPLEMENTATION-BACKLOG.md).

This increment prepares an empty private EC2 host and retained encrypted storage.
It does not run Besu or the application, generate keys, format storage, deploy a
contract, fund gas, configure issuer memberships or activate minting. The six
existing Fargate application services and their current image manifest are untouched.
Do not run the local-only issuer/setup.cjs helper as an AWS setup procedure.

## Inputs and resource boundary

Use ordinary CloudShell for versioned source/build/CDK operations. The existing
stablecoins-db-check environment remains for authorized direct Aurora SQL. Local
Windows AWS login is separate from CloudShell authentication and the agent sandbox.

The read-only host-preflight.cjs pins the expected account/region/VPC, one of the
two existing private application subnets and its observed AZ. On the first run it
resolves Amazon's public AL2023 x86-64 AMI parameter and verifies the exact image
through --owners amazon, EBS/HVM/architecture/name metadata. Subsequent runs reuse
and revalidate the saved AMI instead of resolving today's latest. It checks the
m6i.xlarge 4-vCPU/16-GiB shape and AZ offering. Offering is not a capacity
reservation, quota check, price quotation or proof that SSM Agent can connect.
No AWS mutations, image launch, secret read, package install or retry occur.

The candidate JSON is nonsecret, generated outside Git with create-only semantics.
Existing different inputs are refused; do not delete them to force AMI/subnet
changes. Unknown configuration fields fail validation. Source revision is supplied
separately as an exact forty-character commit; no AMI is embedded in the source.

The standalone stack has eight CloudFormation resources:

| Resource | Purpose / constraints |
| --- | --- |
| Dedicated KMS key and alias | Retained, rotation enabled; encrypts EBS, not transaction signing. Account IAM delegation stays on this key only. |
| Host security group | No ingress; TCP443 egress through existing NAT for SSM/approved HTTPS. No RPC or SSH port. |
| EC2 role and instance profile | Five regional SSM registration/channel actions; no managed policy, issuer/database secret, signing, deployment or resource-deletion access. |
| EC2 instance | Pinned AMI, m6i.xlarge, private address only, IMDSv2/hop1, termination protection, no SSH key. Encrypted 30-GiB root volume is preserved on termination. |
| Data volume | Retained 100-GiB encrypted gp3, same AZ, 3000 IOPS/125 MiB/s; no automatic filesystem creation. |
| Data-volume attachment | /dev/sdf logical device; retained so stack deletion does not detach mounted chain data. Nitro guest device names can differ. |

Root and data storage together initially provision 130 GiB; root/data EBS, EC2,
KMS and existing NAT are chargeable. Review regional pricing/organization tags and
capacity before deploy. This is one host/failure domain, not a resilient consortium.

## Exact-source sequence after publication and managed validation

Replace FULL_PUBLISHED_SHA with the reviewed forty-character commit. Do not use
c922361 for these new commands: that release predates this host implementation.
The accepted application images remain c922361; an infrastructure-only change
requires managed validation, not rebuilding or redeploying application images.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && (
  set -euo pipefail
  REVISION=FULL_PUBLISHED_SHA
  test "$(git rev-parse HEAD)" = "$REVISION"
  npm run besu-host:prepare -- "$REVISION" ../.local/aws-besu-host-inputs.json
  date -u '+%Y-%m-%d %H:%M:%S UTC'
)
```

Required result: BESU_HOST_INPUTS_READY with readOnlyAws=true and exact candidate.
Review the pinned image owner/name from preflight and the host sizing/cost. The AMI
must contain a current SSM Agent. CloudShell's operator must have the reported read
permissions; a denial stops and prints AWS stderr. Do not broaden IAM or change
principals to bypass an organization restriction.

Use the same revision and candidate to synthesize and then review the actual diff:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && (
  set -euo pipefail
  REVISION=FULL_PUBLISHED_SHA
  test "$(git rev-parse HEAD)" = "$REVISION"
  TMPDIR="$HOME/.stablecoins-tmp" npm run besu-host:cdk -- synth StableCoinsTestBesuHost -c targetAccount=640237069320 -c sourceRevision="$REVISION" -c hostConfig=../.local/aws-besu-host-inputs.json -c hostConfirmation=stablecoins-private-besu-host --lookups=false --quiet
  TMPDIR="$HOME/.stablecoins-tmp" npm run besu-host:cdk -- diff StableCoinsTestBesuHost -c targetAccount=640237069320 -c sourceRevision="$REVISION" -c hostConfig=../.local/aws-besu-host-inputs.json -c hostConfirmation=stablecoins-private-besu-host --change-set=false
  date -u '+%Y-%m-%d %H:%M:%S UTC'
)
```

Expect only the eight resources above, with no ECS, Aurora, API Gateway, NAT, route,
public endpoint, issuer-secret or minting change. Review IAM/KMS/resource cost and
organization permission before issuing the separate deploy command with those same
contexts and --require-approval broadening. No custom resource or user data makes
financial calls. Do not expand the VPC-only bootstrap execution role: this stack
uses caller credentials like the other dedicated testing stacks.

## Connected acceptance and retained-state rules

CloudFormation completion alone does not close A02-H1. Record instance running,
no public address, IMDSv2, intended subnet/AZ/SG/profile and exact image; inspect
actual SG rules and instance IAM; prove SSM Agent online and authorized scoped
administration. Minimal channel permissions intentionally do not grant patching,
S3 downloads, Parameter Store, secret retrieval or signing. Any additional required
agent capability needs a reviewed narrow permission increment, not a broad policy.

Confirm both actual EBS attachments encrypted/expected-key/in-use and
DeleteOnTermination=false before any persistent state is initialized. A separately
attached data volume has no DeleteOnTermination field in its CloudFormation
attachment definition; check its effective EC2 attachment attribute explicitly.
Boot only writes a nonsecret provenance file and checks amazon-ssm-agent. User-data
success, SSM connectivity and disk acceptance are distinct runtime evidence.

No replacement host, volume migration, mount, formatting, detach, delete, reset or
recovery is automatic. Retained volumes and instance must be inventoried even if a
stack is removed. Changing AMI/AZ or replacing the instance requires an explicit
maintenance plan: retain original volume IDs, quiesce/checkpoint existing work,
unmount before detach, preserve identities and reject unexpected or absent state.
Retention can deliberately block replacement/rollback rather than overwrite data.

Remaining node bootstrap, permissioning, TLS certificate/private-DNS/Java trust,
scoped RPC ingress, durable setup journal, issuer Secrets Manager/KMS delivery,
contract/roles/limits and connected issuance/restore are tracked by A02/A03-I1.
They are required before enabling issuer workers or first submission. Private
browser acceptance remains separate under ADR-019/A03-WEB1. Burning stays deferred.

Sources: [Session Manager instance permissions](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-instance-profile.html),
[message APIs](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-setting-up-messageAPIs.html),
[volume attachment](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ec2-volumeattachment.html),
[EBS retention](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/preserving-volumes-on-termination.html).

## Guarded toolchain stage (A02-H2)

host-toolchain.py uses only installed Python3.9 standard-library modules. Host
inventory on18 December selected repository2023.12.20261217, Docker
0:25.0.18-1.amzn2023.0.4.x86_64 and Node22
1:22.24.0-1.amzn2023.0.1.x86_64. Node is verified with /usr/bin/node-22; generic
alternatives are not changed explicitly. npm is a separate RPM and not included
in this stage; locked JS dependencies and Besu image digest remain A02-H2.
AWS advisory ALAS2023-2026-3467 identifies this Docker correction; this is not a
claim that pinning constitutes a comprehensive security audit.

Publish source and pass the exact-revision managed gate first. Transfer only the
standalone helper from that immutable commit; independently verify its SHA256
against the reviewed Git blob. Do not execute a branch URL or pipe a download to
Python/root. Run plan as root with --instance and --volume identifying the
accepted host and data volume. Plan checks root-only provenance, IMDSv2 identity,
installed release and Docker inactivity; it performs no DNF call or state write.
Review the fingerprint, context, installed versions and installCommand output
before the separate install invocation with the same arguments and --confirm
FINGERPRINT. Nothing in plan authorizes installation.

Install persists /var/lib/stablecoins/toolchain/operation.json before changing
packages or units, masks docker.service and docker.socket persistently, and
uses only amazonlinux at the dated release with exact RPM identities/GPG checks.
Dependencies resolve from that repository snapshot. It never starts Docker,
formats/mounts a disk, creates a wallet, deploys a contract or submits a transaction.
Keep Docker masked until reviewed node/storage bootstrap explicitly unmasks it.
Do not add an operator to a docker group; that would provide root-equivalent access.

A COMPLETE rerun validates exact RPMs, executable versions and inactive/masked
units without another package transaction. STARTED or uncertain results stop.
Preserve the journal, operation.pending if present, DNF logs and masks; report the
full error/output. Do not delete the journal, unmask units or rerun DNF manually to
bypass this protection. Any inspected repair needs a reviewed narrow procedure.
Local tests use fake host commands. The managed Linux-root gate must also execute
the durable journal/file-permission tests; neither proves actual EC2 installation.

Sources: [AL2023 Node namespaces and separate npm packages](https://docs.aws.amazon.com/linux/al2023/ug/nodejs.html),
[Docker correction advisory](https://alas.aws.amazon.com/AL2023/ALAS2023-2026-3467.html),
[deterministic repository versions](https://docs.aws.amazon.com/linux/al2023/ug/deterministic-upgrades.html).

## Completing an installed but unaccepted toolchain (A02-H2)

The exact pinned Amazon Linux Docker RPM bundles different component identities:
CLI25.0.14/build0bab007 and daemon25.0.18/buildeaa0057. Owner-supplied RPM integrity,
file ownership/vendor/signature metadata and recorded/actual file digests identify
this combination. The first verifier incorrectly equated CLI and RPM versions;
its failed executable check intentionally left the operation STARTED. This is not
permission to accept another package, arbitrary CLI string or missing binary.

The revised verifier checks unchanged exact RPM identities, rpm -V for Docker
and Node22, executable package ownership, separate exact CLI/daemon/Node version
outputs and the two captured Docker SHA256s. It checks package-manager processes
before and after verification. All Docker service/socket inactive/masked checks
remain. Plain --version invocations do not start the daemon. Verification source
SHA256 is recorded in the completion evidence. Node/npm and image/storage stages
remain distinct; this does not install npm, dependencies or a Besu image.

After publication and exact-source managed validation, explicitly run the
hash-verified new helper with mode complete and the original --instance, --volume
and --confirm fingerprint. This action requires an existing STARTED or COMPLETE
journal with matching full context, uses the operation lock, and never invokes
DNF, mask/unmask, enable/start, volume initialization or blockchain calls. It
verifies existing installed state. Only success atomically marks the original
record COMPLETE and adds previousStatus, method VERIFY_EXISTING_PACKAGES_ONLY,
UTC completion time, verifier/source hash and actual executable evidence. Original
context/fingerprint survive. A completed rerun only re-verifies and does not rewrite
history. Missing packages, integrity/hash/owner/version differences, package-manager
activity, an overlapping operation, unexpected journal/context or confirmation
stop without journal completion. The install mode still refuses uncertain retries.

Keep the original journal and persistent masks on failure; share the exact new
mismatch diagnostic. Do not remove the journal, reinstall or unmask to bypass it.
Publish/managed validation and successful connected completion are separate gates;
A02-H2 remains open for storage, image/node bootstrap, restart and later acceptance.

## Node alternatives ghost path verification (A02-H2)

AL2023 uses /usr/lib/node_modules -> /etc/alternatives/node_modules ->
/usr/lib/nodejs22/lib/node_modules for the installed Node22 alternative. The RPM
records the generic path as ghost directory metadata, while the installed path is
a root-owned symlink. This yields the observed .M....... g finding without a
reported binary-content change. Do not chmod or replace that managed link.

Verifier v3 permits exactly one finding for nodejs22: .M....... g at precisely
/usr/lib/node_modules, with RPM exit1. It then independently verifies both exact
symlink targets and root user/group ownership; all ancestor/target directories
must be real directories, root-owned/group-root and not writable by group/others.
This path validation also runs when RPM reports no finding. Every other finding,
extra/duplicate line, wrong path/flag/package, inconsistent RPM exit/output,
changed link/target, untrusted ownership or writable directory still stops.
Accepted raw finding and actual path metadata are recorded in verification
evidence. Docker integrity remains strict, and Node binary ownership/version,
all package pins, Docker binary hashes, service masks/activity and journal/context/
transaction guards remain. Completion still never installs or starts anything.

Command failures now report bounded stdout and stderr plus exit code. The earlier
stderr-only message hid RPM's stdout findings; it did not mean no finding existed.
Publish and validate this exact revision before an explicit complete attempt;
old failed attempts remain recorded and the original STARTED intent is preserved.
This verifier correction is not storage/chain/issuer acceptance.

Sources: [AL2023 Node alternatives](https://docs.aws.amazon.com/linux/al2023/ug/nodejs.html),
[RPM verification flags](https://rpm.org/docs/latest/man/rpm.8).


## Read-only chain-storage preflight (A02-H2-S1)

`chain-storage-plan.py` only inspects the accepted host and fresh data volume. It
has no format, mount, partition, fstab, Docker-start or chain-start operation.
Deploy it alongside the exact SHA256-pinned `host-toolchain.py` from revision
419d8ece; both downloaded sources must be hash-checked before execution. It
requires the original COMPLETE toolchain journal/context and re-verifies package,
binary and Docker masked/inactive state without rewriting that journal.

The plan selects the 100-GiB whole disk by exact EBS serial, protects the known
root-volume identity, rejects duplicate/child/root devices, existing partitions,
filesystem/UUID/mounts, recognized disk signatures and unsafe/nonempty mount paths.
It reads live block-device ownership/type/major/minor and refuses an existing
storage setup state directory. Captured operator lsblk JSON is a regression fixture;
no test writes to a real disk. Preflight proposes XFS at /srv/stablecoins/besu with
nodev,nosuid,noexec, but does not implement or authorize initialization.

After exact-source managed validation, run this read-only preflight as root in the
accepted host SSM session with --instance and --volume. Preserve its JSON or exact
stop reason. CHAIN_STORAGE_PREFLIGHT_PASSED means the inspected checks passed at
that time, not that storage, persistence, a blockchain or minting is operational.
Review the live result before preparing separately guarded initialization with a
durable UUID intent, non-forcing format, explicit mount and safe replay/restart.
A02-H2-S1 remains open until connected storage and persistence acceptance.


## Explicit filesystem creation (A02-H2-S1)

After the connected read-only preflight, `chain-storage-initialize.py` adds one
bounded write stage. It is separate from the immutable preflight source and pins
that helper by SHA256; the preflight pins its accepted toolchain companion.
Publish and managed-validate all three exact source files before use. This stage
creates XFS only on the accepted 100-GiB data volume. It never mounts a filesystem,
changes fstab, starts Docker/Besu, creates wallets or enables minting.

The `initialize` mode requires the exact accepted preflight fingerprint via
--confirm, repeats the host/fresh-device checks, validates the pinned installed
xfsprogs version plus formatter ownership and RPM integrity, and shares the
accepted exclusive host-tool lock. Before mkfs it creates root-only storage state
and durably saves/read-backs a random UUID intent. Then it repeats live topology,
root exclusion, block-device and signature probes. It invokes mkfs.xfs once with
that UUID and the 12-character label sc-besu-data, without -f. Existing storage
state always refuses initialize, including an empty or interrupted state directory.
It observes the exact on-disk UUID/type/label via low-level blkid before recording
FORMAT_COMPLETE. lsblk topology remains required; a missing cached FS field does
not replace the authoritative blkid probe or permit a mismatching reported value.

On any uncertain outcome, preserve /var/lib/stablecoins/chain-storage and report
the entire error. Never delete state or rerun mkfs. The `verify` mode only observes
existing state and disk identity. If it confirms the saved UUID after an interrupted
format, a separately invoked `complete` can persist FORMAT_COMPLETE by observation
alone. Neither recovery mode invokes mkfs. A pending journal file stops recovery
for diagnosis; it is never overwritten. Initialization and replay tests use fake
block devices/commands; Linux tests cover durable state/permissions only, not real
host formatting. Connected creation, independent verification, later mounting and
restart/persistence acceptance remain distinct gates under A02-H2-S1.

Sources: [xfsprogs mkfs.xfs manual](https://man7.org/linux/man-pages/man8/mkfs.xfs.8.html)
(UUID, label and overwrite options); [util-linux blkid manual source](https://kernel.googlesource.com/pub/scm/utils/util-linux/util-linux/+/master/misc-utils/blkid.8.adoc)
(low-level probing and machine-readable metadata).


## Explicit guarded mount and volume identity marker (A02-H2-S1)

`chain-storage-mount.py` is the next bounded stage after connected filesystem
creation and independent disk verification. It pins the unchanged initialization
helper, which pins the accepted preflight/toolchain chain. All FOUR source files
must be downloaded at one published revision and hash-verified before execution.
Publish and exact-source managed-validate first. The accepted FORMAT_COMPLETE
journal, preflight fingerprint and actual filesystem UUID are mandatory; current
inputs deliberately remain bound to this accepted account/host/volume (portability
is deferred under A02-REDEPLOY-1).

Modes are plan (read-only pre-mount inspection), mount (explicit one-time action),
verify (read-only current mount/marker verification), and complete (observation-only
mount recovery with marker/journal completion). The helper uses the shared host
operation lock. It validates protected setup state and host/toolchain identity,
EBS serial/topology/size/root exclusion, authoritative blkid identity and a kernel
findmnt inventory with explicitly selected columns. Other mount locations,
occupied targets/submounts, duplicate UUIDs, aliases and unsafe paths stop.

Before mount it durably saves a separate MOUNT_INTENT under
/var/lib/stablecoins/chain-storage/mount/operation.json. It prepares root-only
/srv/stablecoins and an empty protected /srv/stablecoins/besu mountpoint, repeats
identity checks, and invokes one explicit XFS mount with nodev,nosuid,noexec.
Post-mount kernel device major/minor, target, filesystem and effective flags must
match. The volume is accessed only through the private parent directory. A
root-only .stablecoins-storage/operation.json identity marker is created on the
verified filesystem only if it contains no existing data and no marker. Existing
markers must match; missing/partial/foreign identity is never reset or adopted.
The initialization journal is unchanged. Completion is saved separately.

Existing mount intent always refuses another mount invocation. After an unknown
outcome, preserve both journals and report it; complete only observes an already
correct mount, safely completes its identity marker and records completion. It
never mounts again, formats, unmounts or changes flags. Verify is read-only.
No command here changes fstab, installs a boot unit, starts Docker/Besu or enables
minting. Automatic remount and restart/persistence acceptance remain pending in
A02-H2-S1; reopening SSM alone does not undo a successful mount. Do not use the
old fresh-volume preflight or initialization observer as a mounted-volume check;
the mount verifier retains their checks while accounting for the accepted mount.

Tests use the actual non-secret FORMAT_COMPLETE fixture plus fake devices/mount
commands; Linux-only tests exercise temporary-file marker durability and identity
refusal, not a real mount. A managed code gate is not connected mount acceptance.
Sources: [util-linux findmnt manual](https://man7.org/linux/man-pages/man8/findmnt.8.html)
and [mount manual](https://man7.org/linux/man-pages/man8/mount.8.html).


## Storage-only boot mount (A02-H2-S1)

`chain-storage-boot.py` is additive to the unchanged accepted mount/initialization/
preflight/toolchain chain. FIVE source files need exact revision/SHA256 validation
before use. After publication and managed validation, use plan before explicit
install. Each operation requires accepted instance/volume/confirmation arguments.
Current fixed resource bindings remain deliberate; portability is A02-REDEPLOY-1.

Plan is read-only. It re-verifies the mounted filesystem, COMPLETE mount journal,
private on-volume marker, actual EBS by-id link and block identity. It rejects
conflicting fstab entries (including escaped storage targets), existing unit files,
fragments/drop-ins, unknown state, untrusted paths or a non-active current mount.
Install saves a durable private boot intent with the current Linux boot ID before
creating /etc/systemd/system/srv-stablecoins-besu.mount. Atomic no-overwrite file
publication preserves pending/uncertain state. Exact root-owned 0644 unit bytes
bind What to the observed canonical EBS volume-ID link, Type=xfs and the existing
nodev,nosuid,noexec target/options. WantedBy=local-fs.target, bounded timeouts and
DirectoryMode=0700 prepare storage only. No fstab entry or application service is
changed. systemd-analyze verify runs before daemon-reload and enabling this unit.
Enablement is without --now: there is no explicit mount, unmount, format, service
start or reboot. Kernel/storage identity, exact unit bytes, no drop-ins and the
correct local-fs.target wants symlink must all verify before boot setup completes.

Verify observes existing configuration and storage without modifying it. Complete
can finish a saved intent only if all file/enablement/storage checks already pass;
it never creates a unit or retries reload/enable. Preserve every pending record or
partial unit write and report errors. Never replace custom configuration, erase
state, reinitialize or guess at a repair. Replaying install refuses existing intent.

A configured mount is not proof of reboot persistence. Verification returns
rebootObserved=false until it sees a changed host boot ID with the same accepted
mounted storage/UUID/marker and enabled exact unit. Reboot is a separate explicit
operator activity, not part of this helper. Preserve SSM recovery access and
confirm no active workloads before any reboot. Docker remains masked/inactive,
Besu/issuer/mint disabled. Acceptance is storage-only; it does not prove coordinated
chain/database recovery. Subsequent Besu start must independently validate storage
and chain identity under A02-H2-SG1, including when Docker is already active; this
setup-time verifier intentionally continues to require inactive/masked Docker.

Sources: [systemd.mount](https://www.freedesktop.org/software/systemd/man/latest/systemd.mount.html)
and [systemctl](https://www.freedesktop.org/software/systemd/man/latest/systemctl.html).


## Guarded manual Docker activation
Tracking: A02-H2-D1, A02-H2-SG1 and A02-H2-R1.
docker-activation.py supports plan, activate, verify and explicit complete.
Publish and managed-validate the exact source before host execution.
Plan is read-only and returns a fingerprint; activate requires that exact confirmation.
The helper verifies accepted host/storage identity, installed packages/executables, pinned vendor units and option files, existing masks and absence of container state.
Durable intent precedes unmasking, disabling boot autostart and starting Docker.
Effective vendor units, a private Unix socket, an empty private CLI profile, engine identity and zero containers must verify before completion.
Unknown outcomes preserve state and report actual service states. Do not blindly retry; complete only observes an already correct engine.
The helper never pulls images, starts containers, initializes a chain or enables minting.
Old masked-Docker setup verifiers remain unchanged. After intentional activation, use the new runtime storage observer; do not weaken old checks.
The new observer supports active Docker but does not yet validate initialized-chain identity. SG1 remains open.
runtime-policy.json records the 26.11.2 candidate digest and review limits. This is not node-start approval or a completed dependency scan.
Actual image pull, isolated non-root version validation, private-network controls and chain acceptance remain pending.

## Dedicated AWS Besu image scan — A02-H2-R1-SCAN1

The dedicated CDK app is `bin/besu-image-scan.ts`; stack name is
`StableCoinsTestBesuImageScan`. It requires targetAccount, an exact
sourceRevision, and scanConfirmation=stablecoins-besu-image-scan.
Publish and validate the source revision before reviewing its CDK diff and deploying.

Deployment creates repository `stablecoins-test/besu-runtime` and manual project
`stablecoins-test-besu-image-scan`; it does not start a build or change the host.
The build embeds the exact policy, gate and worker; SourceRevision and
BuildSpecSha256 outputs identify that deployed implementation.

The worker mirrors the policy-pinned public image, checks its config digest and
platform, then assesses the ECR Basic scan for the private digest. Public and
private manifest digests may differ; config identity must match. A matching
immutable mirror is reused after an interrupted run.

The gate requires a completed digest-bound scan and zero findings at every
reported severity. Any finding requires review; there is no bypass switch.
A Basic scan pass describes reported findings only and does not approve chain
startup or minting. Acceptance and remaining gaps are tracked by
A02-H2-R1-SCAN1, A02-H2-R1 and A02-H2-SG1.

## OS-patched Besu candidate — A02-H2-R1-IMG1

Patch mode requires the additional CDK context `patchConfirmation=stablecoins-besu-os-patch`, alongside targetAccount, the exact sourceRevision and scanConfirmation. Without that explicit confirmation, the project retains its direct-mirror behavior.

The patch recipe uses the reviewed 26.11.2 base and a fixed Ubuntu snapshot. It checks application/JRE file contents before and after OS package updates, requires the vendor-fixed Perl minimum, records package/manifest receipts, and sets runtime user 1000:1000. Normal repository authentication remains enabled.

The worker validates base layers, configuration, provenance labels and receipts. A matching immutable candidate is reused after interruption. Cached-image validation requires ecr:GetDownloadUrlForLayer on this Besu repository only. Receipt containers are created, inspected and removed without starting a Besu process.

Scan readiness uses bounded read-only polling. A temporarily unavailable scan record is retried until the deadline; permission and terminal scan errors stop the job. No readiness retry triggers another push or scan request.

ConfigDigest/BaseConfigDigest outputs identify the reviewed base. The generated candidate config and private manifest digests come from the build result. ImageMode, UbuntuSnapshot, PatchPolicySha256 and DockerfileSha256 identify patch inputs.

Source tests are not connected acceptance. The candidate must still be built, scanned against the unchanged zero-findings gate, and compatibility-tested. Chain startup and minting remain disabled. Track acceptance in A02-H2-R1-IMG1, A02-H2-R1-SCAN2, A02-H2-R1 and A02-H2-SG1.

## Reusable session prerequisite checks — A02-H2-P1

Run from the repository root in ordinary CloudShell:

    python3 -B infrastructure/besu/aws/session-preflight.py --context cloudshell

Host mode requires the checksum-verified dependency bundle and sudo inside SSM.
It reuses the protected host/storage guard and checks pinned Compose, capacity
and accepted-image delivery.

This checker installs nothing and never initializes storage, generates keys,
starts containers or authorizes chain startup. Initialized-chain identity and
startup/restart acceptance remain under A02-H2-SG1.
