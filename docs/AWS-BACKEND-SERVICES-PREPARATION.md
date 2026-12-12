# Private testing ECS service preparation

Tracked by A03-RUN1 in the central implementation backlog. Stages 1, 3 and 4
have bounded infrastructure acceptance; normal application operation is not yet
accepted. Follow ADR-006, ADR-007 and ADR-009. Deploy only the dedicated
StableCoinsTestServices app in account 640237069320 / us-west-2.

## First deployment is stopped

The stack creates 21 resources: six digest-pinned Fargate task definitions,
six ECS services, six Cloud Map service registrations, one private DNS namespace,
and one paired payment-to-Visa security-group ingress/egress rule. It imports
the existing cluster, application subnets, six client SGs, fourteen-role
foundation, database service secrets and service log groups by their existing
bindings. It does not create roles, policies, credentials, databases, queues,
ALBs or public endpoints. The Cloud Map namespace stablecoins-testing.internal
belongs only to the existing StableCoins VPC; private DNS is a service-discovery
implementation detail, not a new business microservice or public access path.

Default workloadState=stopped sets all six desired counts to zero, so deployment
alone does not execute application code. Cloud Map/Route 53 and existing retained
resources can still incur charges; zero tasks does not mean zero AWS cost.
Keep the namespace and service resources in CDK rather than manually creating
duplicates. ECS relies on its AWS-managed service-linked role for normal service
discovery/ENI operation; application IAM roles do not gain these permissions.

## Runtime boundaries

| Setting | Prepared binding |
| --- | --- |
| Container runtime | Java 21 images; ECS/FARGATE X86_64/Linux; 0.5 vCPU and 1 GiB each |
| Network | Existing private application subnets, no public IP, each service's own SG |
| Database | stablecoins database; own DB_USER/DB_PASSWORD secret fields; verify-full with bundled Oregon RDS CA |
| Schema | Flyway disabled at service startup; Hibernate validation remains on; controlled initializer owns migrations |
| Connections | Pool maximum 2, minimum idle 0; active workers can still keep Aurora awake |
| AWS messaging | Dedicated accepted bus and exact testing queue-name overrides; ECS task-role credential chain |
| Identity | Existing Oregon pool, distinct browser/internal clients, issuer/JWKS; no credential value in task environment |
| Private addressing | service-name.stablecoins-testing.internal and existing application port |
| Visa | Port 8086 accessible only from payment SG; no external route/ALB registration |
| Health | Container-local /health check, bounded startup grace; normal non-root writable container filesystem for Spring /tmp |
| Logging | Existing 14-day per-service log groups; no new log retention or execution role grants |
| Feature state | MOCK blockchain explicitly labelled simulated; testnet execution, routing AI, private Besu and issuer activation remain off |

The five API service SGs still have no application-port ingress. Stage 6 must
attach the reviewed internal ALB path and exact SG rules, preserving JWT checks;
do not open ports to the VPC CIDR or internet to obtain a green health result.
Cloud Map supplies addresses, not authorization or automatic security-group
access between every pair. No new outbound HTTP client or automatic financial
execution is introduced. Existing client-credentials token issuance has observed
diagnostic evidence; inbound application signature validation and authenticated
HTTP calls remain connected acceptance. The existing internal credential secret
is deliberately not granted/injected to unused callers. Protected outbound token
acquisition/expiry handling remains A03-RUN1 work before accepting any flow that
requires it. No service may use the administrator/migration database identity.

## Exact-source release gate

Use the ordinary persistent CloudShell checkout. Pull the published source;
validate its exact SHA in CodeBuild, then explicitly publish all six images at
that same SHA with the existing project/build-mode controls. A Dockerfile change
requires fresh images; the earlier initialization-only payment image and older
five-service images are not substitutes for this release. Preserve exact build
IDs; rerunning a status block must not start another build.

After publication, the read-only AWS release check verifies caller account,
the six exact ECR tags, each resolved digest and completed scan on that digest.
It refuses any reported finding until reviewed, and never starts/restarts scans
or builds. It writes a local non-secret manifest only after every check passes;
an existing identical file is reused and a differing file is not overwritten.
Missing images, permissions failures and incomplete scans all block the release.
Replace FULL_SHA below with the published forty-character source revision.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run services:release -- FULL_SHA runtime-release.FULL_SHA.json
```

Review synth/diff before deployment. Keep the initial stopped setting explicit.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run services:cdk -- diff StableCoinsTestServices \
  -c targetAccount=640237069320 \
  -c sourceRevision=FULL_SHA \
  -c imageManifest=runtime-release.FULL_SHA.json \
  -c workloadState=stopped \
  --change-set=false
```

After reviewing the expected 21 resources, use the same contexts with deploy,
--require-approval broadening and --outputs-file cdk.services.out/deployment-outputs.json,
followed by describe-stacks and exact cluster/service status. Repeated deploy
reconciles the same stack; do not recreate resources on arbitrary CLI errors.
Do not start via the ECS console or update-service as an untracked shortcut.

## Explicit activation and acceptance

Activation is a separately reviewed CDK change: workloadState=running plus
activationConfirmation=stablecoins-testing-cluster. It sets six desired counts
to one and starts real application processes, SQS listeners and existing
background workers. It is not merely a metadata check. Review queues for pending
business messages and validate release/DB/identity/feature configuration before
activation. It does not itself authorize demo payments, signing, seeds, testnet,
private Besu or issuer operations. Deployment circuit breakers roll back failed
service deployments; they do not undo business side effects.

Record actual desired/running/pending counts, container health, service events,
task exit reasons and logs. Then verify real service-role database and messaging
access, signature/claim/scope authorization, private communication and required
customer membership configuration. Check the six steady services rather than
treating CREATE_COMPLETE with desired zero as successful application operation.
Stage 2 runtime and stage 5 acceptance stay open until those connected checks
pass; stage 6 public access, stage 7 Besu and stage 8 full journey/recovery are
separate. No initialization or migration rerun is required by this stack.

Rollback to stopped uses CDK with workloadState=stopped and the same reviewed
manifest; it stops tasks but preserves database, queues, secrets and chain state.
It is not an automated idle scheduler and does not remove the NAT gateway.
