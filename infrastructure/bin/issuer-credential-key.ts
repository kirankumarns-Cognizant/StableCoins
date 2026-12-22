#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { IssuerCredentialKeyStack } from '../lib/issuer-credential-key-stack';

const app = new cdk.App();
new IssuerCredentialKeyStack(app, 'StableCoinsTestIssuerCredentialKey', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  sourceRevision: app.node.tryGetContext('sourceRevision'),
  issuerCredentialKeyConfirmation: app.node.tryGetContext('issuerCredentialKeyConfirmation'),
  description: 'Dedicated retained issuer credential encryption key; no secret values or chain activation',
});
