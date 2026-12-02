'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const n=require('./network.cjs'),app=require('./application.cjs'),catalog=require('./demo-catalog.cjs');

// Installation only: no enable action, Compose startup, signing or submission.
function stagedProperties(m,p){
 return catalog.configuration(m,p).replace('app.besu.acceptance.enabled=false\n',
  'app.besu.acceptance.enabled=${BESU_ACCEPTANCE_ENABLED:false}\n');
}
function read(file){n.secureFile(file);return fs.readFileSync(file,'utf8');}
function inspect(m,values,{directory=catalog.DIRECTORY,target=app.PROPERTIES}={}){
 app.requireIdentity(values,m);
 const p=catalog.prepared(m,directory);
 if(values.BESU_CUSTOMER_ID!==p.customerId
  ||path.resolve(values.BESU_APPLICATION_PROPERTIES||'.')!==path.resolve(target)
  ||!['mock','testnet'].includes(values.BESU_APP_PUBLIC_MODE))n.fail('BESU_CONFIGURATION_SCOPE_CHANGED');
 const body=read(target),base=app.properties(m,p.customerId),candidate=catalog.configuration(m,p),staged=stagedProperties(m,p);
 const kind=body===staged?'STAGED_CATALOG':body===base?'BASE':body===candidate?'DISABLED_CATALOG':null;
 if(!kind)n.fail('BESU_CUSTOM_APPLICATION_CONFIGURATION_PRESERVED');
 return {p,body,base,candidate,staged,kind};
}
function installed(m,values){
 // Existing base configurations still work without a catalog while acceptance is disabled.
 const body=read(app.PROPERTIES),base=app.properties(m,values.BESU_CUSTOMER_ID);
 if(body===base)return {kind:'BASE'};
 return {kind:inspect(m,values).kind};
}
function requireDisabled(values){
 for(const flag of app.FLAGS)
  if((values[flag]??(flag==='BESU_ACCEPTANCE_ENABLED'?'false':undefined))!=='false')
   n.fail('BESU_CONFIGURATION_INSTALL_REQUIRES_DISABLED_CAPABILITIES');
}
function summary(state,action){
 return {status:'BESU_CONFIGURATION_'+action,kind:state.kind,customerId:state.p.customerId,
  configurationSha256:createHash('sha256').update(state.body).digest('hex'),
  configurationInstalled:state.kind==='STAGED_CATALOG',acceptanceEnabled:false,
  executionEnabled:false,transactionSubmitted:false};
}
async function main(args,deps={}){
 const [action,...rest]=args;
 if(action==='inspect'?rest.length!==0:action!=='install'||rest.length!==1||rest[0]!=='--confirm-disabled-configuration')
  n.fail('USAGE_CONFIGURATION_INSPECT_OR_INSTALL_CONFIRM_DISABLED_CONFIGURATION');
 const m=(deps.manifest||n.manifest)(),values=(deps.values||app.load)();
 requireDisabled(values);
 const locations={directory:deps.directory||catalog.DIRECTORY,target:deps.target||app.PROPERTIES};
 let state=inspect(m,values,locations);
 if(action==='inspect')return {...summary(state,'INSPECTED'),liveIdentityChecked:false,catalogDatabaseChecked:false};
 const lock=locations.target+'.configuration.lock';let fd;
 try{fd=fs.openSync(lock,'wx',0o600);}catch{n.fail('BESU_CONFIGURATION_INSTALL_BUSY');}
 let temporary;
 try{
  const checked=await (deps.check||(()=>catalog.main(['check'])))();
  if(checked.status!=='BESU_CATALOG_CHECKED'||checked.liveIdentityVerified!==true
   ||checked.customerId!==state.p.customerId||checked.accountId!==state.p.accountId
   ||checked.beneficiaryId!==state.p.beneficiaryId||checked.genesisHash!==state.p.genesisHash
   ||checked.tokenContract!==state.p.tokenContract)n.fail('BESU_CONFIGURATION_CATALOG_CHECK_MISMATCH');
  // Re-read all inputs after the asynchronous live check and before a file mutation.
  const again=inspect((deps.manifest||n.manifest)(),(deps.values||app.load)(),locations);
  requireDisabled((deps.values||app.load)());
  if(JSON.stringify(again.p)!==JSON.stringify(state.p)||again.body!==state.body)
   n.fail('BESU_CONFIGURATION_CHANGED_DURING_CHECK');
  state=again;
  const backup=locations.target+'.before-besu-catalog';
  if(fs.existsSync(backup)){
   const original=read(backup);
   if(original!==state.base&&original!==state.candidate)n.fail('BESU_CONFIGURATION_BACKUP_CONFLICT');
  }else{
   if(state.kind==='STAGED_CATALOG')n.fail('BESU_CONFIGURATION_BACKUP_REQUIRED');
   n.write(backup,state.body);
  }
  if(state.kind!=='STAGED_CATALOG'){
   temporary=locations.target+'.'+randomUUID()+'.tmp';n.write(temporary,state.staged);
   if(read(locations.target)!==state.body)n.fail('BESU_CONFIGURATION_CHANGED_DURING_CHECK');
   fs.renameSync(temporary,locations.target);temporary=undefined;
  }
  return {...summary({...state,body:state.staged,kind:'STAGED_CATALOG'},'INSTALLED'),
   liveIdentityChecked:true,catalogDatabaseChecked:true};
 }finally{
  if(temporary&&fs.existsSync(temporary))fs.unlinkSync(temporary);
  fs.closeSync(fd);fs.unlinkSync(lock);
 }
}
if(require.main===module)main(process.argv.slice(2)).then(r=>console.log(n.json(r))).catch(error=>{
 const code=/^[A-Z][A-Z0-9_]{1,120}$/.test(String(error.message))?error.message:'BESU_CONFIGURATION_OPERATION_FAILED';
 console.error(n.json({status:'FAILED',code,next:'Preserve configuration and backup; no capabilities were enabled or processes started.'}));process.exitCode=1;
});
module.exports={stagedProperties,inspect,installed,requireDisabled,main};
