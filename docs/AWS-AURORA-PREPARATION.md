# AWS Aurora PostgreSQL preparation

Tracks A01-DB1 under A01/A03. Implements ADR-005 and ADR-007: one operational
PostgreSQL database/shared schema with logical service table ownership.

## Reviewed scope

Owner observed Aurora PostgreSQL 16.15 available in us-west-2 with
ServerlessV2FeaturesSupport MinCapacity=0/MaxCapacity=384. It is orderable as
db.serverless. Existing database-1/database-2 and Neptune clusters are unrelated
inventory and must remain untouched. No retained Codespaces database is migrated
or reset by this new AWS foundation.

StableCoinsTestDatabase creates six resources:

- Aurora PostgreSQL cluster stablecoins-testing-db, database stablecoins, port 5432.
- One private db.serverless writer, stablecoins-testing-db-writer; no reader.
- DB subnet group using only subnet-0e28de4f4a298b992 and subnet-0e57dc4810e2b1967.
- Dedicated DB security group in vpc-0280aee6a1fe315c2, with no client ingress.
- PostgreSQL 16 cluster parameter group forcing TLS with rds.force_ssl=1.
- PostgreSQL CloudWatch log group, retained with 14-day log expiry.

The security group's CDK deny-outbound placeholder is an ICMP rule for
255.255.255.255/32; it suppresses AWS's default allow-all egress. It is not an
application access rule. Later reviewed service-specific security-group ingress
must permit private PostgreSQL connections before a database client can connect.
No VPC, subnet, route, NAT, ECS task or IAM policy is created/modified here.

RDS generates the stablecoins_admin master password and manages it in Secrets
Manager; values never enter CDK source, templates, outputs or shell arguments.
Storage uses RDS's default regional KMS encryption key, and the secret uses the
Secrets Manager KMS key. Outputs expose only identifiers, endpoint, SG ID and
secret ARN. RDS manages/rotates the secret; do not alter or print its value. Later
application/migration roles, secret delivery and least-privileged database users
remain A03 work; do not grant every service the administrative credential.
Caller credentials deploy this bounded stack without broadening the bootstrap
execution role. Organization policy may still deny required RDS/secret/KMS actions;
report actual denials rather than adding broad policies.

## Capacity, costs and retention

One writer scales from 0 to 2 ACU and can auto-pause after 900 idle seconds. The
minimum of zero permits pausing; it does not guarantee it. Connections (including
idle application pool connections) and unsupported feature combinations can keep
it awake. Resume adds latency; later service startup/pool/timeouts need connected
acceptance. The max is a per-instance compute ceiling, not a USD budget cap.
Storage, I/O, backups beyond allowances, logs, secret management and existing NAT
can still cost money while compute is paused. The owner's USD 2,000 monthly total
budget remains a separate operating constraint. This does not implement billing
alerts or automatic spending shutdowns.

One writer has no reader failover target; do not claim application compute HA from
the two-subnet group. Backups retain seven days; storage and secret contents are
not exported by this stack. Cluster deletion protection, stack termination
protection and Retain policies protect all six resources on deletion/replacement.
Retained database resources can continue accruing charges after stack removal;
cleanup requires explicit state review, backup and owner direction. RDS-managed
secret lifecycle follows its cluster. No automated destructive cleanup is provided.
Minor engine upgrades are disabled to preserve the reviewed 16.15 selection;
subsequent patch review/maintenance remains required under A01-DB1/A03.

## Ordered CloudShell procedure

Issue one command at a time. Start with GitHub-published code and run validation
in the existing CodeBuild project; no image rebuild is needed for this IaC change.

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

```bash
aws codebuild start-build --region us-west-2 --project-name stablecoins-test-backend-build --source-version "$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD)" --environment-variables-override "name=EXPECTED_SOURCE_REVISION,value=$(git -C "$HOME/StableCoins-AWS" rev-parse HEAD),type=PLAINTEXT" name=BUILD_MODE,value=validate,type=PLAINTEXT --query 'build.{Id:id,Status:buildStatus,Revision:sourceVersion}' --output json --no-cli-pager
```

```bash
aws codebuild batch-get-builds --region us-west-2 --ids RETURNED_BUILD_ID --query 'builds[].{Status:buildStatus,Phase:currentPhase,Revision:resolvedSourceVersion}' --output json --no-cli-pager
```

Require SUCCEEDED at the expected full revision. Recheck the exact subnet metadata
before deployment; both must be available in the intended VPC, in us-west-2a/b,
with public IP auto-assignment disabled. Their accepted dedicated route tables
must remain local-only (no default route). Inspect any drift rather than modify
another project's resources or route the data subnets through NAT.

```bash
aws ec2 describe-subnets --region us-west-2 --subnet-ids subnet-0e28de4f4a298b992 subnet-0e57dc4810e2b1967 --query 'Subnets[].{Id:SubnetId,Vpc:VpcId,AZ:AvailabilityZone,State:State,AutoPublicIP:MapPublicIpOnLaunch}' --output table --no-cli-pager
```

```bash
aws ec2 describe-route-tables --region us-west-2 --filters Name=association.subnet-id,Values=subnet-0e28de4f4a298b992,subnet-0e57dc4810e2b1967 --query 'RouteTables[].{Id:RouteTableId,Subnets:Associations[].SubnetId,Routes:Routes}' --output json --no-cli-pager
```

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && TMPDIR="$HOME/.stablecoins-tmp" npm run database:cdk -- synth StableCoinsTestDatabase -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 --lookups=false --quiet
```

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run database:cdk -- diff StableCoinsTestDatabase -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 --change-set=false
```

Require the six resources above, expected scaling/retention/credentials settings
and no changes to existing databases. RDS creates/manages the admin secret even
though no separate secret resource appears in the template. Database deployment
is billable. If names already exist or policy denies creation, preserve state and
inspect ownership/error details instead of deleting resources or resetting keys.

```bash
TMPDIR="$HOME/.stablecoins-tmp" npm run database:cdk -- deploy StableCoinsTestDatabase -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 --require-approval broadening --outputs-file cdk.database.out/deployment-outputs.json
```

```bash
aws rds describe-db-clusters --region us-west-2 --db-cluster-identifier stablecoins-testing-db --query 'DBClusters[].{Name:DBClusterIdentifier,Status:Status,Engine:Engine,Version:EngineVersion,Database:DatabaseName,Port:Port,SubnetGroup:DBSubnetGroup,SecurityGroups:VpcSecurityGroups,Encrypted:StorageEncrypted,Protected:DeletionProtection,Backups:BackupRetentionPeriod,Scaling:ServerlessV2ScalingConfiguration,Members:DBClusterMembers,MasterSecret:MasterUserSecret}' --output json --no-cli-pager
```

```bash
aws rds describe-db-instances --region us-west-2 --db-instance-identifier stablecoins-testing-db-writer --query 'DBInstances[].{Name:DBInstanceIdentifier,Status:DBInstanceStatus,Class:DBInstanceClass,Version:EngineVersion,Public:PubliclyAccessible,SubnetGroup:DBSubnetGroup.DBSubnetGroupName,Vpc:DBSubnetGroup.VpcId,Encrypted:StorageEncrypted}' --output json --no-cli-pager
```

Require exact identifiers, intended VPC/subnets, private writer, encryption,
managed secret status, protection, configured scaling and successful creation.
This is infrastructure acceptance only: no client SG access, application DB users,
Flyway migrations, transaction tests, restore rehearsal or service connection has
been performed. Never infer posted accounting correctness from a healthy cluster.

Sources: [ADR-005](../adr/ADR-005-AURORA.md),
[ADR-007](../adr/ADR-007-SHARED-SCHEMA-LOGICAL-OWNERSHIP.md),
[Aurora auto-pause](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html),
[RDS-managed credentials](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/rds-secrets-manager.html),
[CloudFormation database cluster](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-rds-dbcluster.html).
