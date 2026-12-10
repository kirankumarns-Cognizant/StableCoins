import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { BACKEND_IMAGES } from './container-registry-stack';

export const DATABASE_ADMIN_SECRET = 'arn:aws:secretsmanager:us-west-2:640237069320:secret:rds!cluster-85ca6282-ef27-4116-ad34-90f5a70dfd6b-bpuRhC';
export const SERVICE_DATABASE_USERS: Record<typeof BACKEND_IMAGES[number], string> = {
  'payment-service': 'sc_payment', 'compliance-quote-service': 'sc_compliance',
  'blockchain-service': 'sc_blockchain', 'settlement-ledger-service': 'sc_ledger',
  'reconciliation-service': 'sc_reconciliation', 'visa-simulator': 'sc_visa',
};
export interface RuntimeCredentialsProps extends cdk.StackProps {
  targetAccount: string; adminSecretArn: string;
}

/** Identities and secret references only. Never reads credentials or starts tasks. */
export class RuntimeCredentialsStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: RuntimeCredentialsProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('RUNTIME_CREDENTIALS_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('RUNTIME_CREDENTIALS_REGION_MISMATCH');
    if (props.adminSecretArn !== DATABASE_ADMIN_SECRET)
      throw new Error('RUNTIME_CREDENTIALS_ADMIN_SECRET_MISMATCH');
    super(scope, id, { ...props, analyticsReporting: false, terminationProtection: true,
      env: { account: props.targetAccount, region: 'us-west-2' },
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const trust = { Version: '2012-10-17', Statement: [{ Effect: 'Allow',
      Principal: { Service: 'ecs-tasks.amazonaws.com' }, Action: 'sts:AssumeRole',
      Condition: { StringEquals: { 'aws:SourceAccount': props.targetAccount },
        ArnLike: { 'aws:SourceArn': 'arn:aws:ecs:us-west-2:' + props.targetAccount + ':*' } },
    }] };
    const repositoryArn = (service: string) =>
      'arn:aws:ecr:us-west-2:' + props.targetAccount + ':repository/stablecoins-test/' + service;
    const secretRead = (resources: string[]) => ({ Effect: 'Allow',
      Action: ['secretsmanager:GetSecretValue', 'secretsmanager:DescribeSecret'], Resource: resources });
    const executionStatements = (repositories: string[], logName: string) => [
      { Effect: 'Allow', Action: ['ecr:GetAuthorizationToken'], Resource: '*' },
      { Effect: 'Allow', Action: ['ecr:BatchCheckLayerAvailability', 'ecr:GetDownloadUrlForLayer',
        'ecr:BatchGetImage'], Resource: repositories },
      { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: 'arn:aws:logs:us-west-2:' + props.targetAccount + ':log-group:' + logName + ':log-stream:*' },
    ];
    const makeRole = (id: string, name: string, statements: object[] = []) => new iam.CfnRole(this, id, {
      roleName: name, assumeRolePolicyDocument: trust, maxSessionDuration: 3600,
      policies: statements.length ? [{ policyName: 'ScopedTaskAccess',
        policyDocument: { Version: '2012-10-17', Statement: statements } }] : undefined,
    });
    const bindings: Record<string, object> = {};
    const serviceSecretArns: string[] = [];
    for (const service of BACKEND_IMAGES) {
      const logName = '/stablecoins/test/services/' + service;
      const group = new logs.CfnLogGroup(this, service + 'Logs', { logGroupName: logName, retentionInDays: 14 });
      group.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      const secret = new secrets.CfnSecret(this, service + 'DatabaseSecret', {
        name: 'stablecoins/testing/database/' + service,
        description: 'Dedicated database credential for StableCoins ' + service + '; SQL user provisioning is separate',
        generateSecretString: { secretStringTemplate: JSON.stringify({ username: SERVICE_DATABASE_USERS[service] }),
          generateStringKey: 'password', passwordLength: 32, excludePunctuation: true, includeSpace: false },
      });
      secret.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      serviceSecretArns.push(secret.ref);
      const execution = makeRole(service + 'ExecutionRole', 'stablecoins-testing-' + service + '-execution',
        [...executionStatements([repositoryArn(service)], logName), secretRead([secret.ref])]);
      // Deliberately no AWS grants yet. Add exact messaging permissions in stage 4;
      // signing/issuer access requires the separate approved stage 7 configuration.
      const task = makeRole(service + 'TaskRole', 'stablecoins-testing-' + service + '-task');
      bindings[service] = { executionRoleArn: execution.attrArn, taskRoleArn: task.attrArn,
        databaseSecretArn: secret.ref, logGroupName: logName,
        secrets: [{ name: 'DB_USER', valueFrom: secret.ref + ':username::' },
          { name: 'DB_PASSWORD', valueFrom: secret.ref + ':password::' }] };
    }
    const migrationLogName = '/stablecoins/test/migration';
    const migrationLogs = new logs.CfnLogGroup(this, 'MigrationLogs', {
      logGroupName: migrationLogName, retentionInDays: 14,
    });
    migrationLogs.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const migrationExecution = makeRole('MigrationExecutionRole', 'stablecoins-testing-migration-execution',
      executionStatements(BACKEND_IMAGES.map(repositoryArn), migrationLogName));
    // Controlled one-off bootstrap/migration identity only: never attach to a service.
    const migrationTask = makeRole('MigrationTaskRole', 'stablecoins-testing-migration-task',
      [secretRead([props.adminSecretArn, ...serviceSecretArns])]);
    new cdk.CfnOutput(this, 'ServiceCredentialBindings', { value: cdk.Fn.toJsonString(bindings) });
    new cdk.CfnOutput(this, 'MigrationExecutionRoleArn', { value: migrationExecution.attrArn });
    new cdk.CfnOutput(this, 'MigrationTaskRoleArn', { value: migrationTask.attrArn });
    new cdk.CfnOutput(this, 'MigrationLogGroup', { value: migrationLogName });
  }
}
