import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { NetworkBootstrapAccessStack } from '../lib/network-bootstrap-access-stack';

test('bootstrap repair grants only exact version-parameter reads to the existing execution role', () => {
  const app = new cdk.App();
  const stack = new NetworkBootstrapAccessStack(app, 'AccessTest', { targetAccount: '123456789012' });
  const t = Template.fromStack(stack);
  t.resourceCountIs('AWS::IAM::Policy', 1);
  t.hasResourceProperties('AWS::IAM::Policy', {
    PolicyName: 'StableCoinsBootstrapVersionRead',
    Roles: ['cdk-hnb659fds-cfn-exec-role-123456789012-us-west-2'],
    PolicyDocument: { Version: '2012-10-17', Statement: [{
      Effect: 'Allow', Action: ['ssm:GetParameter', 'ssm:GetParameters'],
      Resource: { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' },
        ':ssm:us-west-2:123456789012:parameter/cdk-bootstrap/hnb659fds/version']] },
    }] },
  });
  expect(Object.values(t.toJSON().Resources).map((r: any) => r.Type)).toEqual(['AWS::IAM::Policy']);
  expect(t.toJSON().Parameters).toBeUndefined();
  expect(t.toJSON().Rules).toBeUndefined();
  const artifact = app.synth().getStackArtifact(stack.artifactId);
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(artifact.requiresBootstrapStackVersion).toBeUndefined();
});

test('bootstrap repair rejects account mistakes and other regions before synthesis', () => {
  const app = new cdk.App();
  expect(() => new NetworkBootstrapAccessStack(app, 'Bad', { targetAccount: '' })).toThrow('ACCOUNT_ID');
  expect(() => new NetworkBootstrapAccessStack(app, 'BadAccount', {
    targetAccount: '123456789012', env: { account: '210987654321' },
  })).toThrow('ACCOUNT_MISMATCH');
  expect(() => new NetworkBootstrapAccessStack(app, 'BadRegion', {
    targetAccount: '123456789012', env: { region: 'us-east-1' },
  })).toThrow('REGION');
});
