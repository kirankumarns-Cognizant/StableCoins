import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { IssuerCredentialKeyStack, IssuerCredentialKeyProps,
  ISSUER_KEY_ALIAS, ISSUER_KEY_CONFIRMATION } from '../lib/issuer-credential-key-stack';

const props: IssuerCredentialKeyProps = {
  targetAccount: '640237069320', sourceRevision: 'a'.repeat(40),
  issuerCredentialKeyConfirmation: ISSUER_KEY_CONFIRMATION,
};
function stack(overrides: Partial<IssuerCredentialKeyProps> = {}) {
  return new IssuerCredentialKeyStack(new cdk.App(), 'IssuerKeyTest', { ...props, ...overrides });
}

test('creates exactly a new key and alias, with no credentials or runtime resources', () => {
  const template = Template.fromStack(stack());
  template.resourceCountIs('AWS::KMS::Key', 1);
  template.resourceCountIs('AWS::KMS::Alias', 1);
  expect(Object.keys(template.toJSON().Resources)).toHaveLength(2);
  expect(JSON.stringify(template.toJSON())).not.toContain('c3e9c2b9-a750-425a-b9bb-c329ddfb6f6c');
  expect(JSON.stringify(template.toJSON())).not.toContain('alias/stablecoins-testing-besu-data');
});

test('key is enabled, symmetric encryption only, single region, and rotates annually', () => {
  Template.fromStack(stack()).hasResourceProperties('AWS::KMS::Key', {
    Enabled: true, KeySpec: 'SYMMETRIC_DEFAULT', KeyUsage: 'ENCRYPT_DECRYPT',
    Origin: 'AWS_KMS', MultiRegion: false, EnableKeyRotation: true,
    RotationPeriodInDays: 365, PendingWindowInDays: 30,
    BypassPolicyLockoutSafetyCheck: false,
  });
});

test('both resources retain identity on stack deletion and replacement', () => {
  for (const resource of Object.values(Template.fromStack(stack()).toJSON().Resources) as any[]) {
    expect(resource.DeletionPolicy).toBe('Retain');
    expect(resource.UpdateReplacePolicy).toBe('Retain');
  }
});

test('dedicated alias targets only the newly defined key', () => {
  Template.fromStack(stack()).hasResourceProperties('AWS::KMS::Alias', {
    AliasName: ISSUER_KEY_ALIAS, TargetKeyId: { Ref: 'IssuerCredentialKey' },
  });
});

test('key policy delegates only explicit account administration, without data use or grants', () => {
  const resource: any = Object.values(Template.fromStack(stack()).findResources('AWS::KMS::Key'))[0];
  const statements = resource.Properties.KeyPolicy.Statement;
  expect(statements).toHaveLength(1);
  expect(statements[0]).toMatchObject({ Sid: 'AccountKeyAdministration', Effect: 'Allow',
    Principal: { AWS: 'arn:aws:iam::640237069320:root' }, Resource: '*' });
  expect(statements[0].Action).toEqual([
    'kms:DescribeKey', 'kms:GetKeyPolicy', 'kms:PutKeyPolicy',
    'kms:EnableKeyRotation', 'kms:DisableKeyRotation', 'kms:GetKeyRotationStatus',
    'kms:UpdateKeyDescription', 'kms:EnableKey', 'kms:DisableKey',
    'kms:ListResourceTags', 'kms:TagResource', 'kms:UntagResource',
    'kms:CreateAlias', 'kms:UpdateAlias', 'kms:DeleteAlias',
    'kms:ScheduleKeyDeletion', 'kms:CancelKeyDeletion',
  ]);
  expect(statements[0].Action.every((a: string) => !a.includes('*'))).toBe(true);
  for (const action of [
    'kms:Encrypt', 'kms:Decrypt', 'kms:GenerateDataKey', 'kms:CreateGrant', 'kms:Sign',
  ]) {
    expect(statements[0].Action).not.toContain(action);
  }
});

test('synthesis uses caller credentials and stack termination protection', () => {
  const app = new cdk.App();
  const s = new IssuerCredentialKeyStack(app, 'KeyTest', props);
  const artifact = app.synth().getStackArtifact(s.artifactId);
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(artifact.terminationProtection).toBe(true);
});

test('outputs bind source and keep all use and activation boundaries disabled', () => {
  const t = Template.fromStack(stack());
  t.hasOutput('SourceRevision', { Value: props.sourceRevision });
  t.hasOutput('KeyAlias', { Value: ISSUER_KEY_ALIAS });
  t.hasOutput('KeyPurpose', { Value: 'ISSUER_CREDENTIAL_ENCRYPTION_ONLY' });
  for (const name of ['CredentialUseGranted', 'WalletsProvisioned', 'ChainStartupAllowed', 'MintEnabled'])
    t.hasOutput(name, { Value: 'false' });
});

test.each([
  { targetAccount: '' }, { targetAccount: '111111111111' },
  { env: { account: '111111111111', region: 'us-west-2' } },
])('rejects unreviewed account binding %j', change => {
  expect(() => stack(change)).toThrow('ISSUER_KEY_ACCOUNT_MISMATCH');
});

test('rejects another region', () => {
  expect(() => stack({ env: { account: '640237069320', region: 'us-east-1' } }))
    .toThrow('ISSUER_KEY_REGION_MISMATCH');
});

test.each(['', 'main', 'abc123', '0'.repeat(40), 'A'.repeat(40)])('rejects invalid revision %s', revision => {
  expect(() => stack({ sourceRevision: revision })).toThrow('FULL_SOURCE_REVISION_REQUIRED');
});

test('requires exact issuer-key stage confirmation', () => {
  expect(() => stack({ issuerCredentialKeyConfirmation: 'stablecoins-besu-os-patch' }))
    .toThrow('EXACT_CONFIRMATION_REQUIRED');
});
