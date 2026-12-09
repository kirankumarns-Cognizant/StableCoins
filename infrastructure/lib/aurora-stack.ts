import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export const DATABASE_ID = 'stablecoins-testing-db';
export const DATABASE_VPC = 'vpc-0280aee6a1fe315c2';
export const DATABASE_SUBNETS = ['subnet-0e28de4f4a298b992', 'subnet-0e57dc4810e2b1967'];
export interface AuroraProps extends cdk.StackProps { targetAccount: string; existingVpcId: string; }

/** Private database foundation only; application roles and migration access follow separately. */
export class AuroraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AuroraProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('DATABASE_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('DATABASE_REGION_MISMATCH');
    if (props.existingVpcId !== DATABASE_VPC) throw new Error('DATABASE_VPC_MISMATCH');
    super(scope, id, { ...props, analyticsReporting: false, terminationProtection: true,
      env: { account: props.targetAccount, region: 'us-west-2' },
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const vpc = ec2.Vpc.fromVpcAttributes(this, 'ExistingVpc', {
      vpcId: props.existingVpcId, availabilityZones: ['us-west-2a', 'us-west-2b'],
    });
    const securityGroup = new ec2.SecurityGroup(this, 'DatabaseSecurityGroup', {
      vpc, description: 'StableCoins Aurora; no client ingress until runtime access is reviewed',
      allowAllOutbound: false,
    });
    const subnets = new rds.CfnDBSubnetGroup(this, 'DatabaseSubnets', {
      dbSubnetGroupDescription: 'StableCoins isolated data subnets',
      dbSubnetGroupName: 'stablecoins-testing-db-subnets', subnetIds: DATABASE_SUBNETS,
    });
    const parameters = new rds.CfnDBClusterParameterGroup(this, 'DatabaseParameters', {
      description: 'StableCoins PostgreSQL 16 encrypted transport',
      family: 'aurora-postgresql16', parameters: { 'rds.force_ssl': '1' },
    });
    const databaseLogs = new logs.CfnLogGroup(this, 'DatabaseLogs', {
      logGroupName: '/aws/rds/cluster/' + DATABASE_ID + '/postgresql', retentionInDays: 14,
    });
    databaseLogs.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const cluster = new rds.CfnDBCluster(this, 'Database', {
      dbClusterIdentifier: DATABASE_ID, engine: 'aurora-postgresql', engineVersion: '16.15',
      engineMode: 'provisioned', databaseName: 'stablecoins', port: 5432,
      dbSubnetGroupName: subnets.ref, dbClusterParameterGroupName: parameters.ref,
      vpcSecurityGroupIds: [securityGroup.securityGroupId],
      masterUsername: 'stablecoins_admin', manageMasterUserPassword: true,
      storageEncrypted: true, deletionProtection: true, backupRetentionPeriod: 7,
      copyTagsToSnapshot: true, enableCloudwatchLogsExports: ['postgresql'],
      enableHttpEndpoint: false, enableIamDatabaseAuthentication: false,
      serverlessV2ScalingConfiguration: { minCapacity: 0, maxCapacity: 2, secondsUntilAutoPause: 900 },
    });
    cluster.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    cluster.addDependency(databaseLogs);
    const writer = new rds.CfnDBInstance(this, 'Writer', {
      dbInstanceIdentifier: 'stablecoins-testing-db-writer', dbClusterIdentifier: cluster.ref,
      engine: 'aurora-postgresql', dbInstanceClass: 'db.serverless',
      publiclyAccessible: false, autoMinorVersionUpgrade: false,
      enablePerformanceInsights: false, monitoringInterval: 0,
    });
    // Preserve future database obligations if the stack is removed or replaced.
    writer.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    for (const resource of [securityGroup, subnets, parameters])
      resource.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    new cdk.CfnOutput(this, 'DatabaseIdentifier', { value: cluster.ref });
    new cdk.CfnOutput(this, 'DatabaseEndpoint', { value: cluster.attrEndpointAddress });
    new cdk.CfnOutput(this, 'DatabaseSecurityGroupId', { value: securityGroup.securityGroupId });
    new cdk.CfnOutput(this, 'MasterSecretArn', { value: cluster.attrMasterUserSecretSecretArn });
  }
}
