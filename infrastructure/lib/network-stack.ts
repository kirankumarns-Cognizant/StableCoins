import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';

export interface NetworkStackProps extends cdk.StackProps {
  targetAccount: string;
  vpcCidr: string;
  natGateways: number;
}

/** Additive test network only. No application, database, chain or signing state. */
export class NetworkStack extends cdk.Stack {
  readonly vpc: ec2.Vpc;

  // Region is fixed below. Make the selected AZs explicit without account lookups.
  get availabilityZones(): string[] { return ['us-west-2a', 'us-west-2b']; }

  constructor(scope: Construct, id: string, props: NetworkStackProps) {
    if (!/^\d{12}$/.test(props.targetAccount)) throw new Error('NETWORK_ACCOUNT_ID_REQUIRED');
    if (props.env?.account && props.env.account !== props.targetAccount)
      throw new Error('NETWORK_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('NETWORK_REGION_MUST_BE_US_WEST_2');
    if (![0, 1, 2].includes(props.natGateways))
      throw new Error('NETWORK_NAT_COUNT_MUST_BE_EXPLICIT_0_1_OR_2');
    // Fixed-size RFC1918 /16 leaves consistent /24 subnet capacity in both AZs.
    const parts = /^(\d+)\.(\d+)\.0\.0\/16$/.exec(props.vpcCidr);
    const first = Number(parts?.[1]), second = Number(parts?.[2]);
    if (!parts || second > 255 || !(first === 10 || (first === 172 && second >= 16 && second <= 31)
        || (first === 192 && second === 168)) || `${first}.${second}.0.0/16` !== props.vpcCidr)
      throw new Error('NETWORK_CANONICAL_PRIVATE_IPV4_16_REQUIRED');

    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-west-2' } });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    this.vpc = new ec2.Vpc(this, 'Vpc', {
      vpcName: 'StableCoins-Test-VPC',
      ipAddresses: ec2.IpAddresses.cidr(props.vpcCidr),
      availabilityZones: this.availabilityZones,
      natGateways: props.natGateways,
      enableDnsSupport: true,
      enableDnsHostnames: true,
      // Avoid the custom Lambda/IAM provider; no workloads use the default SG.
      restrictDefaultSecurityGroup: false,
      subnetConfiguration: [
        { name: 'Public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24, mapPublicIpOnLaunch: false },
        { name: 'Application', subnetType: props.natGateways === 0
          ? ec2.SubnetType.PRIVATE_ISOLATED : ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
        { name: 'Data', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });
    new cdk.CfnOutput(this, 'VpcId', { value: this.vpc.vpcId });
    for (const group of ['Public', 'Application', 'Data']) {
      new cdk.CfnOutput(this, `${group}SubnetIds`, {
        value: cdk.Fn.join(',', this.vpc.selectSubnets({ subnetGroupName: group }).subnetIds),
      });
    }
    new cdk.CfnOutput(this, 'NatGatewayCount', { value: String(props.natGateways) });
  }
}
