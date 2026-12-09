import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { ContainerRegistryStack } from '../lib/container-registry-stack';

function stack(overrides: Partial<cdk.StackProps & { targetAccount: string }> = {}) {
  return new ContainerRegistryStack(new cdk.App(), 'RegistryTest', {
    targetAccount: '640237069320', ...overrides,
  });
}

test('only six private repositories, with exact service names and no IAM grants or workloads', () => {
  const t = Template.fromStack(stack());
  t.resourceCountIs('AWS::ECR::Repository', 6);
  const repos = Object.values(t.toJSON().Resources) as any[];
  expect(repos.every(r => r.Type === 'AWS::ECR::Repository')).toBe(true);
  expect(repos.map(r => r.Properties.RepositoryName).sort()).toEqual([
    'stablecoins-test/payment-service', 'stablecoins-test/compliance-quote-service',
    'stablecoins-test/blockchain-service', 'stablecoins-test/settlement-ledger-service',
    'stablecoins-test/reconciliation-service', 'stablecoins-test/visa-simulator',
  ].sort());
  for (const r of repos) {
    expect(r.Properties.ImageTagMutability).toBe('IMMUTABLE');
    expect(r.Properties.ImageScanningConfiguration).toEqual({ ScanOnPush: true });
    expect(r.Properties.EncryptionConfiguration).toEqual({ EncryptionType: 'AES256' });
    expect(r.Properties.EmptyOnDelete).toBe(false);
    expect(r.Properties.RepositoryPolicyText).toBeUndefined();
    expect(r.Properties.LifecyclePolicy).toBeUndefined();
    expect(r.DeletionPolicy).toBe('Retain');
    expect(r.UpdateReplacePolicy).toBe('Retain');
  }
});

test('uses caller credentials without altering the VPC-only bootstrap execution role', () => {
  const app = new cdk.App();
  const s = new ContainerRegistryStack(app, 'RegistryTest', { targetAccount: '640237069320' });
  const artifact = app.synth().getStackArtifact(s.artifactId);
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(artifact.requiresBootstrapStackVersion).toBeUndefined();
  expect(Template.fromStack(s).toJSON().Parameters).toBeUndefined();
});

test('rejects another account, absent account and other regions', () => {
  expect(() => stack({ targetAccount: '' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ targetAccount: '123456789012' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { account: '123456789012' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { region: 'us-east-1' } })).toThrow('REGION_MISMATCH');
});
