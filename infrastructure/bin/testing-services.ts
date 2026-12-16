import * as cdk from 'aws-cdk-lib';
import * as fs from 'fs';
import { TestingServicesStack } from '../lib/testing-services-stack';
const app = new cdk.App();
const manifest = app.node.tryGetContext('imageManifest');
if (!manifest) throw Error('SERVICES_IMAGE_MANIFEST_REQUIRED');
const membershipFile = app.node.tryGetContext('membershipConfig');
let membershipConfiguration: unknown;
if (membershipFile !== undefined) {
  try { membershipConfiguration = JSON.parse(fs.readFileSync(membershipFile, 'utf8')); }
  catch { throw Error('SERVICES_MEMBERSHIP_FILE_INVALID'); }
  if (membershipConfiguration === undefined || membershipConfiguration === null)
    throw Error('SERVICES_MEMBERSHIP_FILE_INVALID');
}
const issuerFile = app.node.tryGetContext('issuerConfig');
let issuerConfiguration: unknown;
if (issuerFile !== undefined) {
  try { issuerConfiguration = JSON.parse(fs.readFileSync(issuerFile, 'utf8')); }
  catch { throw Error('SERVICES_ISSUER_FILE_INVALID'); }
  if (issuerConfiguration === null || issuerConfiguration === undefined) throw Error('SERVICES_ISSUER_FILE_INVALID');
}
new TestingServicesStack(app, 'StableCoinsTestServices', {
  targetAccount: app.node.tryGetContext('targetAccount'), sourceRevision: app.node.tryGetContext('sourceRevision'),
  release: JSON.parse(fs.readFileSync(manifest, 'utf8')),
  workloadState: app.node.tryGetContext('workloadState'), activationConfirmation: app.node.tryGetContext('activationConfirmation'),
  apiAccess: app.node.tryGetContext('apiAccess'), accessConfirmation: app.node.tryGetContext('accessConfirmation'),
  membershipConfiguration, membershipConfirmation: app.node.tryGetContext('membershipConfirmation'),
  issuerConfiguration, issuerState: app.node.tryGetContext('issuerState'), issuerConfirmation: app.node.tryGetContext('issuerConfirmation'),
  issuerMintConfirmation: app.node.tryGetContext('issuerMintConfirmation'),
  description: 'Private StableCoins testing ECS services; stopped by default; explicit activation required',
});
