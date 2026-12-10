#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { RuntimeNetworkStack } from '../lib/runtime-network-stack';
const app = new cdk.App();
new RuntimeNetworkStack(app, 'StableCoinsRuntimeNetwork', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  existingVpcId: app.node.tryGetContext('existingVpcId'),
  databaseSecurityGroupId: app.node.tryGetContext('databaseSecurityGroupId'),
  description: 'Dedicated private database client security groups for StableCoins tasks',
});
