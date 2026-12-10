import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { RuntimeCredentialsStack, RuntimeCredentialsProps, DATABASE_ADMIN_SECRET } from '../lib/runtime-credentials-stack';
import { BACKEND_IMAGES } from '../lib/container-registry-stack';
function stack(overrides: Partial<RuntimeCredentialsProps> = {}) {
  return new RuntimeCredentialsStack(new cdk.App(), 'CredentialsTest', {
    targetAccount: '640237069320', adminSecretArn: DATABASE_ADMIN_SECRET, ...overrides,
  });
}
test('generates six separate credentials with no plaintext and retains secret/log state', () => {
  const t = Template.fromStack(stack());
  t.resourceCountIs('AWS::SecretsManager::Secret', 6);
  t.resourceCountIs('AWS::Logs::LogGroup', 7);
  t.resourceCountIs('AWS::IAM::Role', 14);
  expect(Object.keys(t.toJSON().Resources)).toHaveLength(27);
  const users = new Set();
  for (const r of Object.values(t.findResources('AWS::SecretsManager::Secret')) as any[]) {
    expect(r.Properties.SecretString).toBeUndefined();
    expect(r.Properties.GenerateSecretString).toMatchObject({ GenerateStringKey: 'password', PasswordLength: 32 });
    const template = JSON.parse(r.Properties.GenerateSecretString.SecretStringTemplate);
    expect(Object.keys(template)).toEqual(['username']);
    users.add(template.username);
    expect(r.DeletionPolicy).toBe('Retain');
  }
  expect(users.size).toBe(6);
  for (const r of Object.values(t.findResources('AWS::Logs::LogGroup')) as any[]) {
    expect(r.Properties.RetentionInDays).toBe(14);
    expect(r.DeletionPolicy).toBe('Retain');
  }
  t.resourceCountIs('AWS::ECS::TaskDefinition', 0);
  t.resourceCountIs('AWS::RDS::DBCluster', 0);
});
test('service execution roles pull only their image and read only their own credential', () => {
  const t = Template.fromStack(stack());
  const roles = Object.values(t.findResources('AWS::IAM::Role')) as any[];
  for (const service of BACKEND_IMAGES) {
    const role = roles.find(r => r.Properties.RoleName === 'stablecoins-testing-' + service + '-execution');
    expect(role.Properties.ManagedPolicyArns).toBeUndefined();
    const statements = role.Properties.Policies[0].PolicyDocument.Statement;
    expect(statements).toHaveLength(4);
    expect(statements.find((s: any) => s.Resource === '*').Action).toEqual(['ecr:GetAuthorizationToken']);
    expect(statements.find((s: any) => s.Action.includes('ecr:BatchGetImage')).Resource)
      .toEqual(['arn:aws:ecr:us-west-2:640237069320:repository/stablecoins-test/' + service]);
    const secret = Object.entries(t.findResources('AWS::SecretsManager::Secret'))
      .find(([, r]: any) => r.Properties.Name === 'stablecoins/testing/database/' + service)!;
    expect(statements.find((s: any) => s.Action.includes('secretsmanager:GetSecretValue')).Resource)
      .toEqual([{ Ref: secret[0] }]);
    expect(statements.find((s: any) => s.Action.includes('logs:PutLogEvents')).Resource)
      .toBe('arn:aws:logs:us-west-2:640237069320:log-group:/stablecoins/test/services/' + service + ':log-stream:*');
    const task = roles.find(r => r.Properties.RoleName === 'stablecoins-testing-' + service + '-task');
    expect(task.Properties.Policies).toBeUndefined();
  }
});
test('only the controlled migration task can read the exact admin secret and six service secrets', () => {
  const t = Template.fromStack(stack());
  const roles = Object.values(t.findResources('AWS::IAM::Role')) as any[];
  const readers = roles.filter(r => JSON.stringify(r.Properties.Policies || []).includes(DATABASE_ADMIN_SECRET));
  expect(readers).toHaveLength(1);
  expect(readers[0].Properties.RoleName).toBe('stablecoins-testing-migration-task');
  const s = readers[0].Properties.Policies[0].PolicyDocument.Statement;
  expect(s).toHaveLength(1);
  expect(s[0].Action).toEqual(['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret']);
  expect(s[0].Resource).toHaveLength(7);
  const execution = roles.find(r => r.Properties.RoleName === 'stablecoins-testing-migration-execution');
  expect(JSON.stringify(execution.Properties.Policies)).not.toContain('secretsmanager:');
});
test('trust is ECS-only in the intended account/region with no deployment or write grants', () => {
  const t = Template.fromStack(stack());
  for (const r of Object.values(t.findResources('AWS::IAM::Role')) as any[]) {
    expect(r.Properties.AssumeRolePolicyDocument.Statement).toEqual([{ Effect: 'Allow',
      Principal: { Service: 'ecs-tasks.amazonaws.com' }, Action: 'sts:AssumeRole',
      Condition: { StringEquals: { 'aws:SourceAccount': '640237069320' },
        ArnLike: { 'aws:SourceArn': 'arn:aws:ecs:us-west-2:640237069320:*' } } }]);
    const actions = (r.Properties.Policies || []).flatMap((p: any) => p.PolicyDocument.Statement.flatMap((s: any) => s.Action));
    expect(actions.some((a: string) => /iam:|kms:|rds:|ec2:|ecs:|cloudformation:|PutSecret|Delete|PutImage|UploadLayer/.test(a))).toBe(false);
  }
});
test('uses caller credentials, protects the stack and rejects unreviewed identities', () => {
  const app = new cdk.App();
  const s = new RuntimeCredentialsStack(app, 'CredentialsTest', {
    targetAccount: '640237069320', adminSecretArn: DATABASE_ADMIN_SECRET,
  });
  const a = app.synth().getStackArtifact(s.artifactId);
  expect(a.assumeRoleArn).toBeUndefined();
  expect(a.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(s.terminationProtection).toBe(true);
  for (const change of [{ targetAccount: '' }, { targetAccount: '123456789012' },
    { env: { account: '123456789012' } }, { env: { region: 'us-east-1' } },
    { adminSecretArn: '' }, { adminSecretArn: 'arn:aws:secretsmanager:us-west-2:640237069320:secret:other' }]) {
    expect(() => stack(change)).toThrow('MISMATCH');
  }
});
