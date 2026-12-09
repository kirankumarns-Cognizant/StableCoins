#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { NetworkStack } from '../lib/network-stack';

const app = new cdk.App();
const targetAccount = app.node.tryGetContext('targetAccount');
const vpcCidr = app.node.tryGetContext('vpcCidr');
const natInput = app.node.tryGetContext('natGateways');
if (typeof targetAccount !== 'string' || typeof vpcCidr !== 'string'
    || !['0', '1', '2'].includes(String(natInput)))
  throw new Error('Supply -c targetAccount=ACCOUNT -c vpcCidr=PRIVATE_CIDR_16 -c natGateways=0|1|2');
new NetworkStack(app, 'StableCoinsTestNetwork', {
  targetAccount, vpcCidr, natGateways: Number(natInput), terminationProtection: true,
  description: 'StableCoins isolated test network; no application or blockchain deployment',
});
