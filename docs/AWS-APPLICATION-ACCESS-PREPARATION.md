# AWS application access preparation

Tracked by A03-WEB1, coordinated with A03-RUN1, in the central backlog. Follow
ADR-006/009 and the SOP. This is source preparation, not deployed acceptance.
The existing six services are running and healthy at image source
cf820760766e88553dc9fbad0c7045c339805d31. Preserve those six scanned digests.
No payment-flow, execution, testnet, Besu, issuer, routing-agent, migration or
customer-membership setting is changed by access infrastructure.

## Deployment boundaries

1. Validate the new infrastructure source in the existing CodeBuild project.
   No backend image publication is required: the six task definitions are
   unchanged. Keep the infrastructure checkout revision separate from the
   application's accepted sourceRevision and existing image manifest.
2. Update StableCoinsTestServices with explicit regional API access. This adds
   an internal ALB, five IP target groups, exact SG rules, VPC Link, HTTP API,
   JWT authorizer, route, throttled default stage and retained 14-day access log.
   The five API services attach to target groups and may undergo rolling
   replacement of their tasks. Visa stays private and unregistered with ALB.
3. Use the resulting actual RegionalApiUrl to synthesize the separate
   StableCoinsTestWeb edge stack. CloudFront's WAF must be managed in us-east-1;
   this stack contains only static frontend/edge resources, not another VPC,
   database or backend. Its retained, versioned S3 bucket is also in us-east-1.
4. Prepare and explicitly publish the React build with the actual CloudFront
   URL, adding the callback/logout URLs to the existing public Cognito client.
   Preserve existing Codespaces URLs and all recognized client settings.
5. Verify browser login, invalid/expired/missing-token rejection, customer and
   role boundaries, routes, target health and required runtime functionality.
   Keep A03-RUN1 open for coordinated workflow activation and connected checks.

The public API endpoint requires Cognito JWT signatures/issuer/client and at
least one allowed access-token scope. Application authorization remains active.
No unauthenticated API health route or wildcard CORS is added. CloudFront uses
same-origin /api/* requests and forwards Authorization, Idempotency-Key and
correlation headers without caching API responses. The API Gateway regional
execute-api endpoint remains reachable with valid JWTs directly: CloudFront WAF
does not protect that alternate hostname. Review this boundary before accepting
edge-only ingress; no claim of origin bypass prevention is made here.

S3 is private, encrypted, versioned and retained. OAC permits only the exact
CloudFront distribution; TLS is mandatory. WAF applies managed common/reputation
rules and an IP rate rule to CloudFront. Sampled requests are disabled; API access
logs omit tokens, request bodies, identities and payment IDs. React root and
/auth/callback rewrite to index.html only on the static behavior. API 401/403/404
responses are never converted into successful SPA responses.

The existing Cognito pool/client are referenced, not adopted into CloudFormation.
The helper fails closed on confidential clients, unexpected client IDs, unknown
client fields or changed prepared assets. It never obtains the service-client
credential. AWS user provisioning, membership/roles and workflow capability
activation remain separate A03-WEB1/A03-RUN1 acceptance, not implicit seeding.

## Regional review and deployment

Use ordinary persistent CloudShell. Ensure the account is 640237069320 and the
new exact infrastructure checkout passed managed validation. Keep the existing
runtime-release.cf820760766e88553dc9fbad0c7045c339805d31.json file. Do not rerun
database initialization or recreate messaging. Review before deployment:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run services:cdk -- diff StableCoinsTestServices \
  -c targetAccount=640237069320 \
  -c sourceRevision=cf820760766e88553dc9fbad0c7045c339805d31 \
  -c imageManifest=runtime-release.cf820760766e88553dc9fbad0c7045c339805d31.json \
  -c workloadState=running \
  -c activationConfirmation=stablecoins-testing-cluster \
  -c apiAccess=regional \
  -c accessConfirmation=stablecoins-testing-cluster \
  --change-set=false
```

Expect added access infrastructure and load-balancer bindings/grace periods on
five services, with unchanged task definitions, images, desired counts and Visa
service. Default ALB response is 404. Specific nested ledger/reconciliation paths
take priority over the general payments path; quote paths currently have no
implemented business controller and may legitimately return 404. No synthetic
quote endpoint is introduced.

After review use the same contexts with deploy, --require-approval broadening
(or never only for an already-reviewed identical diff), and --outputs-file
cdk.services.out/deployment-outputs.json. Chain describe-stacks and exact-six
describe-services status. Read-only describe-target-health must report healthy
on all five target groups. A failed command must not trigger another build or
deployment automatically. Future service deployments must retain apiAccess and
accessConfirmation; omitting access mode would plan removal of this slice.

## Edge review and deployment

Replace the API URL below with the actual RegionalApiUrl output, without a
trailing slash. A synthetic URL is only for local synthesis, never deployment.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run web:cdk -- synth StableCoinsTestWeb \
  -c targetAccount=640237069320 \
  -c regionalApiUrl=https://ACTUAL_API_ID.execute-api.us-west-2.amazonaws.com \
  --lookups=false --quiet
```

Review the synthesized edge template and its us-east-1 target before applying.
This small, asset-free CDK template can be deployed through CloudFormation CLI
without bootstrapping another regional CDK asset bucket. If the stack exists,
review its change set rather than treating mere existence as desired state:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
aws cloudformation deploy \
  --region us-east-1 \
  --stack-name StableCoinsTestWeb \
  --template-file cdk.web.out/StableCoinsTestWeb.template.json \
  --tags Project=StableCoins Environment=test \
  --no-fail-on-empty-changeset \
  --no-execute-changeset \
  --no-cli-pager
```

Inspect that exact change set, then execute it and check its stack status. Record
its change-set ID rather than starting another on rerun. Enable stack termination
protection explicitly after creation when using CloudFormation CLI; CDK's app
setting alone does not enable it through a raw template deployment. Existing
name collisions, permission errors or missing edge support require review, not
deletion or broad permissions. Frontend hosting/ALB/WAF create ongoing charges;
stopping the six ECS services does not remove those charges.

## Prepare and publish the frontend

Run in ordinary Linux CloudShell, with Node >=22.18. The helper uses the exact
Git checkout and real completed edge outputs, runs npm ci/test/lint/build, then
records a content-hash manifest. It does not upload assets or change Cognito in
prepare mode. Build/test failure stops the operation.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run web:release -- prepare "$(git rev-parse HEAD)"
```

Review the intended callback and prepared release before explicit publication:

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run web:release -- publish "$(git rev-parse HEAD)"
```

Publication verifies hashes, preserves prior Cognito callbacks/settings, uploads
hashed assets before index.html, retains old assets for open tabs and requests
an idempotent invalidation keyed by exact source revision. No sync --delete,
credential files, service secrets, database reset or business transactions.
An existing different manifest is refused; do not delete it to bypass a mismatch.
Check the returned exact invalidation ID with get-invalidation, then browser
login/callback and API authorization. A public sign-in shell is not evidence that
all feature modules are implemented, enabled or accepted.

Sources: AWS HTTP API private integrations and JWT-authorizer documentation;
CloudFront OAC and managed origin-request policy documentation. ADR-009's older
statement that this HTTP API ALB path needs a VPC endpoint service is inaccurate:
the reviewed integration uses a VPC Link directly to the ALB listener ARN, with
no PrivateLink endpoint service or NLB. The accepted topology is preserved.
