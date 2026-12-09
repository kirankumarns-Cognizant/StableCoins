import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { EcsClusterStack, EcsClusterProps, TEST_CLUSTER_NAME } from '../lib/ecs-cluster-stack';

function stack(overrides: Partial<EcsClusterProps> = {}) {
  return new EcsClusterStack(new cdk.App(), 'ClusterTest', {
    targetAccount: '640237069320', ...overrides,
  });
}

test('creates only the owner-named Fargate cluster with no running or shared resources', () => {
  const t = Template.fromStack(stack());
  expect(Object.keys(t.toJSON().Resources)).toHaveLength(1);
  t.hasResourceProperties('AWS::ECS::Cluster', {
    ClusterName: 'stablecoins-testing-cluster',
    CapacityProviders: ['FARGATE'],
    DefaultCapacityProviderStrategy: [{ CapacityProvider: 'FARGATE', Weight: 1 }],
    ClusterSettings: [{ Name: 'containerInsights', Value: 'disabled' }],
    Tags: [{ Key: 'Environment', Value: 'test' }, { Key: 'Project', Value: 'StableCoins' }],
  });
  t.resourceCountIs('AWS::ECS::Service', 0);
  t.resourceCountIs('AWS::ECS::TaskDefinition', 0);
  t.resourceCountIs('AWS::IAM::Role', 0);
  t.resourceCountIs('AWS::EC2::SecurityGroup', 0);
  expect(TEST_CLUSTER_NAME).toBe('stablecoins-testing-cluster');
  const r = Object.values(t.toJSON().Resources)[0] as any;
  expect(r.DeletionPolicy).toBe('Retain');
  expect(r.UpdateReplacePolicy).toBe('Retain');
});

test('uses authorized caller without expanding bootstrap access and protects stack deletion', () => {
  const app = new cdk.App();
  const s = new EcsClusterStack(app, 'ClusterTest', { targetAccount: '640237069320' });
  const artifact = app.synth().getStackArtifact(s.artifactId);
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(artifact.requiresBootstrapStackVersion).toBeUndefined();
  expect(s.terminationProtection).toBe(true);
});

test('rejects missing/different account and region before synthesis', () => {
  expect(() => stack({ targetAccount: '' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ targetAccount: '123456789012' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { account: '123456789012' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { region: 'us-east-1' } })).toThrow('REGION_MISMATCH');
});
