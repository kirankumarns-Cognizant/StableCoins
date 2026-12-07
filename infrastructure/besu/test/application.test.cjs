const {test}=require('node:test');
const assert=require('node:assert/strict');
const app=require('../application.cjs');
const {environment}=require('../runtime-context.cjs');
const fixture=()=>({networkId:'besu-local',chainId:20261125,classification:'PRIVATE_DEMO',feeModel:'EXECUTION_ONLY',gasAsset:'BESU_GAS',
 genesisHash:'0x'+'a'.repeat(64),treasury:'0x'+'1'.repeat(40),beneficiary:'0x'+'2'.repeat(40),validators:[3,4,5,6].map(i=>'0x'+String(i).repeat(40)),token:{contract:'0x'+'7'.repeat(40),codeHash:'0x'+'b'.repeat(64)}});
const values=()=>({...environment(fixture()),BESU_APP_PUBLIC_MODE:'testnet',...Object.fromEntries(app.FLAGS.map(k=>[k,'true']))});
test('compose plan preserves the selected public overlay and attaches only the application overlay',()=>{
 const args=app.composeArgs('start',values());assert(args.some(a=>a.endsWith('docker-compose.testnet.yml')));
 assert(args.some(a=>a.endsWith('application.compose.yml')));assert(!args.some(a=>a.endsWith('/besu/compose.yml')));
 assert.deepEqual(args.slice(-app.SERVICES.length),app.SERVICES);
 const mock=app.composeArgs('config',{BESU_APP_PUBLIC_MODE:'mock'});assert(!mock.some(a=>a.endsWith('docker-compose.testnet.yml')));assert.deepEqual(mock.slice(-2),['config','--quiet']);
 assert.throws(()=>app.composeArgs('start',{}));assert.throws(()=>app.composeArgs('down',values()));
});
test('stop preserves infrastructure, chain, volumes and saved transactions',()=>{
 const args=app.composeArgs('stop',values());assert.deepEqual(args.slice(-app.SERVICES.length-1),['stop',...app.SERVICES]);
 for(const forbidden of ['down','-v','--volumes','postgres','localstack','besu-rpc'])assert(!args.includes(forbidden));
});
test('operator file serialization rejects interpolation, newlines and shell fragments',()=>{
 assert.equal(app.serialize({BESU_HOST_FILE:'C:\\safe folder\\wallet.json'}),'BESU_HOST_FILE="C:/safe folder/wallet.json"\n');
 for(const bad of ['line\nsecret','${SECRET}','`command`','quote"'])assert.throws(()=>app.serialize({BESU_HOST_FILE:bad}));
});
test('generated server registry pins both token and native identity without custody material',()=>{
 const text=app.properties(fixture(),'11111111-1111-1111-1111-111111111111');
 assert(text.includes('native-asset.chain.genesis-hash=0x'+'a'.repeat(64)));assert(text.includes('token.symbol=DEMOUSD'));
 assert(!/password|keystore|private-key/i.test(text));assert.throws(()=>app.properties(fixture(),'injected\nsetting=true'));
});
function harness(action,{verifyFailure=false}={}){
 const calls=[],v=values();
 return {calls,deps:{load:()=>v,environment:(v,parent,a)=>app.runtimeEnvironment(v,parent,a,{getuid:()=>1000,getgid:()=>1000}),
  manifest:fixture,configuration:()=>({kind:'STAGED_CATALOG'}),chain:a=>calls.push('chain:'+a),verify:async()=>{calls.push('verify');if(verifyFailure)throw Error('WRONG_CHAIN');},
  run:(args,env)=>calls.push({args,env}),startFrontend:async()=>calls.push('frontend:start'),stopFrontend:async()=>calls.push('frontend:stop')}};
}
test('startup verifies existing chain before application mutation and starts frontend last',async()=>{
 const {calls,deps}=harness();await app.main(['start'],deps);
 assert.equal(calls[0],'chain:start');assert.equal(calls[1],'verify');assert(calls[2].args.includes('--quiet'));assert(calls[3].args.includes('up'));assert.equal(calls[4],'frontend:start');
 const commands=calls.filter(c=>typeof c==='object').flatMap(c=>c.args);
 assert(!commands.includes('deploy'));assert(!commands.includes('init'));
});
test('failed identity prevents starting application workers or frontend',async()=>{
 const {calls,deps}=harness('start',{verifyFailure:true});await assert.rejects(app.main(['start'],deps),/WRONG_CHAIN/);assert.deepEqual(calls,['chain:start','verify']);
});
test('resume suppresses first submission and new reservations in the actual compose environment',async()=>{
 const {calls,deps}=harness();const result=await app.main(['resume'],deps);
 for(const call of calls.filter(c=>typeof c==='object')){assert.equal(call.env.BESU_WORKER_SUBMISSION_ENABLED,'false');assert.equal(call.env.BESU_FUNDING_WORKERS_ENABLED,'false');}
 assert.equal(result.firstSubmissionEnabled,false);
 assert.equal(result.acceptanceCreationEnabled,false);
 for(const call of calls.filter(c=>typeof c==='object'))assert.equal(call.env.BESU_ACCEPTANCE_ENABLED,'false');
});

test('unreviewed worker combinations fail before any chain or application startup',async()=>{
 for(const missing of ['BESU_ACCOUNTING_ENABLED','BESU_FUNDING_EVENTS_ENABLED','BESU_RECONCILIATION_ENABLED',
  'BESU_CLOSURE_ENABLED','BESU_CLOSURE_WORKERS_ENABLED','BESU_PRIVATE_DEMO_ENABLED']){
  const {calls,deps}=harness();deps.load=()=>({...values(),[missing]:'false'});
  await assert.rejects(app.main(['start'],deps),/CAPABILITY_DEPENDENCY_MISSING/);
  assert.deepEqual(calls,[]);
 }
});

test('every retained identity field is checked before chain startup',async()=>{
 for(const key of Object.keys(environment(fixture()))){
  const {calls,deps}=harness();deps.load=()=>({...values(),[key]:'changed'});
  await assert.rejects(app.main(['start'],deps),/APPLICATION_IDENTITY_CHANGED/);
  assert.deepEqual(calls,[]);
 }
});

test('custom configuration and base-only acceptance cannot start workers',async()=>{
 const {calls,deps}=harness();deps.configuration=()=>{throw Error('CUSTOM_CONFIGURATION');};
 await assert.rejects(app.main(['start'],deps),/CUSTOM_CONFIGURATION/);assert.deepEqual(calls,[]);
 deps.configuration=()=>({kind:'BASE'});
 await assert.rejects(app.main(['start'],deps),/STAGED_CATALOG_REQUIRED/);assert.deepEqual(calls,[]);
});

test('old variable files ignore ambient acceptance enablement and never mutate saved gates on resume',()=>{
 const saved=values();delete saved.BESU_ACCEPTANCE_ENABLED;const before=JSON.stringify(saved);
 const env=app.runtimeEnvironment(saved,{BESU_ACCEPTANCE_ENABLED:'true'},'resume',{getuid:()=>1001,getgid:()=>1001});
 assert.equal(env.BESU_ACCEPTANCE_ENABLED,'false');assert.equal(JSON.stringify(saved),before);
});

test('creation and read-only observation can be reviewed without enabling funding or submission',()=>{
 const v={...values(),...Object.fromEntries(app.FLAGS.map(k=>[k,'false']))};
 for(const key of ['BESU_ACCEPTANCE_ENABLED','BESU_APPLICATION_API_ENABLED','BESU_OBSERVATION_API_ENABLED','BESU_PRIVATE_DEMO_ENABLED'])v[key]='true';
 const env=app.runtimeEnvironment(v,{},'start',{getuid:()=>1000,getgid:()=>1000});
 assert.equal(env.BESU_FUNDING_WORKERS_ENABLED,'false');assert.equal(env.BESU_WORKER_SUBMISSION_ENABLED,'false');
});

test('stop remains possible with incompatible worker dependencies',async()=>{
 const {calls,deps}=harness();deps.load=()=>({...values(),BESU_ACCOUNTING_ENABLED:'false'});
 await app.main(['stop'],deps);assert.equal(calls[0],'frontend:stop');assert(calls[1].args.includes('stop'));
});
test('CLI refuses reset, deployment, unknown commands and extra arguments before reading files',async()=>{
 for(const args of [['reset'],['deploy'],['start','--reset'],['prepare']])await assert.rejects(app.main(args,{load:()=>{throw Error('SHOULD_NOT_READ');}}),e=>!e.message.includes('SHOULD_NOT_READ'));
});

test('actual environment enforces explicit booleans, file precedence and non-root Linux identity',()=>{
 const identity={getuid:()=>1001,getgid:()=>1002};const v=values();v.BESU_APPLICATION_API_ENABLED='false';
 const env=app.runtimeEnvironment(v,{BESU_APPLICATION_API_ENABLED:'true',UNRELATED:'retained'},'resume',identity);
 assert.equal(env.BESU_APPLICATION_API_ENABLED,'false');assert.equal(env.BESU_WORKER_SUBMISSION_ENABLED,'false');
 assert.equal(env.BESU_FUNDING_WORKERS_ENABLED,'false');assert.equal(env.BESU_LOCAL_UID,'1001');assert.equal(env.TESTNET_LOCAL_GID,'1002');assert.equal(env.UNRELATED,'retained');
 assert.throws(()=>app.runtimeEnvironment({...v,BESU_APPLICATION_API_ENABLED:'yes'},{},'start',identity));
 assert.throws(()=>app.runtimeEnvironment(v,{},'start',{}));assert.throws(()=>app.runtimeEnvironment(v,{},'start',{getuid:()=>0}));
});
test('unrecognized frontend is preserved while backend workers are still stopped',async()=>{
 const {calls,deps}=harness();deps.stopFrontend=async()=>{throw Error('PORT_OCCUPIED');};
 await assert.rejects(app.main(['stop'],deps),/BACKENDS_STOPPED_FRONTEND_REQUIRES_REVIEW/);
 assert.equal(calls.length,1);assert(calls[0].args.includes('stop'));
});
test('build is explicit and does not start chain, containers or frontend',async()=>{
 const {calls,deps}=harness();await app.main(['build'],deps);assert.equal(calls.length,1);assert(calls[0].args.includes('build'));assert(!calls[0].args.includes('up'));
});

test('protected payment configuration uses the Codespaces owner in the Besu overlay',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const overlay=fs.readFileSync(path.join(__dirname,'../application.compose.yml'),'utf8');
 const payment=overlay.match(/^  payment-service:\r?\n([\s\S]*?)(?=^  [a-z][a-z-]*:|^secrets:)/m)?.[1];
 assert(payment,'payment service must exist in the isolated overlay');
 const user=payment.match(/^    user: "([^"]+)"$/m)?.[1];
 assert(user,'the owner-only configuration reader needs an explicit non-root user');
 for(const mode of ['mock','testnet']){
  const env=app.runtimeEnvironment({...values(),BESU_APP_PUBLIC_MODE:mode},{},'start',{getuid:()=>1001,getgid:()=>1002});
  const resolved=user.replace(/\$\{([A-Z_]+)(?::\?[^}]*)?\}/g,(_,key)=>{assert(env[key],key);return env[key];});
  assert.equal(resolved,'1001:1002');
 }
 assert.match(payment,/BESU_APPLICATION_PROPERTIES[^\n]*:\/app\/config\/besu\.properties:ro/);
});

test('funding transport reaches both producer and consumer in the actual application overlay',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const overlay=fs.readFileSync(path.join(__dirname,'../application.compose.yml'),'utf8');
 for(const name of ['payment-service','settlement-ledger-service']){
  const block=overlay.match(new RegExp('^  '+name+':\\r?\\n([\\s\\S]*?)(?=^  [a-z][a-z-]*:|^secrets:)','m'))?.[1];
  assert(block,name);
  assert(block.includes('BESU_FUNDING_EVENTS_ENABLED: "${BESU_FUNDING_EVENTS_ENABLED:-false}"'),name);
 }
 for(const value of ['true','false']){
  const env=app.runtimeEnvironment({...values(),...Object.fromEntries(app.FLAGS.map(k=>[k,value]))},{},'start',{getuid:()=>1000,getgid:()=>1000});
  assert.equal(env.BESU_FUNDING_EVENTS_ENABLED,value);
 }
});
test('new recovery gates default off despite ambient shell values and cannot coexist with first execution permissions',()=>{
 const identity={getuid:()=>1001,getgid:()=>1001};
 const env=app.runtimeEnvironment(values(),{BESU_UNSIGNED_RECOVERY_ENABLED:'true',BESU_UNSIGNED_RECOVERY_WORKERS_ENABLED:'true'},'resume',identity);
 for(const flag of app.UNSIGNED_FLAGS)assert.equal(env[flag],'false');
 assert.throws(()=>app.runtimeEnvironment({...values(),BESU_UNSIGNED_RECOVERY_ENABLED:'true'}, {},'start',identity),/CANCELLATION_REQUIRES_EXECUTION_DISABLED/);
 const profile=require('../activation.cjs').PROFILES.cancellation;
 const selected={...values(),...Object.fromEntries([...app.FLAGS,...app.UNSIGNED_FLAGS].map(flag=>[flag,String(profile.includes(flag))]))};
 const actual=app.runtimeEnvironment(selected,{},'start',identity);
 assert.equal(actual.BESU_UNSIGNED_RECOVERY_ENABLED,'true');assert.equal(actual.BESU_WORKER_SUBMISSION_ENABLED,'false');assert.equal(actual.BESU_FUNDING_WORKERS_ENABLED,'false');
 const text=require('node:fs').readFileSync(require('node:path').join(__dirname,'../application.compose.yml'),'utf8');
 for(const name of ['payment-service','blockchain-service','settlement-ledger-service']){
  const block=text.match(new RegExp('^  '+name+':\\r?\\n([\\s\\S]*?)(?=^  [a-z][a-z-]*:|^secrets:)','m'))?.[1];
  for(const flag of app.UNSIGNED_FLAGS)assert(block.includes(flag+': "'+'$'+'{'+flag+':-false}"'),name+' '+flag);
 }
});
