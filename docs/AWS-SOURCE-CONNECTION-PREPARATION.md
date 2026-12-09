# Dedicated StableCoins GitHub connection

Tracking: A01-SOURCE1, prerequisite of A01-BUILD1 in the central backlog.
Target account 640237069320, us-west-2. Owner explicitly requested a new
project connection instead of reusing the unrelated connection in the account.

## Scope

StableCoinsGitHubSource creates one AWS::CodeConnections::Connection named
StableCoins-GitHub, provider GitHub. No IAM grants, tokens, Secrets Manager entries,
CodeBuild projects, webhooks or build starts are created. Caller-credential CDK
deployment preserves the bootstrap role and existing connections. This is a
build-source prerequisite, not an application architecture change.

CloudFormation creates a PENDING connection. Successful deployment is not source
access: a GitHub owner must authorize the installation in the AWS/GitHub consoles.
Use the GitHub account that owns kirankumarns-Cognizant/StableCoins. For a new
installation choose Only select repositories and StableCoins. If an installation
already serves other projects, preserve its existing repository grants; do not
remove them or select All repositories as a shortcut. If installation approval
is required, wait for the appropriate GitHub owner to authorize this repository.
A connection ARN is an identifier, not a GitHub credential. Never paste tokens
into chat, source, CLI arguments, buildspecs or Docker layers.

Retain protects an authorized source connection on stack deletion/replacement;
termination protection is enabled. Removing a stack does not revoke retained
external access. Any later revocation/deletion must be explicit and consider
all consumers. An eventual builder needs separately reviewed scoped permission
to use this connection; none is granted by this stack.

## CloudShell procedure: one command at a time

The last build exhausted the CloudShell root filesystem; no more Docker builds
are planned there. Home storage is separate and still has space for this small
Git pull. If CDK/Git cannot write temporary files, inspect and resolve ephemeral
storage first; do not reset the persistent home or delete project/chain state.
No automatic cleanup or environment reset is performed by this source stack.

```bash
git -C "$HOME/StableCoins-AWS" pull --ff-only origin main
```

```bash
cd "$HOME/StableCoins-AWS/infrastructure" && npx tsc --noEmit
```

```bash
npm test -- --runInBand test/source-connection.test.ts test/container-registry.test.ts test/network-stack.test.ts test/network-bootstrap-access.test.ts test/existing-vpc-network.test.ts test/existing-vpc-preflight.test.ts
```

```bash
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output json --no-cli-pager
```

```bash
npm run source:cdk -- synth StableCoinsGitHubSource -c targetAccount=640237069320 --lookups=false --quiet
```

```bash
npm run source:cdk -- diff StableCoinsGitHubSource -c targetAccount=640237069320 --change-set=false
```

Expected diff: one new dedicated GitHub connection and its ARN output, no IAM
or changes to existing source connections. Review unexpected resources before
proceeding. An existing matching name is a reason to inspect ownership, not delete
or silently import it.

```bash
npm run source:cdk -- deploy StableCoinsGitHubSource -c targetAccount=640237069320 --require-approval broadening --outputs-file cdk.source.out/deployment-outputs.json
```

After successful stack deployment, open the AWS Developer Tools Connections page
in Oregon/us-west-2. Select StableCoins-GitHub and complete its pending-connection
update/authorization flow. Authenticate with the correct GitHub account, choose
or install the app with appropriate repository scope, then finish Connect.
Console labels may vary; use the connection returned by this stack. Do not create
a second connection manually. No browser automation can replace the owner's
GitHub installation authorization here.

```bash
aws codeconnections list-connections --region us-west-2 --provider-type-filter GitHub --query 'Connections[?ConnectionName==`StableCoins-GitHub`].{Name:ConnectionName,Status:ConnectionStatus,Arn:ConnectionArn}' --output table --no-cli-pager
```

Require AVAILABLE before a builder uses the ARN. Availability alone does not prove
permission to fetch this exact repository/revision; verify that in builder source
acceptance. CodeBuild IAM, buildspec, exact-revision builds, ECR pushes/digests and
image scan assessment remain A01-BUILD1 work. Full infrastructure resolution and
dependency audit gaps remain A01-VAL1/A01-SEC1.

Sources: [CloudFormation connection lifecycle](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-codeconnections-connection.html),
[GitHub connections](https://docs.aws.amazon.com/dtconsole/latest/userguide/connections-create-github.html).
