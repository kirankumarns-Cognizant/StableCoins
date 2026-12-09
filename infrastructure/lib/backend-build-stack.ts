import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import { Construct } from 'constructs';
import { BACKEND_IMAGES } from './container-registry-stack';

export const BUILD_CONNECTION = 'arn:aws:codeconnections:us-west-2:640237069320:connection/af6d02b6-db03-40f6-8e82-aa81ed60d00e';
export const BUILD_PROJECT = 'stablecoins-test-backend-build';
export interface BackendBuildProps extends cdk.StackProps { targetAccount: string; }

/** On-demand builder only. It cannot deploy applications or access signing secrets. */
export class BackendBuildStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: BackendBuildProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('BUILD_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('BUILD_REGION_MISMATCH');
    super(scope, id, { ...props, analyticsReporting: false, env: { account: props.targetAccount, region: 'us-west-2' },
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const projectArn = `arn:aws:codebuild:us-west-2:${props.targetAccount}:project/${BUILD_PROJECT}`;
    const logName = `/stablecoins/test/codebuild/${BUILD_PROJECT}`;
    const logGroup = new logs.CfnLogGroup(this, 'BuildLogs', {
      logGroupName: logName, retentionInDays: 14,
    });
    logGroup.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const role = new iam.CfnRole(this, 'BuildRole', {
      assumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{
        Effect: 'Allow', Principal: { Service: 'codebuild.amazonaws.com' }, Action: 'sts:AssumeRole',
        Condition: { StringEquals: { 'aws:SourceAccount': props.targetAccount },
          ArnEquals: { 'aws:SourceArn': projectArn } },
      }] },
      policies: [{ policyName: 'StableCoinsBackendBuildOnly', policyDocument: {
        Version: '2012-10-17', Statement: [
          { Effect: 'Allow', Action: ['codeconnections:GetConnectionToken', 'codeconnections:GetConnection'],
            Resource: BUILD_CONNECTION },
          { Effect: 'Allow', Action: ['ecr:GetAuthorizationToken'], Resource: '*' },
          { Effect: 'Allow', Action: ['ecr:BatchCheckLayerAvailability', 'ecr:InitiateLayerUpload',
            'ecr:UploadLayerPart', 'ecr:CompleteLayerUpload', 'ecr:PutImage',
            'ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer', 'ecr:DescribeImages'],
            Resource: BACKEND_IMAGES.map(name => `arn:aws:ecr:us-west-2:${props.targetAccount}:repository/stablecoins-test/${name}`) },
          { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Resource: `arn:aws:logs:us-west-2:${props.targetAccount}:log-group:${logName}:log-stream:*` },
        ],
      } }],
    });
    const project = new codebuild.CfnProject(this, 'BackendBuild', {
      name: BUILD_PROJECT, description: 'Validate exact source revisions; optionally publish six backend images',
      serviceRole: role.attrArn, artifacts: { type: 'NO_ARTIFACTS' },
      source: { type: 'GITHUB', location: 'https://github.com/kirankumarns-Cognizant/StableCoins.git',
        auth: { type: 'CODECONNECTIONS', resource: BUILD_CONNECTION },
        buildSpec: 'infrastructure/build/backend.yml', gitCloneDepth: 1,
        reportBuildStatus: false, gitSubmodulesConfig: { fetchSubmodules: false } },
      sourceVersion: 'main', concurrentBuildLimit: 1,
      timeoutInMinutes: 60, queuedTimeoutInMinutes: 15,
      environment: { type: 'LINUX_CONTAINER', computeType: 'BUILD_GENERAL1_MEDIUM',
        image: 'aws/codebuild/standard:7.0', imagePullCredentialsType: 'CODEBUILD', privilegedMode: true,
        environmentVariables: [
          { name: 'BUILD_MODE', value: 'validate', type: 'PLAINTEXT' },
          { name: 'EXPECTED_SOURCE_REVISION', value: 'REQUIRED_AT_START', type: 'PLAINTEXT' },
        ] },
      logsConfig: { cloudWatchLogs: { status: 'ENABLED', groupName: logName },
        s3Logs: { status: 'DISABLED' } },
      cache: { type: 'NO_CACHE' }, badgeEnabled: false,
    });
    project.addDependency(logGroup);
    new cdk.CfnOutput(this, 'BuildProjectName', { value: project.ref });
    new cdk.CfnOutput(this, 'BuildLogGroup', { value: logName });
    new cdk.CfnOutput(this, 'BuildRoleArn', { value: role.attrArn });
  }
}
