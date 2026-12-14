import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as waf from 'aws-cdk-lib/aws-wafv2';
import { Construct } from 'constructs';

export interface TestingWebProps extends cdk.StackProps { targetAccount: string; regionalApiUrl: string; }
export class TestingWebStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: TestingWebProps) {
    if (props.targetAccount !== '640237069320' || (props.env?.account && props.env.account !== props.targetAccount))
      throw Error('WEB_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-east-1') throw Error('WEB_EDGE_REGION_REQUIRED');
    if (!/^https:\/\/[a-z0-9]+\.execute-api\.us-west-2\.amazonaws\.com$/.test(props.regionalApiUrl || ''))
      throw Error('WEB_REGIONAL_API_URL_REQUIRED');
    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-east-1' },
      analyticsReporting: false, terminationProtection: true, synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins'); cdk.Tags.of(this).add('Environment', 'test');
    const bucket = new s3.CfnBucket(this, 'Assets', {
      bucketName: 'stablecoins-testing-web-640237069320-use1',
      ownershipControls: { rules: [{ objectOwnership: 'BucketOwnerEnforced' }] },
      publicAccessBlockConfiguration: { blockPublicAcls: true, blockPublicPolicy: true, ignorePublicAcls: true, restrictPublicBuckets: true },
      bucketEncryption: { serverSideEncryptionConfiguration: [{ serverSideEncryptionByDefault: { sseAlgorithm: 'AES256' } }] },
      versioningConfiguration: { status: 'Enabled' },
      lifecycleConfiguration: { rules: [{ id: 'RetainRecentAssetVersions', status: 'Enabled', noncurrentVersionExpiration: { noncurrentDays: 30 } }] },
    });
    bucket.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    const oac = new cloudfront.CfnOriginAccessControl(this, 'Oac', { originAccessControlConfig: {
      name: 'stablecoins-testing-web', originAccessControlOriginType: 's3', signingBehavior: 'always', signingProtocol: 'sigv4',
    } });
    const visibility = { cloudWatchMetricsEnabled: true, sampledRequestsEnabled: false };
    const acl = new waf.CfnWebACL(this, 'Firewall', { name: 'stablecoins-testing-web', scope: 'CLOUDFRONT',
      defaultAction: { allow: {} }, visibilityConfig: { ...visibility, metricName: 'StableCoinsTestingWeb' },
      rules: [
        { name: 'Common', priority: 0, overrideAction: { none: {} }, statement: {
          managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesCommonRuleSet' },
        }, visibilityConfig: { ...visibility, metricName: 'StableCoinsCommon' } },
        { name: 'Reputation', priority: 1, overrideAction: { none: {} }, statement: {
          managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesAmazonIpReputationList' },
        }, visibilityConfig: { ...visibility, metricName: 'StableCoinsReputation' } },
        { name: 'RateLimit', priority: 2, action: { block: {} }, statement: {
          rateBasedStatement: { aggregateKeyType: 'IP', limit: 2000 },
        }, visibilityConfig: { ...visibility, metricName: 'StableCoinsRateLimit' } },
      ],
    });
    const headers = new cloudfront.CfnResponseHeadersPolicy(this, 'Headers', { responseHeadersPolicyConfig: {
      name: 'stablecoins-testing-web', securityHeadersConfig: {
        contentTypeOptions: { override: true }, frameOptions: { frameOption: 'DENY', override: true },
        referrerPolicy: { referrerPolicy: 'no-referrer', override: true },
        strictTransportSecurity: { accessControlMaxAgeSec: 31536000, override: true },
        contentSecurityPolicy: { override: true, contentSecurityPolicy: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://stablecoins-640237069320-demo-usw2.auth.us-west-2.amazoncognito.com; frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      },
    } });
    const spa = new cloudfront.CfnFunction(this, 'CallbackRewrite', {
      name: 'stablecoins-testing-spa', autoPublish: true,
      functionConfig: { comment: 'Rewrite only React root and PKCE callback; preserve API errors', runtime: 'cloudfront-js-2.0' },
      functionCode: "function handler(event) { var r = event.request; if (r.uri === '/' || r.uri === '/auth/callback') r.uri = '/index.html'; return r; }",
    });
    const noCache = '413f1604-8f7b-4586-9d0c-29368ec48b7a';
    const distribution = new cloudfront.CfnDistribution(this, 'Distribution', { distributionConfig: {
      enabled: true, comment: 'StableCoins testing React and authenticated API', defaultRootObject: 'index.html',
      httpVersion: 'http2and3', ipv6Enabled: true, priceClass: 'PriceClass_100', webAclId: acl.attrArn,
      viewerCertificate: { cloudFrontDefaultCertificate: true },
      origins: [
        { id: 'assets', domainName: bucket.attrRegionalDomainName, originAccessControlId: oac.attrId, s3OriginConfig: { originAccessIdentity: '' } },
        { id: 'api', domainName: props.regionalApiUrl.slice('https://'.length), customOriginConfig: {
          originProtocolPolicy: 'https-only', originSslProtocols: ['TLSv1.2'],
        } },
      ],
      defaultCacheBehavior: { targetOriginId: 'assets', viewerProtocolPolicy: 'redirect-to-https', compress: true,
        allowedMethods: ['GET', 'HEAD', 'OPTIONS'], cachedMethods: ['GET', 'HEAD'], cachePolicyId: noCache,
        responseHeadersPolicyId: headers.ref,
        functionAssociations: [{ eventType: 'viewer-request', functionArn: spa.attrFunctionArn }],
      },
      cacheBehaviors: [{ pathPattern: '/api/*', targetOriginId: 'api', viewerProtocolPolicy: 'https-only', compress: true,
        allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'], cachedMethods: ['GET', 'HEAD'], cachePolicyId: noCache,
        originRequestPolicyId: 'b689b0a8-53d0-40ab-baf2-68738e2966ac', // AllViewerExceptHostHeader forwards bearer, correlation and idempotency headers.
        responseHeadersPolicyId: headers.ref,
      }],
    } });
    new s3.CfnBucketPolicy(this, 'AssetPolicy', { bucket: bucket.ref, policyDocument: { Version: '2012-10-17', Statement: [
      { Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Action: 's3:GetObject', Resource: cdk.Fn.join('', [bucket.attrArn, '/*']),
        Condition: { StringEquals: { 'AWS:SourceArn': cdk.Fn.join('', ['arn:aws:cloudfront::640237069320:distribution/', distribution.ref]) } } },
      { Effect: 'Deny', Principal: '*', Action: 's3:*', Resource: [bucket.attrArn, cdk.Fn.join('', [bucket.attrArn, '/*'])], Condition: { Bool: { 'aws:SecureTransport': 'false' } } },
    ] } });
    new cdk.CfnOutput(this, 'FrontendUrl', { value: cdk.Fn.join('', ['https://', distribution.attrDomainName]) });
    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.ref });
    new cdk.CfnOutput(this, 'AssetBucket', { value: bucket.ref });
  }
}
