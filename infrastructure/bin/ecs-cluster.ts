#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { EcsClusterStack } from '../lib/ecs-cluster-stack';

const app = new cdk.App();
new EcsClusterStack(app, 'StableCoinsTestCluster', {
  targetAccount: app.node.tryGetContext('targetAccount'),
  description: 'Dedicated StableCoins testing Fargate cluster; no running workloads',
});
