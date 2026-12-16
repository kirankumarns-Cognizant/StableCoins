import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as elb from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as api from 'aws-cdk-lib/aws-apigatewayv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

// Public API ownership follows the actual controllers, including nested payment paths.
// More specific reconciliation/ledger paths precede the general payment rule.
export const API_SERVICE_ROUTES = [
  { index: 4, paths: ['/api/v1/payments/*/reconciliation', '/api/v1/payments/*/reconciliation-runs'] },
  { index: 4, paths: ['/api/v1/reconciliation', '/api/v1/reconciliation/*'] },
  { index: 3, paths: ['/api/v1/payments/*/ledger', '/api/v1/journals', '/api/v1/journals/*'] },
  { index: 3, paths: ['/api/v1/ledger', '/api/v1/ledger/*'] },
  { index: 2, paths: ['/api/v1/blockchain', '/api/v1/blockchain/*'] },
  { index: 1, paths: ['/api/v1/quotes', '/api/v1/quotes/*'] },
  { index: 0, paths: ['/api/v1/issuer', '/api/v1/issuer/*'] },
  { index: 0, paths: ['/api/v1/payments', '/api/v1/payments/*'] },
];
export const ACCESS_SUBNETS = ['subnet-02caba1e30eba8830', 'subnet-07aa4b42296be359a'];

/** Regional part of ADR-009. Does not publish the React app or change Cognito clients. */
export class TestingApiAccess extends Construct {
  readonly targetGroups: elb.CfnTargetGroup[];
  readonly listener: elb.CfnListener;
  readonly rules: elb.CfnListenerRule[] = [];

  constructor(scope: Construct, id: string, groups: string[], ports: number[], names: readonly string[]) {
    super(scope, id);
    const vpc = 'vpc-0280aee6a1fe315c2';
    const linkGroup = new ec2.CfnSecurityGroup(this, 'LinkGroup', {
      groupDescription: 'StableCoins API Gateway VPC Link only', vpcId: vpc,
      securityGroupEgress: [{ ipProtocol: 'icmp', fromPort: 252, toPort: 86, cidrIp: '255.255.255.255/32' }],
    });
    const albGroup = new ec2.CfnSecurityGroup(this, 'AlbGroup', {
      groupDescription: 'StableCoins internal API ALB only', vpcId: vpc,
      securityGroupEgress: [{ ipProtocol: 'icmp', fromPort: 252, toPort: 86, cidrIp: '255.255.255.255/32' }],
    });
    new ec2.CfnSecurityGroupIngress(this, 'LinkToAlbIn', { groupId: albGroup.attrGroupId,
      sourceSecurityGroupId: linkGroup.attrGroupId, ipProtocol: 'tcp', fromPort: 80, toPort: 80 });
    new ec2.CfnSecurityGroupEgress(this, 'LinkToAlbOut', { groupId: linkGroup.attrGroupId,
      destinationSecurityGroupId: albGroup.attrGroupId, ipProtocol: 'tcp', fromPort: 80, toPort: 80 });
    const loadBalancer = new elb.CfnLoadBalancer(this, 'Alb', {
      name: 'stablecoins-testing-api', scheme: 'internal', type: 'application', ipAddressType: 'ipv4',
      subnets: ACCESS_SUBNETS, securityGroups: [albGroup.attrGroupId],
      loadBalancerAttributes: [{ key: 'routing.http.drop_invalid_header_fields.enabled', value: 'true' },
        { key: 'routing.http.desync_mitigation_mode', value: 'strictest' }],
    });
    this.listener = new elb.CfnListener(this, 'Listener', { loadBalancerArn: loadBalancer.ref, port: 80, protocol: 'HTTP',
      defaultActions: [{ type: 'fixed-response', fixedResponseConfig: { statusCode: '404', contentType: 'application/json', messageBody: '{"code":"ROUTE_NOT_FOUND"}' } }],
    });
    this.targetGroups = names.slice(0, 5).map((name, index) => {
      new ec2.CfnSecurityGroupIngress(this, name + 'In', { groupId: groups[index],
        sourceSecurityGroupId: albGroup.attrGroupId, ipProtocol: 'tcp', fromPort: ports[index], toPort: ports[index] });
      new ec2.CfnSecurityGroupEgress(this, name + 'Out', { groupId: albGroup.attrGroupId,
        destinationSecurityGroupId: groups[index], ipProtocol: 'tcp', fromPort: ports[index], toPort: ports[index] });
      return new elb.CfnTargetGroup(this, name + 'Target', { vpcId: vpc, port: ports[index], protocol: 'HTTP', targetType: 'ip',
        healthCheckPath: '/health', healthCheckProtocol: 'HTTP', matcher: { httpCode: '200' },
        healthCheckIntervalSeconds: 30, healthCheckTimeoutSeconds: 5, healthyThresholdCount: 2, unhealthyThresholdCount: 3,
        targetGroupAttributes: [{ key: 'deregistration_delay.timeout_seconds', value: '30' }],
      });
    });
    API_SERVICE_ROUTES.forEach((route, priority) => {
      // ALB permits at most three values per path condition, five evaluations per rule.
      this.rules.push(new elb.CfnListenerRule(this, 'Route' + priority, { listenerArn: this.listener.ref, priority: priority + 1,
        conditions: [{ field: 'path-pattern', pathPatternConfig: { values: route.paths } }],
        actions: [{ type: 'forward', targetGroupArn: this.targetGroups[route.index].ref }],
      }));
    });
    const httpApi = new api.CfnApi(this, 'HttpApi', { name: 'stablecoins-testing-api', protocolType: 'HTTP' });
    const link = new api.CfnVpcLink(this, 'VpcLink', { name: 'stablecoins-testing-api', subnetIds: ACCESS_SUBNETS, securityGroupIds: [linkGroup.attrGroupId] });
    const integration = new api.CfnIntegration(this, 'Integration', {
      apiId: httpApi.ref, integrationType: 'HTTP_PROXY', integrationMethod: 'ANY', integrationUri: this.listener.ref,
      connectionType: 'VPC_LINK', connectionId: link.ref, payloadFormatVersion: '1.0', timeoutInMillis: 29000,
      requestParameters: { 'overwrite:path': '$request.path' },
    });
    const authorizer = new api.CfnAuthorizer(this, 'Jwt', { apiId: httpApi.ref, name: 'StableCoinsCognito', authorizerType: 'JWT',
      identitySource: ['$request.header.Authorization'], jwtConfiguration: {
        issuer: 'https://cognito-idp.us-west-2.amazonaws.com/us-west-2_GHIZSiqQY',
        audience: ['7u19f3qbnaot6mf8f0tv7295fo', '2168jq8fqbnurpa15frr2j7ljj'],
      },
    });
    new api.CfnRoute(this, 'ApiRoute', { apiId: httpApi.ref, routeKey: 'ANY /api/v1/{proxy+}',
      target: cdk.Fn.join('', ['integrations/', integration.ref]), authorizationType: 'JWT', authorizerId: authorizer.ref,
      // A scope is mandatory: an ID token is not an API access token.
      authorizationScopes: ['openid', 'stablecoins/internal'],
    });
    const accessLogs = new logs.CfnLogGroup(this, 'AccessLogs', {
      logGroupName: '/stablecoins/test/api-access', retentionInDays: 14,
    });
    accessLogs.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    new api.CfnStage(this, 'Stage', { apiId: httpApi.ref, stageName: '$default', autoDeploy: true,
      defaultRouteSettings: { throttlingBurstLimit: 20, throttlingRateLimit: 10, detailedMetricsEnabled: true },
      accessLogSettings: { destinationArn: accessLogs.attrArn,
        format: '{"requestId":"$context.requestId","routeKey":"$context.routeKey","status":"$context.status","integrationStatus":"$context.integrationStatus"}' },
    });
    new cdk.CfnOutput(cdk.Stack.of(this), 'RegionalApiUrl', { value: httpApi.attrApiEndpoint });
    new cdk.CfnOutput(cdk.Stack.of(this), 'InternalAlbArn', { value: loadBalancer.ref });
    new cdk.CfnOutput(cdk.Stack.of(this), 'ApiTargetGroups', { value: cdk.Fn.join(',', this.targetGroups.map(t => t.ref)) });
  }
}
