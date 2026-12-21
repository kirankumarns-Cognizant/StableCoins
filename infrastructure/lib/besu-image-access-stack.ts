import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

const ACCOUNT = '640237069320';
const REGION = 'us-west-2';
const ROLE = 'stablecoins-testing-besu-host';
const REPOSITORY = 'arn:aws:ecr:us-west-2:640237069320:repository/stablecoins-test/besu-runtime';

export interface BesuImageAccessProps extends cdk.StackProps {
  targetAccount: string;
  sourceRevision: string;
  imagePullConfirmation: string;
}

export class BesuImageAccessStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: BesuImageAccessProps) {
    if (props.targetAccount !== ACCOUNT ||
        (props.env?.account && props.env.account !== ACCOUNT))
      throw new Error('BESU_IMAGE_ACCESS_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== REGION)
      throw new Error('BESU_IMAGE_ACCESS_REGION_MISMATCH');
    if (!/^[a-f0-9]{40}$/.test(props.sourceRevision || ''))
      throw new Error('BESU_IMAGE_ACCESS_EXACT_REVISION_REQUIRED');
    if (props.imagePullConfirmation !== 'stablecoins-besu-private-image-pull')
      throw new Error('BESU_IMAGE_ACCESS_CONFIRMATION_REQUIRED');
    super(scope, id, {
      ...props,
      env: { account: ACCOUNT, region: REGION },
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    new iam.CfnPolicy(this, 'ImagePullPolicy', {
      policyName: 'stablecoins-testing-besu-ecr-read',
      roles: [ROLE],
      policyDocument: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: ['ecr:GetAuthorizationToken'],
            Resource: '*',
            Condition: { StringEquals: { 'aws:RequestedRegion': REGION } },
          },
          {
            Effect: 'Allow',
            Action: [
              'ecr:BatchCheckLayerAvailability',
              'ecr:BatchGetImage',
              'ecr:GetDownloadUrlForLayer',
            ],
            Resource: REPOSITORY,
            Condition: { StringEquals: { 'aws:RequestedRegion': REGION } },
          },
        ],
      },
    });
    new cdk.CfnOutput(this, 'HostRoleName', { value: ROLE });
    new cdk.CfnOutput(this, 'RepositoryName', {
      value: 'stablecoins-test/besu-runtime',
    });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
    new cdk.CfnOutput(this, 'ChainStartupAllowed', { value: 'false' });
    new cdk.CfnOutput(this, 'MintEnabled', { value: 'false' });
  }
}
