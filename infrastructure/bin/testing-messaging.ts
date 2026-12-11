import * as cdk from 'aws-cdk-lib';
import { TestingMessagingStack } from '../lib/testing-messaging-stack';
const app = new cdk.App();
new TestingMessagingStack(app, 'StableCoinsTestMessaging', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'),
  description: 'Dedicated StableCoins testing EventBridge/SQS routing and scoped existing ECS task permissions',
});
