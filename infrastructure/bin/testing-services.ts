import * as cdk from 'aws-cdk-lib';
import * as fs from 'fs';
import { TestingServicesStack } from '../lib/testing-services-stack';
const app = new cdk.App();
const manifest = app.node.tryGetContext('imageManifest');
if (!manifest) throw Error('SERVICES_IMAGE_MANIFEST_REQUIRED');
new TestingServicesStack(app, 'StableCoinsTestServices', {
  targetAccount: app.node.tryGetContext('targetAccount'), sourceRevision: app.node.tryGetContext('sourceRevision'),
  release: JSON.parse(fs.readFileSync(manifest, 'utf8')),
  workloadState: app.node.tryGetContext('workloadState'), activationConfirmation: app.node.tryGetContext('activationConfirmation'),
  apiAccess: app.node.tryGetContext('apiAccess'), accessConfirmation: app.node.tryGetContext('accessConfirmation'),
  description: 'Private StableCoins testing ECS services; stopped by default; explicit activation required',
});
