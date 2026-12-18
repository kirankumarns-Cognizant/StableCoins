# Private issuer environment preparation and AWS handover

Owner requirement recorded: 8 December 2026. Tracking: A01-A03, A03-I1,
I03-A1, I04-A1, I08-A1 and D06 in the [central backlog](40-IMPLEMENTATION-BACKLOG.md).
Architecture: [ADR-018](../adr/ADR-018-STABLECOIN-ISSUER-LIFECYCLE.md),
[AWS application architecture](04-AWS-ARCHITECTURE.md) and
[backup/recovery](BACKUP-AND-RECOVERY.md).

## Status and execution boundary

Application source deployment alone does not prepare an issuer environment.
Each target also needs verified chain identity, issuer wallets/signing authority,
contract identity and limits, customer policy, application memberships, secrets,
database migrations, messaging and durable recovery records.

The disposable issuer validation batch passed all 46 required PostgreSQL cases
in Codespaces on 8 December 2026. That result does not establish retained-chain
deployment, minting or AWS acceptance. The current issuer setup helper is a
local Compose procedure. Do not run it inside ECS or copy its host paths into
AWS task definitions and assume that AWS provisioning is supported.

AWS application compute remains ECS Fargate; Besu nodes are separately planned
on EC2. Region is us-west-2. AWS activation is deferred under A01-A03. This
runbook defines the required preparation and evidence; executable AWS deployment
commands must be added and rehearsed when that deployment integration is built.
No AWS resources or credentials are created by this document.

## Environment inputs to approve and retain

| Input | Local issuer demonstration | AWS requirement |
|---|---|---|
| Source and artifact | Exact tested Git revision and compiled issuer artifact | Retain release revision, image digests, compiler/artifact identity and deployed bytecode verification |
| Chain | Retained besu-local chain and genesis | Explicit target chain ID, genesis, validator set and protected RPC endpoint; never infer identity from an endpoint name |
| Token | Separate IDEMOUSD, six decimals, zero opening supply | Explicitly deploy or adopt the exact issuer token; preserve DEMOUSD/public USDC and record its contract/code identity |
| Per-mint limit | 100.00 IDEMOUSD in the example below | Explicit environment parameter; also bind the corresponding application operation limit |
| Supply limit | 1000.00 IDEMOUSD in the example below | Explicit maximum supply; bind the corresponding outstanding issuance limit |
| Wallet authority | Distinct admin, minter, policy, pauser and customer wallets | Provision or deliberately adopt each identity, document its custodian and give each runtime only its required authority |
| Authentication | Verified customer and actor IDs with explicit issuer memberships | Environment-specific identity provider/customer mapping, two independent approvers and retained payment-role mappings |
| Screening and fiat | Labelled simulated policy and deposit/reserves | Keep simulated labels unless separately accepted live provider evidence exists |
| Startup | Observer mode before first mint | First mint disabled during infrastructure, identity, policy and migration checks |

The example 100/1000 limits are a deliberate demo choice, not universal defaults
or real USD backing. They are encoded in the non-upgradeable contract at
deployment. Editing an environment variable cannot change an existing contract's
limits. A different limit or token deployment needs its own reviewed identity
and migration decision; never replace the contract behind historical operations.

## Existing local/Codespaces command procedure

These are the versioned commands already supplied by the repository. They are
local-only operational actions and must not be relabelled AWS deployment commands.
Use the [issuer guide](../infrastructure/besu/issuer/README.md) for prerequisites,
expected results and unresolved-hash handling. Stop if any command fails.

```bash
cd /workspaces/StableCoins &&
node infrastructure/besu/application.cjs build &&
node infrastructure/besu/application.cjs stop &&
node infrastructure/besu/issuer/setup.cjs provision 100.00 1000.00 --confirm-private-demo &&
node infrastructure/besu/issuer/setup.cjs inspect
```

Provisioning creates five dedicated encrypted wallets and protected limit/state
records. It does not deploy or mint. If state already exists, inspect and retain
it instead of regenerating wallets. The following are subsequent explicit steps,
to run only after the preceding step is confirmed:

```bash
node infrastructure/besu/cli.cjs stop &&
node infrastructure/besu/issuer/setup.cjs allow-accounts --confirm-private-demo &&
node infrastructure/besu/cli.cjs start
```

```bash
node infrastructure/besu/issuer/setup.cjs fund-gas --confirm-private-demo
```

Gas funding transfers existing private BESU_GAS from the retained treasury to
the five wallets. It is not fiat funding or token issuance. After confirmed gas
funding, deploy the separate zero-supply token and apply customer policy:

```bash
node infrastructure/besu/issuer/setup.cjs deploy --confirm-private-demo
```

```bash
node infrastructure/besu/issuer/setup.cjs allow-customer --confirm-private-demo
```

Prepare ignored, owner-only membership.json from the example with verified actor
IDs; placeholders are not valid deployment identities. Preserve existing payment
memberships. Then configure and start observer mode:

```bash
node infrastructure/besu/issuer/setup.cjs configure .local/besu-issuer/membership.json --confirm-private-demo &&
node infrastructure/besu/issuer/setup.cjs resume
```

Only after observer checks and explicit authorization, the existing command to
allow first mint following two independent issuer approvals is:

```bash
node infrastructure/besu/issuer/setup.cjs start --confirm-private-demo
```

## Required AWS preparation sequence

The AWS implementation must provide a versioned command/job and expected output
for each step below. This is the acceptance contract for A03-I1, not a claim that
those AWS commands currently exist.

1. **Select and verify the environment.** Verify the authorized AWS account,
   us-west-2, release revision, existing infrastructure and target chain. Inventory
   pending issuer operations before maintenance; retain an isolated recovery point.
2. **Provision infrastructure.** Use the accepted CDK deployment for application
   services, Aurora, messaging/DLQs and private connectivity. Separately prepare
   the Besu EC2 nodes, persistent storage, RPC protection and quorum monitoring.
   Supply actual stack/deployment commands and environment-specific outputs in
   the final AWS runbook; existing IaC alone is not acceptance evidence.
3. **Provision or adopt issuer identities.** Use a controlled provisioning process
   for the five wallet roles. Keep keys and keystore passwords outside Git,
   container images, logs and ordinary configuration. Use Secrets Manager/KMS
   and least-privilege IAM under A03. Prove protected delivery to the signing
   service and separate administrative authority. Institutional custody is I10.
4. **Preserve operational state.** The AWS integration must durably retain chain
   and token identity, original transaction hashes, setup-operation progress and
   backups. ECS task-local files cannot be the only copy. Define the durable
   store and restore ownership through the deployment design before activation.
5. **Configure permissions and private gas.** Apply and verify Besu account/network
   permissions. Fund only the explicitly named wallets with existing private gas,
   retain each original transaction and confirm its result before proceeding.
6. **Deploy or verify the issuer contract.** Bind the approved 100/1000 limits
   (or separately approved values), role addresses and exact artifact. A retry
   observes its saved hash; it must not deploy again after an uncertain outcome.
   Verify bytecode, limits, roles, decimals and zero opening supply for a new token.
   Reuse a previously deployed token only after full identity/state verification.
7. **Apply customer and application policy.** Allow only the intended customer
   wallet, configure verified issuer memberships, fresh simulated screening,
   operation/gas budgets and customer scope. Do not grant a burn role merely
   because the token contains future redemption primitives.
8. **Deploy services in observer mode.** Apply owner migrations and issuer
   configuration; verify cross-service authentication, issuer notifications,
   secret access, health and exact chain/token identity. Keep first mint disabled.
9. **Execute approved issuance acceptance.** Explicitly enable first mint, record
   one qualified simulated deposit and collect two independent approvals.
   Require one confirmed mint, exact supply/customer balance increase, four
   posted journals and a MATCHED issuer reconciliation report.
10. **Rehearse restart and restore.** Redeploy/restart without generating wallets,
    repeating gas transfers, deploying another token or duplicating issuance.
    Verify original-hash observation, unresolved obligations, secret recovery,
    alerting and a restore into an isolated environment before closing acceptance.

## Handover contents and closure

Git must contain the runbook, setup/deployment tooling, IaC, nonsecret parameter
schema, release/artifact references and tests. Actual credentials, keystores,
passwords and protected transaction/state backups stay in their approved secret
or recovery stores. Record references and verification outcomes, never secret
values, in deployment evidence.

A03-I1 closes only when the AWS commands are implemented and executed from a
fresh documented environment, then rerun safely against retained state, with
IAM/secret delivery, limits, identity, permissions, original-hash recovery and
restore evidence. I04-A1 additionally requires the actual connected issuance
journey. Neither item closes from documentation or successful local tests alone.


## AWS runtime adapter increment - 16 December 2026

The optional adapter and exact structured configuration are described in
[AWS issuer runtime configuration](AWS-ISSUER-RUNTIME-CONFIGURATION.md).
It is not a provisioning tool: persistent AWS Besu, reviewed signer identities,
KMS/secrets, contract deployment, policy/role setup and connected acceptance remain
A03-I1 prerequisites. Default startup remains issuer-disabled. The local Compose
setup helper must not be used as an AWS equivalent. Burning stays excluded until
the requested issuance milestone is accepted.


## Accepted AWS hosting increment - 18 December 2026

Owner accepted [ADR-020](../adr/ADR-020-PRIVATE-AWS-BESU-ISSUER-HOSTING.md) for
implementation. The first [AWS host foundation](../infrastructure/besu/aws/README.md)
is tracked A02-H1: pinned private EC2, scoped SSM and retained encrypted storage.
It does not initialize a chain, supply issuer keys/contract/roles or expose RPC.
A02/A03-I1 remain authoritative for the remaining setup and connected acceptance;
the local Compose helper remains unsuitable as an AWS equivalent. Preserve the
accepted c922361 application release and keep minting disabled until those gates
pass. Burning remains deferred.
