#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { ExistingVpcNetworkStack } from '../lib/existing-vpc-network-stack';

const app = new cdk.App();
new ExistingVpcNetworkStack(app, 'StableCoinsExistingVpcNetwork', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  existingVpcId: app.node.tryGetContext('existingVpcId'),
  vpcCidr: app.node.tryGetContext('vpcCidr'),
  terminationProtection: true,
  description: 'StableCoins subnets and one NAT in the verified externally owned VPC',
});
