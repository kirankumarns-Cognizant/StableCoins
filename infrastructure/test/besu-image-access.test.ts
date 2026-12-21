import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { BesuImageAccessStack } from '../lib/besu-image-access-stack';

const props = {
  targetAccount: '640237069320',
  sourceRevision: 'a'.repeat(40),
  imagePullConfirmation: 'stablecoins-besu-private-image-pull',
};

function template() {
  return Template.fromStack(new BesuImageAccessStack(new cdk.App(), 'Access', props));
}

test('creates only one inline policy on the existing host role', () => {
  const resources = template().toJSON().Resources;
  expect(Object.values(resources)).toHaveLength(1);
  const resource: any = Object.values(resources)[0];
  expect(resource.Type).toBe('AWS::IAM::Policy');
  expect(resource.Properties.Roles).toEqual(['stablecoins-testing-besu-host']);
  expect(resource.Properties.PolicyName).toBe('stablecoins-testing-besu-ecr-read');
});

test('authorization token is region restricted', () => {
  const policy: any = Object.values(
    template().findResources('AWS::IAM::Policy'))[0];
  expect(policy.Properties.PolicyDocument.Statement[0]).toEqual({
    Effect: 'Allow',
    Action: ['ecr:GetAuthorizationToken'],
    Resource: '*',
    Condition: { StringEquals: { 'aws:RequestedRegion': 'us-west-2' } },
  });
});

test('only pull actions are granted on the dedicated repository', () => {
  const policy: any = Object.values(
    template().findResources('AWS::IAM::Policy'))[0];
  const statements = policy.Properties.PolicyDocument.Statement;
  expect(statements).toHaveLength(2);
  expect(statements[1]).toEqual({
    Effect: 'Allow',
    Action: [
      'ecr:BatchCheckLayerAvailability',
      'ecr:BatchGetImage',
      'ecr:GetDownloadUrlForLayer',
    ],
    Resource: 'arn:aws:ecr:us-west-2:640237069320:repository/stablecoins-test/besu-runtime',
    Condition: { StringEquals: { 'aws:RequestedRegion': 'us-west-2' } },
  });
});

test('wrong account region revision and confirmation are refused', () => {
  const cases = [
    { targetAccount: '111111111111' },
    { env: { account: '111111111111', region: 'us-west-2' } },
    { env: { account: '640237069320', region: 'us-east-1' } },
    { sourceRevision: 'main' },
    { imagePullConfirmation: 'wrong' },
  ];
  for (const change of cases)
    expect(() => new BesuImageAccessStack(
      new cdk.App(), 'Rejected', { ...props, ...change })).toThrow();
});

test('outputs preserve disabled chain and mint boundaries', () => {
  const t = template();
  t.hasOutput('SourceRevision', { Value: props.sourceRevision });
  t.hasOutput('ChainStartupAllowed', { Value: 'false' });
  t.hasOutput('MintEnabled', { Value: 'false' });
});
