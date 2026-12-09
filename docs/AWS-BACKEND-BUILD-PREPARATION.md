# AWS managed backend builds

Tracking: A01-BUILD1/A03 in the [central backlog](40-IMPLEMENTATION-BACKLOG.md).
Account 640237069320; us-west-2. Existing network, ECR and source connection are
separate stacks. This stack does not deploy application or blockchain workloads.

## Current checkpoint and boundary

Owner console evidence shows StableCoins-GitHub AVAILABLE. This is not yet proof
of permission to clone kirankumarns-Cognizant/StableCoins; the first validation
build checks the exact repository/revision. No existing unrelated project or
connection is changed. CloudShell root filled during Docker packaging, so use
CloudShell only for lightweight bootstrap/deployment/control commands. Retain
TMPDIR under the separate home filesystem for those commands; do not prune shared
images, reset home or rebuild application images in CloudShell.

StableCoinsBackendBuild creates three resources: a CodeBuild project, its dedicated
service role with inline policy and a retained CloudWatch log group (14-day log
retention). No build is automatically started. The project is manual/on-demand,
concurrency one, timeout 60 minutes and queue timeout 15 minutes; no schedules,
webhooks or reserved fleet. Selected Linux x86 medium compute currently provides
8 GiB RAM, four vCPUs and 128 GB disk, subject to AWS service availability/quotas.
It uses managed image aws/codebuild/standard:7.0, Node 22 and Java Corretto 21.
Privileged Docker is enabled for image building. Builds/logs/storage incur charges;
this is not a hard enforcement of the owner's USD 2000 monthly project ceiling.

The builder uses CodeBuild-managed networking, not the application VPC. It has no
VPC interfaces or access to private Aurora/Besu endpoints. Application runtime
networking and signing-secrets delivery remain separate architecture work.

## Exact persistent IAM scope for review

The deployment uses authorized caller credentials and does not broaden the
bootstrap VPC execution role. The new service role trusts only codebuild.amazonaws.com,
with SourceAccount 640237069320 and SourceArn for project
stablecoins-test-backend-build. Its inline policy permits only:

- GetConnectionToken and GetConnection on the dedicated connection
  arn:aws:codeconnections:us-west-2:640237069320:connection/af6d02b6-db03-40f6-8e82-aa81ed60d00e.
- ECR GetAuthorizationToken on Resource *, because this API has no repository
  resource scope. A token does not grant repository access beyond role policies.
- ECR layer upload/check, PutImage, BatchGetImage, GetDownloadUrlForLayer and
  DescribeImages on the six exact existing stablecoins-test backend repositories.
- CreateLogStream and PutLogEvents only under the project log group.

No secrets/KMS, database, signing, financial API, deployment, IAM administration,
ECR delete or other-project grants are added. Review the actual CDK IAM diff.
The role can execute trusted repository code with those rights; only start builds
of reviewed source revisions. GitHub app/connection scope and CodeBuild role
permissions are distinct. No account-level source credential is replaced.

## Build behavior and evidence

The source uses this connection as a project-specific CODECONNECTIONS credential.
The buildspec is infrastructure/build/backend.yml. All phases explicitly abort
on failure. The build verifies a full 40-character expected commit against both
CODEBUILD_RESOLVED_SOURCE_VERSION and Git HEAD before installing dependencies.
Starting the project without the required expected revision fails closed.

The validation gate installs locked infrastructure dependencies, compiles TypeScript,
runs the eight focused suites, then runs the six-service Maven reactor test phase
on Java 21. Existing full infrastructure Jest resolution issues and dependency
audit findings remain A01-VAL1/A01-SEC1; do not call the focused suites the full
infrastructure suite. Maven test is not the PostgreSQL failsafe verify gate or
retained-chain acceptance. Those must be exercised separately. Actual remote
Maven success is not claimed before owner supplies the build result.

BUILD_MODE defaults to validate: no application images are built or pushed.
In publish mode the same gates run before images are built sequentially using
the existing six Dockerfiles and services/ context. Docker packaging skips tests,
but the preceding Maven phase does not. services/.dockerignore excludes target
output, local environments and development state from the context. A clean Git
source, rather than a copied retained environment, is used. No secrets belong
in source, Docker build arguments, image layers or build logs.

Image tags are full commit IDs. After each push, the runner observes and logs the
ECR digest. Existing same-revision tags are reused, never overwritten/deleted;
this supports retry after a partial batch, not atomic all-image publication.
Failures stop the current run. Docker login uses stdin and a unique temporary
config removed in finally; credentials are not printed or retained as artifacts.

The managed build image and existing Dockerfile base-image tags receive upstream
patches. A source commit alone is not a guarantee of byte-identical rebuilds.
Record the actual image digests. Scan-on-push is already configured in ECR; image
findings still require review before runtime deployment. Success does not mean
clean vulnerability findings, connected application acceptance or token execution.
Image/digest summaries and test summaries appear in project build logs; this
initial stack does not persist JUnit files in S3 or create CodeBuild report groups.

## Bootstrap: run one command at a time from infrastructure/

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npx tsc --noEmit
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm test -- --runInBand test/backend-build.test.ts test/backend-images.test.ts test/source-connection.test.ts test/container-registry.test.ts test/network-stack.test.ts test/network-bootstrap-access.test.ts test/existing-vpc-network.test.ts test/existing-vpc-preflight.test.ts
```

```bash
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output json --no-cli-pager
```

```bash
aws codeconnections get-connection --region us-west-2 --connection-arn arn:aws:codeconnections:us-west-2:640237069320:connection/af6d02b6-db03-40f6-8e82-aa81ed60d00e --query 'Connection.{Name:ConnectionName,Status:ConnectionStatus}' --output json --no-cli-pager
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run backend-build:cdk -- synth StableCoinsBackendBuild -c targetAccount=640237069320 --lookups=false --quiet
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run backend-build:cdk -- diff StableCoinsBackendBuild -c targetAccount=640237069320 --change-set=false
```

Expect exactly the project, dedicated role/inline policy and log group. No build
starts at deployment. Review new IAM grants above; preserve existing resources.

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run backend-build:cdk -- deploy StableCoinsBackendBuild -c targetAccount=640237069320 --require-approval broadening --outputs-file cdk.backend-build.out/deployment-outputs.json
```

## First managed build: validation only

Start against the reviewed, pulled revision. Keep the returned build ID.

```bash
aws codebuild start-build --region us-west-2 --project-name stablecoins-test-backend-build --source-version "$(git rev-parse HEAD)" --environment-variables-override "name=EXPECTED_SOURCE_REVISION,value=$(git rev-parse HEAD),type=PLAINTEXT" name=BUILD_MODE,value=validate,type=PLAINTEXT --query 'build.{Id:id,Status:buildStatus,Revision:sourceVersion}' --output json --no-cli-pager
```

Use the returned ID in the following command (replace RETURNED_BUILD_ID):

```bash
aws codebuild batch-get-builds --region us-west-2 --ids RETURNED_BUILD_ID --query 'builds[].{Id:id,Status:buildStatus,Phase:currentPhase,ResolvedRevision:resolvedSourceVersion,Logs:logs.deepLink,Errors:phases[].contexts}' --output json --no-cli-pager
```

Require SUCCEEDED, expected full resolved revision and passed configured tests.
If source download fails, inspect GitHub installation/repository access without
replacing the connection or importing account-wide credentials. If region compute
quota or organization IAM policies deny the build, report the actual failure;
do not silently resize or add broad permissions. A connection's Available status
alone cannot establish its repository access.

## Publish after validation

After successful validation for the same reviewed revision, start publish mode:

```bash
aws codebuild start-build --region us-west-2 --project-name stablecoins-test-backend-build --source-version "$(git rev-parse HEAD)" --environment-variables-override "name=EXPECTED_SOURCE_REVISION,value=$(git rev-parse HEAD),type=PLAINTEXT" name=BUILD_MODE,value=publish,type=PLAINTEXT --query 'build.{Id:id,Status:buildStatus,Revision:sourceVersion}' --output json --no-cli-pager
```

Poll the new returned ID. Require six observed digests, and inspect ECR findings
for those digests before deployment. Do not retry an immutable-tag push by deleting
tags. Existing image tags are reused by the runner. Do not treat partial image
publication as a complete build. No ECS/Aurora/Besu deployment is performed here.

Sources: [GitHub connections for CodeBuild](https://docs.aws.amazon.com/codebuild/latest/userguide/connections-github-app.html),
[per-project source authentication](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-codebuild-project-sourceauth.html),
[build compute](https://docs.aws.amazon.com/codebuild/latest/userguide/build-env-ref-compute-types.html),
[buildspec reference](https://docs.aws.amazon.com/codebuild/latest/userguide/build-spec-ref.html).


## Package refresh and runtime evidence (A01-BUILD1-SEC1)

The first six published images reported identical critical/high OS-package findings. New image builds use Docker --pull and --no-cache. Each Java 21 Alpine runtime upgrades installed packages using its configured release repositories before switching to appuser; no edge repository or distribution migration is introduced. Updates are candidates for remediation, not evidence that every CVE is fixed. Available package fixes depend on the base release and repository state.

Before pushing a new image, the builder runs an offline, read-only smoke check without application startup or credentials: non-root UID, readable application jar, wget availability and Java specification version 21. It logs the Alpine release, complete installed package versions and Java version. Failure stops publication. This does not replace application health, PostgreSQL or chain acceptance. Existing immutable tags are reused, so testing this change requires a new Git revision tag.

Pull the published revision in CloudShell, then run validation and publish modes in the existing CodeBuild project at that exact full revision. No CDK redeployment or additional IAM permissions are needed. Inspect all six resulting digests and fresh ECR findings; compare advisory applicability with the logged Alpine release/package inventory. Never overwrite/delete the earlier immutable tags, suppress findings merely because scans completed, or claim resolution before rescanning. Mutable upstream tags and package repositories mean source revision alone does not guarantee byte-for-byte reproducibility; preserve the observed image digest and package evidence.


## Docker Hub pull throttling (A01-BUILD1-REG2)

If image metadata resolution returns Docker Hub HTTP 429, do not diagnose this as a Maven failure or bypass package updates. The six Dockerfiles now obtain Java 21 JDK/JRE Alpine images from Docker's verified ECR Public repository, public.ecr.aws/docker/library/eclipse-temurin. Both 21-jdk-alpine and 21-jre-alpine were observed over HTTPS with linux/amd64 platform manifests on 10 December 2026. This changes the image registry, not the Java major version or application architecture. No third-party mirror, Docker Hub credentials, new AWS resources or IAM grants are introduced. Public ECR availability/quotas still apply; actual CodeBuild pulls and scans remain acceptance evidence.

Pull the new Git revision, use the existing validation-only then publish commands with its exact full revision, and observe all six resulting digests and scan findings. Preserve the failed build logs and existing immutable image tags. Failure 44f56f70-2171-4330-b2eb-1c1eabaa2587 occurred at the first service's base-image metadata pull before package refresh, smoke checks or image push.

Sources: [Docker verified Temurin repository on ECR Public](https://gallery.ecr.aws/docker/library/eclipse-temurin), [AWS CodeBuild Docker Hub throttling guidance](https://www.repost.aws/knowledge-center/codebuild-docker-pull-image-error).
