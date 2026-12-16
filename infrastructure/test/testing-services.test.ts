import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { BACKEND_IMAGES } from '../lib/container-registry-stack';
import { TestingServicesStack, RUNTIME_GROUPS, RUNTIME_PORTS } from '../lib/testing-services-stack';
import * as fs from 'fs';
import * as path from 'path';
import { validatedDemoMembershipJson } from '../lib/testing-memberships';
const revision = 'a'.repeat(40);
const props = { targetAccount: '640237069320', sourceRevision: revision,
  release: { sourceRevision: revision, images: Object.fromEntries(BACKEND_IMAGES.map(s => [s, 'sha256:' + 'b'.repeat(64)])) as any } };
const template = (overrides = {}) => Template.fromStack(new TestingServicesStack(new cdk.App(), 'Services', { ...props, ...overrides })).toJSON();
const resources = (t: any, type: string): any[] => Object.values(t.Resources).filter((r: any) => r.Type === type);

test('stages six private Fargate services without starting workloads or creating identities/ingress infrastructure', () => {
  const t = template();
  expect(Object.keys(t.Resources)).toHaveLength(21);
  expect(resources(t, 'AWS::ECS::TaskDefinition')).toHaveLength(6);
  expect(resources(t, 'AWS::ServiceDiscovery::Service')).toHaveLength(6);
  expect(resources(t, 'AWS::ServiceDiscovery::PrivateDnsNamespace')[0].Properties.Vpc).toBe('vpc-0280aee6a1fe315c2');
  for (const r of resources(t, 'AWS::ECS::Service')) {
    const p = r.Properties; expect(p.DesiredCount).toBe(0); expect(p.Cluster).toBe('stablecoins-testing-cluster');
    expect(p.NetworkConfiguration.AwsvpcConfiguration.AssignPublicIp).toBe('DISABLED');
    expect(p.NetworkConfiguration.AwsvpcConfiguration.Subnets).toEqual(['subnet-02caba1e30eba8830', 'subnet-07aa4b42296be359a']);
    expect(p.CapacityProviderStrategy).toEqual([{ CapacityProvider: 'FARGATE', Weight: 1 }]);
    expect(p.EnableExecuteCommand).toBe(false); expect(p.DeploymentConfiguration.DeploymentCircuitBreaker).toEqual({ Enable: true, Rollback: true });
    expect(p.ServiceRegistries).toHaveLength(1); expect(p.LoadBalancers).toBeUndefined();
  }
  for (const type of ['AWS::IAM::Role', 'AWS::IAM::Policy', 'AWS::SecretsManager::Secret', 'AWS::RDS::DBCluster', 'AWS::ElasticLoadBalancingV2::LoadBalancer'])
    expect(resources(t, type)).toHaveLength(0);
});

test('pins owner identities/secrets, TLS, initialized schema, queue names and distinct Cognito clients', () => {
  const t = template(); const tasks = resources(t, 'AWS::ECS::TaskDefinition');
  BACKEND_IMAGES.forEach((service, i) => {
    const p = tasks.find(task => task.Properties.Family === 'stablecoins-testing-' + service).Properties;
    expect(p.TaskRoleArn).toBe(`arn:aws:iam::640237069320:role/stablecoins-testing-${service}-task`);
    expect(p.ExecutionRoleArn).toBe(`arn:aws:iam::640237069320:role/stablecoins-testing-${service}-execution`);
    const c = p.ContainerDefinitions[0]; const e = Object.fromEntries(c.Environment.map((v: any) => [v.Name, v.Value]));
    expect(c.Image).toBe(`640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/${service}@${props.release.images[service]}`);
    expect(c.User).toBe('appuser'); expect(c.Privileged).toBe(false); expect(c.LinuxParameters.Capabilities.Drop).toEqual(['ALL']);
    expect(c.Secrets).toHaveLength(2); expect(c.Secrets.every((s: any) => s.ValueFrom.includes('/database/' + service + '-'))).toBe(true);
    expect(e.DB_URL).toContain('sslmode=verify-full&sslrootcert=/app/rds-ca.pem');
    expect(e.DB_URL).toContain('/stablecoins?'); expect(e.SPRING_FLYWAY_ENABLED).toBe('false'); expect(e.SPRING_JPA_HIBERNATE_DDL_AUTO).toBe('validate');
    expect(e.SPRING_PROFILES_ACTIVE).toBe('aws-dev'); expect(e.LOCALSTACK_URL).toBe('');
    expect(e.SQS_PAYMENT_CREATED_QUEUE_NAME).toBe('stablecoins-testing-payment-created-queue');
    expect(e.EVENTBRIDGE_BUS_NAME).toBe('stablecoins-testing-payment-bus');
    expect(e.IDENTITY_CLIENT_ID).toBe('7u19f3qbnaot6mf8f0tv7295fo'); expect(e.IDENTITY_SERVICE_CLIENT_ID).toBe('2168jq8fqbnurpa15frr2j7ljj');
    expect(e.BLOCKCHAIN_MODE).toBe('MOCK'); expect(e.TESTNET_ENABLED).toBe('false'); expect(e.ROUTING_AGENT_ENABLED).toBe('false');
    expect(e.BESU_PRIVATE_DEMO_ENABLED).toBe('false'); expect(e.BESU_FUNDING_EVENTS_ENABLED).toBe('false');
    expect(c.HealthCheck.Command[1]).toContain(`127.0.0.1:${RUNTIME_PORTS[i]}/health`);
    expect(Object.keys(e).some(k => /PASSWORD|ACCESS_KEY|CLIENT_SECRET/.test(k))).toBe(false);
    const serviceResource = resources(t, 'AWS::ECS::Service').find(r => r.Properties.ServiceName === 'stablecoins-testing-' + service);
    expect(serviceResource.Properties.NetworkConfiguration.AwsvpcConfiguration.SecurityGroups).toEqual([RUNTIME_GROUPS[i]]);
  });
});

test('Visa ingress and matching payment egress are exact SG-to-SG on its own port only', () => {
  const t = template(); const inbound = resources(t, 'AWS::EC2::SecurityGroupIngress'); const outbound = resources(t, 'AWS::EC2::SecurityGroupEgress');
  expect(inbound).toHaveLength(1); expect(outbound).toHaveLength(1);
  expect(inbound[0].Properties).toMatchObject({ GroupId: RUNTIME_GROUPS[5], SourceSecurityGroupId: RUNTIME_GROUPS[0], FromPort: 8086, ToPort: 8086 });
  expect(outbound[0].Properties).toMatchObject({ GroupId: RUNTIME_GROUPS[0], DestinationSecurityGroupId: RUNTIME_GROUPS[5], FromPort: 8086, ToPort: 8086 });
  expect(inbound[0].Properties.CidrIp).toBeUndefined();
});

test('activation is explicit and rejects ambiguous releases and wrong deployment targets', () => {
  for (const bad of [{ targetAccount: '123456789012' }, { env: { region: 'us-east-1' } }, { sourceRevision: 'main' },
    { release: { ...props.release, images: { 'payment-service': 'latest' } } }, { workloadState: 'true' }, { workloadState: 'running' }])
    expect(() => template(bad)).toThrow();
  for (const r of resources(template({ workloadState: 'running', activationConfirmation: 'stablecoins-testing-cluster' }), 'AWS::ECS::Service'))
    expect(r.Properties.DesiredCount).toBe(1);
});

test('all six runtime images package the accepted public CA and keep application startup entrypoints', () => {
  const root = path.resolve(__dirname, '../..');
  for (const service of BACKEND_IMAGES) {
    const dockerfile = fs.readFileSync(path.join(root, 'services', service, 'Dockerfile'), 'utf8');
    expect(dockerfile).toContain('COPY payment-service/bootstrap-assets/us-west-2-bundle.pem /app/rds-ca.pem');
    expect(dockerfile).toContain('USER appuser'); expect(dockerfile).toContain('"-jar", "app.jar"');
  }
});

function recordedMemberships(): any {
  const subjects = require('../lib/oregon-demo-subjects.json');
  return { app: { access: { memberships: Object.fromEntries(subjects.map(([, sub, customer, approver]: any[]) =>
    [sub, { 'customer-id': customer === 'a' ? '11111111-1111-1111-1111-111111111111' : '55555555-5555-5555-5555-555555555555',
      roles: approver ? ['PAYMENT_OPERATOR', 'PAYMENT_APPROVER'] : ['PAYMENT_OPERATOR'] }])) } } };
}

test('membership configuration is explicit, rejects missing input and leaves the default unconfigured', () => {
  const plain = template();
  expect(plain.Outputs.MembershipState.Value).toBe('unconfigured');
  for (const task of resources(plain, 'AWS::ECS::TaskDefinition'))
    expect(task.Properties.ContainerDefinitions[0].Environment.some((v: any) => v.Name === 'SPRING_APPLICATION_JSON')).toBe(false);
  expect(() => template({ membershipConfiguration: recordedMemberships() })).toThrow('SERVICES_MEMBERSHIP_CONFIRMATION_REQUIRED');
  expect(() => template({ membershipConfirmation: 'stablecoins-testing-cluster' })).toThrow('SERVICES_MEMBERSHIP_CONFIGURATION_REQUIRED');
});

test('rejects added identities, cross-customer remapping, privilege escalation and unrelated Spring settings', () => {
  const changes = [
    (v: any) => { v.app.access.memberships.extra = Object.values(v.app.access.memberships)[0]; },
    (v: any) => { delete v.app.access.memberships[Object.keys(v.app.access.memberships)[0]]; },
    (v: any) => { Object.values<any>(v.app.access.memberships)[0]['customer-id'] = '55555555-5555-5555-5555-555555555555'; },
    (v: any) => { Object.values<any>(v.app.access.memberships)[0].roles.push('PAYMENT_APPROVER'); },
    (v: any) => { Object.values<any>(v.app.access.memberships)[1].roles.push('ISSUER_ADMIN'); },
    (v: any) => { v.app.flow = { enabled: true }; },
    (v: any) => { v.spring = { datasource: { password: 'must-not-be-accepted' } }; },
    (v: any) => { Object.values<any>(v.app.access.memberships)[0].roles.push('PAYMENT_OPERATOR'); },
  ];
  for (const change of changes) { const value = recordedMemberships(); change(value);
    expect(() => validatedDemoMembershipJson(value)).toThrow('SERVICES_MEMBERSHIP_CONFIGURATION_INVALID'); }
  for (const value of [null, [], {}, { app: null }])
    expect(() => validatedDemoMembershipJson(value)).toThrow('SERVICES_MEMBERSHIP_CONFIGURATION_INVALID');
});

test('configures only the recorded memberships and preserves images, roles, network and workflow defaults', () => {
  const input = recordedMemberships();
  const t = template({ membershipConfiguration: input, membershipConfirmation: 'stablecoins-testing-cluster' });
  const baseline = template();
  expect(t.Outputs.MembershipState.Value).toBe('recorded-demo-configured');
  expect(Object.keys(t.Resources)).toEqual(Object.keys(baseline.Resources));
  for (const [id, resource] of Object.entries<any>(t.Resources)) {
    if (resource.Type !== 'AWS::ECS::TaskDefinition') { expect(resource).toEqual(baseline.Resources[id]); continue; }
    const c = resource.Properties.ContainerDefinitions[0];
    const value = c.Environment.find((entry: any) => entry.Name === 'SPRING_APPLICATION_JSON').Value;
    expect(JSON.parse(value)).toEqual(input);
    expect(Object.keys(JSON.parse(value).app.access.memberships)).toHaveLength(6);
    const stripped = JSON.parse(JSON.stringify(resource));
    stripped.Properties.ContainerDefinitions[0].Environment = c.Environment.filter((entry: any) => entry.Name !== 'SPRING_APPLICATION_JSON');
    expect(stripped).toEqual(baseline.Resources[id]);
  }
});

function issuerFixture(): any {
  const memberships = recordedMemberships();
  const subjects = Object.keys(memberships.app.access.memberships).filter(s => memberships.app.access.memberships[s]['customer-id'].startsWith('11111111'));
  const addr = (digit: string) => '0x' + digit.repeat(40);
  return { memberships, config: {
    customerId: '11111111-1111-1111-1111-111111111111', customerActor: subjects[0], legacyPaymentSigner: addr('9'),
    issuerMemberships: { [subjects[0]]: ['ISSUER_OPERATOR', 'ISSUER_CUSTOMER'], [subjects[1]]: ['ISSUER_APPROVER'], [subjects[2]]: ['ISSUER_APPROVER'] },
    identity: { chainId: 20261125, genesisHash: '0x' + 'a'.repeat(64), codeHash: '0x' + 'b'.repeat(64), contract: addr('2'), minter: addr('3'), customerWallet: addr('4') },
    policy: { maximumOperationUsd: '100.00', maximumOutstandingUsd: '1000.00', policyVersion: 'test-1', maximumGasWei: '1000000000', simulatedScreeningResult: 'REJECTED' },
    signer: { keystoreSecretArn: 'arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/issuer/minter/keystore-Ab1234', passwordSecretArn: 'arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/issuer/minter/password-Cd5678', kmsKeyArn: 'arn:aws:kms:us-west-2:640237069320:key/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
    rpc: { url: 'http://besu.stablecoins-testing.internal:8545', securityGroupId: 'sg-aaaaaaaaaaaaaaaaa', validators: ['5', '6', '7', '8'].map(addr) }
  } };
}
function issuerTemplate(extra = {}): any {
  const f = issuerFixture();
  return template({ membershipConfiguration: f.memberships, membershipConfirmation: 'stablecoins-testing-cluster',
    issuerConfiguration: f.config, issuerConfirmation: 'stablecoins-testing-cluster', ...extra });
}
test('issuer observer keeps signing off and isolates signer secrets and permissions to blockchain task', () => {
  const t = issuerTemplate();
  expect(t.Outputs.IssuerState.Value).toBe('observer');
  const policy = resources(t, 'AWS::IAM::Policy');
  expect(policy).toHaveLength(1);
  expect(policy[0].Properties.Roles).toEqual(['stablecoins-testing-blockchain-service-task']);
  const statements = policy[0].Properties.PolicyDocument.Statement;
  expect(statements[0].Resource).toEqual(Object.values(issuerFixture().config.signer).slice(0, 2));
  expect(statements[1].Condition.StringEquals['kms:ViaService']).toBe('secretsmanager.us-west-2.amazonaws.com');
  for (const task of resources(t, 'AWS::ECS::TaskDefinition')) {
    const c = task.Properties.ContainerDefinitions[0];
    const json = c.Environment.find((v: any) => v.Name === 'SPRING_APPLICATION_JSON').Value;
    const settings = JSON.parse(json).app.issuer;
    if (c.Name === 'visa-simulator') { expect(settings).toBeUndefined(); continue; }
    expect(settings['workers-enabled']).toBe(false);
    expect(settings['submission-enabled']).toBe(false);
    expect(settings['simulated-screening-result']).toBe('REJECTED');
    expect(Boolean(settings['keystore-secret-arn'])).toBe(c.Name === 'blockchain-service');
  }
  const rpcIn = resources(t, 'AWS::EC2::SecurityGroupIngress').find(r => r.Properties.FromPort === 8545).Properties;
  expect(rpcIn).toMatchObject({ GroupId: 'sg-aaaaaaaaaaaaaaaaa', SourceSecurityGroupId: RUNTIME_GROUPS[2], ToPort: 8545 });
  expect(rpcIn.CidrIp).toBeUndefined();
});
test('issuer activation requires exact confirmation and rejects unsafe deployment configuration', () => {
  expect(() => issuerTemplate({ issuerState: 'mint-enabled' })).toThrow('SERVICES_ISSUER_MINT_CONFIRMATION_REQUIRED');
  expect(() => issuerTemplate({ issuerConfirmation: undefined })).toThrow('SERVICES_ISSUER_CONFIRMATION_REQUIRED');
  expect(issuerTemplate({ issuerState: 'mint-enabled', issuerMintConfirmation: issuerFixture().config.identity.contract }).Outputs.IssuerState.Value).toBe('mint-enabled');
  const mutations = [
    (c: any) => { delete c.legacyPaymentSigner; },
    (c: any) => { c.legacyPaymentSigner = c.identity.minter.toUpperCase().replace('0X', '0x'); },
    (c: any) => { delete c.policy.simulatedScreeningResult; },
    (c: any) => { c.policy.simulatedScreeningResult = 'PASS'; },
    (c: any) => { c.rpc.url = 'https://example.com'; },
    (c: any) => { c.rpc.securityGroupId = RUNTIME_GROUPS[2]; },
    (c: any) => { c.signer.keystoreSecretArn = c.signer.keystoreSecretArn.replace('640237069320', '123456789012'); },
    (c: any) => { c.identity.minter = c.identity.customerWallet; },
    (c: any) => { c.policy.maximumOperationUsd = '1001.00'; },
    (c: any) => { Object.values<any>(c.issuerMemberships)[0].push('ISSUER_ADMIN'); },
  ];
  for (const mutate of mutations) { const f = issuerFixture(); mutate(f.config);
    expect(() => issuerTemplate({ issuerConfiguration: f.config })).toThrow('SERVICES_ISSUER_CONFIGURATION_INVALID'); }
});
