import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';

export interface ExistingVpcNetworkProps extends cdk.StackProps {
  targetAccount: string;
  existingVpcId: string;
  vpcCidr: string;
}

/** Creates only project network children in the owner's verified empty VPC. */
export class ExistingVpcNetworkStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ExistingVpcNetworkProps) {
    // This deployment is deliberately pinned to the observed account/VPC/CIDR.
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('EXISTING_NETWORK_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('EXISTING_NETWORK_REGION_MISMATCH');
    if (props.existingVpcId !== 'vpc-0280aee6a1fe315c2' || props.vpcCidr !== '10.1.0.0/16')
      throw new Error('EXISTING_NETWORK_IDENTITY_MISMATCH');
    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-west-2' } });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');

    const gateway = new ec2.CfnInternetGateway(this, 'InternetGateway');
    const attachment = new ec2.CfnVPCGatewayAttachment(this, 'InternetGatewayAttachment', {
      vpcId: props.existingVpcId, internetGatewayId: gateway.ref,
    });
    const groups: Record<string, { subnet: ec2.CfnSubnet; table: ec2.CfnRouteTable }[]> = {};
    for (const [groupIndex, group] of ['Public', 'Application', 'Data'].entries()) {
      groups[group] = [];
      for (let az = 0; az < 2; az++) {
        const name = `${group}${az + 1}`;
        const subnet = new ec2.CfnSubnet(this, `${name}Subnet`, {
          vpcId: props.existingVpcId,
          availabilityZone: ['us-west-2a', 'us-west-2b'][az],
          cidrBlock: `10.1.${groupIndex * 2 + az}.0/24`,
          mapPublicIpOnLaunch: false,
          tags: [{ key: 'Name', value: `StableCoins-${name}` },
            { key: 'aws-cdk:subnet-name', value: group }],
        });
        const table = new ec2.CfnRouteTable(this, `${name}RouteTable`, { vpcId: props.existingVpcId });
        new ec2.CfnSubnetRouteTableAssociation(this, `${name}Association`, {
          subnetId: subnet.ref, routeTableId: table.ref,
        });
        if (group === 'Public') {
          const route = new ec2.CfnRoute(this, `${name}DefaultRoute`, {
            routeTableId: table.ref, destinationCidrBlock: '0.0.0.0/0', gatewayId: gateway.ref,
          });
          route.addDependency(attachment);
        }
        groups[group].push({ subnet, table });
      }
    }
    const address = new ec2.CfnEIP(this, 'NatAddress', { domain: 'vpc' });
    address.addDependency(attachment);
    const nat = new ec2.CfnNatGateway(this, 'NatGateway', {
      allocationId: address.attrAllocationId, subnetId: groups.Public[0].subnet.ref,
      connectivityType: 'public',
    });
    nat.addDependency(attachment);
    for (let az = 0; az < 2; az++) {
      new ec2.CfnRoute(this, `Application${az + 1}DefaultRoute`, {
        routeTableId: groups.Application[az].table.ref,
        destinationCidrBlock: '0.0.0.0/0', natGatewayId: nat.ref,
      });
    }
    new cdk.CfnOutput(this, 'VpcId', { value: props.existingVpcId });
    for (const group of Object.keys(groups)) {
      new cdk.CfnOutput(this, `${group}SubnetIds`, {
        value: cdk.Fn.join(',', groups[group].map(s => s.subnet.ref)),
      });
    }
    new cdk.CfnOutput(this, 'NatGatewayCount', { value: '1' });
    new cdk.CfnOutput(this, 'VpcOwnership', { value: 'EXTERNAL_VPC_CHILD_RESOURCES_ONLY' });
  }
}
