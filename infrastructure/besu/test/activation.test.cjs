'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const app=require('../application.cjs'),catalog=require('../demo-catalog.cjs'),config=require('../configuration.cjs');
const activation=require('../activation.cjs'),fixture=require('./catalog-fixture.cjs'),{environment}=require('../runtime-context.cjs');
function setup(t,profile='readiness'){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'besu-activation-'));
 t.after(()=>{assert.equal(path.dirname(root),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
 const file=path.join(root,'application.env'),target=path.join(root,'application.properties'),directory=path.join(root,'catalog');
 const m=fixture.manifest(),p=catalog.plan(m,fixture.customer,fixture.snapshot());catalog.writePrepared(directory,m,p);
 fs.writeFileSync(target,config.stagedProperties(m,p),{mode:0o600});
 const values={...environment(m),BESU_CUSTOMER_ID:fixture.customer,BESU_APP_PUBLIC_MODE:'testnet',BESU_APPLICATION_PROPERTIES:target};
 for(const f of app.FLAGS)values[f]=String(activation.PROFILES[profile].includes(f));
 fs.writeFileSync(file,app.serialize(values),{mode:0o600});
 let checks=0;
 const deps={file,target,directory,manifest:()=>m,check:async()=>{checks++;return {...p,status:'BESU_CATALOG_CHECKED',liveIdentityVerified:true};}};
 return {root,file,target,directory,m,p,deps,checks:()=>checks};
}
test('inspection is read-only and funding adopts the already used support profile without broadcasting',async t=>{
 const f=setup(t),original=fs.readFileSync(f.file,'utf8');
 assert.equal((await activation.main(['inspect'],f.deps)).profile,'readiness');assert.equal(f.checks(),0);
 const result=await activation.main(['funding','--confirm-private-demo'],f.deps);
 assert.equal(result.firstSubmissionConfigured,false);assert.equal(result.processesStarted,false);
 assert.equal(fs.readFileSync(result.backup,'utf8'),original);
 const values=require('node:util').parseEnv(fs.readFileSync(f.file,'utf8'));
 for(const flag of app.FLAGS)assert.equal(values[flag],String(activation.PROFILES.funding.includes(flag)));
 assert.equal(values.BESU_APP_PUBLIC_MODE,'testnet');assert.equal(values.BESU_RECOVERY_ENABLED,'false');
 const before=fs.readdirSync(f.root);assert.equal((await activation.main(['funding','--confirm-private-demo'],f.deps)).status,'BESU_ACTIVATION_ALREADY_CONFIGURED');
 assert.deepEqual(fs.readdirSync(f.root),before);
});
test('execution requires the funding stage and never starts a process or changes financial records',async t=>{
 const f=setup(t);await assert.rejects(activation.main(['execution','--confirm-private-demo'],f.deps),/BESU_FUNDING_PROFILE_REQUIRED/);
 await activation.main(['funding','--confirm-private-demo'],f.deps);
 const result=await activation.main(['execution','--confirm-private-demo'],f.deps);
 assert.equal(result.profile,'execution');assert.equal(result.firstSubmissionConfigured,true);
 assert.equal(result.transactionSubmitted,false);assert.equal(result.processesStarted,false);
 await assert.rejects(activation.main(['funding','--confirm-private-demo'],f.deps),/DOWNGRADE_REQUIRES_REVIEW/);
});
test('old inline funding support configuration is recognized without rewriting it',async t=>{
 const f=setup(t,'funding'),before=fs.readFileSync(f.file,'utf8');
 assert.equal((await activation.main(['funding','--confirm-private-demo'],f.deps)).status,'BESU_ACTIVATION_ALREADY_CONFIGURED');
 assert.equal(fs.readFileSync(f.file,'utf8'),before);assert.equal(f.checks(),1);
});
test('failed live identity or database evidence cannot change configuration',async t=>{
 const f=setup(t),before=fs.readFileSync(f.file,'utf8');
 for(const check of [async()=>{throw Error('RPC_UNAVAILABLE');},async()=>({...f.p,status:'BESU_CATALOG_CHECKED',liveIdentityVerified:false})]){
  await assert.rejects(activation.main(['funding','--confirm-private-demo'],{...f.deps,check}));
  assert.equal(fs.readFileSync(f.file,'utf8'),before);assert(!fs.existsSync(f.target+'.configuration.lock'));
 }
});
test('changed inputs during asynchronous checks are preserved and rejected',async t=>{
 const f=setup(t);const changed=fs.readFileSync(f.file,'utf8')+'# concurrent owner edit\n';
 await assert.rejects(activation.main(['funding','--confirm-private-demo'],{...f.deps,check:async()=>{
  fs.writeFileSync(f.file,changed);return {...f.p,status:'BESU_CATALOG_CHECKED',liveIdentityVerified:true};
 }}),/CHANGED_DURING_CHECK/);
 assert.equal(fs.readFileSync(f.file,'utf8'),changed);
 assert(!fs.readdirSync(f.root).some(name=>name.includes('.before-')));
});
test('custom configuration and concurrent installer locks are preserved',async t=>{
 const f=setup(t);fs.writeFileSync(f.target,fs.readFileSync(f.target,'utf8')+'# custom\n');
 await assert.rejects(activation.main(['funding','--confirm-private-demo'],f.deps),/CUSTOM_APPLICATION_CONFIGURATION/);
 fs.writeFileSync(f.target,config.stagedProperties(f.m,f.p));fs.writeFileSync(f.target+'.configuration.lock','retained');
 await assert.rejects(activation.main(['funding','--confirm-private-demo'],f.deps),/BUSY/);
 assert.equal(fs.readFileSync(f.target+'.configuration.lock','utf8'),'retained');
});
test('CLI rejects missing confirmation, resets and extra arguments before reading state',async()=>{
 for(const args of [[],['funding'],['execution'],['reset'],['inspect','extra'],['execution','--confirm-private-demo','extra']])
  await assert.rejects(activation.main(args,{manifest:()=>{throw Error('STATE_READ');}}),/USAGE_ACTIVATION/);
});
test('malformed capability flags and unreviewed recovery activation fail closed',async t=>{
 const f=setup(t),original=fs.readFileSync(f.file,'utf8');
 for(const replacement of ['BESU_RECOVERY_ENABLED="true"','BESU_RECOVERY_ENABLED="yes"']){
  fs.writeFileSync(f.file,original.replace('BESU_RECOVERY_ENABLED="false"',replacement));
  await assert.rejects(activation.main(['funding','--confirm-private-demo'],f.deps));
  assert.equal(f.checks(),0);
 }
});
test('a catalog check for another customer cannot activate capabilities',async t=>{
 const f=setup(t),original=fs.readFileSync(f.file,'utf8');
 await assert.rejects(activation.main(['funding','--confirm-private-demo'],{...f.deps,check:async()=>({
  ...f.p,status:'BESU_CATALOG_CHECKED',liveIdentityVerified:true,customerId:'55555555-5555-5555-5555-555555555555'
 })}),/CATALOG_CHECK_MISMATCH/);
 assert.equal(fs.readFileSync(f.file,'utf8'),original);
});

test('cancellation configuration disables creation/funding/submission and requires completed stopped work before exit',async t=>{
 const f=setup(t,'funding');const result=await activation.main(['cancellation','--confirm-private-demo'],f.deps);
 assert.equal(result.profile,'cancellation');assert.equal(result.firstSubmissionConfigured,false);assert.equal(result.processesStarted,false);assert.equal(result.transactionSubmitted,false);
 let values=require('node:util').parseEnv(fs.readFileSync(f.file,'utf8'));
 for(const flag of app.UNSIGNED_FLAGS)assert.equal(values[flag],'true');
 for(const flag of ['BESU_ACCEPTANCE_ENABLED','BESU_FUNDING_WORKERS_ENABLED','BESU_WORKER_SUBMISSION_ENABLED','BESU_RECOVERY_ENABLED'])assert.equal(values[flag],'false');
 const before=fs.readFileSync(f.file,'utf8');
 await assert.rejects(activation.main(['execution','--confirm-private-demo'],{...f.deps,checkCancellationComplete:async()=>({servicesStopped:false,unfinished:0})}),/STOPPED_COMPLETED_WORK_REQUIRED/);
 await assert.rejects(activation.main(['execution','--confirm-private-demo'],{...f.deps,checkCancellationComplete:async()=>({servicesStopped:true,unfinished:1})}),/STOPPED_COMPLETED_WORK_REQUIRED/);
 assert.equal(fs.readFileSync(f.file,'utf8'),before);
 let checks=0;await activation.main(['funding','--confirm-private-demo'],{...f.deps,checkCancellationComplete:async()=>{checks++;return {servicesStopped:true,unfinished:0};}});
 assert.equal(checks,2);values=require('node:util').parseEnv(fs.readFileSync(f.file,'utf8'));
 for(const flag of app.UNSIGNED_FLAGS)assert.equal(values[flag],'false');
 assert.equal(values.BESU_WORKER_SUBMISSION_ENABLED,'false');
});
