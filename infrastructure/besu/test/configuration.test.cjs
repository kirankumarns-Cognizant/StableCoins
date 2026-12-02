'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const config=require('../configuration.cjs'),app=require('../application.cjs'),catalog=require('../demo-catalog.cjs');
const {environment}=require('../runtime-context.cjs'),fixture=require('./catalog-fixture.cjs');
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'besu-disabled-config-'));
 t.after(()=>{assert.equal(path.dirname(root),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
 const directory=path.join(root,'catalog'),target=path.join(root,'application.properties');
 const m=fixture.manifest(),p=catalog.plan(m,fixture.customer,fixture.snapshot());
 catalog.writePrepared(directory,m,p);const base=app.properties(m,p.customerId);fs.writeFileSync(target,base,{mode:0o600});
 const values={...environment(m),...Object.fromEntries(app.FLAGS.map(k=>[k,'false'])),
  BESU_APP_PUBLIC_MODE:'testnet',BESU_CUSTOMER_ID:p.customerId,BESU_APPLICATION_PROPERTIES:target};
 const calls=[];
 const check=()=>catalog.main(['check'],{manifest:()=>m,directory,
  verify:async()=>calls.push('rpc'),database:statement=>{
   calls.push('database');assert.match(statement,/SET TRANSACTION READ ONLY;/);assert.match(statement,/IF false THEN/);
   return {status:'BESU_CATALOG_MATCHES',customerId:p.customerId,accountId:p.accountId,
    beneficiaryId:p.beneficiaryId,simulatedUsdBalance:'99998.00'};
  }});
 return {root,directory,target,m,p,base,values,calls,deps:{manifest:()=>m,values:()=>values,directory,target,check}};
}
const install=['install','--confirm-disabled-configuration'];

test('staged Node configuration exactly matches the Java binding fixture',()=>{
 const m=fixture.manifest(),p=catalog.plan(m,fixture.customer,fixture.snapshot());
 const file=path.join(__dirname,'../../../services/payment-service/src/test/resources/besu-staged.properties');
 assert.equal(fs.readFileSync(file,'utf8'),config.stagedProperties(m,p));
});

test('inspection is offline and preserves original configuration and gates',async t=>{
 const h=setup(t),before=JSON.stringify(h.values),result=await config.main(['inspect'],h.deps);
 assert.equal(result.kind,'BASE');assert.equal(result.liveIdentityChecked,false);assert.equal(result.executionEnabled,false);
 assert.equal(fs.readFileSync(h.target,'utf8'),h.base);assert.equal(JSON.stringify(h.values),before);assert.deepEqual(h.calls,[]);
 assert(!fs.existsSync(h.target+'.before-besu-catalog'));
});

test('explicit installation checks live identity and read-only catalog, backs up once and keeps gates false',async t=>{
 const h=setup(t),before=JSON.stringify(h.values);const result=await config.main(install,h.deps);
 assert.deepEqual(h.calls,['rpc','database']);assert.equal(result.configurationInstalled,true);
 assert.equal(result.executionEnabled,false);assert.equal(result.acceptanceEnabled,false);assert.equal(result.transactionSubmitted,false);
 assert.equal(fs.readFileSync(h.target+'.before-besu-catalog','utf8'),h.base);
 const installed=fs.readFileSync(h.target,'utf8');assert.equal(installed,config.stagedProperties(h.m,h.p));
 assert.match(installed,/app.besu.acceptance.enabled=\$\{BESU_ACCEPTANCE_ENABLED:false\}/);
 assert.match(installed,/source-account-id=/);assert.match(installed,/beneficiary-id=/);
 assert.equal(JSON.stringify(h.values),before);assert(!fs.existsSync(h.target+'.configuration.lock'));
 const modified=fs.statSync(h.target).mtimeMs,backup=fs.statSync(h.target+'.before-besu-catalog').mtimeMs;
 await config.main(install,h.deps);
 assert.equal(fs.statSync(h.target).mtimeMs,modified);assert.equal(fs.statSync(h.target+'.before-besu-catalog').mtimeMs,backup);
});

test('wrong chain and unavailable catalog leave target and backup untouched',async t=>{
 const h=setup(t);
 for(const code of ['WRONG_CHAIN','DATABASE_UNAVAILABLE']){
  await assert.rejects(config.main(install,{...h.deps,check:async()=>{throw Error(code);}}),new RegExp(code));
  assert.equal(fs.readFileSync(h.target,'utf8'),h.base);assert(!fs.existsSync(h.target+'.before-besu-catalog'));
  assert(!fs.existsSync(h.target+'.configuration.lock'));
 }
});

test('any enabled or missing existing capability stops before verification and installation',async t=>{
 const h=setup(t);
 for(const key of app.FLAGS){
  for(const value of ['true','yes'])await assert.rejects(config.main(install,{...h.deps,values:()=>({...h.values,[key]:value})}),/REQUIRES_DISABLED_CAPABILITIES/);
 }
 const old={...h.values};delete old.BESU_ACCEPTANCE_ENABLED;
 assert.equal((await config.main(['inspect'],{...h.deps,values:()=>old})).kind,'BASE');
 const incomplete={...h.values};delete incomplete.BESU_FUNDING_ENABLED;
 await assert.rejects(config.main(install,{...h.deps,values:()=>incomplete}),/REQUIRES_DISABLED_CAPABILITIES/);
 assert.deepEqual(h.calls,[]);
});

test('custom target and conflicting backup are preserved',async t=>{
 const h=setup(t);fs.writeFileSync(h.target,h.base+'custom.setting=true\n');
 await assert.rejects(config.main(install,h.deps),/CUSTOM_APPLICATION_CONFIGURATION_PRESERVED/);
 assert.match(fs.readFileSync(h.target,'utf8'),/custom.setting=true/);assert.deepEqual(h.calls,[]);
 fs.writeFileSync(h.target,h.base);fs.writeFileSync(h.target+'.before-besu-catalog','retained backup',{mode:0o600});
 await assert.rejects(config.main(install,h.deps),/BACKUP_CONFLICT/);
 assert.equal(fs.readFileSync(h.target+'.before-besu-catalog','utf8'),'retained backup');assert.equal(fs.readFileSync(h.target,'utf8'),h.base);
});

test('changed customer, public mode, mount path or recipient is rejected before checks',async t=>{
 const h=setup(t);
 for(const [key,value] of [['BESU_CUSTOMER_ID','55555555-5555-5555-5555-555555555555'],
  ['BESU_APP_PUBLIC_MODE','live'],['BESU_APPLICATION_PROPERTIES',path.join(h.root,'other.properties')],
  ['BESU_RECIPIENT_ADDRESSES','0x'+'9'.repeat(40)]]){
  await assert.rejects(config.main(install,{...h.deps,values:()=>({...h.values,[key]:value})}),/SCOPE_CHANGED|IDENTITY_CHANGED/);
 }
 assert.deepEqual(h.calls,[]);
});

test('tampered candidate is rejected before live checks or mutation',async t=>{
 const h=setup(t);fs.appendFileSync(path.join(h.directory,'application.properties'),'app.besu.acceptance.enabled=true\n');
 await assert.rejects(config.main(install,h.deps),/CATALOG_CONFIG_CHANGED/);assert.deepEqual(h.calls,[]);
 assert.equal(fs.readFileSync(h.target,'utf8'),h.base);
});

test('target change during asynchronous verification is preserved',async t=>{
 const h=setup(t);const altered=h.base+'operator.note=preserve\n';
 await assert.rejects(config.main(install,{...h.deps,check:async()=>{const result=await h.deps.check();fs.writeFileSync(h.target,altered);return result;}}),/CUSTOM_APPLICATION_CONFIGURATION_PRESERVED|CHANGED_DURING_CHECK/);
 assert.equal(fs.readFileSync(h.target,'utf8'),altered);assert(!fs.existsSync(h.target+'.before-besu-catalog'));
});

test('capability enabled during verification prevents installing configuration',async t=>{
 const h=setup(t);
 await assert.rejects(config.main(install,{...h.deps,check:async()=>{
  const result=await h.deps.check();h.values.BESU_WORKER_SUBMISSION_ENABLED='true';return result;
 }}),/REQUIRES_DISABLED_CAPABILITIES/);
 assert.equal(fs.readFileSync(h.target,'utf8'),h.base);assert(!fs.existsSync(h.target+'.before-besu-catalog'));
});

test('different catalog evidence cannot install another customer configuration',async t=>{
 const h=setup(t);
 await assert.rejects(config.main(install,{...h.deps,check:async()=>({...await h.deps.check(),accountId:'55555555-5555-5555-5555-555555555555'})}),/CATALOG_CHECK_MISMATCH/);
 assert.equal(fs.readFileSync(h.target,'utf8'),h.base);assert(!fs.existsSync(h.target+'.before-besu-catalog'));
});

test('simultaneous installation fails closed without racing backups',async t=>{
 const h=setup(t);let finish;const waiting=new Promise(resolve=>finish=resolve);
 const first=config.main(install,{...h.deps,check:async()=>{await waiting;return h.deps.check();}});
 try{await assert.rejects(config.main(install,h.deps),/INSTALL_BUSY/);}finally{finish();}
 await first;assert.equal(fs.readFileSync(h.target+'.before-besu-catalog','utf8'),h.base);
 assert(!fs.existsSync(h.target+'.configuration.lock'));
});

test('unknown actions and implicit install are refused before reading state',async()=>{
 for(const args of [['enable'],['reset'],['install'],['inspect','extra'],['install','--confirm-disabled-configuration','extra']])
  await assert.rejects(config.main(args,{manifest:()=>{throw Error('SHOULD_NOT_READ');}}),/USAGE_CONFIGURATION/);
});
