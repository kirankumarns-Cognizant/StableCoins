import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BesuImageScanStack, validatePatchSource,
} from '../lib/besu-image-scan-stack';

const ROOT = join(__dirname, '../besu/aws');
const base = readFileSync(join(ROOT, 'runtime-policy.json'));
const policy = readFileSync(join(ROOT, 'image-patch-policy.json'));
const recipe = readFileSync(join(ROOT, 'Dockerfile.os-patched'));
const parsed = JSON.parse(policy.toString('utf8'));
const props = {
  targetAccount: '640237069320',
  sourceRevision: 'a'.repeat(40),
  scanConfirmation: 'stablecoins-besu-image-scan',
};
function template(patched = true): Template {
  return Template.fromStack(new BesuImageScanStack(new cdk.App(), 'PatchTest', {
    ...props,
    ...(patched ? { patchConfirmation: 'stablecoins-besu-os-patch' } : {}),
  }));
}
function actions(t: Template) {
  const policies = Object.values(t.findResources('AWS::IAM::Policy'));
  return policies.flatMap(p => p.Properties.PolicyDocument.Statement);
}

test('patch mode reports base provenance and keeps startup disabled', () => {
  const t = template();
  t.hasOutput('ImageMode', { Value: 'OS_PATCH_CANDIDATE' });
  t.hasOutput('UbuntuSnapshot', { Value: parsed.snapshot });
  t.hasOutput('DockerfileSha256', { Value: parsed.dockerfileSha256 });
  t.hasOutput('PatchPolicySha256', { Value: Match.stringLikeRegexp('^[a-f0-9]{64}$') });
  t.hasOutput('ChainStartupAllowed', { Value: 'false' });
  t.hasOutput('MintEnabled', { Value: 'false' });
  t.resourceCountIs('AWS::ECR::Repository', 1);
  t.resourceCountIs('AWS::CodeBuild::Project', 1);
});

test('patch mode embeds eight exact assets and explicit worker arguments', () => {
  const project = Object.values(template().findResources('AWS::CodeBuild::Project'))[0];
  const spec = JSON.parse(project.Properties.Source.BuildSpec);
  expect(Buffer.byteLength(JSON.stringify(spec), 'utf8')).toBeLessThanOrEqual(25600);
  const commands = spec.phases.build.commands as string[];
  const embedded = commands.filter(c => c.includes('base64.b64decode'));
  expect(embedded).toHaveLength(8);
  const names: string[] = [];
  for (const command of embedded) {
    const filename = command.match(/Path\("[^"]+\/([^/"]+)"\)/)![1];
    const encoded = command.match(/b64decode\("([A-Za-z0-9+/=]+)"\)/)![1];
    names.push(filename);
    const decoded = gunzipSync(Buffer.from(encoded, 'base64'));
    expect(decoded).toEqual(readFileSync(join(ROOT, filename)));
    expect(command).toContain(createHash('sha256').update(decoded).digest('hex'));
    expect(command.indexOf('hashlib.sha256(data)')).toBeLessThan(command.indexOf('.write_bytes(data)'));
    expect(command).toContain('EMBEDDED_SOURCE_HASH_MISMATCH');
  }
  expect(names).toEqual(expect.arrayContaining([
    'image-patch-policy.json', 'Dockerfile.os-patched',
    'image-patch-plan.py', 'image-patch-job.py',
  ]));
  const invocation = commands[commands.length - 1];
  expect(invocation).toContain('--patch-policy /tmp/stablecoins-besu-scan/image-patch-policy.json');
  expect(invocation).toContain('--dockerfile /tmp/stablecoins-besu-scan/Dockerfile.os-patched');
  expect(invocation).toContain('--source-revision ' + props.sourceRevision);
});

test('private-image layer access is scoped to the Besu repository', () => {
  const t = template();
  const repository = Object.keys(t.findResources('AWS::ECR::Repository'))[0];
  const reads = actions(t).filter(s =>
    ([] as string[]).concat(s.Action).includes('ecr:GetDownloadUrlForLayer'));
  expect(reads.length).toBeGreaterThan(0);
  for (const statement of reads) {
    const resources = Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource];
    expect(resources).toEqual([{ 'Fn::GetAtt': [repository, 'Arn'] }]);
  }
  expect(actions(template(false)).some(s =>
    ([] as string[]).concat(s.Action).includes('ecr:GetDownloadUrlForLayer'))).toBe(false);
});

test('default mode does not enable patching merely because files exist', () => {
  const t = template(false);
  t.hasOutput('ImageMode', { Value: 'DIRECT_MIRROR' });
  const project = Object.values(t.findResources('AWS::CodeBuild::Project'))[0];
  const spec = JSON.parse(project.Properties.Source.BuildSpec);
  expect(Buffer.byteLength(JSON.stringify(spec), 'utf8')).toBeLessThanOrEqual(25600);
  const commands = spec.phases.build.commands as string[];
  expect(commands.filter(c => c.includes('base64.b64decode'))).toHaveLength(4);
  expect(commands[commands.length - 1]).not.toContain('--patch-policy');
});

test('incorrect patch confirmation is refused', () => {
  expect(() => new BesuImageScanStack(new cdk.App(), 'RejectedPatch', {
    ...props, patchConfirmation: 'wrong',
  })).toThrow('BESU_PATCH_CONFIRMATION_REQUIRED');
});

test('patch source rejects changed bytes enabled flags and unknown fields', () => {
  expect(validatePatchSource(base, policy, recipe).snapshot).toBe(parsed.snapshot);
  expect(() => validatePatchSource(Buffer.concat([base, Buffer.from('\n')]),
                                  policy, recipe)).toThrow();
  expect(() => validatePatchSource(base, policy,
                                  Buffer.concat([recipe, Buffer.from('\n')]))).toThrow();
  for (const [key, value] of [
    ['schemaVersion', true], ['chainStartupAllowed', true], ['mintEnabled', true],
    ['runtimeUser', 'root'], ['ubuntuRelease', '26.04'], ['unexpectedOverride', true],
    ['minimumPerlBaseVersion', '5.38.2-3.2ubuntu0.8'],
  ]) {
    const changed = JSON.parse(policy.toString('utf8'));
    changed[key as string] = value;
    expect(() => validatePatchSource(base, Buffer.from(JSON.stringify(changed)),
                                    recipe)).toThrow();
  }
});

test('invalid and future snapshot dates are refused', () => {
  const future = new Date(Date.now() + 86400000).toISOString()
    .replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  for (const snapshot of ['latest', '20261301T000000Z', '20260230T120000Z', future]) {
    const changed = { ...parsed, snapshot };
    expect(() => validatePatchSource(base, Buffer.from(JSON.stringify(changed)),
                                    recipe)).toThrow();
  }
});
