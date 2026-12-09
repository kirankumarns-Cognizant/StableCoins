#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { ContainerRegistryStack } from '../lib/container-registry-stack';

const app = new cdk.App();
new ContainerRegistryStack(app, 'StableCoinsTestRegistry', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  terminationProtection: true,
  description: 'Private retained image repositories for the six StableCoins test backend services',
});
