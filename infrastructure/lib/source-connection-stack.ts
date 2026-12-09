import * as cdk from 'aws-cdk-lib';
import * as connections from 'aws-cdk-lib/aws-codeconnections';
import { Construct } from 'constructs';

export interface SourceConnectionProps extends cdk.StackProps { targetAccount: string; }

/** Dedicated connection only; GitHub authorization is completed in the console. */
export class SourceConnectionStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SourceConnectionProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('SOURCE_CONNECTION_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('SOURCE_CONNECTION_REGION_MISMATCH');
    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-west-2' },
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const connection = new connections.CfnConnection(this, 'GitHub', {
      connectionName: 'StableCoins-GitHub', providerType: 'GitHub',
    });
    connection.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    new cdk.CfnOutput(this, 'ConnectionArn', { value: connection.attrConnectionArn });
  }
}
