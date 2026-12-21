#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { BesuImageScanStack } from '../lib/besu-image-scan-stack';

const app = new cdk.App();
new BesuImageScanStack(app, 'StableCoinsTestBesuImageScan', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'),
  scanConfirmation: app.node.tryGetContext('scanConfirmation'),
  patchConfirmation: app.node.tryGetContext('patchConfirmation'),
});
app.synth();
