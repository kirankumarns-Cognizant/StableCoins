#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { AuroraStack } from '../lib/aurora-stack';
const app = new cdk.App();
new AuroraStack(app, 'StableCoinsTestDatabase', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  existingVpcId: app.node.tryGetContext('existingVpcId'),
  description: 'Isolated StableCoins Aurora PostgreSQL database foundation',
});
