#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { NetworkBootstrapAccessStack } from '../lib/network-bootstrap-access-stack';

const app = new cdk.App();
const targetAccount = app.node.tryGetContext('targetAccount');
if (typeof targetAccount !== 'string') throw new Error('Supply -c targetAccount=ACCOUNT');
new NetworkBootstrapAccessStack(app, 'StableCoinsBootstrapVersionAccess', {
  targetAccount, terminationProtection: true,
  description: 'Scoped CDK bootstrap-version parameter read for network CloudFormation execution',
});
