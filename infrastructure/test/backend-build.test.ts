import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { BackendBuildStack, BackendBuildProps, BUILD_CONNECTION, BUILD_PROJECT } from '../lib/backend-build-stack';
function stack(overrides: Partial<BackendBuildProps> = {}) {
  return new BackendBuildStack(new cdk.App(), 'BuildTest', { targetAccount: '640237069320', ...overrides });
}

test('builder is manual, bounded and isolated from runtime deployment', () => {
  const t = Template.fromStack(stack());
  t.resourceCountIs('AWS::CodeBuild::Project', 1);
  t.resourceCountIs('AWS::IAM::Role', 1);
  t.resourceCountIs('AWS::Logs::LogGroup', 1);
  expect(Object.keys(t.toJSON().Resources)).toHaveLength(3);
  const p = Object.values(t.findResources('AWS::CodeBuild::Project'))[0] as any;
  expect(p.Properties).toMatchObject({ Name: BUILD_PROJECT, ConcurrentBuildLimit: 1,
    TimeoutInMinutes: 60, QueuedTimeoutInMinutes: 15, Artifacts: { Type: 'NO_ARTIFACTS' },
    Cache: { Type: 'NO_CACHE' }, Environment: { Type: 'LINUX_CONTAINER',
      ComputeType: 'BUILD_GENERAL1_MEDIUM', Image: 'aws/codebuild/standard:7.0', PrivilegedMode: true } });
  expect(p.Properties.VpcConfig).toBeUndefined();
  expect(p.Properties.Triggers).toBeUndefined();
  expect(p.Properties.Source).toMatchObject({ Type: 'GITHUB',
    Location: 'https://github.com/kirankumarns-Cognizant/StableCoins.git',
    Auth: { Type: 'CODECONNECTIONS', Resource: BUILD_CONNECTION },
    BuildSpec: 'infrastructure/build/backend.yml', ReportBuildStatus: false });
  expect(p.Properties.Environment.EnvironmentVariables).toContainEqual({ Name: 'BUILD_MODE', Value: 'validate', Type: 'PLAINTEXT' });
  expect(p.Properties.Environment.EnvironmentVariables).toContainEqual({ Name: 'EXPECTED_SOURCE_REVISION', Value: 'REQUIRED_AT_START', Type: 'PLAINTEXT' });
});

test('role grants only source connection, six ECR repositories and the project log stream', () => {
  const t = Template.fromStack(stack());
  const r = Object.values(t.findResources('AWS::IAM::Role'))[0] as any;
  const trust = r.Properties.AssumeRolePolicyDocument.Statement[0];
  expect(trust.Principal).toEqual({ Service: 'codebuild.amazonaws.com' });
  expect(trust.Condition).toEqual({ StringEquals: { 'aws:SourceAccount': '640237069320' },
    ArnEquals: { 'aws:SourceArn': `arn:aws:codebuild:us-west-2:640237069320:project/${BUILD_PROJECT}` } });
  expect(r.Properties.ManagedPolicyArns).toBeUndefined();
  const statements = r.Properties.Policies[0].PolicyDocument.Statement;
  expect(statements).toHaveLength(4);
  expect(statements.find((s: any) => s.Resource === '*').Action).toEqual(['ecr:GetAuthorizationToken']);
  expect(statements.find((s: any) => s.Action.includes('codeconnections:GetConnectionToken')).Resource).toBe(BUILD_CONNECTION);
  const ecr = statements.find((s: any) => s.Action.includes('ecr:PutImage'));
  expect(ecr.Resource).toHaveLength(6);
  expect(new Set(ecr.Resource).size).toBe(6);
  expect(ecr.Resource.every((s: string) => /^arn:aws:ecr:us-west-2:640237069320:repository\/stablecoins-test\/[a-z-]+$/.test(s))).toBe(true);
  const actions: string[] = statements.flatMap((s: any) => s.Action);
  expect(actions.some(a => /^(iam:|secretsmanager:|kms:|ecs:|ec2:|rds:|s3:|cloudformation:)/.test(a))).toBe(false);
  expect(actions.some(a => /Delete|\*/.test(a))).toBe(false);
  const logs = statements.find((s: any) => s.Action.includes('logs:PutLogEvents'));
  expect(logs.Resource).toBe(`arn:aws:logs:us-west-2:640237069320:log-group:/stablecoins/test/codebuild/${BUILD_PROJECT}:log-stream:*`);
});

test('caller credentials deploy builder without expanding bootstrap permissions', () => {
  const app = new cdk.App();
  const s = new BackendBuildStack(app, 'BuildTest', { targetAccount: '640237069320' });
  const a = app.synth().getStackArtifact(s.artifactId);
  expect(a.assumeRoleArn).toBeUndefined();
  expect(a.cloudFormationExecutionRoleArn).toBeUndefined();
});

test('rejects unreviewed account and region', () => {
  expect(() => stack({ targetAccount: '' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ targetAccount: '123456789012' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { account: '123456789012' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { region: 'us-east-1' } })).toThrow('REGION_MISMATCH');
});
