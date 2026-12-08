import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
let server,NewBesuPayment
const originalStorage=globalThis.sessionStorage
before(async()=>{server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),plugins:[react()],server:{middlewareMode:true,watch:null},appType:'custom'});({NewBesuPayment}=await server.ssrLoadModule('/src/components/NewBesuPayment.tsx'))})
after(async()=>{await server?.close();if(originalStorage===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=originalStorage})
function render(tokenAmount){
 const o={sourceAccountId:'account',beneficiaryId:'beneficiary',recipient:'0x'+'3'.repeat(40),maximumFeeUsd:'50.00',requiredApprovals:2,policyVersion:'policy',context:{token:{chain:{networkId:'besu-local',chainId:20261125,genesisHash:'genesis'},contract:'contract'},treasury:'treasury'}}
 const body={amount:'2.00',intent:{settlement:{tokenAmount},maximumFee:'0.50',deliverBy:'2026-12-09T00:00:00Z',priority:'LOWEST_COST'}}
 globalThis.sessionStorage={getItem:()=>JSON.stringify({key:'original',body:JSON.stringify(body),createdAt:'2026-12-08T00:00:00Z'})}
 let writes=0
 const html=renderToStaticMarkup(React.createElement(NewBesuPayment,{customerId:'customer',state:{status:'AVAILABLE',options:o},enabled:true,onCreate:async()=>{writes++}}))
 assert.equal(writes,0)
 return html
}
test('delivery summary shows exact token quantity independently of source USD and fee cap',()=>{
 const html=render('1.123456')
 assert.match(html,/Beneficiary receives/)
 assert.match(html,/1\.123456 DEMOUSD/)
 assert.match(html,/Destination wallet/)
 assert.match(html,/0x3333333333333333333333333333333333333333/)
 assert.match(html,/Destination network/)
 assert.match(html,/besu-local/)
 assert.match(html,/fee cap is not deducted/)
 assert.match(html,/only the source USD principal is debited/)
 assert.match(html,/Delivery is confirmed only after/)
 assert.doesNotMatch(html,/1\.50 DEMOUSD|2\.00 DEMOUSD/)
})
test('smallest token unit is preserved without floating point rounding',()=>assert.match(render('0.000001'),/0\.000001 DEMOUSD/))
test('invalid in-progress token edits never claim a beneficiary delivery amount',()=>{
 for(const value of ['', '0', '-1', '1.0000001', '1e3']){
  const html=render(value)
  assert.match(html,/Enter a valid positive DEMOUSD amount/)
  assert.doesNotMatch(html,/<dd>[^<]+ DEMOUSD<\/dd>/)
 }
})

test('sender gas disclosure separates payer, estimate availability and actual expense from token delivery',()=>{
 const html=render('1.000000')
 assert.match(html,/Network gas paid by/)
 assert.match(html,/Treasury \(BESU_GAS\)/)
 assert.match(html,/Estimated gas reserve/)
 assert.match(html,/Available after Capture private treasury readiness/)
 assert.match(html,/Actual gas expense/)
 assert.match(html,/Available in Blockchain evidence after a verified receipt/)
 assert.match(html,/USD fee cap does not cap native gas/)
 assert.match(html,/not deducted from the beneficiary amount/)
})
