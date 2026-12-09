#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BackendBuildStack } from '../lib/backend-build-stack';
const app = new cdk.App();
new BackendBuildStack(app, 'StableCoinsBackendBuild', {
  targetAccount: app.node.tryGetContext('targetAccount'), terminationProtection: true,
  description: 'On-demand StableCoins validation and six-service image builder with scoped IAM',
});
