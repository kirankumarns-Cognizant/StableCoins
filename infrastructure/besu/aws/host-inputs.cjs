'use strict';
const ACCOUNT = '640237069320', REGION = 'us-west-2', VPC = 'vpc-0280aee6a1fe315c2';
const SUBNETS = ['subnet-02caba1e30eba8830', 'subnet-07aa4b42296be359a'];
const AMI_PARAMETER = '/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64';
const KEYS = ['schemaVersion', 'account', 'region', 'vpcId', 'subnetId', 'availabilityZone',
  'amiId', 'amiOwnerId', 'rootDeviceName', 'instanceType'];
function validateHostInputs(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join() !== [...KEYS].sort().join() ||
      KEYS.some(key => key !== 'schemaVersion' && typeof value[key] !== 'string') || value.schemaVersion !== 1 ||
      value.account !== ACCOUNT || value.region !== REGION || value.vpcId !== VPC ||
      !SUBNETS.includes(value.subnetId) || !/^us-west-2[ab]$/.test(value.availabilityZone) ||
      !/^ami-[a-f0-9]{17}$/.test(value.amiId) || !/^[0-9]{12}$/.test(value.amiOwnerId) ||
      !/^\/dev\/(xvda|sda1)$/.test(value.rootDeviceName) || value.instanceType !== 'm6i.xlarge')
    throw Error('BESU_HOST_INPUTS_INVALID');
  // Return a canonical nonsecret allowlist; arbitrary user data/IAM/SSH settings cannot enter CDK.
  return Object.fromEntries(KEYS.map(key => [key, value[key]]));
}
module.exports = { ACCOUNT, REGION, VPC, SUBNETS, AMI_PARAMETER, validateHostInputs };
