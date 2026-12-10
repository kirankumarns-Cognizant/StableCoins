import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { RuntimeNetworkStack, RuntimeNetworkProps, DATABASE_ACCESS_GROUP, DATABASE_CLIENTS } from '../lib/runtime-network-stack';
import { DATABASE_VPC } from '../lib/aurora-stack';
function stack(overrides: Partial<RuntimeNetworkProps> = {}) {
  return new RuntimeNetworkStack(new cdk.App(), 'RuntimeNetworkTest', {
    targetAccount: '640237069320', existingVpcId: DATABASE_VPC,
    databaseSecurityGroupId: DATABASE_ACCESS_GROUP, ...overrides,
  });
}
test('creates seven distinct closed-inbound client groups and paired PostgreSQL-only database ingress', () => {
  const t = Template.fromStack(stack());
  t.resourceCountIs('AWS::EC2::SecurityGroup', 7);
  t.resourceCountIs('AWS::EC2::SecurityGroupIngress', 7);
  expect(Object.keys(t.toJSON().Resources)).toHaveLength(14);
  const groups = t.findResources('AWS::EC2::SecurityGroup');
  const ingress = Object.values(t.findResources('AWS::EC2::SecurityGroupIngress')) as any[];
  expect(Object.values(groups).map((g: any) => g.Properties.GroupName).sort())
    .toEqual(DATABASE_CLIENTS.map(c => 'stablecoins-testing-' + c).sort());
  for (const [id, group] of Object.entries(groups) as [string, any][]) {
    expect(group.Properties.VpcId).toBe(DATABASE_VPC);
    expect(group.Properties.SecurityGroupIngress).toEqual([]);
    expect(group.Properties.SecurityGroupEgress).toEqual([
      { IpProtocol: 'tcp', FromPort: 5432, ToPort: 5432,
        DestinationSecurityGroupId: DATABASE_ACCESS_GROUP,
        Description: 'PostgreSQL to dedicated Aurora security group' },
      { IpProtocol: 'tcp', FromPort: 443, ToPort: 443, CidrIp: '0.0.0.0/0',
        Description: 'HTTPS egress for image pulls and AWS APIs via application NAT' },
    ]);
    const pair = ingress.filter(r => JSON.stringify(r.Properties.SourceSecurityGroupId) ===
      JSON.stringify({ 'Fn::GetAtt': [id, 'GroupId'] }));
    expect(pair).toHaveLength(1);
    expect(pair[0].Properties).toMatchObject({ GroupId: DATABASE_ACCESS_GROUP,
      IpProtocol: 'tcp', FromPort: 5432, ToPort: 5432 });
    expect(pair[0].Properties.CidrIp).toBeUndefined();
    expect(pair[0].Properties.CidrIpv6).toBeUndefined();
  }
  t.resourceCountIs('AWS::RDS::DBCluster', 0);
  t.resourceCountIs('AWS::IAM::Role', 0);
  t.resourceCountIs('AWS::ECS::TaskDefinition', 0);
});
test('uses caller credentials without replacing database/VPC or expanding the bootstrap role', () => {
  const app = new cdk.App();
  const s = new RuntimeNetworkStack(app, 'RuntimeNetworkTest', {
    targetAccount: '640237069320', existingVpcId: DATABASE_VPC,
    databaseSecurityGroupId: DATABASE_ACCESS_GROUP,
  });
  const a = app.synth().getStackArtifact(s.artifactId);
  expect(a.assumeRoleArn).toBeUndefined();
  expect(a.cloudFormationExecutionRoleArn).toBeUndefined();
  expect(s.terminationProtection).toBe(true);
});
test('rejects missing/different account, region, VPC and database group', () => {
  for (const change of [{ targetAccount: '' }, { targetAccount: '123456789012' },
    { env: { account: '123456789012' } }, { env: { region: 'us-east-1' } },
    { existingVpcId: '' }, { existingVpcId: 'vpc-other' },
    { databaseSecurityGroupId: '' }, { databaseSecurityGroupId: 'sg-other' }]) {
    expect(() => stack(change)).toThrow('MISMATCH');
  }
});
