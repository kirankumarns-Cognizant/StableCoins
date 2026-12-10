# AWS runtime network-access preparation

Stage 2 of the AWS infrastructure closure tracker remains IN PROGRESS. This
bounded step implements A03-NET1: private database client security groups. It
follows ADR-005/006/007/009 and does not add a business microservice.

## Scope and boundaries

StableCoinsRuntimeNetwork creates 14 resources: seven dedicated client security
groups in vpc-0280aee6a1fe315c2 and seven TCP 5432 ingress rules on the accepted
Aurora SG sg-0d2eb79ce52cfc6be. The clients are the six existing backend services
plus migration (a future controlled one-off task, not a persistent service).
Every client group has no inbound rules. Outbound permits only TCP 5432 to that
specific Aurora group and TCP 443 to any IPv4 destination. HTTPS egress supports
private-task ECR/API connections through the existing NAT; it is NOT an AWS-only
or domain-filtering rule. No IPv6 rules, all-port egress, public database ingress,
VPC-wide database access or changes to shared/default security groups are added.

The existing Aurora outbound placeholder stays unchanged. New separately managed
ingress resources add only these seven group references. CloudFormation rollback
or reviewed stack deletion removes the rules/groups created by this stack; no
Retain is used for these stateless access rules. Stack termination protection
prevents accidental deletion. Do not delete attached groups or circumvent task
attachments on cleanup. Changing the DB SG requires explicit source/context review;
guards reject another account, region, VPC or DB group.

No IAM role, policy, credential, task, container image, database user, table,
migration, connection or financial operation is created by this step. Logical DB
ownership remains ADR-007. A network rule permits a path; it does not grant a
password or SQL privilege. Access control and migrations remain subsequent stage
2/3 work. Service-to-service/ALB ports and explicit task attachments remain later
runtime work; these groups alone are insufficient for a running application.

The owner verified the RDS-managed admin secret using describe-secret only:
OwningService=rds, RotationEnabled=true, no DeletedDate. KmsKeyId omission/null
with this API indicates the default aws/secretsmanager key, not plaintext. Do
not retrieve or paste values into chat, .env, Git, command arguments or logs.
Do not grant the administrator secret to ordinary service tasks. No additional
secret access was requested or granted by this network step.

## Ordered CloudShell commands

Run one command at a time and retain actual results. CodeBuild performs validation;
CloudShell performs lightweight CDK synth/diff/deploy with home TMPDIR. No backend
image rebuild or CodeBuild stack redeployment is needed for this IaC change.

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

```bash
aws codebuild start-build --region us-west-2 --project-name stablecoins-test-backend-build --source-version "$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD)" --environment-variables-override "name=EXPECTED_SOURCE_REVISION,value=$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD),type=PLAINTEXT" name=BUILD_MODE,value=validate,type=PLAINTEXT --query 'build.{Id:id,Status:buildStatus,Revision:sourceVersion}' --output json --no-cli-pager
```

```bash
aws codebuild batch-get-builds --region us-west-2 --ids RETURNED_BUILD_ID --query 'builds[].{Status:buildStatus,Phase:currentPhase,Revision:resolvedSourceVersion}' --output json --no-cli-pager
```

Require SUCCEEDED at the expected full revision before deployment. Confirm the
database group remains in the intended VPC. If names already exist or a partial
stack exists, inspect ownership/state instead of deleting or recreating resources.

```bash
aws ec2 describe-security-groups --region us-west-2 --group-ids sg-0d2eb79ce52cfc6be --query 'SecurityGroups[].{Id:GroupId,Vpc:VpcId,Inbound:IpPermissions,Outbound:IpPermissionsEgress}' --output json --no-cli-pager
```

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-network:cdk -- synth StableCoinsRuntimeNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c databaseSecurityGroupId=sg-0d2eb79ce52cfc6be --lookups=false --quiet
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-network:cdk -- diff StableCoinsRuntimeNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c databaseSecurityGroupId=sg-0d2eb79ce52cfc6be --change-set=false
```

Require exactly seven new client SGs and seven specific source-SG PostgreSQL rules
on the intended DB SG. No DB replacement, credential access, task launch or unrelated
network changes. Review the HTTPS egress scope and new private DB ingress before
accepting the CDK security approval prompt. This is access broadening by design.

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run runtime-network:cdk -- deploy StableCoinsRuntimeNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c databaseSecurityGroupId=sg-0d2eb79ce52cfc6be --require-approval broadening --outputs-file cdk.runtime-network.out/deployment-outputs.json
```

```bash
aws cloudformation describe-stacks --region us-west-2 --stack-name StableCoinsRuntimeNetwork --query 'Stacks[0].{Status:StackStatus,Outputs:Outputs}' --output json --no-cli-pager
```

```bash
aws ec2 describe-security-groups --region us-west-2 --filters Name=vpc-id,Values=vpc-0280aee6a1fe315c2 Name=tag:Project,Values=StableCoins --query 'SecurityGroups[].{Name:GroupName,Id:GroupId,Vpc:VpcId,Inbound:IpPermissions,Outbound:IpPermissionsEgress}' --output json --no-cli-pager
```

```bash
aws ec2 describe-security-groups --region us-west-2 --group-ids sg-0d2eb79ce52cfc6be --query 'SecurityGroups[].{Id:GroupId,Inbound:IpPermissions,Outbound:IpPermissionsEgress}' --output json --no-cli-pager
```

Close A03-NET1 only after successful managed validation, expected diff/deployment,
seven exact named groups/rules and actual configuration inspection. Stage 2 stays
IN PROGRESS until IAM/secret delivery/application configuration are deployed and
verified, not just this network subset. Stage 3 requires separate controlled DB
user/migration and TLS connection evidence; a successful port rule is insufficient.

Sources: [SG rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html),
[secret metadata](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_DescribeSecret.html),
[task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html),
[ADR-009](../adr/ADR-009-API-GATEWAY-ALB-FARGATE.md).
