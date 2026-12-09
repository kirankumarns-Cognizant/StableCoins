#!/usr/bin/env node
'use strict';
const { execFileSync } = require('node:child_process');
const account = '640237069320';
const vpc = 'vpc-0280aee6a1fe315c2';
function aws(service, operation, args = []) {
  return JSON.parse(execFileSync('aws', [service, operation, '--region', 'us-west-2',
    '--output', 'json', ...args], {
    encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, AWS_PAGER: '' },
  }));
}
function requireEvidence(ok, code) { if (!ok) throw Error(code); }
try {
  requireEvidence(aws('sts', 'get-caller-identity').Account === account, 'ACCOUNT_MISMATCH');
  const network = aws('ec2', 'describe-vpcs', ['--vpc-ids', vpc]).Vpcs;
  requireEvidence(network.length === 1 && network[0].State === 'available'
    && network[0].CidrBlock === '10.1.0.0/16', 'VPC_IDENTITY_OR_STATE_MISMATCH');
  for (const [attribute, key] of [['enableDnsSupport', 'EnableDnsSupport'],
    ['enableDnsHostnames', 'EnableDnsHostnames']]) {
    requireEvidence(aws('ec2', 'describe-vpc-attribute', ['--vpc-id', vpc,
      '--attribute', attribute])[key]?.Value === true, 'DNS_REQUIRED_' + key);
  }
  requireEvidence(aws('ec2', 'describe-subnets', ['--filters', `Name=vpc-id,Values=${vpc}`])
    .Subnets.length === 0, 'INITIAL_DEPLOY_REQUIRES_EMPTY_VPC');
  requireEvidence(aws('ec2', 'describe-internet-gateways', ['--filters', `Name=attachment.vpc-id,Values=${vpc}`])
    .InternetGateways.length === 0, 'EXISTING_GATEWAY_REQUIRES_REVIEW');
  const quota = aws('service-quotas', 'get-service-quota',
    ['--service-code', 'ec2', '--quota-code', 'L-0263D0A3']).Quota.Value;
  const used = aws('ec2', 'describe-addresses').Addresses.length;
  requireEvidence(quota > used, 'NO_ELASTIC_IP_CAPACITY');
  console.log(JSON.stringify({ status: 'EXISTING_VPC_INITIAL_PREFLIGHT_PASSED',
    account, region: 'us-west-2', vpcId: vpc, cidr: '10.1.0.0/16',
    elasticIpQuota: quota, allocatedElasticIps: used, mutations: false }, null, 2));
} catch (error) {
  // AWS stderr is deliberately not echoed; no credential/configuration dumps.
  console.error(JSON.stringify({ status: 'EXISTING_VPC_PREFLIGHT_FAILED',
    code: error.status !== undefined ? 'AWS_READ_FAILED_CHECK_SESSION_AND_PERMISSIONS' : error.message,
    mutations: false }));
  process.exitCode = 1;
}
