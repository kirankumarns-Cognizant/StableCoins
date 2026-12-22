#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'../../..');
const expected=[['payment-service','IssuerCustomerSetupIT',4],['payment-service','IssuancePersistenceIT',16],['settlement-ledger-service','IssuerLedgerPersistenceIT',9],['compliance-quote-service','IssuerScreeningPersistenceIT',3],['reconciliation-service','IssuerRefundReconciliationIT',5],['payment-service','BesuCancellationPersistenceIT',5],['blockchain-service','BesuLiquidityPersistenceIT',29],['settlement-ledger-service','BesuCancellationAccountingPersistenceIT',3]];
const unitExpected=[['platform-flow','IssuerContractTest',7],['platform-flow','IssuerRuntimePolicyTest',4],['platform-flow','IssuerRecoveryTest',6],['blockchain-service','AwsIssuerSigningServiceTest',6],['payment-service','IssuerAccessSecurityTest',8]];
function commands(managed=false){const list = [
 ['npm',['--prefix','infrastructure/besu','ci','--ignore-scripts','--no-fund']],
 ['npm',['--prefix','infrastructure/besu','test']],
 ['npm',['--prefix','infrastructure/besu/issuer','ci','--ignore-scripts','--no-fund']],
 ['npm',['--prefix','infrastructure/besu/issuer','test']],
 ['npm',['--prefix','infrastructure/besu/issuer','audit']],
 ['npm',['--prefix','frontend','ci','--ignore-scripts','--no-fund']],
 ['npm',['--prefix','frontend','test']],['npm',['--prefix','frontend','run','build']],
 [path.join(ROOT,'services/mvnw'),['-f','services/pom.xml','-pl','payment-service,compliance-quote-service,blockchain-service,settlement-ledger-service,reconciliation-service','-am','-Dtest=Issuer*Test,AwsIssuerSigningServiceTest,CustomerAndServiceAccessTest,PaymentAccessSecurityTest,AccessTokenValidationTest,MessagingConnectionTest,BesuFundingTransportTest','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test='+expected.map(x=>x[1]).join(','),'-Dfailsafe.failIfNoSpecifiedTests=false','verify']]
 ];return managed ? list.filter(([cmd,args])=>!(cmd==='npm'&&args.includes('frontend'))) : list;}
function counts(xml){const header=xml.match(/<testsuite\b[^>]*>/)?.[0];assert.ok(header,'Missing testsuite header');const result={};for(const key of ['tests','failures','errors','skipped']){const value=header.match(new RegExp('\\b'+key+'="(\\d+)"'))?.[1];assert.notEqual(value,undefined,'Missing '+key);result[key]=Number(value);}return result;}
function verifyReports(root,started,suites=expected,kind='failsafe'){return suites.map(([module,name,minimum])=>{
 const dir=path.join(root,'services',module,'target/'+kind+'-reports');const matches=fs.readdirSync(dir).filter(f=>f.startsWith('TEST-')&&f.endsWith('.'+name+'.xml'));assert.equal(matches.length,1,name+': report count');const file=path.join(dir,matches[0]);assert.ok(fs.statSync(file).mtimeMs>=started-1000,name+': stale report');const result=counts(fs.readFileSync(file,'utf8'));assert.ok(result.tests>=minimum,name+': insufficient tests');for(const key of ['failures','errors','skipped'])assert.equal(result[key],0,name+': '+key);return {name,...result};
 });}
function main(args){
 if(new Set(args).size!==args.length||args.some(arg=>!['--plan','--managed'].includes(arg)))throw Error('ISSUER_VALIDATION_USAGE');
 const managed=args.includes('--managed');
 if(args.includes('--plan'))return {status:'ISSUER_VALIDATION_PLAN',financialOperations:false,retainedStateChanged:false,commands:commands(managed)};
 if(process.platform!=='linux')throw Error('ISSUER_VALIDATION_REQUIRES_LINUX_DOCKER');
 const java=spawnSync('java',['-version'],{encoding:'utf8',shell:false});if(java.status!==0||!/(?:openjdk|java) version "21[."]/i.test(java.stdout+java.stderr))throw Error('ISSUER_VALIDATION_JAVA_21_REQUIRED');
 const docker=spawnSync('docker',['info','--format','{{.ServerVersion}}'],{encoding:'utf8',shell:false});if(docker.status!==0)throw Error('ISSUER_VALIDATION_DOCKER_REQUIRED');
 const started=Date.now();const env={...process.env,BESU_ISSUER_SUBMISSION_ENABLED:'false'};
 for(const [cmd,args] of commands(managed)){console.log('VALIDATING '+path.basename(cmd)+' '+args.join(' '));const result=spawnSync(cmd,args,{cwd:ROOT,env,stdio:'inherit',shell:false});if(result.error||result.status!==0)throw Error('ISSUER_VALIDATION_STEP_FAILED');}
 const suites=verifyReports(ROOT,started),unitSuites=verifyReports(ROOT,started,unitExpected,'surefire');const report={status:'ISSUER_DISPOSABLE_VALIDATION_PASSED',startedAt:new Date(started).toISOString(),finishedAt:new Date().toISOString(),financialOperations:false,retainedChainAcceptance:'NOT_RUN',suites,unitSuites};
 const directory=path.join(ROOT,'.local/validation');fs.mkdirSync(directory,{recursive:true});const file=path.join(directory,'issuer-batch-'+started+'.json');fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});return {...report,report:file};
}
module.exports={commands,counts,verifyReports,main};
if(require.main===module)try{console.log(JSON.stringify(main(process.argv.slice(2)),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
