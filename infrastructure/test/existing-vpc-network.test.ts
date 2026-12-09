import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { ExistingVpcNetworkStack, ExistingVpcNetworkProps } from '../lib/existing-vpc-network-stack';

const inputs: ExistingVpcNetworkProps = {
  targetAccount: '640237069320', existingVpcId: 'vpc-0280aee6a1fe315c2', vpcCidr: '10.1.0.0/16',
};
function stack(overrides: Partial<ExistingVpcNetworkProps> = {}) {
  return new ExistingVpcNetworkStack(new cdk.App(), 'ExistingNetworkTest', { ...inputs, ...overrides });
}

test('existing VPC is external; only new children are managed, without IAM or policy changes', () => {
  const template = Template.fromStack(stack());
  template.resourceCountIs('AWS::EC2::VPC', 0);
  template.resourceCountIs('AWS::EC2::SecurityGroup', 0);
  template.resourceCountIs('AWS::EC2::NetworkAcl', 0);
  template.resourceCountIs('AWS::EC2::InternetGateway', 1);
  template.resourceCountIs('AWS::EC2::NatGateway', 1);
  template.resourceCountIs('AWS::EC2::EIP', 1);
  template.resourceCountIs('AWS::EC2::Subnet', 6);
  const resources = Object.values(template.toJSON().Resources) as any[];
  expect(resources.every(r => r.Type.startsWith('AWS::EC2::'))).toBe(true);
  for (const resource of resources.filter(r => r.Properties.VpcId))
    expect(resource.Properties.VpcId).toBe(inputs.existingVpcId);
  const attachment = resources.find(r => r.Type === 'AWS::EC2::VPCGatewayAttachment');
  expect(attachment.Properties.VpcId).toBe(inputs.existingVpcId);
});

test('two AZs have distinct /24s and dedicated routes; data has no default egress', () => {
  const resources = Template.fromStack(stack()).toJSON().Resources;
  const entries = Object.entries(resources) as [string, any][];
  const subnets = entries.filter(([, r]) => r.Type === 'AWS::EC2::Subnet');
  expect(new Set(subnets.map(([, r]) => r.Properties.CidrBlock)).size).toBe(6);
  expect(new Set(subnets.map(([, r]) => r.Properties.AvailabilityZone)))
    .toEqual(new Set(['us-west-2a', 'us-west-2b']));
  const expectedCidrs = Array.from({ length: 6 }, (_, i) => `10.1.${i}.0/24`);
  expect(subnets.map(([, r]) => r.Properties.CidrBlock).sort()).toEqual(expectedCidrs.sort());
  for (const [id, subnet] of subnets) {
    expect(subnet.Properties.MapPublicIpOnLaunch).toBe(false);
    const association = entries.find(([, r]) => r.Type === 'AWS::EC2::SubnetRouteTableAssociation'
      && r.Properties.SubnetId.Ref === id)![1];
    const routes = entries.filter(([, r]) => r.Type === 'AWS::EC2::Route'
      && r.Properties.RouteTableId.Ref === association.Properties.RouteTableId.Ref);
    const group = subnet.Properties.Tags.find((t: any) => t.Key === 'aws-cdk:subnet-name').Value;
    expect(routes).toHaveLength(group === 'Data' ? 0 : 1);
    if (group !== 'Data') {
      expect(routes[0][1].Properties.DestinationCidrBlock).toBe('0.0.0.0/0');
      expect(routes[0][1].Properties[group === 'Public' ? 'GatewayId' : 'NatGatewayId']).toBeDefined();
    }
  }
  const gatewayAttachment = entries.find(([, r]) => r.Type === 'AWS::EC2::VPCGatewayAttachment')![0];
  for (const [, r] of entries.filter(([, r]) => r.Type === 'AWS::EC2::Route' && r.Properties.GatewayId))
    expect(r.DependsOn).toContain(gatewayAttachment);
});

test('rejects unreviewed VPC identity, account and region before synthesis', () => {
  for (const overrides of [
    { targetAccount: '123456789012' }, { existingVpcId: '' },
    { existingVpcId: 'vpc-00000000000000000' }, { vpcCidr: '10.80.0.0/16' },
    { env: { account: '123456789012' } }, { env: { region: 'us-east-1' } },
  ]) expect(() => stack(overrides)).toThrow('MISMATCH');
});
