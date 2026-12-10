import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';
import { BACKEND_IMAGES } from './container-registry-stack';
import { DATABASE_VPC } from './aurora-stack';

export const DATABASE_ACCESS_GROUP = 'sg-0d2eb79ce52cfc6be';
export const DATABASE_CLIENTS = [...BACKEND_IMAGES, 'migration'] as const;
export interface RuntimeNetworkProps extends cdk.StackProps {
  targetAccount: string; existingVpcId: string; databaseSecurityGroupId: string;
}

/** Network access foundation; no credentials, tasks or new business services. */
export class RuntimeNetworkStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: RuntimeNetworkProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('RUNTIME_NETWORK_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('RUNTIME_NETWORK_REGION_MISMATCH');
    if (props.existingVpcId !== DATABASE_VPC) throw new Error('RUNTIME_NETWORK_VPC_MISMATCH');
    if (props.databaseSecurityGroupId !== DATABASE_ACCESS_GROUP)
      throw new Error('RUNTIME_NETWORK_DATABASE_GROUP_MISMATCH');
    super(scope, id, { ...props, analyticsReporting: false, terminationProtection: true,
      env: { account: props.targetAccount, region: 'us-west-2' },
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const clientGroups: Record<string, string> = {};
    for (const client of DATABASE_CLIENTS) {
      const group = new ec2.CfnSecurityGroup(this, client + 'Group', {
        vpcId: props.existingVpcId, groupName: 'stablecoins-testing-' + client,
        groupDescription: 'StableCoins ' + client + ' private task access',
        securityGroupIngress: [],
        securityGroupEgress: [
          { ipProtocol: 'tcp', fromPort: 5432, toPort: 5432,
            destinationSecurityGroupId: props.databaseSecurityGroupId,
            description: 'PostgreSQL to dedicated Aurora security group' },
          { ipProtocol: 'tcp', fromPort: 443, toPort: 443, cidrIp: '0.0.0.0/0',
            description: 'HTTPS egress for image pulls and AWS APIs via application NAT' },
        ],
      });
      new ec2.CfnSecurityGroupIngress(this, client + 'DatabaseIngress', {
        groupId: props.databaseSecurityGroupId, sourceSecurityGroupId: group.attrGroupId,
        ipProtocol: 'tcp', fromPort: 5432, toPort: 5432,
        description: 'PostgreSQL from StableCoins ' + client + ' tasks',
      });
      clientGroups[client] = group.attrGroupId;
    }
    new cdk.CfnOutput(this, 'ClientSecurityGroupIds', { value: cdk.Fn.toJsonString(clientGroups) });
    new cdk.CfnOutput(this, 'DatabaseSecurityGroupId', { value: props.databaseSecurityGroupId });
  }
}
