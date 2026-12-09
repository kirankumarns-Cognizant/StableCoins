import * as cdk from 'aws-cdk-lib';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import { Construct } from 'constructs';

export const BACKEND_IMAGES = [
  'payment-service', 'compliance-quote-service', 'blockchain-service',
  'settlement-ledger-service', 'reconciliation-service', 'visa-simulator',
] as const;

export interface ContainerRegistryProps extends cdk.StackProps {
  targetAccount: string;
}

/** Private backend image storage only: no workloads, grants or image uploads. */
export class ContainerRegistryStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ContainerRegistryProps) {
    if (props.targetAccount !== '640237069320' ||
        (props.env?.account && props.env.account !== props.targetAccount))
      throw new Error('REGISTRY_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2')
      throw new Error('REGISTRY_REGION_MISMATCH');
    super(scope, id, {
      ...props, env: { account: props.targetAccount, region: 'us-west-2' },
      // The existing CloudFormation role is intentionally VPC-only. Use the
      // authorized caller for this bounded stack; do not broaden that role.
      synthesizer: new cdk.CliCredentialsStackSynthesizer(),
    });
    cdk.Tags.of(this).add('Project', 'StableCoins');
    cdk.Tags.of(this).add('Environment', 'test');
    for (const service of BACKEND_IMAGES) {
      const repo = new ecr.CfnRepository(this, service, {
        repositoryName: `stablecoins-test/${service}`,
        imageTagMutability: ecr.TagMutability.IMMUTABLE,
        imageScanningConfiguration: { scanOnPush: true },
        encryptionConfiguration: { encryptionType: 'AES256' },
        emptyOnDelete: false,
      });
      repo.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
      new cdk.CfnOutput(this, `${service}Uri`, { value: repo.attrRepositoryUri });
    }
    new cdk.CfnOutput(this, 'RepositoryCount', { value: String(BACKEND_IMAGES.length) });
  }
}
