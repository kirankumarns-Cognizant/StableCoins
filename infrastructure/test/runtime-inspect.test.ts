const { inspectRuntime, logSummary, tlsConfigured } = require('../scripts/runtime-inspect.cjs');
const { SERVICES } = require('../scripts/runtime-release.cjs');
const revision = 'a'.repeat(40), digest = 'sha256:' + 'b'.repeat(64), account = '640237069320';
const manifest = { sourceRevision: revision, images: Object.fromEntries(SERVICES.map((s: string) => [s, digest])) };
const url = 'jdbc:postgresql://stablecoins-testing-db.cluster-c3gw0ysgmbas.us-west-2.rds.amazonaws.com:5432/stablecoins?sslmode=verify-full&sslrootcert=/app/rds-ca.pem';
function fixture() {
  let current = ''; const calls: string[][] = [];
  const execute = (a: string[]): any => {
    calls.push(a);
    switch (a[1]) {
      case 'get-caller-identity': return { Account: account };
      case 'describe-stacks': return { Stacks: [{ StackStatus: 'UPDATE_ROLLBACK_COMPLETE', Outputs: [{ OutputKey: 'SourceRevision', OutputValue: revision }, { OutputKey: 'WorkloadState', OutputValue: 'running' }] }] };
      case 'describe-services': return { failures: [], services: SERVICES.map((s: string) => ({ serviceName: 'stablecoins-testing-' + s, status: 'ACTIVE', desiredCount: 1, runningCount: 1, pendingCount: 0, deployments: [{ status: 'PRIMARY', rolloutState: 'COMPLETED' }] })) };
      case 'list-tasks': current = a[a.indexOf('--service-name') + 1].slice('stablecoins-testing-'.length); return { taskArns: ['arn:task/' + 'c'.repeat(32)] };
      case 'describe-tasks': return { failures: [], tasks: [{ taskArn: 'arn:task/' + 'c'.repeat(32), taskDefinitionArn: 'arn:definition', lastStatus: 'RUNNING', healthStatus: 'HEALTHY', containers: [{ name: current, lastStatus: 'RUNNING', healthStatus: 'HEALTHY', imageDigest: digest }] }] };
      case 'describe-task-definition': return { taskDefinition: { taskRoleArn: `arn:aws:iam::${account}:role/stablecoins-testing-${current}-task`, executionRoleArn: `arn:aws:iam::${account}:role/stablecoins-testing-${current}-execution`, containerDefinitions: [{ name: current,
        image: `${account}.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/${current}@${digest}`,
        environment: Object.entries({ DB_URL: url, SPRING_FLYWAY_ENABLED: 'false', SPRING_PROFILES_ACTIVE: 'aws-dev', EVENTBRIDGE_BUS_NAME: 'stablecoins-testing-payment-bus', SOURCE_REVISION: revision }).map(([name, value]) => ({ name, value })),
        secrets: ['username', 'password'].map(field => ({ name: field === 'username' ? 'DB_USER' : 'DB_PASSWORD', valueFrom: `arn:aws:secretsmanager:us-west-2:${account}:secret:stablecoins/testing/database/${current}-Ab123Z:${field}::` })),
      }] } };
      case 'get-log-events': return { events: [{ message: 'Started ExampleApplication in 20 seconds' }, { message: JSON.stringify({ level: 'INFO', message: 'HikariPool-1 - Start completed.' }) }] };
      default: throw Error('Unexpected AWS operation');
    }
  };
  return { execute, calls };
}
test('inspects all six running tasks using read-only operations and preserves disabled workflow evidence', () => {
  const f = fixture(), result = inspectRuntime(manifest, f.execute);
  expect(result.readOnly).toBe(true); expect(result.applicationAcceptance).toBe('NOT_ESTABLISHED_BY_INSPECTION');
  expect(result.stackStatus).toBe('UPDATE_ROLLBACK_COMPLETE'); expect(result.services).toHaveLength(6);
  for (const service of result.services) { expect(service.findings).toEqual([]); const task = service.tasks[0];
    expect(Object.values(task.checks).every(Boolean)).toBe(true); expect(task.declaredFeatures.paymentFlow).toBe('NOT_SET');
    expect(task.membershipConfiguration).toBe('NOT_EXPLICIT_IN_TASK'); expect(task.startup.applicationStarted).toBe(true);
  }
  expect(f.calls.every(a => /^(get-|describe-|list-)/.test(a[1]))).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/valueFrom|Ab123Z|jdbc:postgresql|DB_PASSWORD/);
});
test('wrong account, malformed manifests and missing services fail without starting resources', () => {
  expect(() => inspectRuntime({ ...manifest, sourceRevision: 'main' }, fixture().execute)).toThrow('RUNTIME_SIX_IMAGE');
  expect(() => inspectRuntime(manifest, () => ({ Account: 'other' }))).toThrow('RUNTIME_ACCOUNT');
  const f = fixture(); expect(() => inspectRuntime(manifest, (a: string[]) => a[1] === 'describe-services' ? { services: [], failures: [{ reason: 'MISSING' }] } : f.execute(a))).toThrow('RUNTIME_SERVICE_INVENTORY');
});
test('unhealthy running task or different digest is a review finding, never a restart', () => {
  const f = fixture(); const result = inspectRuntime(manifest, (a: string[]) => {
    const value = f.execute(a); if (a[1] === 'describe-tasks') { value.tasks[0].healthStatus = 'UNHEALTHY'; value.tasks[0].containers[0].imageDigest = 'sha256:' + 'd'.repeat(64); } return value;
  });
  expect(result.services.every((s: any) => s.findings.includes('TASK_BINDING_OR_HEALTH_REQUIRES_REVIEW'))).toBe(true);
});
test('no running tasks are reported without fetching another task or mutating the service', () => {
  const f = fixture(); const result = inspectRuntime(manifest, (a: string[]) => a[1] === 'list-tasks' ? { taskArns: [] } : f.execute(a));
  expect(result.services.every((s: any) => s.findings.includes('NO_RUNNING_TASK'))).toBe(true);
  expect(f.calls.some(a => a[1] === 'describe-task-definition')).toBe(false);
});
test('log summaries omit credentials, PII and exception text but retain severity/startup evidence', () => {
  const result = logSummary([{ message: JSON.stringify({ level: 'ERROR', message: 'secret-value user@example.com' }) },
    { message: 'WARN jdbc failed with private detail' }, { message: 'Container sqsListenerEndpointContainer#0 started' }, { message: 'Initialized JPA EntityManagerFactory' }]);
  expect(result.errors).toBe(1); expect(result.warnings).toBe(1); expect(result.listenerStarts).toBe(1); expect(result.jpaInitialized).toBe(true);
  expect(JSON.stringify(result)).not.toMatch(/secret-value|user@example|private detail/);
});
test('database binding rejects wrong host/database, embedded credentials and weakened TLS', () => {
  expect(tlsConfigured(url)).toBe(true);
  for (const bad of [url.replace('verify-full', 'require'), url.replace('/stablecoins?', '/postgres?'), url.replace('postgresql://', 'postgresql://admin:password@'), url.replace('stablecoins-testing-db.cluster-', 'other.cluster-')])
    expect(tlsConfigured(bad)).toBe(false);
});
test('permission failures stop inspection instead of being interpreted as missing resources', () => {
  const f = fixture(); expect(() => inspectRuntime(manifest, (a: string[]) => { if (a[1] === 'list-tasks') throw Error('access denied'); return f.execute(a); })).toThrow('access denied');
  expect(f.calls.some(a => /^(start|create|update|delete|put)/.test(a[1]))).toBe(false);
});
