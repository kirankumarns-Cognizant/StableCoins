import * as cdk from 'aws-cdk-lib';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export function validateBuildSpecSize(spec: string): void {
  if (Buffer.byteLength(spec, 'utf8') > 25600)
    throw new Error('BESU_SCAN_BUILDSPEC_TOO_LARGE');
}

const ACCOUNT = '640237069320';
const REGION = 'us-west-2';
const PROJECT = 'stablecoins-test-besu-image-scan';
const REPOSITORY = 'stablecoins-test/besu-runtime';

export interface ScanPolicy {
  schemaVersion: number;
  classification: string;
  candidateImage: {
    version?: string;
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

export interface PatchSourcePolicy {
  schemaVersion: number;
  classification: string;
  basePolicySha256: string;
  dockerfileSha256: string;
  ubuntuRelease: string;
  snapshot: string;
  minimumPerlBaseVersion: string;
  runtimeUser: string;
  chainStartupAllowed: boolean;
  mintEnabled: boolean;
}

export function validatePatchSource(
  baseBytes: Buffer, policyBytes: Buffer, recipeBytes: Buffer,
): PatchSourcePolicy {
  const base = validateScanPolicy(JSON.parse(baseBytes.toString('utf8')));
  const policy = JSON.parse(policyBytes.toString('utf8')) as Partial<PatchSourcePolicy> | null;
  const keys = ['schemaVersion', 'classification', 'basePolicySha256',
    'dockerfileSha256', 'ubuntuRelease', 'snapshot', 'minimumPerlBaseVersion',
    'runtimeUser', 'chainStartupAllowed', 'mintEnabled'].sort().join(',');
  const minimum = typeof policy?.minimumPerlBaseVersion === 'string'
    ? /^5\.38\.2-3\.2ubuntu0\.(\d+)$/.exec(policy.minimumPerlBaseVersion) : null;
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) ||
      Object.keys(policy).sort().join(',') !== keys ||
      policy.schemaVersion !== 1 || policy.classification !== 'PRIVATE_DEMO' ||
      policy.chainStartupAllowed !== false || policy.mintEnabled !== false ||
      policy.ubuntuRelease !== '24.04' || policy.runtimeUser !== '1000:1000' ||
      base.candidateImage.version !== '26.11.2' ||
      policy.basePolicySha256 !== createHash('sha256').update(baseBytes).digest('hex') ||
      policy.dockerfileSha256 !== createHash('sha256').update(recipeBytes).digest('hex') ||
      typeof policy.snapshot !== 'string' ||
      !/^\d{8}T\d{6}Z$/.test(policy.snapshot) ||
      !minimum || Number(minimum[1]) < 9) {
    throw new Error('BESU_PATCH_SOURCE_INVALID');
  }
  const value = policy.snapshot;
  const iso = `${value.slice(0,4)}-${value.slice(4,6)}-${value.slice(6,8)}T${value.slice(9,11)}:${value.slice(11,13)}:${value.slice(13,15)}.000Z`;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso ||
      date.getTime() > Date.now())
    throw new Error('BESU_PATCH_SNAPSHOT_INVALID');
  return policy as PatchSourcePolicy;
}

export interface BesuImageScanProps extends cdk.StackProps {
  targetAccount: string;
  sourceRevision: string;
  scanConfirmation: string;
  patchConfirmation?: string;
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
    if (props.patchConfirmation !== undefined &&
        props.patchConfirmation !== 'stablecoins-besu-os-patch')
      throw new Error('BESU_PATCH_CONFIRMATION_REQUIRED');
    const patchMode = props.patchConfirmation === 'stablecoins-besu-os-patch';
    super(scope, id, {
      ...props, env: { account: ACCOUNT, region: REGION },
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const sourceDirectory = join(__dirname, '../besu/aws');
    const baseBytes = readFileSync(join(sourceDirectory, 'runtime-policy.json'));
    const policy = validateScanPolicy(JSON.parse(baseBytes.toString('utf8')));
    let patchPolicy: PatchSourcePolicy | undefined;
    let patchPolicyHash = 'NOT_APPLICABLE';
    if (patchMode) {
      const bytes = readFileSync(join(sourceDirectory, 'image-patch-policy.json'));
      patchPolicy = validatePatchSource(baseBytes, bytes,
        readFileSync(join(sourceDirectory, 'Dockerfile.os-patched')));
      patchPolicyHash = createHash('sha256').update(bytes).digest('hex');
    }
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
    if (patchMode) role.addToPolicy(new iam.PolicyStatement({
      actions: ['ecr:GetDownloadUrlForLayer'],
      resources: [repository.attrArn],
    }));
    const work = '/tmp/stablecoins-besu-scan';
    const commands = ['set -euo pipefail', 'umask 077', `mkdir -m 700 ${work}`];
    const assets = ['runtime-policy.json', 'image-scan-gate.py',
      'image-scan-job.py', 'image-scan-readiness.py'];
    if (patchMode) assets.push('image-patch-policy.json', 'Dockerfile.os-patched',
      'image-patch-plan.py', 'image-patch-job.py');
    for (const name of assets) {
      const bytes = readFileSync(join(sourceDirectory, name));
      const encoded = gzipSync(bytes, { level: 9 }).toString('base64');
      const digest = createHash('sha256').update(bytes).digest('hex');
      commands.push(`python3 -c 'import base64,gzip,hashlib,pathlib; data=gzip.decompress(base64.b64decode("${encoded}")); hashlib.sha256(data).hexdigest()=="${digest}" or (_ for _ in ()).throw(RuntimeError("EMBEDDED_SOURCE_HASH_MISMATCH")); pathlib.Path("${work}/${name}").write_bytes(data)'`);
    }
    let invocation = `python3 -B ${work}/image-scan-job.py --policy ${work}/runtime-policy.json --source-revision ${props.sourceRevision}`;
    if (patchMode) invocation += ` --patch-policy ${work}/image-patch-policy.json --dockerfile ${work}/Dockerfile.os-patched`;
    commands.push(invocation);
    const buildSpec = JSON.stringify({
      version: '0.2', env: { shell: 'bash' },
      phases: { build: { 'on-failure': 'ABORT', commands } },
    });
    validateBuildSpecSize(buildSpec);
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
      BaseConfigDigest: policy.candidateImage.configDigest,
      ImageMode: patchMode ? 'OS_PATCH_CANDIDATE' : 'DIRECT_MIRROR',
      UbuntuSnapshot: patchPolicy?.snapshot || 'NOT_APPLICABLE',
      PatchPolicySha256: patchPolicyHash,
      DockerfileSha256: patchPolicy?.dockerfileSha256 || 'NOT_APPLICABLE',
      BuildSpecSha256: createHash('sha256').update(buildSpec).digest('hex'),
      ChainStartupAllowed: 'false',
      MintEnabled: 'false',
    })) new cdk.CfnOutput(this, name, { value });
  }
}
