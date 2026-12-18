import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Construct } from 'constructs';
const { validateHostInputs } = require('./host-inputs.cjs');

export interface BesuHostProps extends cdk.StackProps {
  targetAccount: string; sourceRevision: string; hostConfiguration: unknown;
  hostConfirmation: string;
}
/** Empty, closed-inbound host foundation. No formatting, keys, chain, RPC or mint startup. */
export class BesuHostStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: BesuHostProps) {
    if (props.targetAccount !== '640237069320' || (props.env?.account && props.env.account !== props.targetAccount))
      throw Error('BESU_HOST_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2') throw Error('BESU_HOST_REGION_MISMATCH');
    if (!/^[a-f0-9]{40}$/.test(props.sourceRevision || '')) throw Error('BESU_HOST_EXACT_REVISION_REQUIRED');
    if (props.hostConfirmation !== 'stablecoins-private-besu-host') throw Error('BESU_HOST_CONFIRMATION_REQUIRED');
    const config = validateHostInputs(props.hostConfiguration);
    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-west-2' },
      analyticsReporting: false, terminationProtection: true,
      synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    const key = new kms.CfnKey(this, 'DataKey', {
      description: 'StableCoins private Besu retained EBS data; not issuer signing authority',
      enableKeyRotation: true, pendingWindowInDays: 30,
      keyPolicy: { Version: '2012-10-17', Statement: [{ Sid: 'AccountIamDelegation', Effect: 'Allow',
        Principal: { AWS: 'arn:aws:iam::640237069320:root' }, Action: 'kms:*', Resource: '*' }] },
    });
    key.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const alias = new kms.CfnAlias(this, 'DataKeyAlias', {
      aliasName: 'alias/stablecoins-testing-besu-data', targetKeyId: key.attrArn,
    });
    alias.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const group = new ec2.CfnSecurityGroup(this, 'HostGroup', {
      vpcId: config.vpcId, groupDescription: 'Private Besu host foundation; no inbound ports',
      securityGroupIngress: [], securityGroupEgress: [{ ipProtocol: 'tcp', fromPort: 443, toPort: 443,
        cidrIp: '0.0.0.0/0', description: 'SSM and approved HTTPS sources through existing NAT' }],
    });
    const role = new iam.CfnRole(this, 'HostRole', {
      roleName: 'stablecoins-testing-besu-host',
      assumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow',
        Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }] },
      policies: [{ policyName: 'SessionManagerTransportOnly', policyDocument: { Version: '2012-10-17', Statement: [{
        Effect: 'Allow', Action: ['ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel',
          'ssmmessages:CreateDataChannel', 'ssmmessages:OpenControlChannel', 'ssmmessages:OpenDataChannel'],
        Resource: '*', Condition: { StringEquals: { 'aws:RequestedRegion': 'us-west-2' } },
      }] } }],
    });
    const profile = new iam.CfnInstanceProfile(this, 'HostProfile', { roles: [role.ref] });
    const volume = new ec2.CfnVolume(this, 'ChainData', {
      availabilityZone: config.availabilityZone, encrypted: true, kmsKeyId: key.attrArn,
      size: 100, volumeType: 'gp3', iops: 3000, throughput: 125,
      tags: [{ key: 'Name', value: 'stablecoins-testing-besu-chain-data' }],
    });
    volume.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    // Boot only records provenance. Even a fresh empty data device is never auto-formatted.
    const userData = ['#!/bin/bash', 'set -euo pipefail', 'umask 077',
      'install -d -m 0700 /etc/stablecoins', "cat > /etc/stablecoins/besu-host.json <<'PROVENANCE'",
      JSON.stringify({ schemaVersion: 1, classification: 'PRIVATE_DEMO', stage: 'HOST_FOUNDATION_ONLY',
        sourceRevision: props.sourceRevision, mintEnabled: false, dataVolumeId: volume.ref }),
      'PROVENANCE', 'chmod 0600 /etc/stablecoins/besu-host.json',
      'systemctl is-active --quiet amazon-ssm-agent', ''].join('\n');
    const instance = new ec2.CfnInstance(this, 'Host', {
      imageId: config.amiId, instanceType: config.instanceType, availabilityZone: config.availabilityZone,
      iamInstanceProfile: profile.ref, disableApiTermination: true, ebsOptimized: true,
      metadataOptions: { httpTokens: 'required', httpEndpoint: 'enabled', httpPutResponseHopLimit: 1, instanceMetadataTags: 'disabled' },
      networkInterfaces: [{ deviceIndex: '0', subnetId: config.subnetId, associatePublicIpAddress: false,
        deleteOnTermination: true, groupSet: [group.attrGroupId] }],
      blockDeviceMappings: [{ deviceName: config.rootDeviceName, ebs: { encrypted: true, kmsKeyId: key.attrArn,
        volumeSize: 30, volumeType: 'gp3', deleteOnTermination: false } }],
      userData: cdk.Fn.base64(userData),
      tags: [{ key: 'Name', value: 'stablecoins-testing-besu-host' }],
    });
    instance.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const attachment = new ec2.CfnVolumeAttachment(this, 'ChainAttachment', {
      device: '/dev/sdf', instanceId: instance.ref, volumeId: volume.ref,
    });
    // Never detach a mounted chain as a stack-deletion side effect.
    attachment.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    new cdk.CfnOutput(this, 'HostInstanceId', { value: instance.ref });
    new cdk.CfnOutput(this, 'PrivateIp', { value: instance.attrPrivateIp });
    new cdk.CfnOutput(this, 'HostSecurityGroupId', { value: group.attrGroupId });
    new cdk.CfnOutput(this, 'ChainDataVolumeId', { value: volume.ref });
    new cdk.CfnOutput(this, 'DataKeyArn', { value: key.attrArn });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
    new cdk.CfnOutput(this, 'Stage', { value: 'HOST_FOUNDATION_ONLY' });
    new cdk.CfnOutput(this, 'IssuerState', { value: 'disabled' });
  }
}
