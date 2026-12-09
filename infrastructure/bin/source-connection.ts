#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { SourceConnectionStack } from '../lib/source-connection-stack';
const app = new cdk.App();
new SourceConnectionStack(app, 'StableCoinsGitHubSource', {
  targetAccount: app.node.tryGetContext('targetAccount'), terminationProtection: true,
  description: 'Dedicated StableCoins GitHub connection; console authorization required',
});
