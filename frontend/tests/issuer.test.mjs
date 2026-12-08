import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateIssuerDeposit} from '../src/lib/issuer.ts'
const now=Date.parse('2026-12-08T06:00:00Z')
const body={depositReference:'DEPOSIT_001',amount:'1.00',expiresAt:new Date(now+3600000).toISOString(),simulatedDepositConfirmed:true}
test('issuance body preserves the exact deposit instruction for idempotent retry',()=>{const checked=validateIssuerDeposit(body,'10.00',now);assert.deepEqual(checked,body);assert.notEqual(checked,body)})
test('issuance rejects dust, excess, missing consent, invalid references and expired authority',()=>{
 for(const change of [{amount:'0.001'},{amount:'10.01'},{amount:'0'},{simulatedDepositConfirmed:false},{depositReference:'bad ref'},{expiresAt:new Date(now).toISOString()},{expiresAt:new Date(now+86400001).toISOString()}])assert.throws(()=>validateIssuerDeposit({...body,...change},'10.00',now))
})
test('large exact decimal limits do not lose cents through floating point conversion',()=>{assert.equal(validateIssuerDeposit({...body,amount:'99999999999999.99'},'99999999999999.99',now).amount,'99999999999999.99');assert.throws(()=>validateIssuerDeposit({...body,amount:'100000000000000.00'},'99999999999999.99',now))})
