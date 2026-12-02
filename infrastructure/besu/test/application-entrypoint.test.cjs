'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const app=require('../application.cjs'),catalog=require('../demo-catalog.cjs');
const fixture=require('./catalog-fixture.cjs'),{environment}=require('../runtime-context.cjs');

for(const action of ['start','resume'])test(`CLI ${action} loads real staged configuration before any runtime mutation`,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'besu-cli-entry-'));
 t.after(()=>{assert.equal(path.dirname(root),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
 const state=path.join(root,'.local/besu-network');fs.mkdirSync(state,{recursive:true});
 const m=fixture.manifest(),p=catalog.plan(m,fixture.customer,fixture.snapshot());
 catalog.writePrepared(path.join(state,'demo-catalog'),m,p);
 fs.writeFileSync(path.join(state,'application.properties'),catalog.configuration(m,p).replace(
  'app.besu.acceptance.enabled=false\n','app.besu.acceptance.enabled=${BESU_ACCEPTANCE_ENABLED:false}\n'),{mode:0o600});
 const values={...environment(m),...Object.fromEntries(app.FLAGS.map(flag=>[flag,'false'])),
  BESU_CUSTOMER_ID:fixture.customer,BESU_APP_PUBLIC_MODE:'testnet',BESU_APPLICATION_PROPERTIES:path.join(state,'application.properties')};
 fs.writeFileSync(path.join(state,'application.env'),app.serialize(values),{mode:0o600});
 const calls=[],cache=new Map();let finish;
 const completed=new Promise(resolve=>{finish=resolve;});
 const fakeProcess={argv:['node','application.cjs',action],env:{},getuid:()=>1000,getgid:()=>1000};
 const network={ROOT:root,STATE:state,WALLETS:path.join(root,'wallets'),CHAIN_ID:20261125,
  secureFile:file=>{assert.equal(typeof file,'string');assert(fs.statSync(file).isFile());},
  manifest:()=>m,rpcClient:()=>({}),fail:code=>{throw Error(code);},json:JSON.stringify,
  compose:()=>calls.push('chain'),tokenIdentity:async()=>calls.push('identity')};
 function load(name){
  if(cache.has(name))return cache.get(name).exports;
  const entry={exports:{}};cache.set(name,entry);
  function linkedRequire(specifier){
   if(specifier==='./network.cjs')return network;
   if(specifier==='./runtime-context.cjs')return {environment};
   if(['./application.cjs','./configuration.cjs','./demo-catalog.cjs'].includes(specifier))return load(specifier.slice(2));
   if(specifier==='node:child_process')return {spawnSync:()=>{calls.push('docker');return {status:0};}};
   if(specifier==='../../scripts/local-frontend.cjs')return {startFrontend:async()=>calls.push('frontend')};
   return require(specifier);
  }
  linkedRequire.main=cache.get('application.cjs');
  const filename=path.join(__dirname,'..',name);
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),{require:linkedRequire,module:entry,exports:entry.exports,
   __dirname:path.dirname(filename),process:fakeProcess,
   console:{log:value=>finish({ok:true,value:JSON.parse(value)}),error:value=>finish({ok:false,value:JSON.parse(value)})}}, {filename});
  return entry.exports;
 }
 load('application.cjs');
 const result=await completed;
 assert.equal(result.ok,true,JSON.stringify(result.value));
 assert.equal(result.value.status,'BESU_APPLICATION_'+action.toUpperCase());
 assert.equal(result.value.acceptanceCreationEnabled,false);assert.equal(result.value.firstSubmissionEnabled,false);
 assert.deepEqual(calls,['chain','identity','docker','docker','frontend']);
 assert.equal(fs.readFileSync(path.join(state,'application.env'),'utf8'),app.serialize(values));
});
