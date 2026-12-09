# AWS test network preparation

Tracking: A01-N1 in the [central backlog](40-IMPLEMENTATION-BACKLOG.md).
Target: us-west-2, accepted Fargate/Aurora architecture with Besu EC2 separate.

## Current boundary

Owner supplied successful CDK bootstrapping on 9 December 2026 using the pinned
CLI 2.1021.0 and initial AmazonVPCFullAccess execution policy. That policy grants
account-wide VPC administration, not a resource-scoped application deployment role.
The original stack failed on EIP quota; the owner subsequently created a bare VPC.
Use the existing-VPC section at the end for the current path. No application/Besu
deployment has been observed. Existing shared VPCs
remain unchanged. The operator's identity permissions do not override SCPs.

The owner set USD 2000/month as the maximum test budget. This is a ceiling, not
an estimate or a spending target. Account-wide billing controls belong to the
managed-account team; the owner explicitly authorized the dedicated VPC deployment
under delegated access. Do not make account-wide budget creation a prerequisite
for this network stage. Budget notifications are delayed and are not a hard
spending cap. An account-wide budget includes existing workloads; project-specific
tracking requires activated cost allocation tags and tagged billable resources.

## Bootstrap version read prerequisite and recovery

The first live network deployment on 9 December 2026 failed while CloudFormation
was creating the change set: the bootstrap execution role had AmazonVPCFullAccess
but lacked ssm:GetParameters on /cdk-bootstrap/hnb659fds/version. Successful
bootstrapping and operator access do not prove that the execution role has every
template prerequisite. Do not delete CDKToolkit or grant broad administrator/SSM
access to work around this failure.

The separate StableCoinsBootstrapVersionAccess CDK stack attaches the inline
StableCoinsBootstrapVersionRead policy to the standard hnb659fds CloudFormation
execution role in the selected account/us-west-2. It grants only ssm:GetParameter
and ssm:GetParameters on that one bootstrap-version parameter. It does not change
the VPC policy, other roles, secret parameters or the network template. Its
CliCredentialsStackSynthesizer uses caller credentials and existing bootstrap
artifact storage, without assuming the broken role or adding a bootstrap-version
parameter dependency, so it can repair the missing prerequisite.

Pull the published fix and run from infrastructure in the dedicated CloudShell
checkout. Use the verified account as targetAccount; do not use placeholder IDs.

```bash
git pull --ff-only origin main &&
npx tsc --noEmit &&
npm test -- --runInBand test/network-bootstrap-access.test.ts test/network-stack.test.ts
```

```bash
STABLECOINS_AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text) &&
npm run network-access:cdk -- diff StableCoinsBootstrapVersionAccess \
  -c "targetAccount=$STABLECOINS_AWS_ACCOUNT" --change-set=false &&
npm run network-access:cdk -- deploy StableCoinsBootstrapVersionAccess \
  -c "targetAccount=$STABLECOINS_AWS_ACCOUNT" --require-approval broadening
```

Review the IAM prompt: the only grant is those two read actions on the exact
version parameter for the existing bootstrap execution role. The repair stack
uses the caller's IAM permissions; it does not assume that broken execution role.
After repair, inspect the failed network stack's actual status before retrying:

```bash
aws cloudformation describe-stacks --region us-west-2 \
  --stack-name StableCoinsTestNetwork \
  --query 'Stacks[0].{Status:StackStatus,Reason:StackStatusReason}' --output json
```

A change-set validation error does not by itself establish what stack record or
resources remain. Preserve state and supply the status/error rather than deleting
a stack or blindly repeating setup. After an expected repair completion and
deployable network state, retry only the original network deployment command.
Keep the access policy until dependent stack updates/deletion are finished;
destroying the access stack removes the added read permission.

## Network code

Use the dedicated bin/network.ts entry point. The existing messaging and recovery
entry points are separate; their deployment does not create this network.
The additive stack creates a new VPC with DNS support and six /24 subnets across
us-west-2a and us-west-2b: Public, Application and Data in each AZ.

NAT count must be explicitly supplied as 0, 1 or 2. Zero leaves Application and
Data isolated; it is a foundation only, not a working internet-connected service
environment. One provides Application egress through a shared NAT gateway with
an AZ dependency and possible cross-AZ traffic charges; two places NAT in both
AZs. Data subnets have no default internet route in all modes. Automatic public
IPv4 assignment is disabled in all subnets. No workloads or security group ingress
are added; the AWS default security group exists and must not be used by later
workloads. Flow logging, cost estimation, scoped deployment/task roles and service
connectivity validation remain tracked under A01-N1/A01/A03.

The VPC CIDR must be a canonical private IPv4 /16. 10.80.0.0/16 was used only for
permission and synthesis tests and is the proposed isolated deployment range; it
does not overlap the three VPC ranges supplied by the owner. This is not an IPAM
or corporate-network audit. This stack neither migrates Codespaces state nor deploys
contracts. Retained-state migration versus a fresh AWS test environment remains
an explicit decision before database/chain setup.

## Local validation and template review

From infrastructure, with the locked dependencies installed:

```bash
npx tsc --noEmit
npx jest --runInBand test/network-stack.test.ts
npx cdk synth StableCoinsTestNetwork \
  --app "npx ts-node --prefer-ts-exts bin/network.ts" \
  -c targetAccount=123456789012 \
  -c vpcCidr=10.80.0.0/16 -c natGateways=1 \
  --lookups=false --output cdk.network.out
```

The account above is deliberately a test account placeholder. Synthesis creates
local templates only. Do not deploy with that value or infer AWS acceptance from
unit tests. Deployment commands must use the published tested revision, verified
target account, approved CIDR/NAT choice and reviewed diff/cost estimate.

## GitHub to CloudShell deployment

Use the published network revision; do not paste source files into CloudShell.
Clone the repository once, or pull the existing dedicated checkout without
discarding local changes. Record the displayed revision before running commands.

```bash
if [ -d "$HOME/StableCoins-AWS/.git" ]; then
  git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
else
  git clone https://github.com/kirankumarns-Cognizant/StableCoins.git "$HOME/StableCoins-AWS"
fi &&
cd "$HOME/StableCoins-AWS/infrastructure" &&
git log -1 --oneline &&
npm ci &&
npx tsc --noEmit &&
npm test -- --runInBand test/network-stack.test.ts
```

Stop if any command fails. If private repository authentication is needed, use
the approved GitHub login method; do not paste credentials into chat or source.
Select the verified account and retain the explicit region in the CDK stack:

```bash
export AWS_REGION=us-west-2
export AWS_DEFAULT_REGION=us-west-2
export AWS_PAGER=""
STABLECOINS_AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text) &&
network_args=(-c "targetAccount=$STABLECOINS_AWS_ACCOUNT" -c vpcCidr=10.80.0.0/16 -c natGateways=1) &&
npm run network:cdk -- synth StableCoinsTestNetwork "${network_args[@]}" --lookups=false --quiet &&
npm run network:cdk -- diff StableCoinsTestNetwork "${network_args[@]}" --change-set=false
```

The diff must be limited to the new StableCoinsTestNetwork stack. It must not
modify existing shared VPCs. One NAT gateway and its public IPv4 have recurring
hourly charges plus applicable processing/transfer charges; no claim of a free
network or full-project cost estimate is made. The owner authorized this network
stage; application compute, Aurora and Besu sizing/estimation are separate.
Deploy in the same shell after a successful expected diff:

```bash
npm run network:cdk -- deploy StableCoinsTestNetwork "${network_args[@]}" \
  --require-approval broadening --outputs-file cdk.network.out/deployment-outputs.json
```

Keep the deployed VPC and subnet outputs. Expected infrastructure: one new VPC,
six subnets, one Internet Gateway, one NAT gateway with EIP, six subnet route table
associations, public default routes, two application NAT default routes, and no
Data default route. Expected stack status: CREATE_COMPLETE or UPDATE_COMPLETE.
No deployment success is established until owner supplies the actual output.
Do not run the original InfrastructureStack entry point as a replacement.

For teardown of this network only, first inventory and remove its dependent
workloads through their owning stacks, review `cdk diff`, explicitly disable this
stack's termination protection and use the same entry point with `destroy`.
Do not delete shared VPCs, CDKToolkit, retained chain state or financial records.
Stopping applications alone does not stop NAT/public-IP charges.

Sources: [CDK VPC](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ec2.Vpc.html),
[VPC pricing](https://aws.amazon.com/vpc/pricing/),
[AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html),
[issuer environment preparation](AWS-ISSUER-ENVIRONMENT-PREPARATION.md).

## Existing owner-created VPC: current deployment path (9 December 2026)

Use this path instead of the new-VPC commands above. The owner created
stablecoins-vpc, vpc-0280aee6a1fe315c2, 10.1.0.0/16 in account 640237069320,
us-west-2. Observed: available, no subnets or attached IGW/NAT; DNS resolution on,
then hostname enable command succeeded. Effective EIP quota is now six with five
allocations. Regional block-ingress is managed by an organization declarative
policy. It permits NAT egress; do not change that policy. Public application
access remains a later A01 design/acceptance item. No exception is provisioned.

The new network-existing:cdk entry point deploys StableCoinsExistingVpcNetwork.
It creates children only; it does not import, recreate, rename or take ownership
of the VPC, main route table, default SG, ACL, DNS or organization settings.
It is pinned to this observed account/VPC/CIDR. Six /24 ranges are 10.1.0.0/24
and 10.1.1.0/24 (Public), 10.1.2.0/24 and 10.1.3.0/24 (Application),
10.1.4.0/24 and 10.1.5.0/24 (Data), across us-west-2a/b. Each has its own
route table. Public routes use one IGW; both application routes use one NAT
in AZ a; Data has only local routing. Automatic public IP assignment is off.
One NAT has an AZ dependency and cross-AZ charges may apply. NAT, its public IPv4,
and traffic incur charges even without application workloads.

Initial preflight is read-only and fails on wrong identity/CIDR/DNS, existing
subnets/IGW or exhausted EIP capacity. It is for first creation only; after a
partial deployment inspect CloudFormation resources instead of trying to empty
the VPC. Capacity can change between preflight and deployment. CloudFormation
rollbacks and default ACL/SG behavior do not establish service connectivity.
The prior StableCoinsTestNetwork ROLLBACK_COMPLETE record is a separate stack;
do not deploy it again or delete it as part of this path. No dependencies on it
are created. Inventory/cleanup of its record remains separate A01-N1-EIP work.

Run the following commands one at a time from the dedicated CloudShell checkout,
after pulling the published revision and verifying the account:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && git pull --ff-only origin main && git log -1 --oneline
```

```bash
npx tsc --noEmit && npm test -- --runInBand test/network-stack.test.ts test/network-bootstrap-access.test.ts test/existing-vpc-network.test.ts test/existing-vpc-preflight.test.ts
```

```bash
npm run network-existing:preflight
```

```bash
npm run network-existing:cdk -- synth StableCoinsExistingVpcNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c vpcCidr=10.1.0.0/16 --lookups=false --quiet
```

```bash
npm run network-existing:cdk -- diff StableCoinsExistingVpcNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c vpcCidr=10.1.0.0/16 --change-set=false
```

Expected diff: only the new child-resource stack, six subnets/tables/associations,
one IGW/attachment, one EIP/NAT, two public and two application default routes.
There must be no VPC resource, IAM/policy change or modification to shared VPCs.
After reviewing this diff:

```bash
npm run network-existing:cdk -- deploy StableCoinsExistingVpcNetwork -c targetAccount=640237069320 -c existingVpcId=vpc-0280aee6a1fe315c2 -c vpcCidr=10.1.0.0/16 --require-approval broadening --outputs-file cdk.existing-network.out/deployment-outputs.json
```

```bash
aws cloudformation describe-stacks --region us-west-2 --stack-name StableCoinsExistingVpcNetwork --query 'Stacks[0].{Status:StackStatus,Outputs:Outputs}' --output json
```

Require CREATE_COMPLETE and route/subnet evidence before application deployment.
For updates, retain these exact inputs and inspect diff, not the empty-VPC initial
preflight. Teardown requires reviewing dependent workloads, explicitly disabling
this child stack's termination protection, and destroying only this stack with
this entry point. The external VPC is not removed, but child network destruction
interrupts its dependent workloads. Preserve financial/chain state and shared
account resources. Existing A01-VAL1/A01-SEC1 test/dependency gaps remain open.

Sources: [VPC BPA modes](https://docs.aws.amazon.com/vpc/latest/userguide/security-vpc-bpa.html),
[CDK CloudFormation resources](https://docs.aws.amazon.com/cdk/v2/guide/constructs.html).
