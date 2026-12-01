import {test} from 'node:test'
import assert from 'node:assert/strict'
import {failureMessage} from '../src/lib/failures.ts'
import {request,ApiError} from '../src/lib/api.ts'
test('known capacity failure gives an action and preserves the code without inventing a fee',()=>{
 const message=failureMessage('INSUFFICIENT_USDC')
 assert.match(message,/available USDC/);assert.match(message,/new instruction/);assert.match(message,/INSUFFICIENT_USDC/)
 assert(!message.includes('0 ETH'))
})
test('untrusted failure text is not rendered as a server error',()=>{
 assert(!failureMessage('credential=https://private.example/secret').includes('private.example'))
 assert.match(failureMessage('NEW_SAFE_CODE'),/NEW_SAFE_CODE/)
})
test('request timeout keeps machine code, gives uncertain-outcome guidance and never retries',async()=>{
 const saved=globalThis.fetch;let calls=0
 globalThis.fetch=async()=>{calls++;throw new DOMException('signal timed out','TimeoutError')}
 try{await assert.rejects(request('https://api.test','synthetic','/payments',{method:'POST'}),e=>e instanceof ApiError&&e.code==='REQUEST_TIMEOUT'&&e.status===408&&e.message.includes('outcome is not established'));assert.equal(calls,1)}finally{globalThis.fetch=saved}
})
test('network failure hides transport details and never retries a mutation',async()=>{
 const saved=globalThis.fetch;let calls=0
 globalThis.fetch=async()=>{calls++;throw new TypeError('fetch https://credential.example/private')}
 try{await assert.rejects(request('https://api.test','synthetic','/payments',{method:'POST'}),e=>e instanceof ApiError&&e.code==='API_UNREACHABLE'&&!e.message.includes('credential.example'));assert.equal(calls,1)}finally{globalThis.fetch=saved}
})
