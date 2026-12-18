#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ACCOUNT, REGION, VPC, SUBNETS, AMI_PARAMETER, validateHostInputs } = require('./host-inputs.cjs');
const READS = new Set(['sts:get-caller-identity', 'ssm:get-parameter', 'ec2:describe-images',
  'ec2:describe-subnets', 'ec2:describe-instance-types', 'ec2:describe-instance-type-offerings']);
function awsRead(args) {
  return JSON.parse(execFileSync('aws', [...args, '--region', REGION, '--output', 'json', '--no-cli-pager'],
    { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }));
}
function prepare(existing, subnetId = SUBNETS[0], execute = awsRead) {
  if (!SUBNETS.includes(subnetId)) throw Error('BESU_HOST_SUBNET_INVALID');
  const previous = existing === undefined ? undefined : validateHostInputs(existing);
  if (previous && previous.subnetId !== subnetId) throw Error('BESU_HOST_RETAINED_INPUTS_DIFFER');
  const read = args => {
    if (!READS.has(args[0] + ':' + args[1])) throw Error('BESU_HOST_READ_OPERATION_REQUIRED');
    return execute(args);
  };
  if (read(['sts', 'get-caller-identity']).Account !== ACCOUNT) throw Error('BESU_HOST_ACCOUNT_MISMATCH');
  const subnets = read(['ec2', 'describe-subnets', '--subnet-ids', subnetId]).Subnets;
  const subnet = subnets?.[0];
  if (subnets?.length !== 1 || subnet.SubnetId !== subnetId || subnet.VpcId !== VPC ||
      subnet.State !== 'available' || subnet.MapPublicIpOnLaunch !== false ||
      !/^us-west-2[ab]$/.test(subnet.AvailabilityZone)) throw Error('BESU_HOST_PRIVATE_SUBNET_REQUIRED');
  // Existing inputs pin their original AMI. Never move a retained host to today's latest image.
  const amiId = previous?.amiId ?? read(['ssm', 'get-parameter', '--name', AMI_PARAMETER]).Parameter?.Value;
  if (!/^ami-[a-f0-9]{17}$/.test(amiId || '')) throw Error('BESU_HOST_PINNED_AMI_REQUIRED');
  const images = read(['ec2', 'describe-images', '--image-ids', amiId, '--owners', 'amazon']).Images;
  const image = images?.[0];
  if (images?.length !== 1 || image.ImageId !== amiId || image.State !== 'available' ||
      image.Architecture !== 'x86_64' || image.RootDeviceType !== 'ebs' || image.VirtualizationType !== 'hvm' ||
      !/^al2023-ami-/.test(image.Name || '') || !/^[0-9]{12}$/.test(image.OwnerId || ''))
    throw Error('BESU_HOST_APPROVED_AMI_REQUIRED');
  const types = read(['ec2', 'describe-instance-types', '--instance-types', 'm6i.xlarge']).InstanceTypes;
  if (types?.length !== 1 || types[0].InstanceType !== 'm6i.xlarge' ||
      types[0].VCpuInfo?.DefaultVCpus !== 4 || types[0].MemoryInfo?.SizeInMiB !== 16384 ||
      !types[0].ProcessorInfo?.SupportedArchitectures?.includes('x86_64')) throw Error('BESU_HOST_SIZING_MISMATCH');
  const offerings = read(['ec2', 'describe-instance-type-offerings', '--location-type', 'availability-zone',
    '--filters', 'Name=instance-type,Values=m6i.xlarge', 'Name=location,Values=' + subnet.AvailabilityZone]).InstanceTypeOfferings;
  if (!offerings?.some(o => o.InstanceType === 'm6i.xlarge' && o.Location === subnet.AvailabilityZone))
    throw Error('BESU_HOST_TYPE_NOT_OFFERED');
  const result = validateHostInputs({ schemaVersion: 1, account: ACCOUNT, region: REGION, vpcId: VPC,
    subnetId, availabilityZone: subnet.AvailabilityZone, amiId, amiOwnerId: image.OwnerId,
    rootDeviceName: image.RootDeviceName, instanceType: 'm6i.xlarge' });
  if (previous && JSON.stringify(previous) !== JSON.stringify(result)) throw Error('BESU_HOST_RETAINED_INPUTS_DIFFER');
  return result;
}
function save(file, config) {
  try { fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (JSON.stringify(validateHostInputs(JSON.parse(fs.readFileSync(file, 'utf8')))) !== JSON.stringify(config))
      throw Error('BESU_HOST_RETAINED_INPUTS_DIFFER');
  }
}
if (require.main === module) {
  try {
    const [revision, file] = process.argv.slice(2);
    if (process.argv.length !== 4 || !/^[a-f0-9]{40}$/.test(revision || '') || !file)
      throw Error('BESU_HOST_EXACT_REVISION_AND_OUTPUT_REQUIRED');
    const root = path.resolve(__dirname, '../../..');
    if (execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 10000 }).trim() !== revision)
      throw Error('BESU_HOST_CHECKOUT_MISMATCH');
    const existing = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
    const inputs = prepare(existing, existing?.subnetId);
    save(file, inputs);
    console.log(JSON.stringify({ status: 'BESU_HOST_INPUTS_READY', readOnlyAws: true, reused: existing !== undefined,
      sourceRevision: revision, file, inputs, capacityReservationEstablished: false, ssmConnectivityEstablished: false }));
  } catch (error) {
    const safeCode = /^BESU_HOST_[A-Z_]+$/.test(error.message || '') ? error.message : 'BESU_HOST_PREFLIGHT_FAILED';
    // AWS stderr contains the exact action/access failure; do not suppress it as a generic failure.
    if (error.stderr) process.stderr.write(String(error.stderr));
    console.error(JSON.stringify({ status: 'BESU_HOST_NOT_CONFIRMED', code: safeCode }));
    process.exitCode = 1;
  }
}
module.exports = { prepare, save, READS };
