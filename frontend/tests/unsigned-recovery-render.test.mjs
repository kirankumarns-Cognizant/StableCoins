import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
let server,UnsignedRecovery
before(async()=>{server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),plugins:[react()],server:{middlewareMode:true,watch:null},appType:'custom'});({UnsignedRecovery}=await server.ssrLoadModule('/src/components/UnsignedRecovery.tsx'))})
after(async()=>{await server?.close()})
function render(evidence,enabled=true){let writes=0;const html=renderToStaticMarkup(React.createElement(UnsignedRecovery,{paymentId:'PAY-RECOVERY',evidence,enabled,act:()=>{writes++}}));assert.equal(writes,0);return html}
test('disabled recovery exposes no action',()=>assert.equal(render({enabled:false}),''))
test('operator request requires a reason and explicit confirmation',()=>{const html=render({enabled:true,eligible:true,stage:'RECOVERY_AVAILABLE'});assert.match(html,/Reason for recovery/);assert.match(html,/<button disabled="">Request expired payment recovery/);assert.doesNotMatch(html,/Approve recovery request/)})
test('independent approver sees request identity and a separate guarded approval',()=>{const html=render({enabled:true,canApprove:true,requestId:'request-1',requestFingerprint:'a'.repeat(64),requester:'operator',approvals:['approver-one'],stage:'AWAITING_APPROVALS'});assert.match(html,/1 \/ 2/);assert.match(html,/request-1/);assert.match(html,/<button disabled="">Approve recovery request/);assert.doesNotMatch(html,/Reason for recovery/)})
test('completed recovery displays cancellation and restored simulated funding',()=>{const html=render({enabled:true,stage:'CANCELLED',approvals:['one','two']});assert.match(html,/Simulated USD was restored/);assert.doesNotMatch(html,/<button/)})
