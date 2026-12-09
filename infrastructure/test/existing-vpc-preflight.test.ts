import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

function run(changes: Record<string, any> = {}) {
  const calls: string[][] = [], output: any[] = [];
  const processMock = { env: {}, exitCode: 0 };
  const data: Record<string, any> = {
    'get-caller-identity': { Account: '640237069320' },
    'describe-vpcs': { Vpcs: [{ State: 'available', CidrBlock: '10.1.0.0/16' }] },
    enableDnsSupport: { EnableDnsSupport: { Value: true } },
    enableDnsHostnames: { EnableDnsHostnames: { Value: true } },
    'describe-subnets': { Subnets: [] },
    'describe-internet-gateways': { InternetGateways: [] },
    'get-service-quota': { Quota: { Value: 6 } },
    'describe-addresses': { Addresses: Array(5).fill({}) },
    ...changes,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../scripts/existing-vpc-preflight.cjs'), 'utf8'), {
    require: (name: string) => {
      if (name !== 'node:child_process') throw Error('UNEXPECTED_MODULE');
      return { execFileSync: (cmd: string, args: string[]) => {
        expect(cmd).toBe('aws');
        expect(args).toContain('us-west-2');
        calls.push(args);
        const key = args.includes('--attribute') ? args[args.indexOf('--attribute') + 1] : args[1];
        if (!(key in data)) throw Error('UNEXPECTED_AWS_OPERATION');
        return JSON.stringify(data[key]);
      } };
    },
    process: processMock,
    console: { log: (s: string) => output.push(JSON.parse(s)), error: (s: string) => output.push(JSON.parse(s)) },
  });
  return { calls, output, exitCode: processMock.exitCode };
}

test('preflight observes only reads and reports the exact account/VPC with available capacity', () => {
  const result = run();
  expect(result.exitCode).toBe(0);
  expect(result.calls).toHaveLength(8);
  expect(result.output[0]).toMatchObject({ status: 'EXISTING_VPC_INITIAL_PREFLIGHT_PASSED', mutations: false });
  expect(result.calls.every(args => /^(describe-|get-)/.test(args[1]))).toBe(true);
});

test.each([
  ['account', { 'get-caller-identity': { Account: '123456789012' } }],
  ['CIDR', { 'describe-vpcs': { Vpcs: [{ State: 'available', CidrBlock: '10.80.0.0/16' }] } }],
  ['DNS', { enableDnsHostnames: { EnableDnsHostnames: { Value: false } } }],
  ['occupied VPC', { 'describe-subnets': { Subnets: [{}] } }],
  ['gateway', { 'describe-internet-gateways': { InternetGateways: [{}] } }],
  ['capacity', { 'get-service-quota': { Quota: { Value: 5 } } }],
])('preflight stops on unexpected %s evidence', (_, changes) => {
  const result = run(changes);
  expect(result.exitCode).toBe(1);
  expect(result.output[0].status).toBe('EXISTING_VPC_PREFLIGHT_FAILED');
});
