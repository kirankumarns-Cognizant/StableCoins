#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { RuntimeCredentialsStack } from '../lib/runtime-credentials-stack';
const app = new cdk.App();
new RuntimeCredentialsStack(app, 'StableCoinsRuntimeCredentials', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  adminSecretArn: app.node.tryGetContext('adminSecretArn'),
  description: 'Scoped ECS identities and generated service database credentials; no running tasks',
});
