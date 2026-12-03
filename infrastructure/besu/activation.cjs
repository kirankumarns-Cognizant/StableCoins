#!/usr/bin/env node
'use strict';
// Environment configuration only. Never starts workers or mutates financial/chain records.
const fs=require('node:fs'),{parseEnv}=require('node:util'),{randomUUID}=require('node:crypto');
const n=require('./network.cjs'),app=require('./application.cjs');
const config=require('./configuration.cjs'),catalog=require('./demo-catalog.cjs');
const READINESS=['BESU_ACCEPTANCE_ENABLED','BESU_PRIVATE_DEMO_ENABLED','BESU_APPLICATION_API_ENABLED','BESU_OBSERVATION_API_ENABLED'];
const FUNDING=[...READINESS,'BESU_FUNDING_ENABLED','BESU_FUNDING_WORKERS_ENABLED','BESU_WORKERS_ENABLED',
 'BESU_ACCOUNTING_ENABLED','BESU_FUNDING_EVENTS_ENABLED','BESU_ACCOUNTING_WORKERS_ENABLED',
 'BESU_CLOSURE_ENABLED','BESU_CLOSURE_WORKERS_ENABLED','BESU_RECONCILIATION_ENABLED'];
const PROFILES={readiness:READINESS,funding:FUNDING,execution:[...FUNDING,'BESU_WORKER_SUBMISSION_ENABLED']};
function read(file){n.secureFile(file);return fs.readFileSync(file,'utf8');}
function snapshot(deps){
 const file=deps.file||app.ENV,original=read(file),values=parseEnv(original),m=(deps.manifest||n.manifest)();
 for(const flag of app.FLAGS)if(!['true','false'].includes(values[flag]))n.fail('EXPLICIT_BESU_BOOLEAN_REQUIRED');
 app.validateCapabilities(values);app.requireIdentity(values,m);
 const state=config.inspect(m,values,{directory:deps.directory||catalog.DIRECTORY,target:deps.target||app.PROPERTIES});
 if(state.kind!=='STAGED_CATALOG')n.fail('STAGED_CATALOG_REQUIRED');
 const profile=Object.keys(PROFILES).find(name=>app.FLAGS.every(flag=>values[flag]===String(PROFILES[name].includes(flag))));
 if(!profile)n.fail('BESU_UNRECOGNIZED_ACTIVATION_PROFILE');
 return {file,original,values,m,plan:state.p,properties:state.body,profile};
}
function report(s,status,extra={}){
 return {status,profile:s.profile,customerId:s.plan.customerId,network:'besu-local',
  firstSubmissionConfigured:s.values.BESU_WORKER_SUBMISSION_ENABLED==='true',
  processesStarted:false,transactionSubmitted:false,...extra};
}
async function main(args,deps={}){
 const [action,...rest]=args;
 if(action==='inspect'?rest.length:!['funding','execution'].includes(action)||rest.length!==1||rest[0]!=='--confirm-private-demo')
  n.fail('USAGE_ACTIVATION_INSPECT_OR_FUNDING_EXECUTION_CONFIRM_PRIVATE_DEMO');
 let s=snapshot(deps);
 if(action==='inspect')return report(s,'BESU_ACTIVATION_INSPECTED',{liveIdentityChecked:false,catalogDatabaseChecked:false});
 if(action==='funding'&&s.profile==='execution')n.fail('BESU_ACTIVATION_DOWNGRADE_REQUIRES_REVIEW');
 if(action==='execution'&&s.profile==='readiness')n.fail('BESU_FUNDING_PROFILE_REQUIRED');
 // Share the installer's lock and recheck every protected input after live reads.
 const lock=(deps.target||app.PROPERTIES)+'.configuration.lock';let fd,temporary;
 try{fd=fs.openSync(lock,'wx',0o600);}catch{n.fail('BESU_CONFIGURATION_INSTALL_BUSY');}
 try{
  const checked=await (deps.check||(()=>catalog.main(['check'])))();
  if(checked.status!=='BESU_CATALOG_CHECKED'||checked.liveIdentityVerified!==true||
   ['customerId','accountId','beneficiaryId','genesisHash','tokenContract'].some(key=>checked[key]!==s.plan[key]))
   n.fail('BESU_ACTIVATION_CATALOG_CHECK_MISMATCH');
  const again=snapshot(deps);
  if(again.original!==s.original||again.properties!==s.properties||JSON.stringify(again.plan)!==JSON.stringify(s.plan)||
   JSON.stringify(again.m)!==JSON.stringify(s.m))n.fail('BESU_CONFIGURATION_CHANGED_DURING_CHECK');
  s=again;
  if(s.profile===action)return report(s,'BESU_ACTIVATION_ALREADY_CONFIGURED',{liveIdentityChecked:true,catalogDatabaseChecked:true});
  const values={...s.values};for(const flag of app.FLAGS)values[flag]=String(PROFILES[action].includes(flag));
  app.validateCapabilities(values);
  const backup=s.file+'.before-'+action+'-'+randomUUID();n.write(backup,s.original);
  temporary=s.file+'.'+randomUUID()+'.tmp';n.write(temporary,app.serialize(values));
  if(read(s.file)!==s.original)n.fail('BESU_CONFIGURATION_CHANGED_DURING_CHECK');
  fs.renameSync(temporary,s.file);temporary=undefined;
  return report({...s,values,profile:action},'BESU_ACTIVATION_CONFIGURED',
   {backup,liveIdentityChecked:true,catalogDatabaseChecked:true,restartRequired:true});
 }finally{
  if(temporary&&fs.existsSync(temporary))fs.unlinkSync(temporary);
  fs.closeSync(fd);fs.unlinkSync(lock);
 }
}
module.exports={PROFILES,main};
if(require.main===module)main(process.argv.slice(2)).then(r=>console.log(n.json(r))).catch(error=>{
 const code=/^[A-Z][A-Z0-9_]{1,120}$/.test(String(error.message))?error.message:'BESU_ACTIVATION_FAILED';
 console.error(n.json({status:'FAILED',code,next:'Preserve state. No process was started; inspect configuration and any retained backup.'}));process.exitCode=1;
});
