import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { SourceConnectionStack, SourceConnectionProps } from '../lib/source-connection-stack';
function stack(overrides: Partial<SourceConnectionProps> = {}) {
  return new SourceConnectionStack(new cdk.App(), 'SourceTest', { targetAccount: '640237069320', ...overrides });
}
test('creates only a dedicated retained GitHub connection with no grants, credentials or builds', () => {
  const t = Template.fromStack(stack());
  const entries = Object.values(t.toJSON().Resources) as any[];
  expect(entries).toHaveLength(1);
  expect(entries[0].Type).toBe('AWS::CodeConnections::Connection');
  expect(entries[0].Properties).toMatchObject({ ConnectionName: 'StableCoins-GitHub', ProviderType: 'GitHub' });
  expect(entries[0].Properties.HostArn).toBeUndefined();
  expect(entries[0].DeletionPolicy).toBe('Retain');
  expect(entries[0].UpdateReplacePolicy).toBe('Retain');
});
test('caller deployment does not expand or assume the VPC-only bootstrap execution role', () => {
  const app = new cdk.App();
  const s = new SourceConnectionStack(app, 'SourceTest', { targetAccount: '640237069320' });
  const a = app.synth().getStackArtifact(s.artifactId);
  expect(a.assumeRoleArn).toBeUndefined();
  expect(a.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(a.requiresBootstrapStackVersion).toBeUndefined();
  expect(Template.fromStack(s).toJSON().Parameters).toBeUndefined();
});
test('rejects unreviewed accounts and regions', () => {
  expect(() => stack({ targetAccount: '' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ targetAccount: '123456789012' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { account: '123456789012' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { region: 'us-east-1' } })).toThrow('REGION_MISMATCH');
});
