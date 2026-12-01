import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkedBesuOptions, loadBesuCreation, newBesuBody,
  validateBesuBody, besuCreatePath, besuCreateOperation
} from '../src/lib/besu-creation.ts'

const customer = '11111111-1111-1111-1111-111111111111'
const now = Date.parse('2026-12-01T12:00:00Z')
const address = digit => '0x' + digit.repeat(40)
const hash = digit => '0x' + digit.repeat(64)

function options() {
  return {
    status: 'AVAILABLE', creationEnabled: true,
    executionEnabled: false, liveReadinessChecked: false,
    customerId: customer,
    sourceAccountId: '22222222-2222-2222-2222-222222222222',
    beneficiaryId: '33333333-3333-3333-3333-333333333333',
    recipient: address('3'), maximumFeeUsd: '5.00',
    requiredApprovals: 2, policyVersion: 'test-policy-1',
    context: {
      token: {
        chain: {
          networkId: 'besu-local', chainId: 20261125,
          genesisHash: hash('1'), classification: 'PRIVATE_DEMO'
        },
        contract: address('1'), codeHash: hash('2'),
        symbol: 'DEMOUSD', decimals: 6
      },
      treasury: address('2'),
      nativeAsset: {symbol: 'BESU_GAS', decimals: 18},
      feeModel: 'EXECUTION_ONLY', policyVersion: 'test-network-1'
    }
  }
}

test('Besu creation has a separate endpoint and operation key', () => {
  assert.equal(besuCreatePath, '/besu-acceptance/payments')
  assert.equal(besuCreateOperation, 'create-besu')
  assert.notEqual(besuCreateOperation, 'create')
})

test('authorized configuration creates a valid private instruction', () => {
  const o = options()
  const body = newBesuBody(o, now)
  assert.equal(checkedBesuOptions(o, customer), o)
  assert.equal(body.intent.settlement.tokenAmount, '1.000000')
  assert.equal(body.intent.requiredOutcome, 'TOKEN_WALLET')
  assert.deepEqual(body.intent.allowedAlternatives, [])
  assert.doesNotThrow(() => validateBesuBody(body, o, customer, now))
})

test('configuration rejects foreign customers and unsafe capability changes', () => {
  assert.throws(() => checkedBesuOptions(options(), 'another-customer'))
  for (const change of [
    o => { o.executionEnabled = true },
    o => { o.creationEnabled = false },
    o => { o.requiredApprovals = 1 },
    o => { o.context.token.chain.classification = 'PUBLIC_TESTNET' },
    o => { o.context.token.symbol = 'USDC' },
    o => { o.context.token.decimals = 18 },
    o => { o.context.nativeAsset.symbol = 'ETH' },
    o => { o.context.token.contract = address('0') }
  ]) {
    const o = options()
    change(o)
    assert.throws(() => checkedBesuOptions(o, customer))
  }
})

test('unavailable options cause no fallback request or mutation', async () => {
  const calls = []
  const result = await loadBesuCreation(async path => {
    calls.push(path)
    throw new Error('untrusted transport details')
  }, customer)
  assert.deepEqual(calls, ['/besu-acceptance/payments/options'])
  assert.deepEqual(result, {
    status: 'UNAVAILABLE', reason: 'BESU_CREATION_UNAVAILABLE'
  })
})

test('instruction cannot replace authorized account, recipient ID or network', () => {
  const o = options()
  for (const change of [
    b => { b.senderAccountId = customer },
    b => { b.beneficiaryId = customer },
    b => { b.intent.settlement.networkId = 'base-sepolia' },
    b => { b.intent.settlement.tokenContract = address('4') },
    b => { b.intent.allowedAlternatives = ['USDC_WALLET'] },
    b => { b.intent.confirmed = false }
  ]) {
    const body = newBesuBody(o, now)
    change(body)
    assert.throws(() => validateBesuBody(body, o, customer, now))
  }
})

test('token amounts reject zero, negatives and more than six decimals', () => {
  const o = options()
  for (const value of ['0', '-1', '0.0000001', '1e3', 'NaN']) {
    const body = newBesuBody(o, now)
    body.intent.settlement.tokenAmount = value
    assert.throws(() => validateBesuBody(body, o, customer, now))
  }
  const body = newBesuBody(o, now)
  body.intent.settlement.tokenAmount = '0.000001'
  assert.doesNotThrow(() => validateBesuBody(body, o, customer, now))
})

test('simulated USD precision and current fee policy are enforced', () => {
  const o = options()
  const body = newBesuBody(o, now)
  body.amount = '1.001'
  assert.throws(() => validateBesuBody(body, o, customer, now))
  body.amount = '1.00'
  body.intent.maximumFee = '5.01'
  assert.throws(() => validateBesuBody(body, o, customer, now))
})

test('new requests reject expired and noncanonical deadlines', () => {
  const o = options()
  for (const value of [
    new Date(now).toISOString(), 'invalid', '2026-02-30T12:00:00Z'
  ]) {
    const body = newBesuBody(o, now)
    body.intent.deliverBy = value
    assert.throws(() => validateBesuBody(body, o, customer, now))
  }
})

test('replay permits retained expired intent but preserves identity and precision', () => {
  const o = options()
  const body = newBesuBody(o, now)
  const later = now + 7200000
  const original = JSON.stringify(body)
  assert.doesNotThrow(() => validateBesuBody(body, o, customer, later, true))
  assert.equal(JSON.stringify(body), original)
  body.intent.settlement.networkId = 'base-sepolia'
  assert.throws(() => validateBesuBody(body, o, customer, later, true))
  body.intent.settlement.networkId = 'besu-local'
  body.intent.settlement.tokenAmount = '0.0000001'
  assert.throws(() => validateBesuBody(body, o, customer, later, true))
})