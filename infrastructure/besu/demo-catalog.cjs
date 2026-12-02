'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto'),{spawnSync}=require('node:child_process');
const n=require('./network.cjs'),app=require('./application.cjs'),{environment}=require('./runtime-context.cjs');
const DIRECTORY=path.join(n.STATE,'demo-catalog');
const CUSTOMER=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROVIDER='BESU-SIMULATED-PROVIDER';
function fail(code){throw Error(code);}
function digest(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function uuid(value){const h=digest(value);return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
function policy(value){
 const keys=['version','allowedOutcomes','allowedProviderIds','maximumFeeUsd','requiredApprovals'];
 if(!value||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>value[k]===undefined))fail('BESU_BASE_POLICY_REQUIRED');
 if(typeof value.version!=='string'||!/^[-A-Za-z0-9_.:]{1,50}$/.test(value.version))fail('BESU_BASE_POLICY_INVALID');
 const list=(items,accept)=>{if(!Array.isArray(items)||!items.length||items.length>100||items.some(v=>typeof v!=='string'||!accept(v))||new Set(items).size!==items.length)fail('BESU_BASE_POLICY_INVALID');return [...items].sort();};
 const outcomes=list(value.allowedOutcomes,v=>['USDC_WALLET','TOKEN_WALLET','SIMULATED_BANK_USD','SIMULATED_BANK_INR'].includes(v));
 const providers=list(value.allowedProviderIds,v=>/^[A-Za-z0-9][-A-Za-z0-9_.:]{0,99}$/.test(v));
 const fee=String(value.maximumFeeUsd);
 if(!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(fee)||!Number.isInteger(value.requiredApprovals)||value.requiredApprovals<2||value.requiredApprovals>20)fail('BESU_BASE_POLICY_INVALID');
 return {version:value.version,allowedOutcomes:outcomes,allowedProviderIds:providers,maximumFeeUsd:fee,requiredApprovals:value.requiredApprovals};
}
function plan(manifest,customer,snapshot){
 if(typeof customer!=='string'||!CUSTOMER.test(customer)||snapshot?.customerId!==customer)fail('BESU_CATALOG_CUSTOMER_MISMATCH');
 const v=environment(manifest),basePolicy=policy(snapshot.policy);
 if(manifest.token.symbol!==undefined&&manifest.token.symbol!=='DEMOUSD'||manifest.token.decimals!==undefined&&manifest.token.decimals!==6)fail('BESU_CATALOG_TOKEN_MISMATCH');
 const scope=[customer,'besu-local',n.CHAIN_ID,v.BESU_GENESIS_HASH,v.BESU_TOKEN_CONTRACT,v.BESU_TREASURY_ADDRESS];
 const privatePolicy={...basePolicy,version:'besu-catalog-'+digest(basePolicy).slice(0,16),
  allowedOutcomes:[...new Set([...basePolicy.allowedOutcomes,'TOKEN_WALLET'])],
  allowedProviderIds:[...new Set([...basePolicy.allowedProviderIds,PROVIDER])]};
 return {schemaVersion:1,customerId:customer,network:'besu-local',chainId:n.CHAIN_ID,
  genesisHash:v.BESU_GENESIS_HASH,tokenContract:v.BESU_TOKEN_CONTRACT,tokenCodeHash:v.BESU_TOKEN_CODE_HASH,
  token:'DEMOUSD',decimals:6,nativeAsset:'BESU_GAS',treasury:v.BESU_TREASURY_ADDRESS,
  recipient:v.BESU_RECIPIENT_ADDRESS,accountId:uuid([...scope,'account']),
  beneficiaryId:uuid([...scope,'beneficiary',v.BESU_RECIPIENT_ADDRESS]),
  initialSimulatedUsd:'100000.00',basePolicy,privatePolicy};
}
function configuration(manifest,p){
 const base=app.properties(manifest,p.customerId);
 const pinned=base.split('\n').filter(row=>row.startsWith('app.settlement.networks[0].context.'))
  .map(row=>row.replace('app.settlement.networks[0].context.','app.besu.acceptance.expected-context.')).join('\n');
 const root='app.routing.policies['+p.customerId+']',v=p.privatePolicy;
 return base+'\n# Prepared candidate only; original application.properties is preserved.\n'+
  'app.besu.acceptance.enabled=false\napp.besu.acceptance.customer-id='+p.customerId+'\n'+
  'app.besu.acceptance.recipient='+p.recipient+'\n'+
  'app.besu.acceptance.source-account-id='+p.accountId+'\napp.besu.acceptance.beneficiary-id='+p.beneficiaryId+'\n'+pinned+'\n'+
  root+'.version='+v.version+'\n'+
  v.allowedOutcomes.map((o,i)=>root+'.allowed-outcomes['+i+']='+o+'\n').join('')+
  v.allowedProviderIds.map((o,i)=>root+'.allowed-provider-ids['+i+']='+o+'\n').join('')+
  root+'.maximum-fee-usd='+v.maximumFeeUsd+'\n'+root+'.required-approvals='+v.requiredApprovals+'\n';
}
function sql(p,apply){
 if(!CUSTOMER.test(p.customerId)||!CUSTOMER.test(p.accountId)||!CUSTOMER.test(p.beneficiaryId)||n.address(p.recipient)!==p.recipient)fail('BESU_CATALOG_PLAN_INVALID');
 const json="'"+JSON.stringify({customerId:p.customerId,accountId:p.accountId,beneficiaryId:p.beneficiaryId,recipient:p.recipient}).replaceAll("'","''")+"'";
 return fs.readFileSync(path.join(__dirname,'demo-catalog.sql'),'utf8')
  .replaceAll('__CATALOG_JSON__',json).replaceAll('__APPLY__',apply?'true':'false')
  .replace('__READ_ONLY__',apply?'':'SET TRANSACTION READ ONLY;');
}
function writePrepared(directory,manifest,p){
 const docs=[['plan.json',n.json(p)],['application.properties',configuration(manifest,p)]];
 if(fs.existsSync(directory)){const st=fs.lstatSync(directory);if(!st.isDirectory()||st.isSymbolicLink())fail('BESU_CATALOG_DIRECTORY_INVALID');}
 else fs.mkdirSync(directory,{recursive:true,mode:0o700});
 // Validate ALL existing outputs before creating either missing file.
 for(const [name,body] of docs){const file=path.join(directory,name);if(fs.existsSync(file)){n.secureFile(file);if(fs.readFileSync(file,'utf8')!==body)fail('BESU_CATALOG_EXISTING_PLAN_PRESERVED');}}
 for(const [name,body] of docs){const file=path.join(directory,name);if(!fs.existsSync(file))n.write(file,body);}
}
function database(statement){
 const result=spawnSync('docker',['compose','--project-directory',n.ROOT,'-f',path.join(n.ROOT,'docker-compose.yml'),
  'exec','-T','postgres','sh','-ec','exec psql -X -qAt -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'],
  {cwd:n.ROOT,input:statement,encoding:'utf8',shell:false,windowsHide:true,timeout:30000,maxBuffer:1024*1024});
 if(result.error||result.status!==0){
  const code=result.stderr?.match(/BESU_CATALOG_[A-Z_]+/)?.[0];
  fail(code||'BESU_CATALOG_DATABASE_UNAVAILABLE');
 }
 const rows=result.stdout.trim().split(/\r?\n/).filter(Boolean);
 let value;try{value=JSON.parse(rows.at(-1));}catch{fail('BESU_CATALOG_DATABASE_RESPONSE_INVALID');}
 if(value.status!=='BESU_CATALOG_MATCHES')fail('BESU_CATALOG_DATABASE_RESPONSE_INVALID');
 return value;
}
async function main(args,deps={}){
 const [action,...rest]=args;
 if(!['prepare','apply','check'].includes(action)||(action==='prepare'?rest.length!==2:rest.length!==0))fail('USAGE_CATALOG_PREPARE_CUSTOMER_SNAPSHOT_OR_APPLY_CHECK');
 if(action==='prepare'&&!CUSTOMER.test(rest[0]))fail('BESU_CATALOG_CUSTOMER_MISMATCH');
 const m=(deps.manifest||n.manifest)(),directory=deps.directory||DIRECTORY;
 let p;
 if(action==='prepare'){
  const [customer,file]=rest;
  if(!CUSTOMER.test(customer))fail('BESU_CATALOG_CUSTOMER_MISMATCH');
  (deps.secureFile||n.secureFile)(file);
  let snapshot;try{snapshot=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fail('BESU_CATALOG_SNAPSHOT_INVALID');}
  p=plan(m,customer,snapshot);writePrepared(directory,m,p);
 }else{
  p=prepared(m,directory,deps.secureFile||n.secureFile);
  // Live check precedes every DB interaction; no wallet/password or submission operation.
  await (deps.verify||n.tokenIdentity)(m,n.rpcClient());
  const observed=(deps.database||database)(sql(p,action==='apply'));
  if(observed.customerId!==p.customerId||observed.accountId!==p.accountId||observed.beneficiaryId!==p.beneficiaryId
    ||!/^\d+\.\d{2}$/.test(observed.simulatedUsdBalance))fail('BESU_CATALOG_DATABASE_RESPONSE_INVALID');
  return {...summary(p,action),database:observed,liveIdentityVerified:true};
 }
 return summary(p,action);
}
function prepared(m,directory=DIRECTORY,secureFile=n.secureFile){
 const file=path.join(directory,'plan.json');secureFile(file);
 let saved;try{saved=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fail('BESU_CATALOG_PLAN_INVALID');}
 const p=plan(m,saved.customerId,{customerId:saved.customerId,policy:saved.basePolicy});
 if(JSON.stringify(p)!==JSON.stringify(saved))fail('BESU_CATALOG_PINNED_PLAN_CHANGED');
 const config=path.join(directory,'application.properties');secureFile(config);
 if(fs.readFileSync(config,'utf8')!==configuration(m,p))fail('BESU_CATALOG_CONFIG_CHANGED');
 return p;
}
function summary(p,action){
 return {status:'BESU_CATALOG_'+(action==='prepare'?'PREPARED':action==='apply'?'APPLIED':'CHECKED'),
  customerId:p.customerId,accountId:p.accountId,beneficiaryId:p.beneficiaryId,
  network:p.network,chainId:p.chainId,genesisHash:p.genesisHash,tokenContract:p.tokenContract,
  token:p.token,decimals:p.decimals,nativeAsset:p.nativeAsset,treasury:p.treasury,recipient:p.recipient,
  privatePaymentsEnabled:false,transactionSubmitted:false,configurationInstalled:false};
}
if(require.main===module)main(process.argv.slice(2)).then(r=>console.log(n.json(r))).catch(error=>{
 const code=/^[A-Z][A-Z0-9_]{1,120}$/.test(String(error.message))?error.message:'BESU_CATALOG_OPERATION_FAILED';
 console.error(n.json({status:'FAILED',code,next:'Preserve existing configuration, catalog and wallets; no reset or automatic top-up.'}));process.exitCode=1;
});
module.exports={DIRECTORY,plan,policy,configuration,sql,writePrepared,prepared,main};
