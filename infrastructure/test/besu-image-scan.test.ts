import { validateBuildSpecSize } from '../lib/besu-image-scan-stack';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BesuImageScanProps, BesuImageScanStack, validateScanPolicy,
} from '../lib/besu-image-scan-stack';
import { BACKEND_IMAGES } from '../lib/container-registry-stack';

const REVISION = 'a'.repeat(40);
const ROOT = join(__dirname, '../besu/aws');
const policy = JSON.parse(readFileSync(join(ROOT, 'runtime-policy.json'), 'utf8'));
const props: BesuImageScanProps = {
  targetAccount: '640237069320',
  sourceRevision: REVISION,
  scanConfirmation: 'stablecoins-besu-image-scan',
};
function template(): Template {
  return Template.fromStack(new BesuImageScanStack(new cdk.App(), 'ScanTest', props));
}
type Statement = {
  Action: string | string[];
  Resource: unknown;
  Condition?: unknown;
};
function statements(t: Template): Statement[] {
  const policies = Object.values(t.findResources('AWS::IAM::Policy')) as Array<{
    Properties: { PolicyDocument: { Statement: Statement[] } };
  }>;
  return policies.flatMap(p => p.Properties.PolicyDocument.Statement);
}

test('creates a separate repository and job without application or host resources', () => {
  const t = template();
  t.resourceCountIs('AWS::ECR::Repository', 1);
  t.resourceCountIs('AWS::CodeBuild::Project', 1);
  t.resourceCountIs('AWS::IAM::Role', 1);
  for (const type of ['AWS::EC2::Instance', 'AWS::EC2::SecurityGroup',
                     'AWS::ECS::Service', 'AWS::Events::Rule',
                     'AWS::Lambda::Function'])
    t.resourceCountIs(type, 0);
  expect(BACKEND_IMAGES).toHaveLength(6);
});

test('repository is retained encrypted immutable and scanned on push', () => {
  template().hasResource('AWS::ECR::Repository', {
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
    Properties: {
      RepositoryName: 'stablecoins-test/besu-runtime',
      ImageTagMutability: 'IMMUTABLE',
      ImageScanningConfiguration: { ScanOnPush: true },
      EncryptionConfiguration: { EncryptionType: 'AES256' },
      EmptyOnDelete: false,
    },
  });
});

test('job is manual source-free artifact-free and bounded', () => {
  const t = template();
  t.hasResourceProperties('AWS::CodeBuild::Project', {
    Name: 'stablecoins-test-besu-image-scan',
    Source: Match.objectLike({ Type: 'NO_SOURCE' }),
    Artifacts: { Type: 'NO_ARTIFACTS' },
    Environment: {
      Type: 'LINUX_CONTAINER', ComputeType: 'BUILD_GENERAL1_SMALL',
      Image: 'aws/codebuild/standard:7.0', PrivilegedMode: true,
    },
    TimeoutInMinutes: 20,
    QueuedTimeoutInMinutes: 10,
    ConcurrentBuildLimit: 1,
  });
  t.hasResourceProperties('AWS::Logs::LogGroup', {
    RetentionInDays: 14,
    LogGroupName: '/stablecoins/test/codebuild/stablecoins-test-besu-image-scan',
  });
});

test('role trust is limited to the dedicated CodeBuild project and account', () => {
  template().hasResourceProperties('AWS::IAM::Role', {
    AssumeRolePolicyDocument: {
      Version: '2012-10-17',
      Statement: [{
        Action: 'sts:AssumeRole',
        Effect: 'Allow',
        Principal: { Service: 'codebuild.amazonaws.com' },
        Condition: {
          StringEquals: { 'aws:SourceAccount': '640237069320' },
          ArnEquals: { 'aws:SourceArn': Match.anyValue() },
        },
      }],
    },
  });
  const roles = template().findResources('AWS::IAM::Role');
  expect(JSON.stringify(roles)).toContain('project/stablecoins-test-besu-image-scan');
});

test('ECR data permissions are repository-scoped with no business-secret access', () => {
  const t = template();
  const repository = Object.keys(t.findResources('AWS::ECR::Repository'))[0];
  const all = statements(t);
  const write = all.find(s => ([] as string[]).concat(s.Action).includes('ecr:PutImage'));
  expect(write).toBeDefined();
  const resources = Array.isArray(write!.Resource) ? write!.Resource : [write!.Resource];
  expect(resources).toEqual([{ 'Fn::GetAtt': [repository, 'Arn'] }]);
  const globalActions = ['ecr:GetAuthorizationToken', 'ecr:GetRegistryScanningConfiguration'];
  for (const statement of all) {
    const actions = ([] as string[]).concat(statement.Action);
    expect(actions.every(a => a.startsWith('ecr:') || a.startsWith('logs:'))).toBe(true);
    expect(actions).not.toContain('ecr:*');
    const scoped = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];
    if (scoped.includes('*')) {
      expect(actions.every(a => globalActions.includes(a))).toBe(true);
      expect(statement.Condition).toEqual({
        StringEquals: { 'aws:RequestedRegion': 'us-west-2' },
      });
    }
  }
});

test('build embeds the exact policy gate and worker with explicit revision', () => {
  const projects = Object.values(template().findResources('AWS::CodeBuild::Project'));
  const spec = JSON.parse(projects[0].Properties.Source.BuildSpec);
  expect(spec.env.shell).toBe('bash');
  expect(spec.phases.build['on-failure']).toBe('ABORT');
  expect(Buffer.byteLength(JSON.stringify(spec), 'utf8')).toBeLessThanOrEqual(25600);
  const commands = spec.phases.build.commands as string[];
  expect(commands).toContain('umask 077');
  const embedded = commands.filter(c => c.includes('base64.b64decode'));
  expect(embedded).toHaveLength(4);
  for (const command of embedded) {
    const filename = command.match(/Path\("[^"]+\/([^/"]+)"\)/)![1];
    const encoded = command.match(/b64decode\("([A-Za-z0-9+/=]+)"\)/)![1];
    const decoded = gunzipSync(Buffer.from(encoded, 'base64'));
    expect(decoded).toEqual(readFileSync(join(ROOT, filename)));
    expect(command).toContain(createHash('sha256').update(decoded).digest('hex'));
    expect(command.indexOf('hashlib.sha256(data)')).toBeLessThan(command.indexOf('.write_bytes(data)'));
    expect(command).toContain('EMBEDDED_SOURCE_HASH_MISMATCH');
  }
  expect(commands[commands.length - 1]).toContain('--source-revision ' + REVISION);
  expect(commands[commands.length - 1]).toContain('python3 -B ');
});

test('outputs preserve disabled chain and mint gates and image provenance', () => {
  const t = template();
  t.hasOutput('ChainStartupAllowed', { Value: 'false' });
  t.hasOutput('MintEnabled', { Value: 'false' });
  t.hasOutput('SourceRevision', { Value: REVISION });
  t.hasOutput('PublicImage', { Value: policy.candidateImage.reference });
  t.hasOutput('ConfigDigest', { Value: policy.candidateImage.configDigest });
  t.hasOutput('BuildSpecSha256', { Value: Match.stringLikeRegexp('^[a-f0-9]{64}$') });
});

test('wrong account region revision and confirmation are refused', () => {
  const cases: Array<[Partial<BesuImageScanProps>, string]> = [
    [{ targetAccount: '000000000000' }, 'ACCOUNT_MISMATCH'],
    [{ env: { account: '000000000000' } }, 'ACCOUNT_MISMATCH'],
    [{ env: { region: 'us-east-1' } }, 'REGION_MISMATCH'],
    [{ sourceRevision: 'main' }, 'EXACT_REVISION_REQUIRED'],
    [{ scanConfirmation: 'wrong' }, 'CONFIRMATION_REQUIRED'],
  ];
  for (const [change, reason] of cases) {
    expect(() => new BesuImageScanStack(new cdk.App(), 'Rejected', {
      ...props, ...change,
    })).toThrow(reason);
  }
});

test('invalid or enabled image policies are refused', () => {
  for (const value of [null, [], {}, 'invalid'])
    expect(() => validateScanPolicy(value)).toThrow('BESU_SCAN_POLICY_INVALID');
  for (const [key, value] of [
    ['schemaVersion', true], ['chainStartupAllowed', true],
    ['mintEnabled', true], ['classification', 'OTHER'],
  ]) {
    const changed = JSON.parse(JSON.stringify(policy));
    changed[key as string] = value;
    expect(() => validateScanPolicy(changed)).toThrow('BESU_SCAN_POLICY_INVALID');
  }
  for (const [key, value] of [
    ['reference', 'hyperledger/besu:latest'], ['configDigest', 'wrong'],
    ['platform', 'linux/arm64'], ['stage', 'unreviewed'],
  ]) {
    const changed = JSON.parse(JSON.stringify(policy));
    changed.candidateImage[key] = value;
    expect(() => validateScanPolicy(changed)).toThrow('BESU_SCAN_POLICY_INVALID');
  }
});

test('BuildSpec size guard accepts the boundary and rejects oversized UTF-8', () => {
  expect(() => validateBuildSpecSize('a'.repeat(25600))).not.toThrow();
  expect(() => validateBuildSpecSize('a'.repeat(25601))).toThrow('BESU_SCAN_BUILDSPEC_TOO_LARGE');
  expect(() => validateBuildSpecSize('é'.repeat(12801))).toThrow('BESU_SCAN_BUILDSPEC_TOO_LARGE');
});
