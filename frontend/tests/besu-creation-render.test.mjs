import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {operation} from '../src/lib/safety.ts'
import {newBesuBody,besuCreateOperation} from '../src/lib/besu-creation.ts'

const customerId='11111111-1111-1111-1111-111111111111'
const options={
 status:'AVAILABLE',creationEnabled:true,executionEnabled:false,liveReadinessChecked:false,
 customerId,sourceAccountId:'22222222-2222-2222-2222-222222222222',
 beneficiaryId:'33333333-3333-3333-3333-333333333333',
 recipient:'0x'+'3'.repeat(40),maximumFeeUsd:'5.00',
 requiredApprovals:2,policyVersion:'besu-render-policy',
 context:{
  token:{
   chain:{networkId:'besu-local',chainId:20261125,classification:'PRIVATE_DEMO',genesisHash:'0x'+'a'.repeat(64)},
   contract:'0x'+'1'.repeat(40),symbol:'DEMOUSD',decimals:6,codeHash:'0x'+'b'.repeat(64)
  },
  nativeAsset:{symbol:'BESU_GAS',decimals:18},
  treasury:'0x'+'2'.repeat(40),feeModel:'EXECUTION_ONLY',policyVersion:'besu-demo-v1'
 }
}
let server,NewBesuPayment
const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage')

function storage() {
 const entries=new Map()
 return {
  getItem:key=>entries.get(key)??null,
  setItem:(key,value)=>entries.set(key,String(value)),
  removeItem:key=>entries.delete(key),
  clear:()=>entries.clear()
 }
}
function render(state,enabled=true,store=storage()) {
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:store})
 let writes=0
 const html=renderToStaticMarkup(React.createElement(NewBesuPayment,{
  customerId,state,enabled,onCreate:async()=>{writes++}
 }))
 assert.equal(writes,0,'Rendering must not submit a payment')
 return html
}

before(async()=>{
 server=await createServer({
  configFile:false,
  define:{__APP_CONNECTIONS__:JSON.stringify({
   apiBaseUrl:'/api/v1',
   blockchain:{chainId:84532,explorerBaseUrl:'https://sepolia.basescan.org'},
   identity:{}
  })},
  root:fileURLToPath(new URL('../',import.meta.url)),
  plugins:[react()],
  server:{middlewareMode:true,watch:null},
  appType:'custom'
 })
 ;({NewBesuPayment}=await server.ssrLoadModule('/src/components/NewBesuPayment.tsx'))
})
after(async()=>{
 try { await server?.close() }
 finally {
  if(originalStorage)Object.defineProperty(globalThis,'sessionStorage',originalStorage)
  else delete globalThis.sessionStorage
 }
})

test('loading Besu options exposes no creation form',()=>{
 const html=render(null)
 assert.doesNotMatch(html,/<form\b/i)
})

test('unavailable Besu configuration exposes no creation form or public fallback submission',()=>{
 const html=render({status:'UNAVAILABLE',reason:'BESU_PAYMENT_ACCEPTANCE_PENDING'})
 assert.doesNotMatch(html,/<form\b/i)
 assert.doesNotMatch(html,/<button\b[^>]*type="submit"/i)
})

test('available Besu form identifies private token, gas, recipient and fixed account',()=>{
 const html=render({status:'AVAILABLE',options})
 assert.match(html,/<form\b/i)
 for(const text of [
  'DEMOUSD','BESU_GAS',options.sourceAccountId,
  options.recipient,options.context.token.contract
 ]) assert.ok(html.includes(text),`Missing private instruction identity: ${text}`)
 assert.doesNotMatch(html,/<option[^>]*value="USDC_WALLET"/i)
 assert.doesNotMatch(html,/href="https:\/\/sepolia\.basescan\.org/i)
})

test('disabled Besu page disables its editing fieldset',()=>{
 const html=render({status:'AVAILABLE',options},false)
 assert.match(html,/<fieldset\b[^>]*\bdisabled(?:=""|(?=[\s>]))/i)
})

test('retained Besu request renders original quantity and remains locked',()=>{
 const store=storage()
 const body=newBesuBody(options)
 body.intent.settlement.tokenAmount='7.125000'
 const key=operation(store,customerId,besuCreateOperation,body)
 const before=store.getItem(`stableflow:${customerId}:${besuCreateOperation}`)
 const html=render({status:'AVAILABLE',options},true,store)
 assert.match(html,/value="7\.125000"/)
 assert.match(html,/<fieldset\b[^>]*\bdisabled(?:=""|(?=[\s>]))/i)
 assert.equal(store.getItem(`stableflow:${customerId}:${besuCreateOperation}`),before)
 assert.deepEqual(operation(store,customerId,besuCreateOperation,body),key)
})