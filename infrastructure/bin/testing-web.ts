import * as cdk from 'aws-cdk-lib';
import { TestingWebStack } from '../lib/testing-web-stack';
const app = new cdk.App();
new TestingWebStack(app, 'StableCoinsTestWeb', {
  targetAccount: app.node.tryGetContext('targetAccount'), regionalApiUrl: app.node.tryGetContext('regionalApiUrl'),
  description: 'StableCoins testing private frontend assets and CloudFront WAF edge',
});
