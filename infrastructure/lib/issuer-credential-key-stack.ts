import * as cdk from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Construct } from 'constructs';

export const ISSUER_KEY_ACCOUNT = '640237069320';
export const ISSUER_KEY_REGION = 'us-west-2';
export const ISSUER_KEY_ALIAS = 'alias/stablecoins-testing-issuer-credentials';
export const ISSUER_KEY_CONFIRMATION = 'stablecoins-issuer-credential-key';

// Account IAM can delegate administration only. Later reviewed policies must
// grant exact provisioning/runtime uses via Secrets Manager and secret ARNs.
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

/** A retained encryption key and alias only. No secrets, wallets or runtime IAM. */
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
      }] },
    });
    key.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN, { applyToUpdateReplacePolicy: true });
    const alias = new kms.CfnAlias(this, 'IssuerCredentialKeyAlias', {
      aliasName: ISSUER_KEY_ALIAS, targetKeyId: key.ref,
    });
    alias.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN, { applyToUpdateReplacePolicy: true });
    new cdk.CfnOutput(this, 'KeyArn', { value: key.attrArn });
    new cdk.CfnOutput(this, 'KeyAlias', { value: ISSUER_KEY_ALIAS });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
    new cdk.CfnOutput(this, 'KeyPurpose', { value: 'ISSUER_CREDENTIAL_ENCRYPTION_ONLY' });
    for (const name of ['CredentialUseGranted', 'WalletsProvisioned', 'ChainStartupAllowed', 'MintEnabled'])
      new cdk.CfnOutput(this, name, { value: 'false' });
  }
}
