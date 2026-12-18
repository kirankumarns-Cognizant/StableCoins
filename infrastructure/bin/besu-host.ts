#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import * as fs from 'node:fs';
import { BesuHostStack } from '../besu/aws/host-stack';
const app = new cdk.App();
let hostConfiguration: unknown;
try { hostConfiguration = JSON.parse(fs.readFileSync(app.node.tryGetContext('hostConfig'), 'utf8')); }
catch { throw Error('BESU_HOST_CONFIG_FILE_REQUIRED'); }
new BesuHostStack(app, 'StableCoinsTestBesuHost', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'), hostConfiguration,
  hostConfirmation: app.node.tryGetContext('hostConfirmation'),
});
