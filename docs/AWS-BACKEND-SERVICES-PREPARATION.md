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


## Read-only runtime inspection while application access is blocked

A03-RUN1 permits independent runtime evidence collection while A03-WEB1 waits
for the organization API Gateway decision. Use runtime:inspect with the accepted
runtime-release manifest, not the infrastructure checkout revision. The helper
has an AWS read-operation allowlist and never creates, updates, starts, stops,
receives/deletes messages, retrieves credentials or submits business events.
It follows current service task IDs rather than historical pasted task IDs.
It reads role/secret references, not their credential values, and reduces log
messages to counts and startup markers without printing messages or exceptions.

Save the sanitized report in ordinary CloudShell home and print a compact view:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run --silent runtime:inspect -- \
  runtime-release.cf820760766e88553dc9fbad0c7045c339805d31.json \
  > "$HOME/.stablecoins-runtime-inspection.json" &&
python3 - "$HOME/.stablecoins-runtime-inspection.json" <<'PY'
import json, sys
with open(sys.argv[1]) as handle:
    report = json.load(handle)
print(report['status'], '| stack:', report['stackStatus'])
print('SERVICE | TASK CHECKS | STARTED | DB POOL | LISTENER STARTS | RECENT ERRORS | FLOW FLAG | MEMBERSHIP CONFIG')
for service in report['services']:
    for task in service.get('tasks', []):
        print(service['service'],
              'PASS' if all(task['checks'].values()) else 'REVIEW',
              task['startup']['applicationStarted'],
              task['startup']['databasePoolStarted'],
              task['startup']['listenerStarts'],
              task['recent']['errors'],
              task['declaredFeatures']['paymentFlow'],
              task['membershipConfiguration'], sep=' | ')
    if service['findings']:
        print('REVIEW:', service['service'], ', '.join(service['findings']))
print('Functional acceptance:', report['applicationAcceptance'])
print('Sanitized detail report:', sys.argv[1])
PY
```

Rerunning obtains a fresh snapshot and replaces only this local report. It never
restarts an unhealthy or failed task. A permissions/network failure stops the
inspection; it is not resource absence. First 200 and latest 100 returned events
are bounded windows that may overlap; missing startup markers or zero error
counts do not establish complete history or successful message processing.
Hikari/JPA markers are observations rather than proof of current SQL-session
identity, ownership permissions, TLS session parameters or full query coverage.
Reconciliation uses JDBC and has no JPA initialization requirement.

Feature values are explicit task-environment declarations, not guessed effective
application values. NOT_SET must be interpreted against the accepted source and
any external configuration. Membership configuration presence is not proof of
valid subjects, customer IDs or roles. Do not print membership contents or reuse
Codespaces localhost/profile settings to work around a denied deployment.
RUNTIME_SNAPSHOT_COLLECTED means inspection completed, not stage 2/5 closure.

### Connected acceptance evidence boundaries

The current acceptance queue stays in A03-RUN1/A03-WEB1 in the central backlog.
Use this matrix to distinguish what each evidence type can establish:

| Evidence | What it establishes | Additional connected evidence required |
| --- | --- | --- |
| Healthy exact-digest task and correct task bindings | Reviewed runtime is active with intended configuration references | SQL identity/permissions and service functionality |
| Database pool/JPA startup | Relevant startup initialization was observed | Per-service SQL access, ownership boundaries and live TLS evidence |
| SQS listener startup | Listener container initialized | Scoped receive/acknowledgement, idempotency and error/DLQ handling in approved functional acceptance |
| Configured issuer/client/scope | Intended authentication settings exist | Signature, expiry, client/scope and customer/role rejection tests |
| No explicit customer membership setting | An application authorization prerequisite needs review | Approved server-owned subject/customer/role bindings; never authorization bypass |
| Flow/execution flags absent or disabled | Business capability is not yet accepted as active | Coordinated configuration review and explicit functional activation |

Before enabling payment-flow components, review both flow and execution gates,
existing workers/outbox records, customer membership and public/internal caller
boundaries. execution=false is not a universal read-only promise for every
consumer. Keep testnet, private Besu, issuer, AI and manual ledger writes at
reviewed defaults; no automatic activation, test payments, seeding or migrations
are part of this inspector. API/frontend deployment remains blocked pending the
organization decision; do not substitute an ALB-only or other bypass topology.


## Recorded demo memberships on ECS - 15 December 2026

A03-RUN1: the owner cannot reopen Codespaces. Read-only Cognito checks matched
all six recorded Oregon subjects, enabled and confirmed. The existing migration
helper records their two customer memberships and payment roles. The owner
prepared `.local/aws-runtime-memberships.json` using those exact mappings;
MEMBERSHIP_CANDIDATE_READY is local file preparation, not deployed authorization.
Only memberships are recovered. Do not infer the unavailable private routing,
wallet, bank, beneficiary or provider overrides from the illustrative defaults.

The optional `membershipConfig` context reads that candidate. The stack accepts
only its app/access/memberships structure, all six recorded subjects, their
recorded customer IDs and exact payment roles. Unknown settings, changed
customers, extra users and issuer privileges fail synthesis. Explicit
`membershipConfirmation=stablecoins-testing-cluster` is required. The same
canonical JSON goes into the six backend task environments through
SPRING_APPLICATION_JSON; no subject mapping is returned in stack outputs.
These mappings are server-side access configuration, not credentials. Principals
with task-definition/template read permission can see them. Never add tokens,
passwords, personal attributes or other private settings to this candidate.

This changes task definitions and rolls running tasks on deployment. The
accepted runtime image digests, own roles/secrets, network, database, migration
settings and all feature defaults remain unchanged. No image publication is
needed. It creates no Cognito user, customer row, policy record or financial
operation. Membership registration alone does not accept customer prerequisites,
routing policies, authorization behavior or business workflows.

First pull the published implementation and validate that exact checkout in the
existing managed CodeBuild validate mode. Preserve the exact build ID and check
that same build on reruns; failed or denied work must not trigger another start.
Only after managed validation succeeds, synthesize/diff the candidate:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run services:cdk -- diff StableCoinsTestServices \
  -c targetAccount=640237069320 \
  -c sourceRevision=cf820760766e88553dc9fbad0c7045c339805d31 \
  -c imageManifest=runtime-release.cf820760766e88553dc9fbad0c7045c339805d31.json \
  -c workloadState=running \
  -c activationConfirmation=stablecoins-testing-cluster \
  -c membershipConfig=../.local/aws-runtime-memberships.json \
  -c membershipConfirmation=stablecoins-testing-cluster \
  --change-set=false
```

This is a review command, not deployment. Expected changes are six task-definition
replacements for membership configuration, their ECS service references, and
MembershipState=recorded-demo-configured. Review the full diff; no image, IAM,
network, workflow or API Gateway change is intended. Keep the full diff private
if it contains identity mappings; share a summary without subjects. Do not
include apiAccess=regional while its SCP blocker is unresolved. If the platform
has separately approved and deployed API access by then, stop and reconcile the
new desired state rather than removing existing access through omitted context.

After the reviewed deployment, inspect its exact stack status plus current
six-service counts, task health, image agreement and bounded logs using the
existing inspector. Its CONFIGURATION_REFERENCE_REQUIRES_REVIEW indicator is not
proof that Spring bound the memberships or that API authorization passed.
Require connected allowed/denied customer/role tests before A03-RUN1 closure.
Retain both membership context arguments on subsequent service deployments to
preserve this configuration. Omission deliberately restores the unconfigured
state; review that as an access revocation, never an incidental default.
A03-WEB1 remains blocked; this is not a policy workaround.
