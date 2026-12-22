import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Construct } from 'constructs';

export const ISSUER_KEY_ACCOUNT = '640237069320';
export const ISSUER_KEY_REGION = 'us-west-2';
export const ISSUER_KEY_ALIAS = 'alias/stablecoins-testing-issuer-credentials';
export const ISSUER_KEY_CONFIRMATION = 'stablecoins-issuer-credential-key';

// Existing key administration remains separate from setup credential use.
export const ISSUER_KEY_ADMIN_ACTIONS = [
  'kms:DescribeKey', 'kms:GetKeyPolicy', 'kms:PutKeyPolicy',
  'kms:EnableKeyRotation', 'kms:DisableKeyRotation', 'kms:GetKeyRotationStatus',
  'kms:UpdateKeyDescription', 'kms:EnableKey', 'kms:DisableKey',
  'kms:ListResourceTags', 'kms:TagResource', 'kms:UntagResource',
  'kms:CreateAlias', 'kms:UpdateAlias', 'kms:DeleteAlias',
  'kms:ScheduleKeyDeletion', 'kms:CancelKeyDeletion',
];

export interface IssuerCredentialKeyProps extends cdk.StackProps {
  targetAccount: string;
  sourceRevision: string;
  issuerCredentialKeyConfirmation: string;
}

/** Retained issuer key and dedicated setup-account provisioner. */
export class IssuerCredentialKeyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: IssuerCredentialKeyProps) {
    if (props.targetAccount !== ISSUER_KEY_ACCOUNT ||
        (props.env?.account && props.env.account !== ISSUER_KEY_ACCOUNT))
      throw Error('ISSUER_KEY_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== ISSUER_KEY_REGION)
      throw Error('ISSUER_KEY_REGION_MISMATCH');
    if (typeof props.sourceRevision !== 'string' ||
        !/^[0-9a-f]{40}$/.test(props.sourceRevision) || /^0+$/.test(props.sourceRevision))
      throw Error('ISSUER_KEY_FULL_SOURCE_REVISION_REQUIRED');
    if (props.issuerCredentialKeyConfirmation !== ISSUER_KEY_CONFIRMATION)
      throw Error('ISSUER_KEY_EXACT_CONFIRMATION_REQUIRED');
    super(scope, id, {
      ...props, analyticsReporting: false, terminationProtection: true,
      env: { account: ISSUER_KEY_ACCOUNT, region: ISSUER_KEY_REGION },
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    cdk.Tags.of(this).add('Purpose', 'IssuerCredentialEncryption');
    const roleName = 'stablecoins-testing-besu-setup-provisioner';
    const roleArn = `arn:aws:iam::${ISSUER_KEY_ACCOUNT}:role/${roleName}`;
    const secretName = 'stablecoins/testing/besu/setup-account';
    const secretArn = `arn:aws:secretsmanager:${ISSUER_KEY_REGION}:${ISSUER_KEY_ACCOUNT}:secret:${secretName}-??????`;
    const useActions = ['kms:GenerateDataKey', 'kms:Decrypt'];
    const useConditions = {
      StringEquals: { 'kms:ViaService': `secretsmanager.${ISSUER_KEY_REGION}.amazonaws.com` },
      StringLike: { 'kms:EncryptionContext:SecretARN': secretArn },
    };
    const key = new kms.CfnKey(this, 'IssuerCredentialKey', {
      description: 'StableCoins private issuer credential encryption; separate from Besu EBS and wallet signing keys',
      enabled: true, keySpec: 'SYMMETRIC_DEFAULT', keyUsage: 'ENCRYPT_DECRYPT',
      origin: 'AWS_KMS', multiRegion: false, enableKeyRotation: true,
      rotationPeriodInDays: 365, pendingWindowInDays: 30,
      bypassPolicyLockoutSafetyCheck: false,
      keyPolicy: { Version: '2012-10-17', Statement: [{
        Sid: 'AccountKeyAdministration', Effect: 'Allow',
        Principal: { AWS: `arn:aws:iam::${ISSUER_KEY_ACCOUNT}:root` },
        Action: [...ISSUER_KEY_ADMIN_ACTIONS], Resource: '*',
      }, {
        Sid: 'SetupCredentialViaSecretsManager', Effect: 'Allow',
        Principal: { AWS: `arn:aws:iam::${ISSUER_KEY_ACCOUNT}:root` },
        Resource: '*', Action: useActions,
        Condition: { ...useConditions, ArnEquals: { 'aws:PrincipalArn': roleArn } },
      }] },
    });
    key.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN, { applyToUpdateReplacePolicy: true });
    const alias = new kms.CfnAlias(this, 'IssuerCredentialKeyAlias', {
      aliasName: ISSUER_KEY_ALIAS, targetKeyId: key.ref,
    });
    alias.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN, { applyToUpdateReplacePolicy: true });
    const role = new iam.CfnRole(this, 'SetupProvisioner', {
      roleName, maxSessionDuration: 3600,
      assumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{
        Effect: 'Allow', Action: 'sts:AssumeRole',
        Principal: { AWS: `arn:aws:iam::${ISSUER_KEY_ACCOUNT}:role/cloudboost_account_operator` },
      }] },
      policies: [{ policyName: 'SetupCredential', policyDocument: {
        Version: '2012-10-17', Statement: [
          { Effect: 'Allow', Action: 'secretsmanager:CreateSecret', Resource: secretArn,
            Condition: { ArnEquals: { 'secretsmanager:KmsKeyArn': key.attrArn },
              StringEquals: { 'secretsmanager:Name': secretName, 'aws:RequestTag/Custodian': 'stablecoinscustodian' } } },
          { Effect: 'Allow', Action: 'secretsmanager:TagResource', Resource: secretArn,
            Condition: { StringEquals: { 'aws:RequestTag/Custodian': 'stablecoinscustodian',
              'aws:RequestTag/Project': 'StableCoins', 'aws:RequestTag/Network': 'besu-aws',
              'aws:RequestTag/Purpose': 'SetupAccount' },
              'ForAllValues:StringEquals': { 'aws:TagKeys': ['Custodian','Project','Network','Purpose','PublicAddress'] } } },
          { Effect: 'Allow', Action: 'secretsmanager:DescribeSecret', Resource: secretArn },
          { Effect: 'Allow', Action: 'secretsmanager:GetSecretValue', Resource: secretArn,
            Condition: { StringEquals: { 'aws:ResourceTag/Custodian': 'stablecoinscustodian' } } },
          { Effect: 'Allow', Action: 'kms:DescribeKey', Resource: key.attrArn },
          { Effect: 'Allow', Action: useActions, Resource: key.attrArn, Condition: useConditions },
        ],
      } }],
    });
    new cdk.CfnOutput(this, 'SetupProvisionerArn', { value: role.attrArn });
    new cdk.CfnOutput(this, 'CredentialUseGranted', { value: 'true' });
    new cdk.CfnOutput(this, 'KeyArn', { value: key.attrArn });
    new cdk.CfnOutput(this, 'KeyAlias', { value: ISSUER_KEY_ALIAS });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
    new cdk.CfnOutput(this, 'KeyPurpose', { value: 'ISSUER_CREDENTIAL_ENCRYPTION_ONLY' });
    for (const name of ['WalletsProvisioned', 'ChainStartupAllowed', 'MintEnabled'])
      new cdk.CfnOutput(this, name, { value: 'false' });
  }
}
