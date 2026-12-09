import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { NetworkStack, NetworkStackProps } from '../lib/network-stack';

const inputs: NetworkStackProps = {
  targetAccount: '123456789012', vpcCidr: '10.80.0.0/16', natGateways: 1,
};
function network(overrides: Partial<NetworkStackProps> = {}) {
  return new NetworkStack(new cdk.App(), 'NetworkTest', { ...inputs, ...overrides });
}

test.each([0, 1, 2])('network routing isolates data and explicitly provisions %i NAT gateways', count => {
  const t = Template.fromStack(network({ natGateways: count }));
  t.resourceCountIs('AWS::EC2::VPC', 1);
  t.resourceCountIs('AWS::EC2::Subnet', 6);
  t.resourceCountIs('AWS::EC2::NatGateway', count);
  t.resourceCountIs('AWS::EC2::EIP', count);
  const body = t.toJSON();
  const routes = Object.values(body.Resources).filter((r: any) => r.Type === 'AWS::EC2::Route') as any[];
  expect(routes.filter(r => r.Properties.NatGatewayId)).toHaveLength(count ? 2 : 0);
  expect(routes.filter(r => r.Properties.GatewayId)).toHaveLength(2);
  const associations = Object.values(body.Resources).filter((r: any) =>
    r.Type === 'AWS::EC2::SubnetRouteTableAssociation') as any[];
  for (const group of ['Data', ...(count ? [] : ['Application'])]) {
    const subnets = Object.entries(body.Resources).filter(([, r]: any) =>
      r.Type === 'AWS::EC2::Subnet' && r.Properties.Tags.some((tag: any) =>
        tag.Key === 'aws-cdk:subnet-name' && tag.Value === group)).map(([key]) => key);
    expect(subnets).toHaveLength(2);
    for (const subnet of subnets) {
      const table = associations.find(a => a.Properties.SubnetId.Ref === subnet).Properties.RouteTableId.Ref;
      expect(routes.filter(r => r.Properties.RouteTableId.Ref === table)).toHaveLength(0);
    }
  }
  for (const subnet of Object.values(t.findResources('AWS::EC2::Subnet')) as any[])
    expect(subnet.Properties.MapPublicIpOnLaunch).toBe(false);
  expect(Object.values(body.Resources).every((r: any) => r.Type.startsWith('AWS::EC2::'))).toBe(true);
  t.hasResourceProperties('AWS::EC2::VPC', { CidrBlock: inputs.vpcCidr, EnableDnsSupport: true, EnableDnsHostnames: true });
});

test('network rejects missing cost decisions, invalid CIDRs, wrong accounts and other regions', () => {
  for (const natGateways of [undefined, -1, 3, NaN])
    expect(() => network({ natGateways: natGateways as number })).toThrow('NAT_COUNT');
  for (const vpcCidr of ['', '8.8.0.0/16', '10.80.1.0/16', '10.80.0.0/24', '10.256.0.0/16', '010.80.0.0/16'])
    expect(() => network({ vpcCidr })).toThrow('PRIVATE_IPV4');
  expect(() => network({ targetAccount: '' })).toThrow('ACCOUNT_ID');
  expect(() => network({ env: { account: '210987654321' } })).toThrow('ACCOUNT_MISMATCH');
  expect(() => network({ env: { region: 'us-east-1' } })).toThrow('REGION');
});
