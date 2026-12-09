# AWS private container registry preparation

Tracking: A01-REG1 in the [central backlog](40-IMPLEMENTATION-BACKLOG.md).
Target: account 640237069320, us-west-2. This is image storage, not application
runtime deployment. Network preparation remains documented separately in
[AWS network preparation](AWS-NETWORK-PREPARATION.md).

## Boundary and design

Owner inventory on 9 December 2026 shows no StableCoins service repositories;
existing repositories belong to other workloads or CDK assets. Preserve them.
Docker 25.0.18 / x86_64 is available in CloudShell. Build capacity, disk space,
registry deployment and actual image builds/pushes are not yet established.

StableCoinsTestRegistry creates exactly six private ECR repositories named
stablecoins-test/<service>, for payment-service, compliance-quote-service,
blockchain-service, settlement-ledger-service, reconciliation-service and
visa-simulator. Tags are immutable, push scanning is enabled and storage uses
ECR AES256 encryption. No public/cross-account repository policies, task grants,
IAM roles, compute, databases, contracts or financial operations are created.
Frontend hosting and Besu node images are separate deployment work.

Repositories and their contents are retained on stack deletion or replacement;
termination protection is enabled. No image expiry/auto-delete lifecycle is
configured at this stage, to preserve exact artifacts for later digest pinning
and rollback. Monitor storage charges; retention/cleanup policy must be reviewed
before accumulating repeated builds. A scan-on-push setting is not proof that an
image is free of vulnerabilities; findings must be inspected after each upload.

The bootstrap CloudFormation role currently has VPC administration and scoped
bootstrap-version read. It does not have ECR deployment permissions. This bounded
registry-only stack uses CDK CliCredentialsStackSynthesizer and the authorized
caller's current permissions for publication/deployment. It creates no persistent
IAM change and grants no additional rights. Existing session/SCP restrictions
still apply; stop and report any denial. Later unattended application deployment
roles remain A03 work. Do not attach AdministratorAccess to the bootstrap role.

## GitHub to CloudShell: one command at a time

Pull the published tested revision into the existing checkout:

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && npx tsc --noEmit
```

```bash
npm test -- --runInBand test/container-registry.test.ts test/network-stack.test.ts test/network-bootstrap-access.test.ts test/existing-vpc-network.test.ts test/existing-vpc-preflight.test.ts
```

Before deployment confirm the signed-in account remains 640237069320:

```bash
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output json --no-cli-pager
```

```bash
npm run registry:cdk -- synth StableCoinsTestRegistry -c targetAccount=640237069320 --lookups=false --quiet
```

```bash
npm run registry:cdk -- diff StableCoinsTestRegistry -c targetAccount=640237069320 --change-set=false
```

Expected diff: six AWS::ECR::Repository resources, six URI outputs and count six.
There must be no IAM policies, repository access grants or changes to existing
repositories. Existing-name conflicts are not permission to delete/import another
repository. Inspect and report unexpected changes before deployment.

```bash
npm run registry:cdk -- deploy StableCoinsTestRegistry -c targetAccount=640237069320 --require-approval broadening --outputs-file cdk.registry.out/deployment-outputs.json
```

```bash
aws ecr describe-repositories --region us-west-2 --query 'repositories[?starts_with(repositoryName, `stablecoins-test/`)].{Name:repositoryName,URI:repositoryUri,Tags:imageTagMutability,ScanOnPush:imageScanningConfiguration.scanOnPush,Encryption:encryptionConfiguration.encryptionType}' --output table --no-cli-pager
```

Require successful stack creation and six matching repository settings before
any image push. The repositories initially contain no application images.

## Next build/runtime gates

Use the existing six Java 21 multi-stage Dockerfiles with services/ as context.
Do not generate another service or use local Compose configuration as an AWS
runtime profile. Before a build batch, inspect CloudShell host/Docker storage and
memory; Docker daemon availability alone is insufficient. Do not prune other
projects' images or assume CloudShell can persist a large build cache.

The current Dockerfiles package with tests skipped; that packaging is not test
acceptance. Use source-revision tags, observe immutable-tag collisions instead
of overwriting, record resulting ECR digests and inspect image findings. Never
copy local wallet/secret/configuration files into build context or layers. An
image push is not a deployment: ECS execution/task roles, Secrets Manager/KMS,
Aurora, complete messaging, private Besu EC2/state, configuration, authentication,
API/frontend access and application acceptance are still required under A01-A03.
No supported image-build/push batch is introduced or claimed executed here.

Sources: [ECR repositories](https://docs.aws.amazon.com/AmazonECR/latest/userguide/Repositories.html),
[CDK caller-credentials synthesizer](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.CliCredentialsStackSynthesizer.html),
[CDK ECR repository](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ecr.Repository.html).
