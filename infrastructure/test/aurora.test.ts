import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AuroraStack, AuroraProps, DATABASE_VPC, DATABASE_SUBNETS } from '../lib/aurora-stack';
function stack(overrides: Partial<AuroraProps> = {}) {
  return new AuroraStack(new cdk.App(), 'DatabaseTest', {
    targetAccount: '640237069320', existingVpcId: DATABASE_VPC, ...overrides,
  });
}
test('isolates one private Serverless writer with bounded capacity and managed credentials', () => {
  const t = Template.fromStack(stack());
  expect(Object.keys(t.toJSON().Resources)).toHaveLength(6);
  t.hasResourceProperties('AWS::RDS::DBCluster', {
    DBClusterIdentifier: 'stablecoins-testing-db', Engine: 'aurora-postgresql', EngineVersion: '16.15',
    EngineMode: 'provisioned', DatabaseName: 'stablecoins', StorageEncrypted: true,
    ManageMasterUserPassword: true, DeletionProtection: true, BackupRetentionPeriod: 7,
    ServerlessV2ScalingConfiguration: { MinCapacity: 0, MaxCapacity: 2, SecondsUntilAutoPause: 900 },
    EnableHttpEndpoint: false, EnableCloudwatchLogsExports: ['postgresql'],
  });
  t.hasResourceProperties('AWS::RDS::DBInstance', {
    DBInstanceClass: 'db.serverless', PubliclyAccessible: false,
    AutoMinorVersionUpgrade: false, EnablePerformanceInsights: false, MonitoringInterval: 0,
  });
  t.hasResourceProperties('AWS::RDS::DBSubnetGroup', { SubnetIds: DATABASE_SUBNETS });
  t.hasResourceProperties('AWS::RDS::DBClusterParameterGroup', {
    Family: 'aurora-postgresql16', Parameters: { 'rds.force_ssl': '1' },
  });
  const sg = Object.values(t.findResources('AWS::EC2::SecurityGroup'))[0] as any;
  expect(sg.Properties.VpcId).toBe(DATABASE_VPC);
  expect(sg.Properties.SecurityGroupIngress).toBeUndefined();
  expect(sg.Properties.SecurityGroupEgress).toEqual([{
    CidrIp: '255.255.255.255/32', Description: 'Disallow all traffic',
    FromPort: 252, IpProtocol: 'icmp', ToPort: 86,
  }]);
  t.resourceCountIs('AWS::IAM::Role', 0);
  t.resourceCountIs('AWS::EC2::VPC', 0);
  const db = Object.values(t.findResources('AWS::RDS::DBCluster'))[0] as any;
  expect(db.Properties.MasterUserPassword).toBeUndefined();
  expect(db.Properties.SnapshotIdentifier).toBeUndefined();
});
test('retains state and supporting resources with no task or network creation', () => {
  const t = Template.fromStack(stack());
  for (const r of Object.values(t.toJSON().Resources) as any[]) {
    expect(r.DeletionPolicy).toBe('Retain');
    expect(r.UpdateReplacePolicy).toBe('Retain');
  }
  t.resourceCountIs('AWS::ECS::Service', 0);
  t.resourceCountIs('AWS::EC2::Subnet', 0);
});
test('uses the caller with no bootstrap-role expansion and protects deletion', () => {
  const app = new cdk.App();
  const s = new AuroraStack(app, 'DatabaseTest', { targetAccount: '640237069320', existingVpcId: DATABASE_VPC });
  const artifact = app.synth().getStackArtifact(s.artifactId);
  expect(artifact.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(artifact.assumeRoleArn).toBeUndefined();
  expect(s.terminationProtection).toBe(true);
});
test('rejects other/missing account, region or VPC', () => {
  expect(() => stack({ targetAccount: '' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ targetAccount: '123456789012' })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { account: '123456789012' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => stack({ env: { region: 'us-east-1' } })).toThrow('REGION_MISMATCH');
  expect(() => stack({ existingVpcId: '' })).toThrow('VPC_MISMATCH');
  expect(() => stack({ existingVpcId: 'vpc-shared' })).toThrow('VPC_MISMATCH');
});
