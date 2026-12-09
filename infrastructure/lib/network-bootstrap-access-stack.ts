import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export interface NetworkBootstrapAccessProps extends cdk.StackProps {
  targetAccount: string;
}

/** Bootstrap prerequisite: only read the standard CDK version parameter. */
export class NetworkBootstrapAccessStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: NetworkBootstrapAccessProps) {
    if (!/^\d{12}$/.test(props.targetAccount)) throw new Error('BOOTSTRAP_ACCOUNT_ID_REQUIRED');
    if (props.env?.account && props.env.account !== props.targetAccount)
      throw new Error('BOOTSTRAP_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('BOOTSTRAP_REGION_MUST_BE_US_WEST_2');
    super(scope, id, {
      ...props, env: { account: props.targetAccount, region: 'us-west-2' },
      // Must use caller credentials: the normal execution role lacks this access.
      // Uses existing artifact storage, with no assumed role or SSM version prerequisite.
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    new iam.CfnPolicy(this, 'VersionRead', {
      policyName: 'StableCoinsBootstrapVersionRead',
      roles: [`cdk-hnb659fds-cfn-exec-role-${props.targetAccount}-us-west-2`],
      policyDocument: {
        Version: '2012-10-17',
        Statement: [{
          Effect: 'Allow', Action: ['ssm:GetParameter', 'ssm:GetParameters'],
          Resource: `arn:${this.partition}:ssm:us-west-2:${props.targetAccount}:parameter/cdk-bootstrap/hnb659fds/version`,
        }],
      },
    });
  }
}
