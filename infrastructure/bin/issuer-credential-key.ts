#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { IssuerCredentialKeyStack } from '../lib/issuer-credential-key-stack';

const app = new cdk.App();
new IssuerCredentialKeyStack(app, 'StableCoinsTestIssuerCredentialKey', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'),
  issuerCredentialKeyConfirmation: app.node.tryGetContext('issuerCredentialKeyConfirmation'),
  description: 'Retained issuer credential key and dedicated setup-account provisioning role',
});
