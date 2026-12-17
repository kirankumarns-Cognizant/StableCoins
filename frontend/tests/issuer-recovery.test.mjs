import {test} from 'node:test'
import assert from 'node:assert/strict'
import {issuerRecoveryCommand} from '../src/lib/issuer.ts'
const evidence=()=>({instruction:{operationId:'11111111-1111-1111-1111-111111111111'},fingerprint:'a'.repeat(64),canRequestRefund:true,canApproveRefund:true,canRequestRescreen:true,refundRequests:[{fingerprint:'b'.repeat(64)}]})
test('refund is explicitly simulated and bound to the exact operation',()=>{const c=issuerRecoveryCommand('refund',evidence());assert.equal(c.path,'/11111111-1111-1111-1111-111111111111/refunds');assert.equal(c.body.simulatedRefundConfirmed,true);assert.equal(c.body.fingerprint,'a'.repeat(64))})
test('refund approval binds recovery fingerprint instead of original mint approval',()=>{assert.equal(issuerRecoveryCommand('refund-approval',evidence()).body.fingerprint,'b'.repeat(64))})
test('server availability and unambiguous evidence are required',()=>{for(const action of ['refund','refund-approval','rescreen'])assert.throws(()=>issuerRecoveryCommand(action,{...evidence(),canRequestRefund:false,canApproveRefund:false,canRequestRescreen:false}));assert.throws(()=>issuerRecoveryCommand('refund-approval',{...evidence(),refundRequests:[]}));assert.throws(()=>issuerRecoveryCommand('refund',{...evidence(),fingerprint:'invalid'}))})
test('rescreening carries the original fingerprint and no altered deadline or amount',()=>{assert.deepEqual(issuerRecoveryCommand('rescreen',evidence()).body,{fingerprint:'a'.repeat(64)})})
