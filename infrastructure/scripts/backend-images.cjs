#!/usr/bin/env node
'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SERVICES = ['payment-service', 'compliance-quote-service', 'blockchain-service',
  'settlement-ledger-service', 'reconciliation-service', 'visa-simulator'];
const REGION = 'us-west-2', ACCOUNT = '640237069320';
const REGISTRY = `${ACCOUNT}.dkr.ecr.${REGION}.amazonaws.com`;
function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: 'utf8', timeout: 30 * 60 * 1000,
    stdio: ['pipe', 'pipe', 'pipe'], ...options });
}
function verifySource(env = process.env, execute = run) {
  const revision = env.EXPECTED_SOURCE_REVISION;
  if (!/^[a-f0-9]{40}$/.test(revision || '') || env.CODEBUILD_RESOLVED_SOURCE_VERSION !== revision)
    throw Error('EXACT_SOURCE_REVISION_REQUIRED');
  if (!['validate', 'publish', 'publish-init'].includes(env.BUILD_MODE)) throw Error('BUILD_MODE_INVALID');
  if ((env.AWS_REGION || REGION) !== REGION) throw Error('BUILD_REGION_MISMATCH');
  if (execute('git', ['rev-parse', 'HEAD']).trim() !== revision)
    throw Error('CHECKED_OUT_REVISION_MISMATCH');
  return revision;
}
function buildImages(env = process.env, execute = run, emit = console.log) {
  const revision = verifySource(env, execute);
  if (env.BUILD_MODE === 'validate') {
    emit(JSON.stringify({ status: 'VALIDATION_ONLY_NO_IMAGES_PUSHED', revision }));
    return [];
  }
  function aws(args) {
    return execute('aws', [...args, '--region', REGION, '--output', 'json', '--no-cli-pager']);
  }
  if (JSON.parse(aws(['sts', 'get-caller-identity'])).Account !== ACCOUNT)
    throw Error('BUILD_ACCOUNT_MISMATCH');
  function digestFor(service) {
    try {
      const value = JSON.parse(aws(['ecr', 'describe-images', '--repository-name',
        `stablecoins-test/${service}`, '--image-ids', `imageTag=${revision}`])).imageDetails?.[0]?.imageDigest;
      if (!/^sha256:[a-f0-9]{64}$/.test(value || '')) throw Error('IMAGE_DIGEST_INVALID');
      return value;
    } catch (error) {
      if (error.status && String(error.stderr).includes('ImageNotFoundException')) return null;
      throw error;
    }
  }
  const dockerConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'stablecoins-docker-'));
  const dockerEnv = { ...env, DOCKER_CONFIG: dockerConfig };
  try {
    // Password travels through stdin, never a CLI argument, log or artifact.
    const password = execute('aws', ['ecr', 'get-login-password', '--region', REGION], { env });
    execute('docker', ['login', '--username', 'AWS', '--password-stdin', REGISTRY],
      { input: password, env: dockerEnv });
    const results = [];
    for (const service of (env.BUILD_MODE === 'publish-init' ? ['payment-service'] : SERVICES)) {
      let digest = digestFor(service);
      const reused = digest !== null;
      const image = `${REGISTRY}/stablecoins-test/${service}:${revision}`;
      if (!reused) {
        execute('docker', ['build', '--pull', '--no-cache', '--platform', 'linux/amd64', '-f', `services/${service}/Dockerfile`,
          '--label', `org.opencontainers.image.revision=${revision}`, '-t', image, 'services'],
        { env: dockerEnv, stdio: ['ignore', 'inherit', 'inherit'] });
        // Offline runtime smoke check; no application startup, credentials or network access.
        // Record the actual distro/package inventory for branch-specific scan assessment.
        execute('docker', ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
          '--security-opt', 'no-new-privileges', '--entrypoint', 'sh', image, '-ec',
          'test "$(id -u)" -ne 0; test -r /app/app.jar; command -v wget; ' +
          'java -XshowSettings:properties -version 2>&1 | grep -Eq "java.specification.version = 21$"; ' +
          'cat /etc/alpine-release; apk info -v; java -version'],
        { env: dockerEnv, stdio: ['ignore', 'inherit', 'inherit'] });
        if (service === 'payment-service') execute('docker', ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL',
          '--security-opt', 'no-new-privileges', '--entrypoint', 'java', image, '-XX:-UsePerfData',
          '-Dlogback.configurationFile=/app/db-migrations/logback.xml',
          '-Dloader.main=com.cognizant.stablecoins.payment.bootstrap.DatabaseInitialization',
          '-cp', '/app/app.jar', 'org.springframework.boot.loader.launch.PropertiesLauncher', 'package-check'],
        { env: dockerEnv, stdio: ['ignore', 'inherit', 'inherit'] });
        execute('docker', ['push', image], { env: dockerEnv, stdio: ['ignore', 'inherit', 'inherit'] });
        digest = digestFor(service);
        if (!digest) throw Error('PUSHED_IMAGE_NOT_OBSERVED');
      }
      const result = { service, revision, image, digest, reused, scanReview: 'REQUIRED_BEFORE_DEPLOYMENT' };
      results.push(result);
      emit(JSON.stringify(result));
    }
    return results;
  } finally {
    // Only remove the unique directory just created, never the user's Docker config.
    fs.rmSync(dockerConfig, { recursive: true, force: true });
  }
}
module.exports = { verifySource, buildImages };
if (require.main === module) {
  try {
    const action = process.argv[2];
    if (action === 'verify-source') {
      console.log(JSON.stringify({ status: 'EXACT_SOURCE_VERIFIED', revision: verifySource() }));
    } else {
      if (action !== process.env.BUILD_MODE) throw Error('BUILD_MODE_ARGUMENT_MISMATCH');
      buildImages();
    }
  } catch (error) {
    // Do not echo child-process errors, which may contain captured command output.
    console.error(JSON.stringify({ status: 'BACKEND_BUILD_FAILED',
      code: error.status ? 'BUILD_COMMAND_FAILED' : error.message }));
    process.exitCode = 1;
  }
}
