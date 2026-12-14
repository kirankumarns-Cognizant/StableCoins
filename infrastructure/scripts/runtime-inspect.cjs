'use strict';
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { SERVICES } = require('./runtime-release.cjs');
const ACCOUNT = '640237069320', REGION = 'us-west-2', CLUSTER = 'stablecoins-testing-cluster';
const READS = new Set(['sts:get-caller-identity', 'cloudformation:describe-stacks', 'ecs:describe-services',
  'ecs:list-tasks', 'ecs:describe-tasks', 'ecs:describe-task-definition', 'logs:get-log-events']);
function awsRead(args) {
  if (!READS.has(args[0] + ':' + args[1])) throw Error('RUNTIME_READ_OPERATION_REQUIRED');
  return JSON.parse(execFileSync('aws', [...args, '--region', REGION, '--output', 'json', '--no-cli-pager'], {
    encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  }));
}
function logSummary(events) {
  const summary = { events: events.length, applicationStarted: false, databasePoolStarted: false,
    jpaInitialized: false, listenerStarts: 0, warnings: 0, errors: 0 };
  for (const event of events) {
    let message = String(event.message || ''), level = '';
    try { const value = JSON.parse(message); level = String(value.level || '').toUpperCase(); message = String(value.message || ''); } catch { /* plain-text Spring logs */ }
    if (/\bStarted \w+Application\b/.test(message)) summary.applicationStarted = true;
    if (/HikariPool-\d+ - Start completed\./.test(message)) summary.databasePoolStarted = true;
    if (message.includes('Initialized JPA EntityManagerFactory')) summary.jpaInitialized = true;
    if (message.includes('sqsListenerEndpointContainer') && /\bstarted\b/.test(message)) summary.listenerStarts++;
    if (level === 'WARN' || (!level && /\bWARN\b/.test(message))) summary.warnings++;
    if (['ERROR', 'FATAL'].includes(level) || (!level && /\b(ERROR|FATAL)\b/.test(message))) summary.errors++;
  }
  return summary;
}
function tlsConfigured(value) {
  try {
    if (!value?.startsWith('jdbc:postgresql://')) return false;
    const url = new URL(value.slice(5));
    return !url.username && !url.password && url.hostname === 'stablecoins-testing-db.cluster-c3gw0ysgmbas.us-west-2.rds.amazonaws.com' &&
      url.port === '5432' && url.pathname === '/stablecoins' && url.searchParams.get('sslmode') === 'verify-full' && url.searchParams.get('sslrootcert') === '/app/rds-ca.pem';
  } catch { return false; }
}
function inspectRuntime(manifest, execute = awsRead) {
  if (!/^[a-f0-9]{40}$/.test(manifest?.sourceRevision || '') ||
      Object.keys(manifest.images || {}).sort().join() !== [...SERVICES].sort().join() ||
      SERVICES.some(s => !/^sha256:[a-f0-9]{64}$/.test(manifest.images[s] || '')))
    throw Error('RUNTIME_SIX_IMAGE_MANIFEST_REQUIRED');
  // Keep the allowlist active for injected transports as well as the real CLI.
  const read = args => {
    if (!READS.has(args[0] + ':' + args[1])) throw Error('RUNTIME_READ_OPERATION_REQUIRED');
    return execute(args);
  };
  if (read(['sts', 'get-caller-identity']).Account !== ACCOUNT) throw Error('RUNTIME_ACCOUNT_MISMATCH');
  const stack = read(['cloudformation', 'describe-stacks', '--stack-name', 'StableCoinsTestServices']).Stacks?.[0];
  const outputs = Object.fromEntries((stack?.Outputs || []).map(o => [o.OutputKey, o.OutputValue]));
  if (outputs.SourceRevision !== manifest.sourceRevision || outputs.WorkloadState !== 'running') throw Error('RUNTIME_STACK_BINDING_MISMATCH');
  const inventory = read(['ecs', 'describe-services', '--cluster', CLUSTER, '--services', ...SERVICES.map(s => 'stablecoins-testing-' + s)]);
  if (inventory.failures?.length || inventory.services?.length !== SERVICES.length) throw Error('RUNTIME_SERVICE_INVENTORY_INCOMPLETE');
  const results = [];
  for (const name of SERVICES) {
    const service = inventory.services.find(s => s.serviceName === 'stablecoins-testing-' + name);
    if (!service) throw Error('RUNTIME_SERVICE_INVENTORY_INCOMPLETE');
    const arns = read(['ecs', 'list-tasks', '--cluster', CLUSTER, '--service-name', service.serviceName, '--desired-status', 'RUNNING']).taskArns;
    if (!arns?.length) { results.push({ service: name, findings: ['NO_RUNNING_TASK'] }); continue; }
    const response = read(['ecs', 'describe-tasks', '--cluster', CLUSTER, '--tasks', ...arns]);
    if (response.failures?.length || response.tasks?.length !== arns.length) throw Error('RUNTIME_TASK_INVENTORY_INCOMPLETE');
    const tasks = [];
    for (const task of response.tasks) {
      const id = String(task.taskArn || '').split('/').pop();
      if (!/^[a-f0-9]{32}$/.test(id || '')) throw Error('RUNTIME_TASK_ID_INVALID');
      const definition = read(['ecs', 'describe-task-definition', '--task-definition', task.taskDefinitionArn]).taskDefinition;
      const container = task.containers?.find(c => c.name === name), config = definition?.containerDefinitions?.find(c => c.name === name);
      if (!config || !container) throw Error('RUNTIME_CONTAINER_BINDING_MISSING');
      const env = Object.fromEntries((config.environment || []).map(e => [e.name, e.value]));
      const rolePrefix = `arn:aws:iam::${ACCOUNT}:role/stablecoins-testing-${name}`;
      const secretFields = Object.fromEntries((config.secrets || []).map(s => [s.name, s.valueFrom]));
      const ownSecret = field => new RegExp(`^arn:aws:secretsmanager:${REGION}:${ACCOUNT}:secret:stablecoins/testing/database/${name}-[A-Za-z0-9]{6}:${field}::$`);
      const base = ['logs', 'get-log-events', '--log-group-name', '/stablecoins/test/services/' + name,
        '--log-stream-name', `service/${name}/${id}`];
      const startup = logSummary(read([...base, '--start-from-head', '--limit', '200']).events || []);
      const recent = logSummary(read([...base, '--no-start-from-head', '--limit', '100']).events || []);
      const checks = {
        runningHealthy: task.lastStatus === 'RUNNING' && task.healthStatus === 'HEALTHY' && container.lastStatus === 'RUNNING' && container.healthStatus === 'HEALTHY',
        imageMatches: container.imageDigest === manifest.images[name] && config.image === `${ACCOUNT}.dkr.ecr.${REGION}.amazonaws.com/stablecoins-test/${name}@${manifest.images[name]}`,
        ownRoles: definition.taskRoleArn === rolePrefix + '-task' && definition.executionRoleArn === rolePrefix + '-execution',
        ownDatabaseSecret: ownSecret('username').test(secretFields.DB_USER || '') && ownSecret('password').test(secretFields.DB_PASSWORD || ''),
        databaseTlsConfigured: tlsConfigured(env.DB_URL), runtimeMigrationsDisabled: env.SPRING_FLYWAY_ENABLED === 'false',
        awsProfile: env.SPRING_PROFILES_ACTIVE === 'aws-dev', testingBus: env.EVENTBRIDGE_BUS_NAME === 'stablecoins-testing-payment-bus',
        expectedRevision: env.SOURCE_REVISION === manifest.sourceRevision,
      };
      const membershipConfigDeclared = Object.keys(env).some(k => /^APP_ACCESS_MEMBERSHIPS_|^SPRING_APPLICATION_JSON$|^SPRING_CONFIG_(IMPORT|ADDITIONAL_LOCATION)$|^CONNECTIONS_CONFIG$/.test(k)) ||
        Object.keys(secretFields).some(k => k === 'SPRING_APPLICATION_JSON' || k.startsWith('APP_ACCESS_MEMBERSHIPS_'));
      tasks.push({ taskId: id, checks, startup, recent,
        declaredFeatures: { paymentFlow: env.PAYMENT_FLOW_ENABLED ?? 'NOT_SET', paymentExecution: env.PAYMENT_EXECUTION_ENABLED ?? 'NOT_SET', blockchainMode: env.BLOCKCHAIN_MODE ?? 'NOT_SET' },
        membershipConfiguration: membershipConfigDeclared ? 'CONFIGURATION_REFERENCE_REQUIRES_REVIEW' : 'NOT_EXPLICIT_IN_TASK',
      });
    }
    const primary = service.deployments?.find(d => d.status === 'PRIMARY');
    const findings = [];
    if (service.status !== 'ACTIVE' || service.desiredCount !== 1 || service.runningCount !== 1 || service.pendingCount !== 0 || primary?.rolloutState !== 'COMPLETED') findings.push('SERVICE_NOT_STEADY');
    if (tasks.some(t => Object.values(t.checks).some(v => !v))) findings.push('TASK_BINDING_OR_HEALTH_REQUIRES_REVIEW');
    if (tasks.some(t => t.recent.errors > 0)) findings.push('ERRORS_IN_BOUNDED_LOG_WINDOW');
    results.push({ service: name, desired: service.desiredCount, running: service.runningCount, pending: service.pendingCount, tasks, findings });
  }
  return { status: 'RUNTIME_SNAPSHOT_COLLECTED', readOnly: true, runtimeRevision: manifest.sourceRevision, stackStatus: stack.StackStatus,
    applicationAcceptance: 'NOT_ESTABLISHED_BY_INSPECTION', logScope: 'First 200 and latest 100 returned events per current task; windows may overlap and are not complete history',
    services: results };
}
module.exports = { inspectRuntime, logSummary, tlsConfigured };
if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw Error('RUNTIME_MANIFEST_PATH_REQUIRED');
    console.log(JSON.stringify(inspectRuntime(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ status: 'RUNTIME_INSPECTION_NOT_CONFIRMED', code: /^RUNTIME_[A-Z_]+$/.test(error.message || '') ? error.message : 'RUNTIME_READ_FAILED' }));
    process.exitCode = 1;
  }
}
