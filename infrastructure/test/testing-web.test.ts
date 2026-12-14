import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { TestingWebStack } from '../lib/testing-web-stack';
const props = { targetAccount: '640237069320', regionalApiUrl: 'https://abc123.execute-api.us-west-2.amazonaws.com' };
const synth = (extra = {}) => Template.fromStack(new TestingWebStack(new cdk.App(), 'Web', { ...props, ...extra })).toJSON();
const one = (t: any, type: string): any => Object.values(t.Resources).find((r: any) => r.Type === type);
test('web target and regional origin are bounded', () => {
  for (const extra of [{ targetAccount: '123456789012' }, { env: { region: 'us-west-2' } },
    { regionalApiUrl: 'http://evil.example' }, { regionalApiUrl: props.regionalApiUrl + '/injected' }]) expect(() => synth(extra)).toThrow();
});
test('private retained versioned assets are readable only by the exact CloudFront distribution over TLS', () => {
  const t = synth(), b = one(t, 'AWS::S3::Bucket');
  expect(b.DeletionPolicy).toBe('Retain'); expect(b.Properties.VersioningConfiguration.Status).toBe('Enabled');
  expect(Object.values(b.Properties.PublicAccessBlockConfiguration)).toEqual([true, true, true, true]);
  const statements = one(t, 'AWS::S3::BucketPolicy').Properties.PolicyDocument.Statement;
  expect(statements[0].Principal).toEqual({ Service: 'cloudfront.amazonaws.com' });
  expect(statements[0].Condition.StringEquals['AWS:SourceArn']).toBeDefined();
  expect(statements[1].Condition.Bool['aws:SecureTransport']).toBe('false');
  expect(one(t, 'AWS::CloudFront::OriginAccessControl').Properties.OriginAccessControlConfig.SigningBehavior).toBe('always');
});
test('edge WAF, uncached authenticated API and limited callback rewrite preserve API authorization/errors', () => {
  const t = synth(), d = one(t, 'AWS::CloudFront::Distribution').Properties.DistributionConfig;
  expect(d.WebACLId).toBeDefined(); expect(one(t, 'AWS::WAFv2::WebACL').Properties.Scope).toBe('CLOUDFRONT');
  expect(d.CacheBehaviors).toHaveLength(1); const behavior = d.CacheBehaviors[0];
  expect(behavior.CachePolicyId).toBe('413f1604-8f7b-4586-9d0c-29368ec48b7a');
  expect(behavior.OriginRequestPolicyId).toBe('b689b0a8-53d0-40ab-baf2-68738e2966ac');
  expect(behavior.ViewerProtocolPolicy).toBe('https-only'); expect(d.CustomErrorResponses).toBeUndefined();
  expect(behavior.FunctionAssociations).toBeUndefined();
  const rewrite = one(t, 'AWS::CloudFront::Function').Properties.FunctionCode;
  expect(rewrite).toContain("r.uri === '/auth/callback'"); expect(rewrite).not.toContain('statusCode');
  expect(JSON.stringify(t)).not.toMatch(/clientSecret|GetSecretValue|AWS::Cognito::UserPoolClient/);
});
