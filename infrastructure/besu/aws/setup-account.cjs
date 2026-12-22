'use strict';

const { randomUUID } = require('node:crypto');
const { Wallet, verifyMessage } = require('ethers');
const { STSClient, GetCallerIdentityCommand } = require('@aws-sdk/client-sts');
const { KMSClient, DescribeKeyCommand } = require('@aws-sdk/client-kms');
const { SecretsManagerClient, DescribeSecretCommand, CreateSecretCommand,
  GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const account = '640237069320';
const region = 'us-west-2';
const name = 'stablecoins/testing/besu/setup-account';
const custodian = 'stablecoinscustodian';
const keyArn = 'arn:aws:kms:us-west-2:640237069320:key/87c0e32d-619d-471f-acf8-046be12b57e1';
const alias = 'alias/stablecoins-testing-issuer-credentials';
const principal = 'arn:aws:sts::640237069320:assumed-role/stablecoins-testing-besu-setup-provisioner/';
const arnPrefix = `arn:aws:secretsmanager:${region}:${account}:secret:${name}-`;
const tags = { Project: 'StableCoins', Network: 'besu-aws', Purpose: 'SetupAccount', Custodian: custodian };
const messages = new Set();
function requireState(condition, reason) {
  if (!condition) {
    messages.add(reason);
    throw new Error(reason);
  }
}

async function provision(mode, clients) {
  requireState(['create', 'verify'].includes(mode), 'EXPLICIT_MODE_REQUIRED');
  const identity = await clients.sts.send(new GetCallerIdentityCommand({}));
  requireState(identity.Account === account && identity.Arn?.startsWith(principal), 'PROVISIONER_ROLE_REQUIRED');
  const { KeyMetadata: key } = await clients.kms.send(new DescribeKeyCommand({ KeyId: alias }));
  requireState(key?.Arn === keyArn && key.Enabled && key.KeyUsage === 'ENCRYPT_DECRYPT', 'KMS_BINDING_MISMATCH');

  let metadata;
  try {
    metadata = await clients.secrets.send(new DescribeSecretCommand({ SecretId: name }));
  } catch (error) {
    if (error.name !== 'ResourceNotFoundException') throw error;
  }
  let created;
  if (mode === 'create') {
    requireState(!metadata, 'SECRET_EXISTS_USE_VERIFY');
    const wallet = Wallet.createRandom();
    const address = wallet.address.toLowerCase();
    const version = randomUUID();
    created = await clients.secrets.send(new CreateSecretCommand({
      Name: name, KmsKeyId: keyArn, ClientRequestToken: version,
      Tags: Object.entries({ ...tags, PublicAddress: address }).map(([Key, Value]) => ({ Key, Value })),
      SecretString: JSON.stringify({ privateKey: wallet.privateKey }),
    }));
    requireState(created.VersionId === version, 'CREATED_VERSION_MISMATCH');
    metadata = await clients.secrets.send(new DescribeSecretCommand({ SecretId: name }));
    requireState(metadata.ARN === created.ARN, 'CREATED_SECRET_MISMATCH');
  }
  requireState(metadata && metadata.Name === name && !metadata.DeletedDate &&
    metadata.ARN?.startsWith(arnPrefix) && /^[A-Za-z0-9]{6}$/.test(metadata.ARN.slice(arnPrefix.length)) &&
    metadata.KmsKeyId === keyArn, 'SECRET_BINDING_MISMATCH');
  const labels = Object.fromEntries((metadata.Tags || []).map(({ Key, Value }) => [Key, Value]));
  requireState(Object.entries(tags).every(([k, v]) => labels[k] === v) &&
    /^0x[0-9a-f]{40}$/.test(labels.PublicAddress || ''), 'SECRET_TAG_MISMATCH');
  const versions = Object.entries(metadata.VersionIdsToStages || {}).filter(([, stages]) => stages.includes('AWSCURRENT'));
  requireState(versions.length === 1 && (!created || versions[0][0] === created.VersionId), 'CURRENT_VERSION_MISMATCH');
  const version = versions[0][0];
  const saved = await clients.secrets.send(new GetSecretValueCommand({
    SecretId: metadata.ARN, VersionId: version, VersionStage: 'AWSCURRENT',
  }));
  requireState(saved.ARN === metadata.ARN && saved.VersionId === version, 'READBACK_MISMATCH');
  const wallet = new Wallet(JSON.parse(saved.SecretString).privateKey);
  const challenge = `StableCoins custody check / besu-aws / ${version} / ${randomUUID()}`;
  const recovered = verifyMessage(challenge, await wallet.signMessage(challenge)).toLowerCase();
  requireState(recovered === labels.PublicAddress, 'PUBLIC_ADDRESS_MISMATCH');
  return { status: 'SETUP_ACCOUNT_VERIFIED', address: recovered, custodian, network: 'besu-aws', version };
}

module.exports = { provision };
if (require.main === module) {
  const args = process.argv.slice(2);
  const mode = args.length === 1 && args[0] === '--verify' ? 'verify' :
    args.join(' ') === '--create stablecoins-testing-besu-setup-account' ? 'create' : undefined;
  const config = { region, ignoreConfiguredEndpointUrls: true };
  provision(mode, { sts: new STSClient(config), kms: new KMSClient(config), secrets: new SecretsManagerClient(config) })
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => {
      console.error(messages.has(error.message) ? error.message : 'PROVISIONING_FAILED_VERIFY_STATE_BEFORE_RETRY');
      process.exitCode = 1;
    });
}
