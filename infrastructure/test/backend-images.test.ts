import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

const revision = 'a'.repeat(40), digest = 'sha256:' + 'b'.repeat(64);
const env = { EXPECTED_SOURCE_REVISION: revision, CODEBUILD_RESOLVED_SOURCE_VERSION: revision,
  BUILD_MODE: 'publish', AWS_REGION: 'us-west-2' };
function harness(options: { existing?: boolean; buildFails?: boolean; smokeFails?: boolean; denied?: boolean; account?: string } = {}) {
  const calls: { command: string; args: string[]; opts: any }[] = [], output: string[] = [], cleanup: string[] = [];
  const published = new Set<string>();
  const moduleMock = { exports: {} as any };
  const temporary = path.join('scratch', 'stablecoins-docker-test');
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../scripts/backend-images.cjs'), 'utf8').replace(/^\uFEFF/, ''), {
    module: moduleMock,
    require: (name: string) => {
      if (name === 'node:fs') return { mkdtempSync: () => temporary,
        rmSync: (p: string) => { expect(p).toBe(temporary); cleanup.push(p); } };
      return require(name);
    },
    process: { env }, console,
  });
  function execute(command: string, args: string[], opts: any = {}) {
    calls.push({ command, args, opts });
    if (command === 'git') return revision;
    if (command === 'aws' && args[0] === 'sts') return JSON.stringify({ Account: options.account || '640237069320' });
    if (command === 'aws' && args[1] === 'get-login-password') return 'FAKE_PASSWORD';
    if (command === 'aws' && args[1] === 'describe-images') {
      if (options.denied) throw Object.assign(Error('denied'), { status: 254, stderr: 'AccessDeniedException' });
      const repo = args[args.indexOf('--repository-name') + 1];
      if (options.existing || published.has(repo)) return JSON.stringify({ imageDetails: [{ imageDigest: digest }] });
      throw Object.assign(Error('absent'), { status: 254, stderr: 'ImageNotFoundException' });
    }
    if (command === 'docker' && args[0] === 'build' && options.buildFails) throw Error('BUILD_FAILED');
    if (command === 'docker' && args[0] === 'run' && options.smokeFails) throw Error('SMOKE_FAILED');
    if (command === 'docker' && args[0] === 'push') published.add(args[1].split('.com/')[1].split(':')[0]);
    return '';
  }
  return { api: moduleMock.exports, execute, output, cleanup, calls };
}

test('rejects source mismatch and invalid modes before touching AWS or Docker', () => {
  for (const changes of [{ EXPECTED_SOURCE_REVISION: 'main' }, { CODEBUILD_RESOLVED_SOURCE_VERSION: 'c'.repeat(40) },
    { BUILD_MODE: 'unexpected' }, { AWS_REGION: 'us-east-1' }]) {
    const h = harness();
    expect(() => h.api.buildImages({ ...env, ...changes }, h.execute)).toThrow();
    expect(h.calls).toHaveLength(0);
  }
});

test('validation mode does not authenticate, build or push images', () => {
  const h = harness();
  const result = h.api.buildImages({ ...env, BUILD_MODE: 'validate' }, h.execute, (s: string) => h.output.push(s));
  expect(result).toHaveLength(0);
  expect(h.calls.map(c => c.command)).toEqual(['git']);
  expect(JSON.parse(h.output[0]).status).toBe('VALIDATION_ONLY_NO_IMAGES_PUSHED');
});

test('wrong account cannot authenticate to ECR or push', () => {
  const h = harness({ account: '123456789012' });
  expect(() => h.api.buildImages(env, h.execute)).toThrow('ACCOUNT_MISMATCH');
  expect(h.calls.some(c => c.command === 'docker')).toBe(false);
});

test('publishes six revision-tagged images, observes digests and protects authentication', () => {
  const h = harness();
  const results = h.api.buildImages(env, h.execute, (s: string) => h.output.push(s));
  expect(results).toHaveLength(6);
  expect(results.every((r: any) => r.revision === revision && r.digest === digest && !r.reused)).toBe(true);
  const builds = h.calls.filter(c => c.command === 'docker' && c.args[0] === 'build');
  const pushes = h.calls.filter(c => c.command === 'docker' && c.args[0] === 'push');
  expect(builds).toHaveLength(6);
  expect(builds.every(c => c.args.includes('--pull') && c.args.includes('--no-cache'))).toBe(true);
  const smokeChecks = h.calls.filter(c => c.command === 'docker' && c.args[0] === 'run');
  expect(smokeChecks).toHaveLength(7);
  expect(smokeChecks.filter(c => c.args.includes('package-check'))).toHaveLength(1);
  for (const check of smokeChecks) {
    expect(check.args).toEqual(expect.arrayContaining(['--network', 'none', '--read-only', '--cap-drop', 'ALL']));
    const image = check.args[check.args.indexOf('--entrypoint') + 2];
    expect(h.calls.indexOf(check)).toBeLessThan(h.calls.findIndex(c => c.command === 'docker' && c.args[0] === 'push' && c.args[1] === image));
  }
  expect(pushes).toHaveLength(6);
  expect(pushes.every(c => c.args[1].endsWith(':' + revision))).toBe(true);
  const login = h.calls.find(c => c.command === 'docker' && c.args[0] === 'login')!;
  expect(login.args).toContain('--password-stdin');
  expect(login.opts.input).toBe('FAKE_PASSWORD');
  expect(h.calls.some(c => c.args.some(a => a.includes('FAKE_PASSWORD')))).toBe(false);
  expect(h.output.join('')).not.toContain('FAKE_PASSWORD');
  expect(h.cleanup).toHaveLength(1);
});

test('retry reuses observed immutable digests instead of replacing existing image tags', () => {
  const h = harness({ existing: true });
  const results = h.api.buildImages(env, h.execute, () => {});
  expect(results).toHaveLength(6);
  expect(results.every((r: any) => r.reused && r.digest === digest)).toBe(true);
  expect(h.calls.filter(c => c.command === 'docker' && ['build', 'push'].includes(c.args[0]))).toHaveLength(0);
});

test.each([{ buildFails: true }, { smokeFails: true }, { denied: true }])('failures stop publication and clean only temporary authentication', options => {
  const h = harness(options);
  expect(() => h.api.buildImages(env, h.execute, () => {})).toThrow();
  expect(h.calls.some(c => c.command === 'docker' && c.args[0] === 'push')).toBe(false);
  expect(h.cleanup).toHaveLength(1);
});

test('publish-init builds only the payment operational image with offline package verification', () => {
  const h = harness();
  const results = h.api.buildImages({ ...env, BUILD_MODE: 'publish-init' }, h.execute, () => {});
  expect(results.map((r: any) => r.service)).toEqual(['payment-service']);
  expect(h.calls.filter(c => c.command === 'docker' && c.args[0] === 'build')).toHaveLength(1);
  expect(h.calls.some(c => c.args.includes('package-check'))).toBe(true);
});
