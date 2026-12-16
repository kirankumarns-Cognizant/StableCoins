import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as discovery from 'aws-cdk-lib/aws-servicediscovery';
import { Construct } from 'constructs';
import { BACKEND_IMAGES } from './container-registry-stack';
import { INIT_SECRETS } from './database-initialization-stack';
import { MESSAGING_BUS, QUEUE_OWNERS, messagingQueueName, MessagingQueue } from './testing-messaging-contract';
import { TestingApiAccess } from './testing-api-access';
import { validatedDemoMembershipJson } from './testing-memberships';
import { prepareAwsIssuerRuntime } from './testing-issuer-runtime';

export type BackendService = typeof BACKEND_IMAGES[number];
export interface RuntimeRelease { sourceRevision: string; images: Record<BackendService, string>; }
export const RUNTIME_PORTS = [8080, 8081, 8082, 8083, 8084, 8086];
export const RUNTIME_GROUPS = ['sg-0b16eef754a6f19f9', 'sg-0728c0a66373dcf95', 'sg-036ef961ccfa7e97e',
  'sg-0990b8a397993cc56', 'sg-09383d2db89f30614', 'sg-0a3beb0d50ac50282'];
export const RUNTIME_DNS = 'stablecoins-testing.internal';
export function validateRuntimeRelease(value: RuntimeRelease, revision: string): void {
  if (!/^[a-f0-9]{40}$/.test(revision || '') || value?.sourceRevision !== revision)
    throw Error('SERVICES_RELEASE_REVISION_MISMATCH');
  if (!value.images || Object.keys(value.images).sort().join() !== [...BACKEND_IMAGES].sort().join() ||
      BACKEND_IMAGES.some(service => !/^sha256:[a-f0-9]{64}$/.test(value.images[service])))
    throw Error('SERVICES_SIX_PINNED_IMAGES_REQUIRED');
}
export interface TestingServicesProps extends cdk.StackProps {
  targetAccount: string; sourceRevision: string; release: RuntimeRelease;
  workloadState?: string; activationConfirmation?: string;
  apiAccess?: string; accessConfirmation?: string;
  membershipConfiguration?: unknown; membershipConfirmation?: string;
  issuerConfiguration?: unknown; issuerState?: string; issuerConfirmation?: string; issuerMintConfirmation?: string;
}

/** Staged by default. Running state starts six real service processes and must be explicit. */
export class TestingServicesStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: TestingServicesProps) {
    if (props.targetAccount !== '640237069320' || (props.env?.account && props.env.account !== props.targetAccount))
      throw Error('SERVICES_ACCOUNT_MISMATCH');
    if (props.env?.region && props.env.region !== 'us-west-2') throw Error('SERVICES_REGION_MISMATCH');
    validateRuntimeRelease(props.release, props.sourceRevision);
    const state = props.workloadState ?? 'stopped';
    if (!['stopped', 'running'].includes(state)) throw Error('SERVICES_STATE_INVALID');
    if (state === 'running' && props.activationConfirmation !== 'stablecoins-testing-cluster')
      throw Error('SERVICES_ACTIVATION_CONFIRMATION_REQUIRED');
    const apiAccess = props.apiAccess ?? 'disabled';
    if (!['disabled', 'regional'].includes(apiAccess)) throw Error('SERVICES_API_ACCESS_INVALID');
    if (apiAccess === 'regional' && props.accessConfirmation !== 'stablecoins-testing-cluster')
      throw Error('SERVICES_API_ACCESS_CONFIRMATION_REQUIRED');
    const hasMemberships = props.membershipConfiguration !== undefined;
    if (hasMemberships && props.membershipConfirmation !== 'stablecoins-testing-cluster')
      throw Error('SERVICES_MEMBERSHIP_CONFIRMATION_REQUIRED');
    if (!hasMemberships && props.membershipConfirmation !== undefined)
      throw Error('SERVICES_MEMBERSHIP_CONFIGURATION_REQUIRED');
    const membershipJson = hasMemberships ? validatedDemoMembershipJson(props.membershipConfiguration) : undefined;
    const hasIssuer = props.issuerConfiguration !== undefined;
    if (!hasIssuer && [props.issuerState, props.issuerConfirmation, props.issuerMintConfirmation].some(v => v !== undefined))
      throw Error('SERVICES_ISSUER_CONFIGURATION_REQUIRED');
    if (hasIssuer && (!hasMemberships || props.issuerConfirmation !== 'stablecoins-testing-cluster'))
      throw Error('SERVICES_ISSUER_CONFIRMATION_REQUIRED');
    const issuer = hasIssuer ? prepareAwsIssuerRuntime(props.issuerConfiguration, props.membershipConfiguration,
      props.issuerState ?? 'observer', [...RUNTIME_GROUPS, 'sg-0d2eb79ce52cfc6be', 'sg-0681732a6d783a9e0']) : undefined;
    if (issuer?.state === 'mint-enabled' && props.issuerMintConfirmation !== issuer.contract)
      throw Error('SERVICES_ISSUER_MINT_CONFIRMATION_REQUIRED');
    if (issuer && issuer.state !== 'mint-enabled' && props.issuerMintConfirmation !== undefined)
      throw Error('SERVICES_ISSUER_MINT_CONFIRMATION_UNEXPECTED');
    super(scope, id, { ...props, env: { account: props.targetAccount, region: 'us-west-2' },
      analyticsReporting: false, terminationProtection: true, synthesizer: new cdk.CliCredentialsStackSynthesizer() });
    cdk.Tags.of(this).add('Project', 'StableCoins'); cdk.Tags.of(this).add('Environment', 'test');
    if (issuer) {
      new iam.CfnPolicy(this, 'IssuerSignerAccess', { policyName: 'IssuerSignerAccess',
        roles: ['stablecoins-testing-blockchain-service-task'], policyDocument: { Version: '2012-10-17', Statement: [
          { Effect: 'Allow', Action: ['secretsmanager:GetSecretValue'], Resource: [issuer.keystoreArn, issuer.passwordArn] },
          { Effect: 'Allow', Action: ['kms:Decrypt'], Resource: issuer.kmsArn,
            Condition: { StringEquals: { 'kms:ViaService': 'secretsmanager.us-west-2.amazonaws.com',
              'kms:EncryptionContext:SecretARN': [issuer.keystoreArn, issuer.passwordArn] } } }
        ] } });
      new ec2.CfnSecurityGroupIngress(this, 'IssuerRpcIn', { groupId: issuer.rpcGroup,
        sourceSecurityGroupId: RUNTIME_GROUPS[2], ipProtocol: 'tcp', fromPort: issuer.rpcPort, toPort: issuer.rpcPort });
      new ec2.CfnSecurityGroupEgress(this, 'IssuerRpcOut', { groupId: RUNTIME_GROUPS[2],
        destinationSecurityGroupId: issuer.rpcGroup, ipProtocol: 'tcp', fromPort: issuer.rpcPort, toPort: issuer.rpcPort });
    }
    const namespace = new discovery.CfnPrivateDnsNamespace(this, 'ServiceNamespace', {
      name: RUNTIME_DNS, vpc: 'vpc-0280aee6a1fe315c2', description: 'Private StableCoins testing service addresses',
    });
    // No public, VPC-wide or all-service ingress. Stage 6 separately owns ALB access for the five APIs.
    new ec2.CfnSecurityGroupIngress(this, 'PaymentToVisaIngress', {
      groupId: RUNTIME_GROUPS[5], sourceSecurityGroupId: RUNTIME_GROUPS[0], ipProtocol: 'tcp', fromPort: 8086, toPort: 8086,
      description: 'Only payment-service may initiate private Visa HTTP',
    });
    new ec2.CfnSecurityGroupEgress(this, 'PaymentToVisaEgress', {
      groupId: RUNTIME_GROUPS[0], destinationSecurityGroupId: RUNTIME_GROUPS[5], ipProtocol: 'tcp', fromPort: 8086, toPort: 8086,
      description: 'Private Visa destination only',
    });
    const identityIssuer = 'https://cognito-idp.us-west-2.amazonaws.com/us-west-2_GHIZSiqQY';
    const urls: Record<string, string> = {};
    const access = apiAccess === 'regional' ? new TestingApiAccess(this, 'ApiAccess', RUNTIME_GROUPS, RUNTIME_PORTS, BACKEND_IMAGES) : undefined;
    BACKEND_IMAGES.forEach((service, index) => {
      const port = RUNTIME_PORTS[index];
      urls[service] = `http://${service}.${RUNTIME_DNS}:${port}`;
      const registry = new discovery.CfnService(this, service + 'Discovery', {
        name: service, namespaceId: namespace.ref,
        dnsConfig: { namespaceId: namespace.ref, routingPolicy: 'MULTIVALUE', dnsRecords: [{ type: 'A', ttl: 10 }] },
        healthCheckCustomConfig: { failureThreshold: 1 },
      });
      const environment: Record<string, string> = {
        SPRING_PROFILES_ACTIVE: 'aws-dev', AWS_REGION: 'us-west-2', AWS_DEFAULT_REGION: 'us-west-2',
        DB_URL: 'jdbc:postgresql://stablecoins-testing-db.cluster-c3gw0ysgmbas.us-west-2.rds.amazonaws.com:5432/stablecoins?sslmode=verify-full&sslrootcert=/app/rds-ca.pem&connectTimeout=20&socketTimeout=180',
        DB_POOL_SIZE: '2', SPRING_DATASOURCE_HIKARI_MINIMUM_IDLE: '0',
        SPRING_FLYWAY_ENABLED: 'false', SPRING_JPA_HIBERNATE_DDL_AUTO: 'validate',
        EVENTBRIDGE_BUS_NAME: MESSAGING_BUS, LOCALSTACK_URL: '',
        IDENTITY_PROVIDER: 'COGNITO', IDENTITY_ISSUER_URI: identityIssuer, IDENTITY_JWK_SET_URI: identityIssuer + '/.well-known/jwks.json',
        IDENTITY_CLIENT_ID: '7u19f3qbnaot6mf8f0tv7295fo', IDENTITY_SERVICE_CLIENT_ID: '2168jq8fqbnurpa15frr2j7ljj',
        IDENTITY_SERVICE_SCOPE: 'stablecoins/internal',
        IDENTITY_TOKEN_URI: 'https://stablecoins-640237069320-demo-usw2.auth.us-west-2.amazoncognito.com/oauth2/token',
        BLOCKCHAIN_MODE: 'MOCK', TESTNET_ENABLED: 'false', BLOCKCHAIN_EXECUTION_API_ENABLED: 'false',
        ROUTING_AGENT_ENABLED: 'false', BESU_PRIVATE_DEMO_ENABLED: 'false', BESU_FUNDING_EVENTS_ENABLED: 'false',
        SOURCE_REVISION: props.sourceRevision,
      };
      if (membershipJson !== undefined) environment.SPRING_APPLICATION_JSON = membershipJson;
      if (issuer && index < 5) environment.SPRING_APPLICATION_JSON = index === 2 ? issuer.blockchainJson : issuer.json;
      for (const key of Object.keys(QUEUE_OWNERS) as MessagingQueue[]) {
        if (key !== 'messaging-check') environment['SQS_' + key.replace(/-/g, '_').toUpperCase() + '_QUEUE_NAME'] = messagingQueueName(key);
      }
      for (const [other, otherIndex] of BACKEND_IMAGES.map((name, i) => [name, i] as const)) {
        const variable = other === 'visa-simulator' ? 'VISA_SIMULATOR_INTERNAL_URL' : other.replace(/-/g, '_').toUpperCase() + '_URL';
        environment[variable] = `http://${other}.${RUNTIME_DNS}:${RUNTIME_PORTS[otherIndex]}`;
      }
      const task = new ecs.CfnTaskDefinition(this, service + 'Task', {
        family: 'stablecoins-testing-' + service, cpu: '512', memory: '1024', networkMode: 'awsvpc', requiresCompatibilities: ['FARGATE'],
        runtimePlatform: { cpuArchitecture: 'X86_64', operatingSystemFamily: 'LINUX' },
        executionRoleArn: `arn:aws:iam::640237069320:role/stablecoins-testing-${service}-execution`,
        taskRoleArn: `arn:aws:iam::640237069320:role/stablecoins-testing-${service}-task`,
        containerDefinitions: [{ name: service, essential: true, user: 'appuser', privileged: false,
          // Spring Boot uses /tmp. Preserve normal non-root writable container storage; no host mounts.
          readonlyRootFilesystem: false, linuxParameters: { capabilities: { drop: ['ALL'] } },
          image: `640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/${service}@${props.release.images[service]}`,
          portMappings: [{ containerPort: port, protocol: 'tcp' }],
          environment: Object.entries(environment).map(([name, value]) => ({ name, value })),
          secrets: [{ name: 'DB_USER', valueFrom: INIT_SECRETS[index] + ':username::' },
            { name: 'DB_PASSWORD', valueFrom: INIT_SECRETS[index] + ':password::' }],
          healthCheck: { command: ['CMD-SHELL', `wget -qO- http://127.0.0.1:${port}/health >/dev/null || exit 1`],
            interval: 30, timeout: 5, retries: 3, startPeriod: 120 },
          logConfiguration: { logDriver: 'awslogs', options: { 'awslogs-group': '/stablecoins/test/services/' + service,
            'awslogs-region': 'us-west-2', 'awslogs-stream-prefix': 'service' } },
        }],
      });
      const ecsService = new ecs.CfnService(this, service + 'Service', {
        serviceName: 'stablecoins-testing-' + service, cluster: 'stablecoins-testing-cluster', taskDefinition: task.ref,
        desiredCount: state === 'running' ? 1 : 0, platformVersion: '1.4.0', enableExecuteCommand: false,
        capacityProviderStrategy: [{ capacityProvider: 'FARGATE', weight: 1 }],
        deploymentConfiguration: { deploymentCircuitBreaker: { enable: true, rollback: true }, minimumHealthyPercent: 100, maximumPercent: 200 },
        serviceRegistries: [{ registryArn: registry.attrArn }],
        ...(access && index < 5 ? { loadBalancers: [{ targetGroupArn: access.targetGroups[index].ref,
          containerName: service, containerPort: port }], healthCheckGracePeriodSeconds: 150 } : {}),
        networkConfiguration: { awsvpcConfiguration: { assignPublicIp: 'DISABLED',
          subnets: ['subnet-02caba1e30eba8830', 'subnet-07aa4b42296be359a'], securityGroups: [RUNTIME_GROUPS[index]] } },
      });
      if (access && index < 5) for (const rule of access.rules) ecsService.addDependency(rule);
    });
    new cdk.CfnOutput(this, 'SourceRevision', { value: props.sourceRevision });
    new cdk.CfnOutput(this, 'WorkloadState', { value: state });
    new cdk.CfnOutput(this, 'MembershipState', { value: hasMemberships ? 'recorded-demo-configured' : 'unconfigured' });
    new cdk.CfnOutput(this, 'IssuerState', { value: issuer?.state ?? 'disabled' });
    new cdk.CfnOutput(this, 'ServiceUrls', { value: JSON.stringify(urls) });
    new cdk.CfnOutput(this, 'ImageDigests', { value: JSON.stringify(props.release.images) });
  }
}
