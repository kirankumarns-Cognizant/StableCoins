# Controlled Aurora initialization

Tracked by A03-DBINIT1 in the central backlog. Stage 3 is IN PROGRESS for
implementation; no Aurora migration acceptance is implied by this preparation.
Stage 2 remains IN PROGRESS for service configuration and task integration.

## Design and boundaries

This reuses the payment-service Java 21 image as a one-off ECS Fargate operational
command. It adds no business microservice, API, daemon or automatic startup job.
The alternate PropertiesLauncher entry point starts DatabaseInitialization directly,
not Spring, HTTP, SQS, payment orchestration, Besu or issuer activation. Normal
payment startup is unchanged. The image includes all six existing owner migration
directories, an explicit 81-table ownership manifest and the public AWS Oregon CA
bundle. A metadata marker table is owned by the administrator; domain tables and
separate owner Flyway histories stay in the existing public shared schema per ADR-007.

The CA was downloaded over HTTPS from the AWS regional truststore on 10 December
2026. SHA256: 733b52e4b589586377e3e00f7c4625b61e14cbf0b5e08cace28b4f8aecc27c66.
Review replacement bundles before updating the asset and offline checksum check.
Production connections use the fixed accepted Aurora hostname/database with
sslmode=verify-full and this sslrootcert; server TLS activity is checked for each
service login. The isolated PostgreSQL Docker integration gate does not validate
Aurora certificates; connected AWS TLS acceptance is still required.

The runner fetches the exact administrator and six service secrets using the
existing migration task role, without injecting or outputting their values. It
creates missing service roles with restricted attributes, and grants CONNECT,
schema USAGE, SELECT on application tables/history tables and INSERT/UPDATE/DELETE
only on that service's manifest tables. Associated SERIAL/identity sequence usage
is scoped to the owning service. Runtime users are not table owners and receive
no schema/database CREATE, TEMP, TRUNCATE, role administration or memberships.
Existing migration-trigger accounting/immutability protections are preserved.
Public schema CREATE and public database CONNECT/TEMP are revoked only in the
fixed, dedicated stablecoins database. SQL users remain separate from AWS IAM roles.

New roles receive a salted SCRAM-SHA-256 verifier generated in memory; plaintext
passwords are not included in CREATE ROLE SQL. Existing passwords are never reset
on a rerun: credential drift fails the final login check and requires reviewed
repair/rotation. No secret values or hashes are emitted. Runner dependency logging
is disabled; stdout contains only fixed JSON phase/status codes, and safe SQLSTATE
or fixed failure codes. Do not print environments, stack traces or secret values
when investigating. Do not enable SQL statement logging for credential provisioning.

An administrator connection holds a database advisory lock; competing runs fail.
An unknown non-empty database is refused before baseline or grants. A dedicated
marker permits controlled retry after a partial initial run. Each owner lacking a
history must also lack its application tables before an explicit version-0 baseline;
all V1 scripts still run. Flyway validates checksums, forbids clean/out-of-order and
never repairs or skips migrations. It runs owners in the existing accepted order:
payment, compliance, blockchain, ledger, reconciliation, Visa. A failure can leave
successfully committed earlier owners; inspect the phase and retry only after
understanding the failure. Do not delete tables/histories, repair checksums, reset
passwords or point this task at another database to make it pass. No demo customer,
wallet, payment, fiat, issuance or financial transaction is seeded by the runner.

The grants transaction is followed by six actual credential logins, reads and
exhaustive table privilege checks. These check owner writes/cross-owner read-only
access without inserting financial probes. Flyway and database work use bounded
statement/lock/network waits; the process has a 15-minute deadline. A halted task
can require subsequent database rollback/recovery before retry. Success requires
STOPPED with container exitCode=0 and DATABASE_INITIALIZATION_SUCCEEDED, not simply
a task ARN or CloudFormation CREATE_COMPLETE. A later verify run performs no
provisioning, baselining, migrations or grants. Open application pools may prevent
Aurora auto-pause when services are eventually deployed.

## Validation and publication order

Use the existing CodeBuild project with exact matching source-version and
EXPECTED_SOURCE_REVISION. BUILD_MODE=validate now includes a dedicated
DatabaseInitializationIT PostgreSQL 16 container gate; missing Docker is a failure,
not a skipped pass. It initializes all six migration sets, reruns, validates,
checks real service logins, owner writes, denied cross-owner writes/DDL/truncate,
refuses an unrelated existing table and rejects role drift. The container is an
isolated test database, not Aurora. Its only test customer is confined there.

After validation succeeds, start the same project in BUILD_MODE=publish-init.
This builds/pushes only payment-service under the new immutable full revision tag,
using existing ECR grants; other accepted service images are preserved. Package
smoke checks run the alternate Java entry point offline, read-only and without
network or credentials. It checks the manifest/migration directories, CA checksum
and JDBC dependency before any image push. Review the resulting image digest and
fresh ECR scan before task registration. The old payment image does not contain
this entry point and must never be used for this task.

## Register the task (no database execution)

Use the real reviewed image digest and exact published full source SHA. The values
below are explicit placeholders; guards reject unreviewed or ambiguous values.
Run each command separately from CloudShell with the existing home TMPDIR.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run database-init:cdk -- synth StableCoinsDatabaseInitialization \
  -c targetAccount=640237069320 \
  -c 'imageDigest=sha256:REPLACE_WITH_REVIEWED_DIGEST' \
  -c 'sourceRevision=REPLACE_WITH_FULL_PUBLISHED_SHA' \
  --lookups=false --quiet
```

Run diff with the same contexts and --change-set=false. Expect exactly one
AWS::ECS::TaskDefinition: existing migration roles/log group, digest-pinned image,
512 CPU/1024 MiB, no port mappings, no credential values, default DB_INIT_MODE=verify.
No new IAM, database, network resource, ECS service, scheduler or RunTask custom
resource is created. Deploy only the reviewed definition, with the same contexts
and --require-approval broadening, writing outputs to
cdk.database-init.out/deployment-outputs.json. Stack uses caller credentials and
termination protection. No bootstrap policy expansion or additional CodeBuild
role permissions are needed. Caller RunTask/PassRole may still be restricted by
organization policies; do not circumvent a denial.

## Explicit execution after task registration and review

The launcher checks the caller account, checkout revision, completed initialization
stack, ECR revision-tag digest, expected task roles/image/entry point, and absence
of an active initialization task. It uses the accepted two private application
subnets and migration SG, assignPublicIp=DISABLED, count=1 and Fargate 1.4.0. No
container shell, SQL command or secret value is supplied through the CLI. Repeat
requests with the same mode/revision/attempt use the same client token; never
change attempt names merely because logs are quiet. Check the existing task first.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
node scripts/database-initialization.cjs apply "$(git rev-parse HEAD)" initial-1
```

Record the taskArn. Poll using describe-tasks, and inspect the specific log stream
under /stablecoins/test/migration with the returned task ID. Do not use log tail
--follow as a completion signal. On failure retain the stopped-task reason,
container exit code and last fixed JSON phase/code. Review before choosing another
attempt. Never attach the migration identity to ordinary backend services.

```bash
aws ecs describe-tasks \
  --region us-west-2 \
  --cluster stablecoins-testing-cluster \
  --tasks 'REPLACE_WITH_RETURNED_TASK_ARN' \
  --query '{Tasks:tasks[].{Status:lastStatus,Reason:stoppedReason,Containers:containers[].{Name:name,Exit:exitCode,Reason:reason}},Failures:failures}' \
  --output json --no-cli-pager
```

After successful apply, run verify with a distinct explicit attempt. It connects,
validates migrations, credentials, grants and TLS, without executing DDL or grants.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
node scripts/database-initialization.cjs verify "$(git rev-parse HEAD)" verify-1
```

Observe its STOPPED/exitCode=0 and final JSON success before A03-DBINIT1 closure.
Full stage 3 also needs connected migration/permission evidence; full stage 2
requires the actual service configuration/task bindings. Application Flyway must
be disabled when normal runtime credentials are eventually attached; they cannot
run DDL. Those service task definitions/configuration remain subsequent work.
A completed one-off task stops compute charges, while retained images, database
storage, logs, secrets and the existing NAT can still incur charges.

Sources: ADR-007; [Aurora TLS](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/UsingWithRDS.SSL.html);
[pgJDBC TLS verification](https://jdbc.postgresql.org/documentation/ssl/);
[PostgreSQL SCRAM](https://www.postgresql.org/docs/16/sasl-authentication.html).

## Diagnosing a connection failure before migrations

Tracked under A03-DBINIT1. A successful psql query from a CloudShell VPC
environment proves that client's connection, authentication and TLS. It does not
prove the Fargate task's network attachment or JDBC client behavior. The console
query editor uses RDS Data API, a different path; do not enable it as a workaround
for a failing direct PostgreSQL connection.

The initializer emits DATABASE_CONNECTION_PHASE with DRIVER_LOOKUP, CONNECT and
CONNECTED as those operations occur. A connection failure adds a fixed diagnostic
code and a JSON exception record containing only exception/cause class names,
validated SQL state and a fixed safe description. Raw exception messages, stack
traces, connection URLs, usernames and passwords are never diagnostic fields.
Unknown causes still report safe type metadata with CONNECTION_FAILURE_UNCLASSIFIED.
DRIVER_LOOKUP checks driver selection without opening another connection; the
original SQLException is rethrown and the task still fails. There is no automatic
retry, TLS downgrade, password reset, grant change or migration behavior change.

| Diagnostic | Investigate |
|---|---|
| JDBC_DRIVER_UNAVAILABLE | Packaged alternate launcher JDBC driver discovery |
| DNS_LOOKUP_FAILED / NETWORK_ROUTE_FAILED | Task DNS and actual network attachment |
| TCP_CONNECTION_FAILED / SOCKET_TIMEOUT | Task path, database readiness and connection timeout |
| CONNECTION_FILE_UNAVAILABLE / CONNECTION_ACCESS_DENIED | Container file availability and runtime permissions |
| TLS_CERTIFICATE_FAILURE / TLS_NEGOTIATION_FAILED | JDBC trust bundle, certificates, hostname and TLS setup |
| DATABASE_AUTHENTICATION_FAILED | Selected database identity and existing secret binding |
| CONNECTION_FAILURE_UNCLASSIFIED | Safe exception and cause types; do not infer a root cause from 08001 alone |

The explicit network-check argument resolves the accepted database hostname and
opens/closes one TCP socket on port 5432 with a 15-second connect timeout. It exits
before constructing the Secrets Manager client or accessing JDBC/migrations.
DATABASE_NETWORK_SUCCEEDED / TCP_CONNECTED means transport connectivity only;
it does not verify PostgreSQL authentication, TLS or SQL access. DNS failures and
TCP failures use the same safe diagnostic classification. The existing launcher
accepts network-check as a mode and supplies that argument with verify as the
fallback environment mode, while preserving its account/revision/image/role
guards, private subnets, migration SG, count=1 and explicit attempt identity.

Use the existing exact-revision CodeBuild validate then publish-init workflow for
this change. Review the fresh payment image scan and digest, and synth/diff/update
the task-only stack before testing. First launch network-check with the reviewed
source revision and a distinct explicit attempt, then inspect that task's status
and log. After transport passes, use explicit verify mode: on the
observed empty database, CONNECTED followed by PREFLIGHT and DATABASE_NOT_INITIALIZED
is the expected successful-connection diagnostic outcome (task exit remains 1).
Only an explicitly reviewed apply followed by successful separate verification
can complete database initialization. Reuse each requested operation's saved ID
for status/log checks; never implicitly restart a failed task. The VPC CloudShell
home is ephemeral, so keep the persistent deployment checkout in ordinary CloudShell.
