#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BesuImageAccessStack } from '../lib/besu-image-access-stack';

const app = new cdk.App();
new BesuImageAccessStack(app, 'StableCoinsTestBesuImageAccess', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'),
  imagePullConfirmation: app.node.tryGetContext('imagePullConfirmation'),
});
app.synth();
