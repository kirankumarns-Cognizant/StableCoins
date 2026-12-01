'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const c=require('../demo-catalog.cjs'),f=require('./catalog-fixture.cjs');
const make=()=>c.plan(f.manifest(),f.customer,f.snapshot());
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'besu-catalog-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('plan is repeatable and retains public policy entries without mutating source',()=>{
 const m=f.manifest(),snapshot=f.snapshot(),original=JSON.stringify(snapshot),p=c.plan(m,f.customer,snapshot);
 assert.deepEqual(p,c.plan(m,f.customer,snapshot));assert.equal(JSON.stringify(snapshot),original);
 const reordered=f.snapshot();reordered.policy.allowedOutcomes.reverse();reordered.policy.allowedProviderIds.reverse();assert.deepEqual(p,c.plan(m,f.customer,reordered));
 assert.deepEqual(p.privatePolicy.allowedOutcomes,['SIMULATED_BANK_USD','USDC_WALLET','TOKEN_WALLET']);
 assert.deepEqual(p.privatePolicy.allowedProviderIds,['SIMULATED-PROVIDER-A','SIMULATED-PROVIDER-B','BESU-SIMULATED-PROVIDER']);
 assert.equal(p.privatePolicy.requiredApprovals,2);assert.equal(p.privatePolicy.maximumFeeUsd,'50.00');
 assert.notEqual(p.accountId,p.beneficiaryId);assert.equal(p.recipient,m.beneficiary);
});
test('wallet generations and chain/token identities have independent catalog IDs',()=>{
 const first=make();
 for(const mutate of [m=>m.genesisHash='0x'+'f'.repeat(64),m=>m.token.contract='0x'+'8'.repeat(40),m=>m.treasury='0x'+'9'.repeat(40)]){
 const m=f.manifest();mutate(m);const p=c.plan(m,f.customer,f.snapshot());assert.notEqual(p.accountId,first.accountId);assert.notEqual(p.beneficiaryId,first.beneficiaryId);}
 const m=f.manifest();m.beneficiary='0x'+'9'.repeat(40);const p=c.plan(m,f.customer,f.snapshot());
 assert.equal(p.accountId,first.accountId);assert.notEqual(p.beneficiaryId,first.beneficiaryId);
});
test('rejects foreign customer, public chain and unsafe or weak policy inputs',()=>{
 assert.throws(()=>c.plan(f.manifest(),'bad',f.snapshot()));assert.throws(()=>c.plan(f.manifest(),'55555555-5555-5555-5555-555555555555',f.snapshot()));
 for(const mutate of [s=>s.policy.requiredApprovals=1,s=>s.policy.allowedProviderIds=['x\napp.flag=true'],s=>s.policy.maximumFeeUsd='1e20',
 s=>s.policy.version='x\napp.flag=true',s=>s.policy.allowedOutcomes=['UNKNOWN'],s=>s.policy.allowedProviderIds.push('SIMULATED-PROVIDER-A')]){
 const s=f.snapshot();mutate(s);assert.throws(()=>c.plan(f.manifest(),f.customer,s));}
 const m=f.manifest();m.chainId=84532;assert.throws(()=>c.plan(m,f.customer,f.snapshot()));
});
test('candidate pins complete identity and cannot enable spending or acceptance',()=>{
 const text=c.configuration(f.manifest(),make());
 assert.match(text,/app.besu.acceptance.enabled=false/);assert(!/enabled=true/.test(text));
 assert.match(text,/expected-context.token.code-hash=0xbb/);assert.match(text,/expected-context.native-asset.chain.genesis-hash=0xaa/);
 assert(!/password|keystore|private-key|app.access.memberships/i.test(text));
 const fixture=fs.readFileSync(path.join(__dirname,'../../../services/payment-service/src/test/resources/besu-catalog.properties'),'utf8');
 assert.equal(text,fixture);
});
test('repeat preparation preserves files byte-for-byte and refuses changed plan',t=>{
 const dir=temp(t),p=make(),m=f.manifest();c.writePrepared(dir,m,p);
 const a=fs.statSync(path.join(dir,'plan.json')).mtimeMs;c.writePrepared(dir,m,p);assert.equal(fs.statSync(path.join(dir,'plan.json')).mtimeMs,a);
 assert.throws(()=>c.writePrepared(dir,m,{...p,recipient:'0x'+'9'.repeat(40)}),/EXISTING_PLAN_PRESERVED/);
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'plan.json'),'utf8')).recipient,p.recipient);
});
test('non-regular output is preserved and rejected',t=>{
 const dir=temp(t),file=path.join(dir,'plan.json');fs.mkdirSync(file);
 assert.throws(()=>c.writePrepared(dir,f.manifest(),make()));assert(fs.statSync(file).isDirectory());
});
test('apply and check verify chain before database and never install configuration',async t=>{
 const dir=temp(t),p=make(),m=f.manifest();c.writePrepared(dir,m,p);
 for(const action of ['apply','check']){
 const calls=[],result=await c.main([action],{directory:dir,manifest:()=>m,verify:async()=>calls.push('verify'),
 database:sql=>{calls.push('database');assert(sql.includes(action==='check'?'SET TRANSACTION READ ONLY;':'IF true THEN'));
 return {status:'BESU_CATALOG_MATCHES',customerId:p.customerId,accountId:p.accountId,beneficiaryId:p.beneficiaryId,simulatedUsdBalance:'99998.00'};}});
 assert.deepEqual(calls,['verify','database']);assert.equal(result.privatePaymentsEnabled,false);
 assert.equal(result.configurationInstalled,false);assert.equal(result.transactionSubmitted,false);
 assert.equal(result.database.simulatedUsdBalance,'99998.00');}
});
test('identity verification failure never reaches database',async t=>{
 const dir=temp(t);c.writePrepared(dir,f.manifest(),make());let db=false;
 await assert.rejects(c.main(['apply'],{directory:dir,manifest:f.manifest,verify:async()=>{throw Error('WRONG_CHAIN');},database:()=>db=true}),/WRONG_CHAIN/);
 assert.equal(db,false);
});
test('tampered plan or configuration and reset genesis stop before RPC or DB',async t=>{
 const dir=temp(t),p=make();c.writePrepared(dir,f.manifest(),p);
 const deps={directory:dir,manifest:f.manifest,verify:async()=>{throw Error('SHOULD_NOT_VERIFY');},database:()=>{throw Error('SHOULD_NOT_WRITE');}};
 const changed=f.manifest();changed.genesisHash='0x'+'f'.repeat(64);
 await assert.rejects(c.main(['apply'],{...deps,manifest:()=>changed}),/PINNED_PLAN_CHANGED/);
 fs.appendFileSync(path.join(dir,'application.properties'),'app.besu.acceptance.enabled=true\n');
 await assert.rejects(c.main(['apply'],deps),/CONFIG_CHANGED/);
});
test('unknown/reset/deploy and extra arguments are rejected before private reads',async()=>{
 for(const args of [['reset'],['deploy'],['apply','--reset'],['prepare']])
 await assert.rejects(c.main(args,{manifest:()=>{throw Error('SHOULD_NOT_READ');}}),/USAGE_CATALOG/);
});
test('SQL is bounded, read-only check has no executed inserts, apply never tops up existing balance',()=>{
 const a=c.sql(make(),true),b=c.sql(make(),false);
 assert.match(a,/ON CONFLICT\(account_id\) DO NOTHING/);assert.match(a,/pg_advisory_xact_lock/);
 assert(!/UPDATE|DELETE|TRUNCATE|DROP TABLE|ON CONFLICT[^;]+DO UPDATE/i.test(a));
 assert.match(b,/SET TRANSACTION READ ONLY/);assert.match(b,/IF false THEN/);
 assert(!/payment_outbox_event|INSERT INTO payment\b|ledger|private.key/i.test(a));
 assert.match(a,/BESU_CATALOG_DUPLICATE_RECIPIENT/);
});
