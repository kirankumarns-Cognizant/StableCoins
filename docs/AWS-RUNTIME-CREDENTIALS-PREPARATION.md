# AWS runtime credentials preparation

This implements A03-IAM1 under stage 2 of the central AWS closure tracker.
Stage 2 remains IN PROGRESS; stage 3 has not started. Follow ADR-005/006/007/009.

## Scope

StableCoinsRuntimeCredentials creates 27 resources: fourteen ECS roles, six
Secrets Manager secrets and seven CloudWatch log groups. No task, SQL user,
migration, network rule, database replacement or application deployment is included.
Each service gets a generated 32-character database password and distinct username.
Secrets are encrypted with the default AWS-managed Secrets Manager key. No values
are read by CDK, included in outputs or checked into Git. The generated credentials
will only work after controlled SQL user provisioning in stage 3.

Each service execution role can authenticate to ECR, pull its own repository,
write its own log streams and read its own database secret. ECR authentication
requires Resource=*; repository image access is restricted to the matching repo.
Each service task role initially has no AWS permissions. Exact messaging and
signing permissions require their later implementation stages.

The separate migration task role can read only the observed RDS administrator
secret and six generated service credentials. It must never be assigned to an
ordinary service. Its execution role can pull the six backend repositories and
write migration logs, but cannot read secrets. All fourteen roles trust only ECS
tasks, restricted to this account and region. No deployment, PassRole, IAM,
secret-write or custom KMS permissions are granted to any runtime identity.

Secrets and log groups are retained; logs expire after 14 days. Stack termination
protection is enabled. Retention applies on deletion/rollback and can leave named
resources requiring deliberate recovery/import. Do not blindly delete secrets or
regenerate SQL passwords. Secret storage and log storage can incur charges while
idle. New application-secret rotation is not configured; RDS administrator rotation
remains managed by RDS. Later rotation must coordinate SQL and running tasks.

Future task definitions must use the exported role ARNs and DB_USER/DB_PASSWORD
JSON-key secret bindings, Linux Fargate platform 1.4.0 or later, correct service SG,
DB_NAME=stablecoins and verified TLS settings. Injected credentials refresh only
when new tasks start. Do not log environment variables or retrieve values into chat.
Application configuration and actual runtime access remain outstanding.

## Ordered CloudShell actions

Run one command at a time. Pull GitHub first. Use CodeBuild validate mode on the
published full commit, passing matching EXPECTED_SOURCE_REVISION. Its buildspec
includes the new credentials tests; no container rebuild is needed for this IaC.
Poll the returned build ID and proceed only on SUCCEEDED with matching revision.

The following synthesis command runs from the infrastructure directory:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-credentials:cdk -- synth StableCoinsRuntimeCredentials \
  -c targetAccount=640237069320 \
  -c 'adminSecretArn=arn:aws:secretsmanager:us-west-2:640237069320:secret:rds!cluster-85ca6282-ef27-4116-ad34-90f5a70dfd6b-bpuRhC' \
  --lookups=false --quiet
```

Review the complete security diff. Expect exactly the scope above, including
scoped migration administrator-secret read access; no changes to the CodeBuild
role, shared roles, RDS-managed secret or existing database/network resources.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-credentials:cdk -- diff StableCoinsRuntimeCredentials \
  -c targetAccount=640237069320 \
  -c 'adminSecretArn=arn:aws:secretsmanager:us-west-2:640237069320:secret:rds!cluster-85ca6282-ef27-4116-ad34-90f5a70dfd6b-bpuRhC' \
  --change-set=false
```

Deploy only after reviewing that actual diff. This uses the caller's existing
permissions through CliCredentialsStackSynthesizer, preserving the bootstrap
execution role's VPC-only scope. Organization policies may still deny deployment.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-credentials:cdk -- deploy StableCoinsRuntimeCredentials \
  -c targetAccount=640237069320 \
  -c 'adminSecretArn=arn:aws:secretsmanager:us-west-2:640237069320:secret:rds!cluster-85ca6282-ef27-4116-ad34-90f5a70dfd6b-bpuRhC' \
  --require-approval broadening \
  --outputs-file cdk.runtime-credentials.out/deployment-outputs.json
```

Verify CREATE_COMPLETE, fourteen role trust policies and exact inline grants,
six secret metadata records, log retention and non-secret output bindings. Use
get-role/list-role-policies/get-role-policy and describe-secret, never print
GetSecretValue. Record actual results under A03-IAM1. Creating these resources
does not demonstrate SQL access, successful migrations, credential rotation,
application health or complete stage 2 acceptance.

Sources: [execution roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_execution_IAM_role.html),
[task roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html),
[secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html).
