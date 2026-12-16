import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { TestingServicesStack, RUNTIME_GROUPS } from '../lib/testing-services-stack';
import { BACKEND_IMAGES } from '../lib/container-registry-stack';
const sourceRevision = 'a'.repeat(40);
const props = { targetAccount: '640237069320', sourceRevision,
  release: { sourceRevision, images: Object.fromEntries(BACKEND_IMAGES.map(n => [n, 'sha256:' + 'b'.repeat(64)])) as any },
  workloadState: 'running', activationConfirmation: 'stablecoins-testing-cluster',
  apiAccess: 'regional', accessConfirmation: 'stablecoins-testing-cluster' };
const synth = (overrides = {}) => Template.fromStack(new TestingServicesStack(new cdk.App(), 'Services', { ...props, ...overrides })).toJSON();
const resources = (t: any, type: string): any[] => Object.values(t.Resources).filter((r: any) => r.Type === type);

test('access activation requires an explicit bounded mode and confirmation', () => {
  expect(() => synth({ accessConfirmation: undefined })).toThrow('SERVICES_API_ACCESS_CONFIRMATION_REQUIRED');
  expect(() => synth({ apiAccess: 'public' })).toThrow('SERVICES_API_ACCESS_INVALID');
});

test('regional ingress stays private with exact link-to-ALB-to-five-service SG permissions and no Visa target', () => {
  const t = synth();
  const alb = resources(t, 'AWS::ElasticLoadBalancingV2::LoadBalancer')[0].Properties;
  expect(alb.Scheme).toBe('internal'); expect(alb.Subnets).toEqual(['subnet-02caba1e30eba8830', 'subnet-07aa4b42296be359a']);
  expect(resources(t, 'AWS::ElasticLoadBalancingV2::TargetGroup')).toHaveLength(5);
  const incoming = resources(t, 'AWS::EC2::SecurityGroupIngress');
  expect(incoming.every(r => !r.Properties.CidrIp && !r.Properties.CidrIpv6)).toBe(true);
  expect(incoming.filter(r => r.Properties.GroupId === RUNTIME_GROUPS[5])).toHaveLength(1); // existing payment-to-Visa rule only
  for (const service of resources(t, 'AWS::ECS::Service')) {
    const p = service.Properties; expect(p.DesiredCount).toBe(1);
    if (p.ServiceName.endsWith('visa-simulator')) { expect(p.LoadBalancers).toBeUndefined(); continue; }
    expect(p.LoadBalancers).toHaveLength(1); expect(p.HealthCheckGracePeriodSeconds).toBe(150);
    expect(service.DependsOn).toHaveLength(8);
  }
  for (const type of ['AWS::IAM::Policy', 'AWS::IAM::Role', 'AWS::SecretsManager::Secret', 'AWS::RDS::DBCluster', 'AWS::Cognito::UserPoolClient'])
    expect(resources(t, type)).toHaveLength(0);
});

test('JWT is mandatory, validates known clients, requires access-token scopes and preserves proxy paths', () => {
  const t = synth();
  const routes = resources(t, 'AWS::ApiGatewayV2::Route'); expect(routes).toHaveLength(1);
  expect(routes[0].Properties).toMatchObject({ AuthorizationType: 'JWT', RouteKey: 'ANY /api/v1/{proxy+}', AuthorizationScopes: ['openid', 'stablecoins/internal'] });
  expect(resources(t, 'AWS::ApiGatewayV2::Authorizer')[0].Properties.JwtConfiguration).toEqual({
    Audience: ['7u19f3qbnaot6mf8f0tv7295fo', '2168jq8fqbnurpa15frr2j7ljj'],
    Issuer: 'https://cognito-idp.us-west-2.amazonaws.com/us-west-2_GHIZSiqQY',
  });
  expect(resources(t, 'AWS::ApiGatewayV2::Integration')[0].Properties).toMatchObject({ ConnectionType: 'VPC_LINK', IntegrationType: 'HTTP_PROXY', RequestParameters: { 'overwrite:path': '$request.path' } });
  const listener = resources(t, 'AWS::ElasticLoadBalancingV2::Listener')[0].Properties;
  expect(listener.DefaultActions[0].FixedResponseConfig.StatusCode).toBe('404');
  const rules = resources(t, 'AWS::ElasticLoadBalancingV2::ListenerRule').map(r => r.Properties).sort((a, b) => a.Priority - b.Priority);
  expect(rules[0].Conditions[0].PathPatternConfig.Values).toContain('/api/v1/payments/*/reconciliation');
  expect(rules[2].Conditions[0].PathPatternConfig.Values).toContain('/api/v1/payments/*/ledger');
  expect(rules.at(-1).Conditions[0].PathPatternConfig.Values).toContain('/api/v1/payments/*');
  expect(rules.every(r => r.Conditions[0].PathPatternConfig.Values.length <= 3)).toBe(true);
  const stage = resources(t, 'AWS::ApiGatewayV2::Stage')[0].Properties;
  expect(stage.DefaultRouteSettings.ThrottlingRateLimit).toBe(10);
  expect(stage.AccessLogSettings.Format).not.toMatch(/Authorization|queryString|body|claims/);
});

test('adding access preserves task definitions, financial flags and digest bindings exactly', () => {
  const enabled = synth(), baseline = synth({ apiAccess: 'disabled', accessConfirmation: undefined });
  expect(resources(enabled, 'AWS::ECS::TaskDefinition')).toEqual(resources(baseline, 'AWS::ECS::TaskDefinition'));
});


test('issuer APIs route to the existing payment owner without activating issuer capabilities', () => {
  const t = synth();
  const rule = resources(t, 'AWS::ElasticLoadBalancingV2::ListenerRule')
    .find(r => r.Properties.Conditions[0].PathPatternConfig.Values.includes('/api/v1/issuer/*'));
  expect(rule.Properties.Conditions[0].PathPatternConfig.Values).toEqual(['/api/v1/issuer', '/api/v1/issuer/*']);
  const paymentTarget = Object.entries<any>(t.Resources).find(([, r]) =>
    r.Type === 'AWS::ElasticLoadBalancingV2::TargetGroup' && r.Properties.Port === 8080)![0];
  expect(rule.Properties.Actions).toEqual([{ Type: 'forward', TargetGroupArn: { Ref: paymentTarget } }]);
  for (const task of resources(t, 'AWS::ECS::TaskDefinition')) {
    const env = task.Properties.ContainerDefinitions[0].Environment;
    expect(env.some((entry: any) => /ISSUER.*ENABLED/.test(entry.Name))).toBe(false);
  }
});
