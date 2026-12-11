import * as cdk from 'aws-cdk-lib';
import * as events from 'aws-cdk-lib/aws-events';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { BACKEND_IMAGES } from './container-registry-stack';
import {
  MESSAGING_ACCOUNT, MESSAGING_REGION, MESSAGING_BUS, MESSAGING_CONTRACT,
  MESSAGING_ROUTES, QUEUE_OWNERS, MessagingQueue, messagingQueueName,
  messagingRuleName, queueArn, ruleArn,
} from './testing-messaging-contract';

export interface TestingMessagingProps extends cdk.StackProps {
  targetAccount: string;
  sourceRevision: string;
}

/** Messaging only: no tasks, database mutations, private-chain activation or event publication. */
export class TestingMessagingStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: TestingMessagingProps) {
    if (props.targetAccount !== MESSAGING_ACCOUNT ||
        (props.env?.account && props.env.account !== MESSAGING_ACCOUNT)) throw Error('MESSAGING_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== MESSAGING_REGION) throw Error('MESSAGING_REGION_MISMATCH');
    if (!/^[a-f0-9]{40}$/.test(props.sourceRevision || '')) throw Error('MESSAGING_SOURCE_REVISION_REQUIRED');
    super(scope, id, { ...props, env: { account: MESSAGING_ACCOUNT, region: MESSAGING_REGION },
      analyticsReporting: false, terminationProtection: true,
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');

    const bus = new events.CfnEventBus(this, 'PaymentBus', { name: MESSAGING_BUS });
    bus.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const denyHttp = (resource: string | cdk.IResolvable) => ({
      Sid: 'DenyInsecureTransport', Effect: 'Deny', Principal: '*', Action: 'sqs:*', Resource: resource,
      Condition: { Bool: { 'aws:SecureTransport': 'false' } },
    });
    const eventBridgeSend = (resource: string | cdk.IResolvable, rules: string[]) => ({
      Sid: 'ScopedEventBridgeDelivery', Effect: 'Allow', Principal: { Service: 'events.amazonaws.com' },
      Action: 'sqs:SendMessage', Resource: resource,
      Condition: { ArnEquals: { 'aws:SourceArn': rules }, StringEquals: { 'aws:SourceAccount': MESSAGING_ACCOUNT } },
    });
    const deliveryDlqName = 'stablecoins-testing-eventbridge-delivery-dlq';
    const deliveryDlq = new sqs.CfnQueue(this, 'EventBridgeDeliveryDlq', {
      queueName: deliveryDlqName, sqsManagedSseEnabled: true, messageRetentionPeriod: 1209600,
      redriveAllowPolicy: { redrivePermission: 'denyAll' },
    });
    deliveryDlq.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const deliveryPolicy = new sqs.CfnQueuePolicy(this, 'EventBridgeDeliveryPolicy', {
      queues: [deliveryDlq.ref], policyDocument: { Version: '2012-10-17', Statement: [
        denyHttp(deliveryDlq.attrArn), eventBridgeSend(deliveryDlq.attrArn, MESSAGING_ROUTES.map(route => ruleArn(route.id))),
      ] },
    });
    const queues = {} as Record<MessagingQueue, sqs.CfnQueue>;
    const policies = {} as Record<MessagingQueue, sqs.CfnQueuePolicy>;
    const queueUrls: Record<string, string> = {};
    const environment: Record<string, string> = { EVENTBRIDGE_BUS_NAME: MESSAGING_BUS };
    for (const key of Object.keys(QUEUE_OWNERS) as MessagingQueue[]) {
      const name = messagingQueueName(key);
      const dlq = new sqs.CfnQueue(this, key + 'Dlq', {
        queueName: name.replace(/-queue$/, '-dlq'), sqsManagedSseEnabled: true,
        messageRetentionPeriod: 1209600,
        // Literal source ARN avoids a queue <-> DLQ CloudFormation dependency cycle.
        redriveAllowPolicy: { redrivePermission: 'byQueue', sourceQueueArns: [queueArn(name)] },
      });
      dlq.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      const queue = new sqs.CfnQueue(this, key + 'Queue', {
        queueName: name, sqsManagedSseEnabled: true, visibilityTimeout: 120,
        receiveMessageWaitTimeSeconds: 20,
        messageRetentionPeriod: key === 'routing-decisions' ? 1209600 : key === 'messaging-check' ? 86400 : 345600,
        redrivePolicy: { deadLetterTargetArn: dlq.attrArn, maxReceiveCount: 3 },
      });
      queue.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      queues[key] = queue;
      policies[key] = new sqs.CfnQueuePolicy(this, key + 'DeliveryPolicy', {
        queues: [queue.ref], policyDocument: { Version: '2012-10-17', Statement: [
          denyHttp(queue.attrArn), eventBridgeSend(queue.attrArn,
            MESSAGING_ROUTES.filter(route => route.queues.includes(key)).map(route => ruleArn(route.id))),
        ] },
      });
      new sqs.CfnQueuePolicy(this, key + 'DlqTransportPolicy', {
        queues: [dlq.ref], policyDocument: { Version: '2012-10-17', Statement: [denyHttp(dlq.attrArn)] },
      });
      queueUrls[key] = queue.ref;
      if (key !== 'messaging-check') environment['SQS_' + key.replace(/-/g, '_').toUpperCase() + '_QUEUE_NAME'] = name;
    }
    for (const route of MESSAGING_ROUTES) {
      const rule = new events.CfnRule(this, route.id + 'Rule', {
        name: messagingRuleName(route.id), eventBusName: bus.ref, state: 'ENABLED',
        eventPattern: { source: [route.source], 'detail-type': route.types },
        targets: route.queues.map((key, index) => ({ id: 'Consumer' + index, arn: queues[key].attrArn,
          inputPath: '$.detail', deadLetterConfig: { arn: deliveryDlq.attrArn },
          retryPolicy: { maximumEventAgeInSeconds: 86400, maximumRetryAttempts: 185 } })),
      });
      rule.addDependency(deliveryPolicy);
      for (const key of route.queues) rule.addDependency(policies[key]);
    }
    for (const service of BACKEND_IMAGES) {
      const owned = (Object.keys(QUEUE_OWNERS) as MessagingQueue[]).filter(key => QUEUE_OWNERS[key] === service);
      const statements: object[] = [{ Effect: 'Allow',
        Action: ['sqs:GetQueueUrl', 'sqs:GetQueueAttributes', 'sqs:ReceiveMessage', 'sqs:DeleteMessage', 'sqs:ChangeMessageVisibility'],
        Resource: owned.map(key => queues[key].attrArn) }];
      if (['payment-service', 'compliance-quote-service', 'blockchain-service'].includes(service)) {
        statements.push({ Effect: 'Allow', Action: ['events:PutEvents'], Resource: bus.attrArn,
          Condition: { StringEquals: { 'events:source': 'stablecoins.' + service } } });
      }
      new iam.CfnPolicy(this, service + 'MessagingAccess', {
        policyName: 'StableCoinsTestingMessaging', roles: ['stablecoins-testing-' + service + '-task'],
        policyDocument: { Version: '2012-10-17', Statement: statements },
      });
    }
    new cdk.CfnOutput(this, 'EventBusName', { value: MESSAGING_BUS });
    new cdk.CfnOutput(this, 'EventBusArn', { value: bus.attrArn });
    new cdk.CfnOutput(this, 'QueueUrls', { value: cdk.Fn.toJsonString(queueUrls) });
    new cdk.CfnOutput(this, 'ServiceMessagingEnvironment', { value: JSON.stringify(environment) });
    new cdk.CfnOutput(this, 'DeliveryDlqUrl', { value: deliveryDlq.ref });
    new cdk.CfnOutput(this, 'ProbeQueueUrl', { value: queues['messaging-check'].ref });
    new cdk.CfnOutput(this, 'MessagingContract', { value: MESSAGING_CONTRACT });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
  }
}
