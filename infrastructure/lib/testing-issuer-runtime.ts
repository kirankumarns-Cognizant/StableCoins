import { validatedDemoMembershipJson } from './testing-memberships';

export type IssuerState = 'observer' | 'processing' | 'mint-enabled';
function fail(): never { throw Error('SERVICES_ISSUER_CONFIGURATION_INVALID'); }
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join('|') !== [...keys].sort().join('|')) fail();
  return value as Record<string, unknown>;
}
function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) fail(); return value;
}
function address(value: unknown): string {
  const result = text(value, /^0x[0-9a-fA-F]{40}$/).toLowerCase();
  if (/^0x0+$/.test(result)) fail(); return result;
}
function hash(value: unknown): string {
  const result = text(value, /^0x[0-9a-fA-F]{64}$/).toLowerCase();
  if (/^0x0+$/.test(result)) fail(); return result;
}
function cents(value: unknown): bigint {
  const s = text(value, /^(0|[1-9][0-9]{0,11})\.[0-9]{2}$/);
  const result = BigInt(s.replace('.', '')); if (result <= 0n) fail(); return result;
}
export interface PreparedIssuerRuntime {
  json: string; blockchainJson: string; contract: string; state: IssuerState;
  keystoreArn: string; passwordArn: string; kmsArn: string; rpcGroup: string; rpcPort: number;
}

/** Exact structured deployment inputs, never arbitrary Spring overrides or credential values. */
export function prepareAwsIssuerRuntime(value: unknown, memberships: unknown, state: string,
                                       forbiddenGroups: string[]): PreparedIssuerRuntime {
  if (!['observer', 'processing', 'mint-enabled'].includes(state)) fail();
  const config = object(value, ['customerId', 'customerActor', 'identity', 'policy', 'issuerMemberships', 'signer', 'rpc', 'legacyPaymentSigner']);
  const base = JSON.parse(validatedDemoMembershipJson(memberships));
  const entries: Record<string, { 'customer-id': string; roles: string[] }> = base.app.access.memberships;
  const customerId = text(config.customerId, /^[0-9a-f-]{36}$/);
  const customerActor = text(config.customerActor, /^[0-9a-f-]{36}$/);
  if (!Object.values(entries).some(entry => entry['customer-id'] === customerId)) fail();
  const additions = config.issuerMemberships;
  if (!additions || typeof additions !== 'object' || Array.isArray(additions) || !Object.keys(additions).length) fail();
  const operators: string[] = [], approvers: string[] = [], customers: string[] = [];
  for (const [subject, roles] of Object.entries(additions)) {
    const entry = entries[subject];
    if (!entry || entry['customer-id'] !== customerId || !Array.isArray(roles) || !roles.length ||
        roles.some(role => !['ISSUER_OPERATOR', 'ISSUER_APPROVER', 'ISSUER_CUSTOMER'].includes(role)) ||
        new Set(roles).size !== roles.length) fail();
    if (roles.includes('ISSUER_OPERATOR')) operators.push(subject);
    if (roles.includes('ISSUER_APPROVER')) approvers.push(subject);
    if (roles.includes('ISSUER_CUSTOMER')) customers.push(subject);
    entry.roles = [...entry.roles, ...roles];
  }
  if (operators.length !== 1 || approvers.length < 2 || approvers.includes(operators[0]) ||
      !customers.includes(customerActor)) fail();
  const identity = object(config.identity, ['chainId', 'genesisHash', 'contract', 'codeHash', 'minter', 'customerWallet']);
  if (identity.chainId !== 20261125) fail();
  const contract = address(identity.contract), minter = address(identity.minter), customerWallet = address(identity.customerWallet);
  if (new Set([contract, minter, customerWallet]).size !== 3) fail();
  const legacySigner = address(config.legacyPaymentSigner);
  if (legacySigner === minter) fail();
  const genesis = hash(identity.genesisHash), code = hash(identity.codeHash);
  const policy = object(config.policy, ['maximumOperationUsd', 'maximumOutstandingUsd', 'policyVersion', 'maximumGasWei', 'simulatedScreeningResult']);
  const screening = text(policy.simulatedScreeningResult, /^(APPROVED|REJECTED|UNAVAILABLE)$/);
  if (cents(policy.maximumOperationUsd) > cents(policy.maximumOutstandingUsd)) fail();
  const policyVersion = text(policy.policyVersion, /^[A-Za-z0-9_-]{1,64}$/);
  const gas = text(policy.maximumGasWei, /^[1-9][0-9]{0,77}$/);
  const signer = object(config.signer, ['keystoreSecretArn', 'passwordSecretArn', 'kmsKeyArn']);
  const prefix = 'arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/issuer/minter/';
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keystoreArn = text(signer.keystoreSecretArn, new RegExp('^' + escaped + 'keystore-[A-Za-z0-9]{6}$'));
  const passwordArn = text(signer.passwordSecretArn, new RegExp('^' + escaped + 'password-[A-Za-z0-9]{6}$'));
  const kmsArn = text(signer.kmsKeyArn, /^arn:aws:kms:us-west-2:640237069320:key\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const rpc = object(config.rpc, ['url', 'securityGroupId', 'validators']);
  let endpoint: URL;
  try { endpoint = new URL(text(rpc.url, /^https?:\/\//)); } catch { fail(); }
  const octets = endpoint.hostname.split('.');
  const privateIp = /^10\.1\.[0-9]{1,3}\.[0-9]{1,3}$/.test(endpoint.hostname) && octets.every(o => Number(o) <= 255);
  const internal = endpoint.hostname.endsWith('.stablecoins-testing.internal') || privateIp;
  const rpcPort = endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'https:' ? 443 : 80;
  if (!internal || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/' ||
      (endpoint.protocol === 'http:' ? rpcPort !== 8545 : ![443, 8545].includes(rpcPort))) fail();
  const rpcGroup = text(rpc.securityGroupId, /^sg-(?:[0-9a-f]{8}|[0-9a-f]{17})$/);
  if (forbiddenGroups.includes(rpcGroup)) fail();
  if (!Array.isArray(rpc.validators) || rpc.validators.length !== 4) fail();
  const validators = rpc.validators.map(address);
  if (new Set(validators).size !== 4) fail();
  const issuer = {
    enabled: true, 'workers-enabled': state !== 'observer', 'submission-enabled': state === 'mint-enabled',
    runtime: 'AWS_PRIVATE_DEMO', 'aws-account-id': '640237069320', 'aws-region': 'us-west-2',
    'signer-type': 'SECRETS_MANAGER_KEYSTORE', 'legacy-payment-signer': legacySigner, 'customer-id': customerId, 'customer-actor': customerActor,
    'chain-id': 20261125, 'genesis-hash': genesis, contract, 'code-hash': code, minter, 'customer-wallet': customerWallet,
    'maximum-operation-usd': policy.maximumOperationUsd, 'maximum-outstanding-usd': policy.maximumOutstandingUsd,
    'policy-version': policyVersion, 'maximum-gas-wei': gas, 'simulated-screening-result': screening
  };
  return {
    json: JSON.stringify({ app: { ...base.app, issuer } }),
    blockchainJson: JSON.stringify({ app: { ...base.app, issuer: { ...issuer,
      'keystore-secret-arn': keystoreArn, 'password-secret-arn': passwordArn,
      'rpc-url': endpoint.origin, validators: validators.join(',') } } }),
    contract, state: state as IssuerState, keystoreArn, passwordArn, kmsArn, rpcGroup, rpcPort
  };
}
