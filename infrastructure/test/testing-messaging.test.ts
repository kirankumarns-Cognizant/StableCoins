import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TestingMessagingStack } from '../lib/testing-messaging-stack';
import { MESSAGING_ROUTES, QUEUE_OWNERS, MESSAGING_BUS, messagingQueueName, MessagingQueue, ruleArn } from '../lib/testing-messaging-contract';

function template(overrides: object = {}) {
  return Template.fromStack(new TestingMessagingStack(new cdk.App(), 'Messaging', {
    targetAccount: '640237069320', sourceRevision: 'a'.repeat(40), ...overrides,
  })).toJSON();
}
const resources = (t: any, type: string): any[] => Object.values(t.Resources).filter((r: any) => r.Type === type);

test('creates only isolated messaging resources and policies for existing task roles', () => {
  const t = template();
  expect([...new Set(Object.values(t.Resources).map((r: any) => r.Type))].sort()).toEqual([
    'AWS::Events::EventBus', 'AWS::Events::Rule', 'AWS::IAM::Policy', 'AWS::SQS::Queue', 'AWS::SQS::QueuePolicy',
  ]);
  expect(resources(t, 'AWS::Events::EventBus').map(r => r.Properties.Name)).toEqual([MESSAGING_BUS]);
  expect(resources(t, 'AWS::SQS::Queue')).toHaveLength(35);
  expect(resources(t, 'AWS::Events::Rule')).toHaveLength(16);
  expect(resources(t, 'AWS::IAM::Policy')).toHaveLength(6);
  expect(Object.keys(t.Outputs)).toHaveLength(8);
  for (const queue of resources(t, 'AWS::SQS::Queue')) {
    expect(queue.DeletionPolicy).toBe('Retain');
    expect(queue.Properties.QueueName).toMatch(/^stablecoins-testing-/);
    expect(queue.Properties.SqsManagedSseEnabled).toBe(true);
    if (queue.Properties.RedrivePolicy) {
      expect(queue.Properties.RedrivePolicy.maxReceiveCount).toBe(3);
      expect(queue.Properties.VisibilityTimeout).toBe(120);
      expect(queue.Properties.ReceiveMessageWaitTimeSeconds).toBe(20);
    } else expect(queue.Properties.MessageRetentionPeriod).toBe(1209600);
  }
});

test('preserves domain bodies and required fanout, and isolates the non-business probe', () => {
  const rules = resources(template(), 'AWS::Events::Rule');
  for (const rule of rules) for (const target of rule.Properties.Targets) {
    expect(target.InputPath).toBe('$.detail');
    expect(target.DeadLetterConfig.Arn).toBeDefined();
    expect(target.RetryPolicy).toEqual({ MaximumEventAgeInSeconds: 86400, MaximumRetryAttempts: 185 });
    expect(target.RoleArn).toBeUndefined();
  }
  const destinations = (type: string) => MESSAGING_ROUTES.filter(r => r.types.includes(type)).flatMap(r => r.queues).sort();
  expect(destinations('RoutingEvidenceRequested')).toEqual(['flow-quote', 'flow-treasury']);
  expect(destinations('StablecoinExecutionRequested')).toEqual(['flow-reservation', 'flow-validation', 'visa-payout']);
  expect(destinations('VisaPayoutInitiated')).toEqual(['ledger-payout', 'visa-payout']);
  expect(destinations('InfrastructureConnectivityCheck')).toEqual(['messaging-check']);
  expect(MESSAGING_ROUTES.filter(r => r.source === 'stablecoins.infrastructure-check')).toHaveLength(1);
  expect(MESSAGING_ROUTES.some(r => r.types.some(type => /^(Besu|Issuer)/.test(type)))).toBe(false);
});

test('queue delivery grants are restricted to exact matching rules and same account; transport is TLS-only', () => {
  const t = template();
  const rules = new Set(MESSAGING_ROUTES.map(route => ruleArn(route.id)));
  for (const resource of resources(t, 'AWS::SQS::QueuePolicy')) {
    const statements = resource.Properties.PolicyDocument.Statement;
    expect(statements.find((s: any) => s.Effect === 'Deny')).toMatchObject({
      Principal: '*', Action: 'sqs:*', Condition: { Bool: { 'aws:SecureTransport': 'false' } },
    });
    for (const allow of statements.filter((s: any) => s.Effect === 'Allow')) {
      expect(allow.Principal).toEqual({ Service: 'events.amazonaws.com' });
      expect(allow.Action).toBe('sqs:SendMessage');
      expect(allow.Condition.StringEquals).toEqual({ 'aws:SourceAccount': '640237069320' });
      for (const arn of allow.Condition.ArnEquals['aws:SourceArn']) expect(rules.has(arn)).toBe(true);
    }
  }
  for (const [key, owner] of Object.entries(QUEUE_OWNERS)) {
    const queueEntry = Object.entries(t.Resources).find(([, r]: any) => r.Type === 'AWS::SQS::Queue' && r.Properties.QueueName === messagingQueueName(key as MessagingQueue));
    expect(queueEntry).toBeDefined();
    const queueId = queueEntry![0];
    const policy = resources(t, 'AWS::SQS::QueuePolicy').find(r => r.Properties.Queues.some((q: any) => q.Ref === queueId));
    const allow = policy.Properties.PolicyDocument.Statement.find((s: any) => s.Effect === 'Allow');
    expect(allow.Condition.ArnEquals['aws:SourceArn'].sort()).toEqual(
      MESSAGING_ROUTES.filter(route => route.queues.includes(key as MessagingQueue)).map(route => ruleArn(route.id)).sort());
    if (owner === 'operator') expect(['routing-decisions', 'messaging-check']).toContain(key);
  }
});

test('existing service roles consume only owned queues and only three publishers can put their own source on this bus', () => {
  const t = template();
  const lookup = new Map(Object.entries(t.Resources).filter(([, r]: any) => r.Type === 'AWS::SQS::Queue')
    .map(([id, r]: any) => [id, r.Properties.QueueName]));
  for (const policy of resources(t, 'AWS::IAM::Policy')) {
    const role = policy.Properties.Roles[0];
    expect(policy.Properties.Roles).toHaveLength(1);
    const service = role.replace(/^stablecoins-testing-/, '').replace(/-task$/, '');
    const statements = policy.Properties.PolicyDocument.Statement;
    const consume = statements.find((s: any) => s.Action.includes('sqs:ReceiveMessage'));
    expect(consume.Action.sort()).toEqual(['sqs:ChangeMessageVisibility', 'sqs:DeleteMessage', 'sqs:GetQueueAttributes', 'sqs:GetQueueUrl', 'sqs:ReceiveMessage'].sort());
    expect(consume.Resource.map((arn: any) => lookup.get(arn['Fn::GetAtt'][0])).sort()).toEqual(
      Object.entries(QUEUE_OWNERS).filter(([, owner]) => owner === service).map(([key]) => messagingQueueName(key as MessagingQueue)).sort());
    const publish = statements.find((s: any) => s.Action.includes('events:PutEvents'));
    if (['payment-service', 'compliance-quote-service', 'blockchain-service'].includes(service)) {
      expect(publish.Condition.StringEquals).toEqual({ 'events:source': 'stablecoins.' + service });
      expect(publish.Resource).toEqual({ 'Fn::GetAtt': ['PaymentBus', 'Arn'] });
    } else expect(publish).toBeUndefined();
    expect(JSON.stringify(statements)).not.toMatch(/secretsmanager|iam:|kms:|sqs:SendMessage|sqs:CreateQueue|\"Resource\":\"\*\"/);
  }
});

test('consumer ownership covers every existing non-Besu Java SQS listener', () => {
  const root = path.resolve(__dirname, '../../services');
  const seen = new Set<string>();
  function walk(directory: string, service: string) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file, service);
      else if (entry.name.endsWith('.java')) for (const match of fs.readFileSync(file, 'utf8').matchAll(/@SqsListener\("\$\{app\.sqs\.([a-z-]+)-queue-name/g)) {
        if (match[1] === 'besu-ledger-funding') continue;
        expect(QUEUE_OWNERS[match[1] as MessagingQueue]).toBe(service);
        seen.add(match[1]);
      }
    }
  }
  for (const service of ['payment-service', 'compliance-quote-service', 'blockchain-service', 'settlement-ledger-service', 'reconciliation-service', 'visa-simulator']) walk(path.join(root, service, 'src/main/java'), service);
  expect([...seen].sort()).toEqual(Object.keys(QUEUE_OWNERS).filter(key => QUEUE_OWNERS[key as MessagingQueue] !== 'operator').sort());
});

test('fails closed on wrong target account, region and unversioned source', () => {
  for (const props of [{ targetAccount: 'other' }, { env: { account: 'other' } }, { env: { region: 'us-east-1' } }, { sourceRevision: 'main' }]) expect(() => template(props)).toThrow();
});

test('business routing exactly matches the existing accepted default stack', () => {
  const code = `
    const cdk=require('aws-cdk-lib'),{Template}=require('aws-cdk-lib/assertions');
    const {InfrastructureStack}=require('./lib/infrastructure-stack');
    const {TestingMessagingStack}=require('./lib/testing-messaging-stack');
    function normalize(t,prefix){
      const queues=new Map(Object.entries(t.Resources).filter(([,r])=>r.Type==='AWS::SQS::Queue').map(([id,r])=>[id,r.Properties.QueueName.replace(prefix,'').replace(/-queue$/,'')]));
      return Object.values(t.Resources).filter(r=>r.Type==='AWS::Events::Rule'&&!r.Properties.EventPattern.source.includes('stablecoins.infrastructure-check')).map(r=>({source:r.Properties.EventPattern.source,types:[...r.Properties.EventPattern['detail-type']].sort(),queues:r.Properties.Targets.map(target=>queues.get(target.Arn['Fn::GetAtt'][0])).sort(),paths:r.Properties.Targets.map(target=>target.InputPath)})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    }
    const old=normalize(Template.fromStack(new InfrastructureStack(new cdk.App(),'Legacy')).toJSON(),'stablecoin-');
    const current=normalize(Template.fromStack(new TestingMessagingStack(new cdk.App(),'Testing',{targetAccount:'640237069320',sourceRevision:'a'.repeat(40)})).toJSON(),'stablecoins-testing-');
    if(old.length!==15||JSON.stringify(old)!==JSON.stringify(current))throw Error('BUSINESS_ROUTE_PARITY_FAILED');
    console.log('BUSINESS_ROUTE_PARITY_PASSED');
  `;
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) if (key.startsWith('SQS_') || key === 'EVENTBRIDGE_BUS_NAME') delete environment[key];
  environment.BESU_FUNDING_EVENTS_ENABLED = 'false';
  environment.TS_NODE_COMPILER_OPTIONS = JSON.stringify({ module: 'CommonJS', moduleResolution: 'Node' });
  const result = spawnSync(process.execPath, ['-r', 'ts-node/register/transpile-only', '-e', code], {
    cwd: path.resolve(__dirname, '..'), env: environment, encoding: 'utf8', timeout: 45000, windowsHide: true,
  });
  expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' });
  expect(result.stdout).toContain('BUSINESS_ROUTE_PARITY_PASSED');
}, 60000);
