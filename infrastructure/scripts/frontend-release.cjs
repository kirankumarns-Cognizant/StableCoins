#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '../..'), REGION = 'us-east-1';
const POOL = 'us-west-2_GHIZSiqQY', CLIENT = '7u19f3qbnaot6mf8f0tv7295fo';
const BUCKET = 'stablecoins-testing-web-640237069320-use1';
const INPUT_KEYS = ['ClientName', 'RefreshTokenValidity', 'AccessTokenValidity', 'IdTokenValidity', 'TokenValidityUnits',
  'ReadAttributes', 'WriteAttributes', 'ExplicitAuthFlows', 'SupportedIdentityProviders', 'CallbackURLs', 'LogoutURLs',
  'DefaultRedirectURI', 'AllowedOAuthFlows', 'AllowedOAuthScopes', 'AllowedOAuthFlowsUserPoolClient', 'AnalyticsConfiguration',
  'PreventUserExistenceErrors', 'EnableTokenRevocation', 'EnablePropagateAdditionalUserContextData', 'AuthSessionValidity', 'RefreshTokenRotation'];
function mergeBrowserClient(client, frontend) {
  if (!/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(frontend || '')) throw Error('WEB_FRONTEND_URL_INVALID');
  if (client?.ClientId !== CLIENT || client.UserPoolId !== POOL || client.ClientSecret ||
      client.AllowedOAuthFlowsUserPoolClient !== true || JSON.stringify(client.AllowedOAuthFlows) !== '["code"]' ||
      !client.AllowedOAuthScopes?.includes('openid')) throw Error('WEB_PUBLIC_CLIENT_MISMATCH');
  const known = new Set([...INPUT_KEYS, 'ClientId', 'UserPoolId', 'ClientSecret', 'CreationDate', 'LastModifiedDate']);
  if (Object.keys(client).some(k => !known.has(k))) throw Error('WEB_CLIENT_FIELDS_REQUIRE_REVIEW');
  const result = Object.fromEntries(INPUT_KEYS.filter(k => client[k] !== undefined).map(k => [k, client[k]]));
  return { ...result, UserPoolId: POOL, ClientId: CLIENT,
    CallbackURLs: [...new Set([...(client.CallbackURLs || []), frontend + '/auth/callback'])],
    LogoutURLs: [...new Set([...(client.LogoutURLs || []), frontend + '/'])] };
}
function inventory(directory) {
  if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink()) throw Error('WEB_ASSET_DIRECTORY_REQUIRED');
  const result = {};
  function visit(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isSymbolicLink()) throw Error('WEB_ASSET_SYMLINK_REFUSED');
      if (item.isDirectory()) visit(file);
      else if (item.isFile()) result[path.relative(directory, file).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      else throw Error('WEB_ASSET_TYPE_REFUSED');
    }
  }
  visit(directory); if (!result['index.html']) throw Error('WEB_INDEX_REQUIRED');
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}
function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: 'utf8', timeout: 15 * 60 * 1000, cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'], ...options });
}
function release(mode, revision, execute = run) {
  if (!['prepare', 'publish'].includes(mode) || !/^[a-f0-9]{40}$/.test(revision || '')) throw Error('WEB_MODE_REVISION_REQUIRED');
  if (execute('git', ['rev-parse', 'HEAD']).trim() !== revision) throw Error('WEB_CHECKOUT_REVISION_MISMATCH');
  execute('git', ['diff', '--exit-code', 'HEAD', '--', 'frontend', 'services/config/read-connections.cjs', 'services/config/connections.properties']);
  const aws = (args, region = REGION) => JSON.parse(execute('aws', [...args, '--region', region, '--output', 'json', '--no-cli-pager']));
  if (aws(['sts', 'get-caller-identity']).Account !== '640237069320') throw Error('WEB_ACCOUNT_MISMATCH');
  const stack = aws(['cloudformation', 'describe-stacks', '--stack-name', 'StableCoinsTestWeb']).Stacks?.[0];
  if (!['CREATE_COMPLETE', 'UPDATE_COMPLETE'].includes(stack?.StackStatus)) throw Error('WEB_STACK_NOT_READY');
  const out = Object.fromEntries((stack.Outputs || []).map(o => [o.OutputKey, o.OutputValue]));
  if (out.AssetBucket !== BUCKET || !/^[A-Z0-9]+$/.test(out.DistributionId || '') || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(out.FrontendUrl || ''))
    throw Error('WEB_OUTPUTS_INVALID');
  const dir = path.join(ROOT, 'frontend/dist'), manifest = path.join(ROOT, 'infrastructure', `web-release.${revision}.json`);
  const client = aws(['cognito-idp', 'describe-user-pool-client', '--user-pool-id', POOL, '--client-id', CLIENT], 'us-west-2').UserPoolClient;
  const desiredClient = mergeBrowserClient(client, out.FrontendUrl);
  if (mode === 'prepare') {
    const domain = 'https://stablecoins-640237069320-demo-usw2.auth.us-west-2.amazoncognito.com';
    const env = { ...process.env, PUBLIC_API_BASE_URL: '/api/v1', IDENTITY_PROVIDER: 'COGNITO', IDENTITY_CLIENT_ID: CLIENT,
      IDENTITY_ISSUER_URI: 'https://cognito-idp.us-west-2.amazonaws.com/' + POOL,
      IDENTITY_AUTHORIZATION_URI: domain + '/oauth2/authorize', IDENTITY_TOKEN_URI: domain + '/oauth2/token',
      IDENTITY_REDIRECT_URI: out.FrontendUrl + '/auth/callback', IDENTITY_SCOPES: 'openid profile', IDENTITY_AUTO_REFRESH_ENABLED: 'true' };
    for (const args of [['ci'], ['test'], ['run', 'lint'], ['run', 'build']]) execute('npm', args, { cwd: path.join(ROOT, 'frontend'), env, stdio: ['ignore', 'inherit', 'inherit'] });
    const value = { revision, frontend: out.FrontendUrl, bucket: BUCKET, distribution: out.DistributionId, files: inventory(dir) };
    if (fs.existsSync(manifest) && JSON.stringify(JSON.parse(fs.readFileSync(manifest, 'utf8'))) !== JSON.stringify(value))
      throw Error('WEB_EXISTING_MANIFEST_DIFFERS');
    if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    return { status: 'FRONTEND_PREPARED_NOT_PUBLISHED', revision, frontend: out.FrontendUrl, files: Object.keys(value.files).length, callback: out.FrontendUrl + '/auth/callback' };
  }
  const value = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (value.revision !== revision || value.frontend !== out.FrontendUrl || value.bucket !== BUCKET || value.distribution !== out.DistributionId ||
      JSON.stringify(value.files) !== JSON.stringify(inventory(dir))) throw Error('WEB_PREPARED_ASSETS_MISMATCH');
  if (JSON.stringify(client.CallbackURLs) !== JSON.stringify(desiredClient.CallbackURLs) || JSON.stringify(client.LogoutURLs) !== JSON.stringify(desiredClient.LogoutURLs))
    aws(['cognito-idp', 'update-user-pool-client', '--cli-input-json', JSON.stringify(desiredClient)], 'us-west-2');
  // Content-hashed assets first, entry point last. Preserve previous assets for open browser tabs.
  execute('aws', ['s3', 'sync', dir, 's3://' + BUCKET + '/', '--exclude', 'index.html', '--cache-control', 'no-store', '--region', REGION, '--only-show-errors']);
  execute('aws', ['s3', 'cp', path.join(dir, 'index.html'), 's3://' + BUCKET + '/index.html', '--content-type', 'text/html', '--cache-control', 'no-store', '--region', REGION, '--only-show-errors']);
  const invalidation = aws(['cloudfront', 'create-invalidation', '--cli-input-json', JSON.stringify({ DistributionId: out.DistributionId,
    InvalidationBatch: { CallerReference: `stablecoins-${revision}`, Paths: { Quantity: 2, Items: ['/index.html', '/auth/callback'] } } })]);
  return { status: 'FRONTEND_PUBLISHED', revision, frontend: out.FrontendUrl, invalidation: invalidation.Invalidation?.Id };
}
module.exports = { mergeBrowserClient, inventory, release };
if (require.main === module) {
  try { console.log(JSON.stringify(release(process.argv[2], process.argv[3]))); }
  catch (e) { console.error(JSON.stringify({ status: 'FRONTEND_RELEASE_NOT_CONFIRMED', code: e.status ? 'COMMAND_FAILED' : /^[A-Z_]+$/.test(e.message) ? e.message : 'LOCAL_RELEASE_CHECK_FAILED' })); process.exitCode = 1; }
}
