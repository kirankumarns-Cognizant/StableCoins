# Dedicated AWS testing messaging

Tracked by A03-MSG1 in the central implementation backlog. Stage 3 database
initialization is accepted; stage 4 messaging is IN PROGRESS until AWS deployment
and connected acceptance. Preparing or publishing this code does not deploy it.

## Scope

Deploy only StableCoinsTestMessaging in account 640237069320 / us-west-2, using
the caller-credential CDK synthesizer. The existing CDK bootstrap execution role
is VPC-scoped; do not broaden it for this stack. The stack guards its target and
requires an exact sourceRevision context. It starts no service, migration,
payment, blockchain transaction, issuer operation or scheduled job.

The dedicated bus is stablecoins-testing-payment-bus. Queue names use
stablecoins-testing-<contract>-queue, with matching -dlq names. Runtime task
configuration will consume the exported name bindings in stage 2/5; this stack
does not change existing application/local defaults or enable features.

| Resource | Count / purpose |
| --- | --- |
| EventBridge bus | 1 dedicated testing bus |
| Business/audit queues | 16 existing contract destinations |
| Diagnostic queue | 1 isolated infrastructure-only delivery check |
| Consumer DLQs | 17, one per destination, maxReceiveCount=3 |
| EventBridge delivery DLQ | 1, for failures before reaching a target queue |
| Rules | 15 existing default business routes plus 1 diagnostic route |
| Queue policies | 35, TLS-only transport and exact EventBridge rule delivery grants |
| IAM policies | 6 policies attached to existing service task roles; no new roles |

There are 93 resources in total. Queues use SQS managed encryption, standard
delivery, 120-second visibility and 20-second long polling. Business messages
normally retain for four days, audit notifications for fourteen days, and
diagnostics for one day. DLQs retain for fourteen days. The audit queue already
uses the SQS maximum retention; its paired DLQ cannot have a longer maximum.
Each consumer DLQ permits redrive only from its corresponding source queue.
EventBridge retries target delivery for up to one day / 185 attempts and uses a
separate delivery DLQ. Queue/bus resources are retained on removal and the stack
has termination protection; retention is not a backup or an indefinite archive.

Source/type routing and $.detail delivery match the accepted existing default
InfrastructureStack, with a test comparing synthesized routes directly. Separate
fanout destinations preserve owner processing and idempotency. The original
stack is unchanged. Private Besu funding/issuer routes are deliberately outside
this default/public contract deployment and remain stage 7 work.

## Existing role boundaries

| Consumer | Queue contracts |
| --- | --- |
| payment-service | compliance-completed |
| compliance-quote-service | payment-created, flow-quote, flow-validation |
| blockchain-service | flow-treasury, flow-reservation, flow-submission |
| settlement-ledger-service | ledger-funding, blockchain-submitted, blockchain-confirmed, receipt-observed, settlement-requested, ledger-payout |
| reconciliation-service | reconciliation-requested |
| visa-simulator | visa-payout |
| Operator only | routing-decisions audit notifications and messaging-check diagnostic |

Consumers receive GetQueueUrl/GetQueueAttributes/ReceiveMessage/DeleteMessage/
ChangeMessageVisibility on their exact owner queues. They cannot create queues,
purge queues, read DLQs or send directly to SQS. Only the existing payment,
compliance and blockchain task roles receive PutEvents on this bus, each with
an exact events:source condition matching its service. Other task and execution
role grants, trusts, secrets and database permissions remain unchanged. Configure
listeners to use the exported queue names; do not grant queue creation to work
around missing bindings.

## Validation and deployment

Pull the published exact revision into the ordinary persistent CloudShell
checkout and run the existing CodeBuild project in validate mode, matching
source-version and EXPECTED_SOURCE_REVISION. The build includes messaging tests
as well as existing infrastructure and Java/PostgreSQL gates. No application
Docker rebuild or image publication is required for this infrastructure change.

After managed validation succeeds, review synthesis/diff using the same exact
source revision. The placeholder below must be replaced; the source guard rejects
ambiguous or missing revisions.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
TMPDIR="$HOME/.stablecoins-tmp" npm run messaging:cdk -- diff StableCoinsTestMessaging \
  -c targetAccount=640237069320 \
  -c sourceRevision=REPLACE_WITH_FULL_PUBLISHED_SHA \
  --change-set=false
```

Expect only the resource types/counts above and scoped policies on the six named
existing task roles. Review the actual security diff. Do not deploy the broad
legacy/default stack or change existing account resources to match these names.
Use deploy with the reviewed contexts and --require-approval broadening, and
write outputs to cdk.messaging.out/deployment-outputs.json. Follow it with a
describe-stacks status/output check. Repeated deploy reconciles the same stack;
it is not an instruction to recreate retained resources after a failed deletion.

## Connected diagnostic and acceptance

The versioned helper has two explicit modes. Metadata inspection makes no
changes. It verifies the exact account, completed stack/source/contract, dedicated
bus, 16-rule inventory, strict source/type shapes, isolated diagnostic target,
queue encryption/redrive and the probe's restricted delivery/TLS policy.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run messaging:check -- inspect REPLACE_WITH_FULL_PUBLISHED_SHA
```

The probe publishes one non-business infrastructure diagnostic to the diagnostic
source/type only. Its small diagnostic schema is separate from the ordinary
payment event envelope and contains no payment, amount, identity, wallet or
secret. No application consumes this queue. It receives from that queue only
and acknowledges only its own matching probe ID, without purging queues or
touching business messages.

```bash
cd "$HOME/StableCoins-AWS/infrastructure" &&
npm run messaging:check -- probe REPLACE_WITH_FULL_PUBLISHED_SHA delivery-1
```

The same command is its progress/status check. It records send intent before
PutEvents in a non-secret home JSON file keyed by revision/attempt, so reruns
never implicitly resubmit after an ambiguous request. PASSED records are reused;
WAITING records poll for the same probe. Failed or ambiguous requests require
inspection before choosing a distinct explicit attempt. Use the ordinary
persistent CloudShell home; a VPC environment's ephemeral home is unsuitable for
preserving this operation identity. Do not delete a record just to force a retry.

Expected final status: MESSAGING_PROBE_PASSED. This proves the operator's
EventBridge-to-SQS diagnostic lane, not live service-role publishing/consumption
or a financial journey. Stage 4 closure additionally requires observed business
rule/target bindings, queue/DLQ encryption/retention/redrive/transport settings
and the six exact runtime policies; record those checks under A03-MSG1. Stage 5
must test the actual running services' identities/configuration and processing.

Sources: ADR-004; docs/11-EVENT-CATALOG.md; existing Java SQS listeners and
InfrastructureStack; [EventBridge queue policies](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-use-resource-based.html);
[EventBridge delivery DLQs](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rule-dlq.html);
[SQS DLQs and retention](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html);
[EventBridge IAM conditions](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-use-conditions.html).
