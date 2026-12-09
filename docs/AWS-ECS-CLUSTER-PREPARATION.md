# AWS ECS cluster preparation

Tracks A01-ECS1 under the AWS foundations backlog. Implements accepted ADR-006
and ADR-009 without changing service ownership or network architecture.

## Scope and observed prerequisites

The owner selected the exact ECS cluster name `stablecoins-testing-cluster` on
10 December 2026. The only previously listed cluster, `agentic-testing-cluster`,
is preserved. The regional On-Demand Fargate quota is 4,000 vCPU; this is a quota,
not reserved capacity, a usage measurement or a spending commitment.

`StableCoinsTestCluster` creates one retained `AWS::ECS::Cluster` in account
640237069320/us-west-2, with only the FARGATE capacity provider and a weight-one
FARGATE default. No Spot, EC2 hosts, tasks, services, task definitions, IAM grants,
security groups, load balancer, database or secrets are created in this step.
Container Insights is explicitly disabled for this empty foundation; workload
logging/alarms remain part of runtime preparation. The stack is termination
protected. Retention also applies on replacement/deletion; do not rename/recreate
an existing cluster casually. Removing a stack does not delete a retained cluster.

An ECS cluster is a logical grouping. Its creation does not attach running tasks
to a VPC. Later service definitions must explicitly use the verified StableCoins
application subnets, dedicated security groups and no public task IPs. The existing
VPC, NAT and shared resources remain unchanged. Caller credentials are used for
this bounded stack; do not expand the VPC-only bootstrap execution role.

The six image digests at d61623e6bfb8857b1cd3dd0e9b012cb9809250f7 have completed
ECR scans with no reported findings. Preserve these immutable images. A new
infrastructure-only revision does not require rebuilding those images. Cluster
creation alone does not deploy or prove the application, Aurora, Besu, ingress,
identity, accounting or issuer functionality.

## Ordered CloudShell procedure

Issue commands one at a time and retain actual results. Use the existing dedicated
CodeBuild project for validation; lightweight CDK control remains in CloudShell.

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

Start validation against the just-pulled full revision. This includes the new
cluster tests; it creates no ECS resources and pushes no images.

```bash
aws codebuild start-build --region us-west-2 --project-name stablecoins-test-backend-build --source-version "$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD)" --environment-variables-override "name=EXPECTED_SOURCE_REVISION,value=$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD),type=PLAINTEXT" name=BUILD_MODE,value=validate,type=PLAINTEXT --query 'build.{Id:id,Status:buildStatus,Revision:sourceVersion}' --output json --no-cli-pager
```

Use the returned build ID; require SUCCEEDED and the expected resolved revision.

```bash
aws codebuild batch-get-builds --region us-west-2 --ids RETURNED_BUILD_ID --query 'builds[].{Status:buildStatus,Phase:currentPhase,Revision:resolvedSourceVersion}' --output json --no-cli-pager
```

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && TMPDIR="$HOME/.stablecoins-tmp" npm run cluster:cdk -- synth StableCoinsTestCluster -c targetAccount=640237069320 --lookups=false --quiet
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run cluster:cdk -- diff StableCoinsTestCluster -c targetAccount=640237069320 --change-set=false
```

Expect only the one named ECS cluster, its Fargate settings/tags and name/ARN
outputs. No existing cluster mutation or IAM expansion. If the diff is different,
inspect it before proceeding. If an untracked cluster with the intended name
already exists, stop and inspect ownership rather than delete or adopt it blindly.

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run cluster:cdk -- deploy StableCoinsTestCluster -c targetAccount=640237069320 --require-approval broadening --outputs-file cdk.cluster.out/deployment-outputs.json
```

```bash
aws ecs describe-clusters --region us-west-2 --clusters stablecoins-testing-cluster --include SETTINGS TAGS --query '{Clusters:clusters[].{Name:clusterName,Status:status,Running:runningTasksCount,Pending:pendingTasksCount,Services:activeServicesCount,Providers:capacityProviders,DefaultStrategy:defaultCapacityProviderStrategy,Settings:settings,Tags:tags},Failures:failures}' --output json --no-cli-pager
```

Require ACTIVE, exact name/account/region, FARGATE settings and zero running/pending
tasks/services. CloudFormation success alone does not prove task execution or VPC
egress. Record observed deployment under A01-ECS1. Runtime network/IAM, Aurora,
service configuration, API/identity and the separately designed Besu host remain
A01-A03. Do not deploy public Besu RPC or use the local profile to bypass AWS guards.

Sources: [ADR-006](../adr/ADR-006-FARGATE.md),
[ADR-009](../adr/ADR-009-API-GATEWAY-ALB-FARGATE.md),
[AWS cluster resource](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ecs-cluster.html),
[ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html).
