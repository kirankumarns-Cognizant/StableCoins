import * as cdk from 'aws-cdk-lib';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ACCOUNT = '640237069320';
const REGION = 'us-west-2';
const PROJECT = 'stablecoins-test-besu-image-scan';
const REPOSITORY = 'stablecoins-test/besu-runtime';

export interface ScanPolicy {
  schemaVersion: number;
  classification: string;
  candidateImage: {
    reference: string;
    configDigest: string;
    platform: string;
    stage: string;
    defaultUser: string;
  };
  chainStartupAllowed: boolean;
  mintEnabled: boolean;
}

export function validateScanPolicy(value: unknown): ScanPolicy {
  const policy = value as Partial<ScanPolicy> | null;
  const image = policy?.candidateImage;
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) ||
      policy.schemaVersion !== 1 || policy.classification !== 'PRIVATE_DEMO' ||
      policy.chainStartupAllowed !== false || policy.mintEnabled !== false ||
      !image || typeof image.reference !== 'string' ||
      !/^hyperledger\/besu@sha256:[a-f0-9]{64}$/.test(image.reference) ||
      typeof image.configDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/.test(image.configDigest) ||
      image.platform !== 'linux/amd64' ||
      image.stage !== 'REVIEWED_CANDIDATE_NOT_NODE_START_APPROVAL' ||
      typeof image.defaultUser !== 'string') {
    throw new Error('BESU_SCAN_POLICY_INVALID');
  }
  return policy as ScanPolicy;
}

export interface BesuImageScanProps extends cdk.StackProps {
  targetAccount: string;
  sourceRevision: string;
  scanConfirmation: string;
}

/** Infrastructure only. Deployment never starts a build or a Besu container. */
export class BesuImageScanStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: BesuImageScanProps) {
    if (props.targetAccount !== ACCOUNT ||
        (props.env?.account && props.env.account !== ACCOUNT))
      throw new Error('BESU_SCAN_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== REGION)
      throw new Error('BESU_SCAN_REGION_MISMATCH');
    if (typeof props.sourceRevision !== 'string' ||
        !/^[a-f0-9]{40}$/.test(props.sourceRevision))
      throw new Error('BESU_SCAN_EXACT_REVISION_REQUIRED');
    if (props.scanConfirmation !== 'stablecoins-besu-image-scan')
      throw new Error('BESU_SCAN_CONFIRMATION_REQUIRED');
    super(scope, id, {
      ...props, env: { account: ACCOUNT, region: REGION },
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const sourceDirectory = join(__dirname, '../besu/aws');
    const policy = validateScanPolicy(JSON.parse(
      readFileSync(join(sourceDirectory, 'runtime-policy.json'), 'utf8')));
    const repository = new ecr.CfnRepository(this, 'BesuRepository', {
      repositoryName: REPOSITORY,
      imageTagMutability: ecr.TagMutability.IMMUTABLE,
      imageScanningConfiguration: { scanOnPush: true },
      encryptionConfiguration: { encryptionType: 'AES256' },
      emptyOnDelete: false,
    });
    repository.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const logGroup = new logs.LogGroup(this, 'ScanLogs', {
      logGroupName: '/stablecoins/test/codebuild/' + PROJECT,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    const role = new iam.Role(this, 'ScanRole', {
      roleName: 'stablecoins-testing-besu-image-scan',
      assumedBy: new iam.ServicePrincipal('codebuild.amazonaws.com', {
        conditions: {
          StringEquals: { 'aws:SourceAccount': ACCOUNT },
          ArnEquals: { 'aws:SourceArn': this.formatArn({
            service: 'codebuild', resource: 'project', resourceName: PROJECT,
          }) },
        },
      }),
    });
    logGroup.grantWrite(role);
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['ecr:GetAuthorizationToken', 'ecr:GetRegistryScanningConfiguration'],
      resources: ['*'],
      conditions: { StringEquals: { 'aws:RequestedRegion': REGION } },
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: [
        'ecr:DescribeRepositories', 'ecr:BatchGetImage',
        'ecr:BatchCheckLayerAvailability', 'ecr:InitiateLayerUpload',
        'ecr:UploadLayerPart', 'ecr:CompleteLayerUpload',
        'ecr:PutImage', 'ecr:DescribeImageScanFindings',
      ],
      resources: [repository.attrArn],
    }));
    const work = '/tmp/stablecoins-besu-scan';
    const commands = ['set -euo pipefail', 'umask 077', `mkdir -m 700 ${work}`];
    for (const name of ['runtime-policy.json', 'image-scan-gate.py', 'image-scan-job.py']) {
      const encoded = readFileSync(join(sourceDirectory, name)).toString('base64');
      commands.push(`python3 -c 'import base64,pathlib; pathlib.Path("${work}/${name}").write_bytes(base64.b64decode("${encoded}"))'`);
    }
    commands.push(
      `python3 -B ${work}/image-scan-job.py --policy ${work}/runtime-policy.json --source-revision ${props.sourceRevision}`);
    const buildSpec = JSON.stringify({
      version: '0.2', env: { shell: 'bash' },
      phases: { build: { 'on-failure': 'ABORT', commands } },
    });
    const project = new codebuild.CfnProject(this, 'ScanProject', {
      name: PROJECT,
      serviceRole: role.roleArn,
      source: { type: 'NO_SOURCE', buildSpec },
      artifacts: { type: 'NO_ARTIFACTS' },
      environment: {
        type: 'LINUX_CONTAINER',
        computeType: 'BUILD_GENERAL1_SMALL',
        image: 'aws/codebuild/standard:7.0',
        privilegedMode: true,
      },
      timeoutInMinutes: 20,
      queuedTimeoutInMinutes: 10,
      concurrentBuildLimit: 1,
      logsConfig: { cloudWatchLogs: {
        status: 'ENABLED', groupName: logGroup.logGroupName,
        streamName: 'mirror-and-scan',
      } },
    });
    project.node.addDependency(repository, logGroup, role);
    for (const [name, value] of Object.entries({
      RepositoryName: REPOSITORY,
      RepositoryUri: repository.attrRepositoryUri,
      ProjectName: PROJECT,
      SourceRevision: props.sourceRevision,
      PublicImage: policy.candidateImage.reference,
      ConfigDigest: policy.candidateImage.configDigest,
      BuildSpecSha256: createHash('sha256').update(buildSpec).digest('hex'),
      ChainStartupAllowed: 'false',
      MintEnabled: 'false',
    })) new cdk.CfnOutput(this, name, { value });
  }
}
