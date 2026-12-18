import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BesuHostStack, BesuHostProps } from '../besu/aws/host-stack';
const { prepare, save, READS } = require('../besu/aws/host-preflight.cjs');
const { validateHostInputs } = require('../besu/aws/host-inputs.cjs');
const inputs = { schemaVersion: 1, account: '640237069320', region: 'us-west-2', vpcId: 'vpc-0280aee6a1fe315c2',
  subnetId: 'subnet-02caba1e30eba8830', availabilityZone: 'us-west-2a', amiId: 'ami-' + 'a'.repeat(17),
  amiOwnerId: '137112412989', rootDeviceName: '/dev/xvda', instanceType: 'm6i.xlarge' };
const props = { targetAccount: inputs.account, sourceRevision: 'b'.repeat(40), hostConfiguration: inputs,
  hostConfirmation: 'stablecoins-private-besu-host' };
const stack = (overrides: Partial<BesuHostProps> = {}) => new BesuHostStack(new cdk.App(), 'Host', { ...props, ...overrides });
const template = () => Template.fromStack(stack()).toJSON();

test('foundation cannot activate an issuer, chain or application deployment', () => {
  const t = template();
  const resources = Object.values(t.Resources) as any[];
  expect(resources.map(r => r.Type).sort()).toEqual(['AWS::EC2::Instance', 'AWS::EC2::SecurityGroup',
    'AWS::EC2::Volume', 'AWS::EC2::VolumeAttachment', 'AWS::IAM::InstanceProfile', 'AWS::IAM::Role',
    'AWS::KMS::Alias', 'AWS::KMS::Key'].sort());
  expect(t.Outputs.Stage.Value).toBe('HOST_FOUNDATION_ONLY');
  expect(t.Outputs.IssuerState.Value).toBe('disabled');
  const host = resources.find(r => r.Type === 'AWS::EC2::Instance').Properties;
  const boot = JSON.stringify(host.UserData);
  for (const dangerous of ['mkfs', 'wipefs', 'docker run', 'docker compose', 'get-secret-value', 'curl ', 'wget '])
    expect(boot).not.toContain(dangerous);
  expect(boot).toContain('HOST_FOUNDATION_ONLY');
  expect(boot).toContain('amazon-ssm-agent');
});

test('host has no public address/SSH/RPC and uses IMDSv2 with retained protected storage', () => {
  const resources = Object.values(template().Resources) as any[];
  const host = resources.find(r => r.Type === 'AWS::EC2::Instance');
  expect(host.Properties.DisableApiTermination).toBe(true);
  expect(host.Properties.KeyName).toBeUndefined();
  expect(host.Properties.MetadataOptions).toMatchObject({ HttpTokens: 'required', HttpPutResponseHopLimit: 1 });
  expect(host.Properties.NetworkInterfaces).toEqual([{ DeviceIndex: '0', SubnetId: inputs.subnetId,
    AssociatePublicIpAddress: false, DeleteOnTermination: true, GroupSet: expect.any(Array) }]);
  expect(host.Properties.BlockDeviceMappings[0].Ebs).toMatchObject({ Encrypted: true, DeleteOnTermination: false });
  const sg = resources.find(r => r.Type === 'AWS::EC2::SecurityGroup').Properties;
  expect(sg.SecurityGroupIngress ?? []).toEqual([]);
  expect(sg.SecurityGroupEgress).toEqual([{ IpProtocol: 'tcp', FromPort: 443, ToPort: 443,
    CidrIp: '0.0.0.0/0', Description: expect.any(String) }]);
  const volume = resources.find(r => r.Type === 'AWS::EC2::Volume');
  expect(volume.Properties).toMatchObject({ AvailabilityZone: inputs.availabilityZone, Encrypted: true,
    Size: 100, VolumeType: 'gp3' });
  expect(volume.Properties.KmsKeyId).toBeDefined();
  for (const type of ['AWS::EC2::Instance', 'AWS::EC2::Volume', 'AWS::EC2::VolumeAttachment', 'AWS::KMS::Key']) {
    const r = resources.find(v => v.Type === type);
    expect(r.DeletionPolicy).toBe('Retain');
    expect(r.UpdateReplacePolicy).toBe('Retain');
  }
});

test('host role has only regional SSM transport, no business credentials, signing or deployments', () => {
  const role: any = Object.values(template().Resources).find((r: any) => r.Type === 'AWS::IAM::Role');
  expect(role.Properties.ManagedPolicyArns).toBeUndefined();
  expect(role.Properties.AssumeRolePolicyDocument.Statement[0].Principal).toEqual({ Service: 'ec2.amazonaws.com' });
  const statements = role.Properties.Policies.flatMap((p: any) => p.PolicyDocument.Statement);
  expect(statements).toHaveLength(1);
  expect(statements[0].Action).toEqual(['ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel',
    'ssmmessages:CreateDataChannel', 'ssmmessages:OpenControlChannel', 'ssmmessages:OpenDataChannel']);
  expect(statements[0].Condition.StringEquals['aws:RequestedRegion']).toBe('us-west-2');
});

test('caller credentials and termination protection preserve the existing bootstrap/service scope', () => {
  const s = stack();
  const assembly = s.node.root as cdk.App;
  const artifact = assembly.synth().getStackArtifact(s.artifactId);
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(s.terminationProtection).toBe(true);
});

test.each([
  { targetAccount: '123456789012' }, { env: { region: 'us-east-1' } },
  { sourceRevision: 'main' }, { hostConfirmation: '' },
  { hostConfiguration: { ...inputs, userData: 'echo injected' } },
  { hostConfiguration: { ...inputs, subnetId: 'subnet-033be682414116f14' } },
  { hostConfiguration: { ...inputs, instanceType: 't3.micro' } },
])('rejects unsafe deployment inputs %j', override => expect(() => stack(override)).toThrow());

function liveFixture(changes: Record<string, any> = {}) {
  const calls: string[][] = [];
  const data: Record<string, any> = {
    'get-caller-identity': { Account: inputs.account },
    'get-parameter': { Parameter: { Value: inputs.amiId } },
    'describe-subnets': { Subnets: [{ SubnetId: inputs.subnetId, VpcId: inputs.vpcId,
      State: 'available', MapPublicIpOnLaunch: false, AvailabilityZone: inputs.availabilityZone }] },
    'describe-images': { Images: [{ ImageId: inputs.amiId, OwnerId: inputs.amiOwnerId,
      Name: 'al2023-ami-2026-example-x86_64', State: 'available', Architecture: 'x86_64',
      RootDeviceType: 'ebs', RootDeviceName: '/dev/xvda', VirtualizationType: 'hvm' }] },
    'describe-instance-types': { InstanceTypes: [{ InstanceType: inputs.instanceType,
      VCpuInfo: { DefaultVCpus: 4 }, MemoryInfo: { SizeInMiB: 16384 }, ProcessorInfo: { SupportedArchitectures: ['x86_64'] } }] },
    'describe-instance-type-offerings': { InstanceTypeOfferings: [{ InstanceType: inputs.instanceType,
      Location: inputs.availabilityZone }] }, ...changes,
  };
  return { calls, read: (args: string[]) => { calls.push(args); return data[args[1]]; } };
}

test('preflight is read-only, checks Amazon ownership and returns a pinned canonical candidate', () => {
  const f = liveFixture();
  expect(prepare(undefined, undefined, f.read)).toEqual(inputs);
  expect(f.calls.every(args => READS.has(args[0] + ':' + args[1]))).toBe(true);
  expect(f.calls.find(args => args[1] === 'describe-images')).toContain('amazon');
});

test('retained candidate rechecks its original AMI instead of silently adopting latest', () => {
  const f = liveFixture({ 'get-parameter': { Parameter: { Value: 'ami-' + 'c'.repeat(17) } } });
  expect(prepare(inputs, inputs.subnetId, f.read)).toEqual(inputs);
  expect(f.calls.some(args => args[1] === 'get-parameter')).toBe(false);
});

test.each([
  { 'get-caller-identity': { Account: '123456789012' } },
  { 'describe-subnets': { Subnets: [{ SubnetId: inputs.subnetId, VpcId: inputs.vpcId, State: 'available', MapPublicIpOnLaunch: true }] } },
  { 'describe-images': { Images: [] } },
  { 'describe-instance-types': { InstanceTypes: [] } },
  { 'describe-instance-type-offerings': { InstanceTypeOfferings: [] } },
])('preflight refuses absent or unsafe live evidence %j', changes => {
  expect(() => prepare(undefined, undefined, liveFixture(changes).read)).toThrow();
});

test('read denial stops without a retry or fallback', () => {
  let calls = 0;
  expect(() => prepare(undefined, undefined, () => { calls++; throw Error('AccessDenied'); })).toThrow('AccessDenied');
  expect(calls).toBe(1);
});

test('candidate save reuses identical data and never overwrites a conflicting retained AMI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besu-host-test-'));
  const file = path.join(dir, 'inputs.json');
  try {
    save(file, inputs);
    const original = fs.readFileSync(file, 'utf8');
    save(file, validateHostInputs(inputs));
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
    expect(() => save(file, { ...inputs, amiId: 'ami-' + 'c'.repeat(17) })).toThrow('RETAINED_INPUTS_DIFFER');
    expect(fs.readFileSync(file, 'utf8')).toBe(original);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
