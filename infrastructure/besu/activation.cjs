#!/usr/bin/env node
'use strict';
// Environment configuration only. Never starts workers or mutates financial/chain records.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),{parseEnv}=require('node:util'),{randomUUID}=require('node:crypto');
const n=require('./network.cjs'),app=require('./application.cjs');
const config=require('./configuration.cjs'),catalog=require('./demo-catalog.cjs');
const READINESS=['BESU_ACCEPTANCE_ENABLED','BESU_PRIVATE_DEMO_ENABLED','BESU_APPLICATION_API_ENABLED','BESU_OBSERVATION_API_ENABLED'];
const FUNDING=[...READINESS,'BESU_FUNDING_ENABLED','BESU_FUNDING_WORKERS_ENABLED','BESU_WORKERS_ENABLED',
 'BESU_ACCOUNTING_ENABLED','BESU_FUNDING_EVENTS_ENABLED','BESU_ACCOUNTING_WORKERS_ENABLED',
 'BESU_CLOSURE_ENABLED','BESU_CLOSURE_WORKERS_ENABLED','BESU_RECONCILIATION_ENABLED'];
const PROFILES={readiness:READINESS,funding:FUNDING,execution:[...FUNDING,'BESU_WORKER_SUBMISSION_ENABLED'],
 cancellation:['BESU_PRIVATE_DEMO_ENABLED','BESU_APPLICATION_API_ENABLED','BESU_OBSERVATION_API_ENABLED','BESU_ACCOUNTING_ENABLED','BESU_FUNDING_EVENTS_ENABLED',...app.UNSIGNED_FLAGS]};
const ALL_FLAGS=[...app.FLAGS,...app.UNSIGNED_FLAGS];
function requireCancellationComplete(proof){
 if(proof?.servicesStopped!==true||proof.unfinished!==0)n.fail('BESU_CANCELLATION_STOPPED_COMPLETED_WORK_REQUIRED');
}
function cancellationComplete(){
 const stopped=spawnSync('docker',['inspect','--format','{{.State.Running}}','stablecoins-payment-service','stablecoins-blockchain-service','stablecoins-settlement-ledger-service'],{cwd:n.ROOT,encoding:'utf8',windowsHide:true,timeout:15000});
 if(stopped.error||stopped.status!==0||stopped.stdout.trim().split(/\r?\n/).length!==3||stopped.stdout.trim().split(/\r?\n/).some(x=>x!=='false'))n.fail('BESU_CANCELLATION_STOP_SERVICES_BEFORE_PROFILE_EXIT');
 const sql=String.raw`BEGIN READ ONLY;
SELECT json_build_object('unfinished',
 (SELECT count(*) FROM payment_besu_cancellation_request q WHERE NOT EXISTS(
  SELECT 1 FROM payment_besu_cancellation_completed c JOIN payment p ON p.payment_id=q.payment_id
  JOIN payment_besu_cancellation_refund u ON u.execution_id=c.execution_id AND u.request_id=c.request_id
  JOIN besu_cancellation_ledger_ack l ON l.execution_id=c.execution_id AND l.request_id=c.request_id AND l.request_fingerprint=u.request_fingerprint
  JOIN besu_cancellation_release r ON r.execution_id=c.execution_id AND r.request_id=c.request_id AND r.request_fingerprint=u.request_fingerprint
  WHERE c.execution_id=q.execution_id AND p.status='CANCELLED'))
 + (SELECT count(*) FROM payment_outbox_event o WHERE o.status<>'PUBLISHED' AND o.event_type IN
   ('BesuFundingAuthorized','SettlementRecommendationExecuted','BesuCancellationRequested','BesuCancellationApproved','BesuCancellationCompleted')
   AND EXISTS(SELECT 1 FROM payment_besu_cancellation_request q WHERE q.payment_id=o.aggregate_id)));
COMMIT;`;
 const r=spawnSync('docker',['compose','--project-directory',n.ROOT,'-f',path.join(n.ROOT,'docker-compose.yml'),'exec','-T','postgres','sh','-ec','exec psql -X -qAt -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'],{cwd:n.ROOT,input:sql,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:1024*1024});
 if(r.error||r.status!==0)n.fail('BESU_CANCELLATION_EXIT_DATABASE_CHECK_FAILED');
 let proof;try{proof=JSON.parse(r.stdout.trim());}catch{n.fail('BESU_CANCELLATION_EXIT_DATABASE_CHECK_FAILED');}
 return {servicesStopped:true,unfinished:proof.unfinished};
}
function read(file){n.secureFile(file);return fs.readFileSync(file,'utf8');}
function snapshot(deps){
 const file=deps.file||app.ENV,original=read(file),values=parseEnv(original),m=(deps.manifest||n.manifest)();
 for(const flag of app.UNSIGNED_FLAGS)values[flag]??='false';
 for(const flag of ALL_FLAGS)if(!['true','false'].includes(values[flag]))n.fail('EXPLICIT_BESU_BOOLEAN_REQUIRED');
 app.validateCapabilities(values);app.requireIdentity(values,m);
 const state=config.inspect(m,values,{directory:deps.directory||catalog.DIRECTORY,target:deps.target||app.PROPERTIES});
 if(state.kind!=='STAGED_CATALOG')n.fail('STAGED_CATALOG_REQUIRED');
 const profile=Object.keys(PROFILES).find(name=>ALL_FLAGS.every(flag=>values[flag]===String(PROFILES[name].includes(flag))));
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
 if(action==='inspect'?rest.length:!['funding','execution','cancellation'].includes(action)||rest.length!==1||rest[0]!=='--confirm-private-demo')
  n.fail('USAGE_ACTIVATION_INSPECT_OR_FUNDING_EXECUTION_CANCELLATION_CONFIRM_PRIVATE_DEMO');
 let s=snapshot(deps);
 if(action==='inspect')return report(s,'BESU_ACTIVATION_INSPECTED',{liveIdentityChecked:false,catalogDatabaseChecked:false});
 const leavingCancellation=s.profile==='cancellation'&&action!=='cancellation';
 if(action==='cancellation'&&s.profile==='readiness')n.fail('BESU_FUNDING_PROFILE_REQUIRED');
 if(action==='funding'&&s.profile==='execution')n.fail('BESU_ACTIVATION_DOWNGRADE_REQUIRES_REVIEW');
 if(action==='execution'&&s.profile==='readiness')n.fail('BESU_FUNDING_PROFILE_REQUIRED');
 // Share the installer's lock and recheck every protected input after live reads.
 const lock=(deps.target||app.PROPERTIES)+'.configuration.lock';let fd,temporary;
 try{fd=fs.openSync(lock,'wx',0o600);}catch{n.fail('BESU_CONFIGURATION_INSTALL_BUSY');}
 try{
  if(leavingCancellation)requireCancellationComplete(await (deps.checkCancellationComplete||cancellationComplete)());
  const checked=await (deps.check||(()=>catalog.main(['check'])))();
  if(checked.status!=='BESU_CATALOG_CHECKED'||checked.liveIdentityVerified!==true||
   ['customerId','accountId','beneficiaryId','genesisHash','tokenContract'].some(key=>checked[key]!==s.plan[key]))
   n.fail('BESU_ACTIVATION_CATALOG_CHECK_MISMATCH');
  const again=snapshot(deps);
  if(again.original!==s.original||again.properties!==s.properties||JSON.stringify(again.plan)!==JSON.stringify(s.plan)||
   JSON.stringify(again.m)!==JSON.stringify(s.m))n.fail('BESU_CONFIGURATION_CHANGED_DURING_CHECK');
  s=again;
  if(leavingCancellation)requireCancellationComplete(await (deps.checkCancellationComplete||cancellationComplete)());
  if(s.profile===action)return report(s,'BESU_ACTIVATION_ALREADY_CONFIGURED',{liveIdentityChecked:true,catalogDatabaseChecked:true});
  const values={...s.values};for(const flag of ALL_FLAGS)values[flag]=String(PROFILES[action].includes(flag));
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
