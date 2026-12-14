import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
const { mergeBrowserClient, inventory } = require('../scripts/frontend-release.cjs');
const client = { UserPoolId: 'us-west-2_GHIZSiqQY', ClientId: '7u19f3qbnaot6mf8f0tv7295fo', AllowedOAuthFlowsUserPoolClient: true,
  AllowedOAuthFlows: ['code'], AllowedOAuthScopes: ['openid', 'profile'], CallbackURLs: ['https://codespace.example/auth/callback'],
  LogoutURLs: ['https://codespace.example/'], EnableTokenRevocation: true, RefreshTokenValidity: 7, ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH'] };
test('callback update preserves existing URLs and client security settings and is idempotent', () => {
  const result = mergeBrowserClient(client, 'https://abc.cloudfront.net');
  expect(result.CallbackURLs).toEqual([...client.CallbackURLs, 'https://abc.cloudfront.net/auth/callback']);
  expect(result.LogoutURLs).toEqual([...client.LogoutURLs, 'https://abc.cloudfront.net/']);
  expect(result.EnableTokenRevocation).toBe(true); expect(result.ExplicitAuthFlows).toEqual(client.ExplicitAuthFlows);
  expect(mergeBrowserClient(result, 'https://abc.cloudfront.net')).toEqual(result);
});
test('unknown client fields, confidential clients and untrusted redirects require review', () => {
  for (const c of [{ ...client, ClientSecret: 'do-not-print' }, { ...client, ClientId: 'another' },
    { ...client, UnknownSecuritySetting: true }, { ...client, AllowedOAuthFlows: ['implicit'] }])
    expect(() => mergeBrowserClient(c, 'https://abc.cloudfront.net')).toThrow();
  expect(() => mergeBrowserClient(client, 'https://evil.example')).toThrow();
});
test('asset manifest binds content and requires an HTML entry point', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stablecoins-web-'));
  try { expect(() => inventory(dir)).toThrow('WEB_INDEX_REQUIRED'); fs.writeFileSync(path.join(dir, 'index.html'), 'one');
    const before = inventory(dir); fs.writeFileSync(path.join(dir, 'index.html'), 'two'); expect(inventory(dir)).not.toEqual(before);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
