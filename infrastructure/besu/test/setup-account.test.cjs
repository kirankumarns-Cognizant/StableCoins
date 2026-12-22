'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { provision } = require('../aws/setup-account.cjs');

const keyArn = 'arn:aws:kms:us-west-2:640237069320:key/87c0e32d-619d-471f-acf8-046be12b57e1';
function fixture() {
  const state = { calls: [], valueReads: 0 };
  const clients = {
    sts: { send: async () => ({ Account: '640237069320',
      Arn: 'arn:aws:sts::640237069320:assumed-role/stablecoins-testing-besu-setup-provisioner/test' }) },
    kms: { send: async () => ({ KeyMetadata: { Arn: keyArn, Enabled: true, KeyUsage: 'ENCRYPT_DECRYPT' } }) },
    secrets: { send: async command => {
      const { input } = command;
      state.calls.push(command.constructor.name);
      switch (command.constructor.name) {
        case 'DescribeSecretCommand':
          if (state.metadata) return state.metadata;
          throw Object.assign(new Error(), { name: 'ResourceNotFoundException' });
        case 'CreateSecretCommand': {
          assert.equal(state.metadata, undefined);
          const ARN = 'arn:aws:secretsmanager:us-west-2:640237069320:secret:' + input.Name + '-ABC123';
          state.metadata = { ARN, Name: input.Name, KmsKeyId: input.KmsKeyId, Tags: input.Tags,
            VersionIdsToStages: { [input.ClientRequestToken]: ['AWSCURRENT'] } };
          state.value = { ARN, VersionId: input.ClientRequestToken, SecretString: input.SecretString };
          return { ARN, VersionId: input.ClientRequestToken };
        }
        case 'GetSecretValueCommand':
          assert.equal(input.VersionStage, 'AWSCURRENT');
          assert.equal(input.VersionId, state.value.VersionId);
          state.valueReads++;
          return state.value;
        default: throw new Error('Unexpected operation');
      }
    } },
  };
  return { state, clients };
}

test('create verifies a disposable wallet and verify reuses the recorded identity', async () => {
  const { state, clients } = fixture();
  const result = await provision('create', clients);
  assert.match(result.address, /^0x[0-9a-f]{40}$/);
  assert.equal(result.custodian, 'stablecoinscustodian');
  assert.deepEqual(Object.keys(result).sort(), ['address','custodian','network','status','version']);
  assert.deepEqual(await provision('verify', clients), result);
  await assert.rejects(provision('create', clients), /SECRET_EXISTS_USE_VERIFY/);
  assert.equal(state.calls.filter(c => c === 'CreateSecretCommand').length, 1);
});

test('missing secret in verification mode never creates one', async () => {
  const { state, clients } = fixture();
  await assert.rejects(provision('verify', clients), /SECRET_BINDING_MISMATCH/);
  assert.deepEqual(state.calls, ['DescribeSecretCommand']);
});

test('lookup denial cannot trigger creation', async () => {
  const { clients } = fixture();
  clients.secrets.send = async command => {
    assert.equal(command.constructor.name, 'DescribeSecretCommand');
    throw new Error('AccessDenied');
  };
  await assert.rejects(provision('create', clients), /AccessDenied/);
});

test('rejects an unapproved role or key before secret access', async () => {
  const { clients, state } = fixture();
  clients.kms.send = async () => ({ KeyMetadata: {} });
  await assert.rejects(provision('create', clients), /KMS_BINDING_MISMATCH/);
  clients.sts.send = async () => ({ Account: '640237069320', Arn: 'other' });
  await assert.rejects(provision('create', clients), /PROVISIONER_ROLE_REQUIRED/);
  assert.deepEqual(state.calls, []);
});

test('refuses altered custody metadata before reading the credential', async () => {
  const { clients, state } = fixture();
  await provision('create', clients);
  state.metadata.Tags.find(t => t.Key === 'Custodian').Value = 'other';
  await assert.rejects(provision('verify', clients), /SECRET_TAG_MISMATCH/);
  assert.equal(state.valueReads, 1);
});

test('fails proof if the pinned public address differs', async () => {
  const { clients, state } = fixture();
  await provision('create', clients);
  state.metadata.Tags.find(t => t.Key === 'PublicAddress').Value = '0x' + '1'.repeat(40);
  await assert.rejects(provision('verify', clients), /PUBLIC_ADDRESS_MISMATCH/);
});

test('create response loss is recoverable by verify without replacing the wallet', async () => {
  const { clients, state } = fixture();
  const send = clients.secrets.send;
  clients.secrets.send = async command => {
    const response = await send(command);
    if (command.constructor.name === 'CreateSecretCommand') throw new Error('Response lost');
    return response;
  };
  await assert.rejects(provision('create', clients), /Response lost/);
  const result = await provision('verify', clients);
  assert.equal(result.version, state.value.VersionId);
  assert.equal(state.calls.filter(c => c === 'CreateSecretCommand').length, 1);
});
