import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {checkedLegacyMode,legacyEntry,paymentChoices} from '../src/lib/payment-entry.ts'
import {returnRoute} from '../src/lib/auth.ts'

test('mode labels fail closed for absent, unrecognized and unsupported public configuration',()=>{
 for(const value of [undefined,null,'UNAVAILABLE','LIVE','TESTNET','real_testnet'])assert.equal(checkedLegacyMode(value,84532),'UNAVAILABLE')
 assert.equal(checkedLegacyMode('REAL_TESTNET',84532),'REAL_TESTNET')
 assert.equal(checkedLegacyMode('REAL_TESTNET',11155111),'REAL_TESTNET')
 assert.equal(checkedLegacyMode('REAL_TESTNET',1),'UNAVAILABLE')
 assert.equal(checkedLegacyMode('MOCK',84532),'MOCK')
 assert.equal(legacyEntry('/payments/new','MOCK'),'MOCK')
 assert.equal(legacyEntry('/payments/new-simulated','REAL_TESTNET'),'MOCK')
 assert.equal(legacyEntry('/payments/new-testnet','MOCK'),'REAL_TESTNET')
 assert.equal(legacyEntry('/payments/new-besu','MOCK'),null)
})
test('sign-in preserves only exact allowlisted payment creation routes',()=>{
 for(const choice of paymentChoices)assert.equal(returnRoute('#'+choice.path),'#'+choice.path)
 for(const path of ['#/payments/new-simulated?mode=REAL_TESTNET','#/payments/new-besu/extra','#/payments/new-unknown'])assert.equal(returnRoute(path),'#/overview')
})
let server,PaymentChoices,LegacyPaymentEntry
before(async()=>{
 server=await createServer({configFile:false,root:fileURLToPath(new URL('../',import.meta.url)),plugins:[react()],server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'})
 ;({PaymentChoices,LegacyPaymentEntry}=await server.ssrLoadModule('/src/components/PaymentChoices.tsx'))
})
after(()=>server?.close())
test('all three navigation choices have persistent distinct labels and descriptions',()=>{
 const html=renderToStaticMarkup(React.createElement(PaymentChoices,{page:'/payments/new-besu',mode:'REAL_TESTNET'}))
 for(const choice of paymentChoices){assert(html.includes(choice.label));assert(html.includes(choice.description));assert(html.includes('href="#'+choice.path+'"'))}
 assert.equal((html.match(/aria-current="page"/g)||[]).length,1)
 assert.equal((html.match(/Unavailable in this deployment/g)||[]).length,1)
})
test('existing Ethereum Sepolia fallback is labelled by its configured identity',()=>{
 const html=renderToStaticMarkup(React.createElement(PaymentChoices,{page:'/payments/new-testnet',mode:'REAL_TESTNET',chainId:11155111}))
 assert(html.includes('Ethereum Sepolia · Real transaction using test USDC'));assert(!html.includes('Base Sepolia'))
})
test('inactive or unknown legacy choices never render a payment form',()=>{
 for(const [page,mode] of [['/payments/new-simulated','REAL_TESTNET'],['/payments/new-testnet','MOCK'],['/payments/new','UNAVAILABLE'],['/payments/new-testnet','UNAVAILABLE']]){
  const html=renderToStaticMarkup(React.createElement(LegacyPaymentEntry,{page,mode},React.createElement('form',null,'Create payment')))
  assert(html.includes('Payment mode unavailable'));assert(!html.includes('<form'));assert(!html.includes('Create payment'))
 }
})
test('active mode renders its form and distinguishes simulated versus real test-token execution',()=>{
 for(const [page,mode] of [['/payments/new-simulated','MOCK'],['/payments/new-testnet','REAL_TESTNET'],['/payments/new','MOCK']]){
  const html=renderToStaticMarkup(React.createElement(LegacyPaymentEntry,{page,mode},React.createElement('form',null,'Create payment')))
  assert(html.includes('<form'));assert(html.includes(mode==='MOCK'?'No blockchain transaction':'Real transaction using test USDC'))
  assert(html.includes('Choosing a supplier does not change the mode'))
 }
})
