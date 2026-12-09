import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { Construct } from 'constructs';

export const TEST_CLUSTER_NAME = 'stablecoins-testing-cluster';
export interface EcsClusterProps extends cdk.StackProps { targetAccount: string; }

/** Logical Fargate cluster only. Task networking belongs to the later service stacks. */
export class EcsClusterStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EcsClusterProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('CLUSTER_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('CLUSTER_REGION_MISMATCH');
    super(scope, id, { ...props, analyticsReporting: false,
      env: { account: props.targetAccount, region: 'us-west-2' },
      terminationProtection: true,
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const cluster = new ecs.CfnCluster(this, 'Cluster', {
      clusterName: TEST_CLUSTER_NAME,
      capacityProviders: ['FARGATE'],
      defaultCapacityProviderStrategy: [{ capacityProvider: 'FARGATE', weight: 1 }],
      clusterSettings: [{ name: 'containerInsights', value: 'disabled' }],
    });
    cluster.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    new cdk.CfnOutput(this, 'ClusterName', { value: cluster.ref });
    new cdk.CfnOutput(this, 'ClusterArn', { value: cluster.attrArn });
  }
}
