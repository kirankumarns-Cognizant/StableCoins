'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const ACCOUNT='640237069320',REGION='us-west-2',BUS='stablecoins-testing-payment-bus';
const CONTRACT='stablecoins-testing-messaging-v1',SOURCE='stablecoins.infrastructure-check',TYPE='InfrastructureConnectivityCheck';
const QUEUE='stablecoins-testing-messaging-check-queue';
const URL=`https://sqs.${REGION}.amazonaws.com/${ACCOUNT}/${QUEUE}`;
const ARN=`arn:aws:sqs:${REGION}:${ACCOUNT}:${QUEUE}`;
const RULE='stablecoins-testing-messaging-check';
const RULE_ARN=`arn:aws:events:${REGION}:${ACCOUNT}:rule/${BUS}/${RULE}`;
const SCHEMA='stablecoins-infrastructure-check-v1';
function command(args){const output=execFileSync('aws',[...args,'--region',REGION,'--output','json','--no-cli-pager'],{encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe']});return output.trim()?JSON.parse(output):{};}
function requireValue(ok,code){if(!ok)throw Error(code);}
function inspect(revision,execute=command){
 requireValue(/^[a-f0-9]{40}$/.test(revision||''),'MESSAGING_EXACT_REVISION_REQUIRED');
 requireValue(execute(['sts','get-caller-identity']).Account===ACCOUNT,'MESSAGING_ACCOUNT_MISMATCH');
 const stack=execute(['cloudformation','describe-stacks','--stack-name','StableCoinsTestMessaging']).Stacks?.[0];
 requireValue(['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(stack?.StackStatus),'MESSAGING_STACK_NOT_READY');
 const output=Object.fromEntries((stack.Outputs||[]).map(o=>[o.OutputKey,o.OutputValue]));
 requireValue(output.SourceRevision===revision&&output.MessagingContract===CONTRACT,'MESSAGING_STACK_REVISION_MISMATCH');
 requireValue(output.EventBusName===BUS&&output.ProbeQueueUrl===URL,'MESSAGING_BINDING_MISMATCH');
 const bus=execute(['events','describe-event-bus','--name',BUS]);
 requireValue(bus.Name===BUS&&bus.Arn===`arn:aws:events:${REGION}:${ACCOUNT}:event-bus/${BUS}`,'MESSAGING_BUS_MISMATCH');
 const rules=execute(['events','list-rules','--event-bus-name',BUS]).Rules||[];
 requireValue(rules.length===16,'MESSAGING_RULE_INVENTORY_MISMATCH');
 let probeRules=0;
 for(const rule of rules){
  const pattern=JSON.parse(rule.EventPattern||'{}');
  requireValue(rule.State==='ENABLED'&&Array.isArray(pattern.source)&&pattern.source.length===1&&
   Array.isArray(pattern['detail-type'])&&pattern['detail-type'].length>0,'MESSAGING_RULE_PATTERN_MISMATCH');
  if(rule.Name===RULE){
   requireValue(pattern.source[0]===SOURCE&&JSON.stringify(pattern['detail-type'])===JSON.stringify([TYPE]),'MESSAGING_PROBE_RULE_MISMATCH');probeRules++;
  }else requireValue(['stablecoins.payment-service','stablecoins.compliance-quote-service','stablecoins.blockchain-service'].includes(pattern.source[0])&&
   pattern['detail-type'].every(t=>typeof t==='string'&&!t.startsWith('Infrastructure')),'MESSAGING_PROBE_ISOLATION_FAILED');
 }
 requireValue(probeRules===1,'MESSAGING_PROBE_RULE_MISSING');
 const targets=execute(['events','list-targets-by-rule','--event-bus-name',BUS,'--rule',RULE]).Targets||[];
 requireValue(targets.length===1&&targets[0].Arn===ARN&&targets[0].InputPath==='$.detail'&&!targets[0].RoleArn&&
  targets[0].DeadLetterConfig?.Arn===`arn:aws:sqs:${REGION}:${ACCOUNT}:stablecoins-testing-eventbridge-delivery-dlq`,'MESSAGING_PROBE_TARGET_MISMATCH');
 const attrs=execute(['sqs','get-queue-attributes','--queue-url',URL,'--attribute-names','QueueArn','Policy','SqsManagedSseEnabled','RedrivePolicy']).Attributes||{};
 const policy=JSON.parse(attrs.Policy||'{}'),redrive=JSON.parse(attrs.RedrivePolicy||'{}');
 const allows=(policy.Statement||[]).filter(s=>s.Effect==='Allow');
 requireValue((policy.Statement||[]).some(s=>s.Effect==='Deny'&&s.Principal==='*'&&s.Action==='sqs:*'&&
  String(s.Condition?.Bool?.['aws:SecureTransport'])==='false'),'MESSAGING_PROBE_TLS_POLICY_MISSING');
 requireValue(attrs.QueueArn===ARN&&attrs.SqsManagedSseEnabled==='true'&&Number(redrive.maxReceiveCount)===3&&
  redrive.deadLetterTargetArn===`arn:aws:sqs:${REGION}:${ACCOUNT}:stablecoins-testing-messaging-check-dlq`,'MESSAGING_PROBE_QUEUE_MISMATCH');
 const allowedRules=allows[0]?.Condition?.ArnEquals?.['aws:SourceArn'];
 requireValue(allows.length===1&&allows[0].Principal?.Service==='events.amazonaws.com'&&allows[0].Action==='sqs:SendMessage'&&
  allows[0].Resource===ARN&&JSON.stringify(Array.isArray(allowedRules)?allowedRules:[allowedRules])===JSON.stringify([RULE_ARN])&&
  allows[0].Condition?.StringEquals?.['aws:SourceAccount']===ACCOUNT,'MESSAGING_PROBE_POLICY_MISMATCH');
 return {status:'MESSAGING_PROBE_PATH_INSPECTED',revision,bus:BUS,queueUrl:URL,mutations:false};
}
function diskStore(file){return {
 read(){try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}},
 create(record){try{fs.writeFileSync(file,JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});return true;}catch(e){if(e.code==='EEXIST')return false;throw e;}},
 save(record){fs.writeFileSync(file,JSON.stringify(record,null,2)+'\n',{mode:0o600});},
};}
function probe(revision,attempt,execute=command,store){
 requireValue(/^[a-z0-9-]{1,32}$/.test(attempt||''),'MESSAGING_EXPLICIT_PROBE_ATTEMPT_REQUIRED');
 inspect(revision,execute);
 store=store||diskStore(path.join(os.homedir(),`.stablecoins-messaging-${revision.slice(0,12)}-${attempt}.json`));
 let record=store.read(),fresh=false;
 if(!record){
  const candidate={revision,attempt,probeId:crypto.randomUUID(),phase:'SEND_INTENT_RECORDED',createdAt:new Date().toISOString()};
  fresh=store.create(candidate);record=fresh?candidate:store.read();
 }
 requireValue(record?.revision===revision&&record?.attempt===attempt&&/^[a-f0-9-]{36}$/.test(record?.probeId||''),'MESSAGING_PROBE_RECORD_MISMATCH');
 if(record.phase==='PASSED')return {status:'MESSAGING_PROBE_PASSED',probeId:record.probeId,revision,reused:true};
 if(fresh){
  // Intent is persisted before PutEvents. An ambiguous API failure is never auto-resubmitted.
  const detail={diagnosticSchema:SCHEMA,probeId:record.probeId,createdAt:record.createdAt};
  const response=execute(['events','put-events','--entries',JSON.stringify([{EventBusName:BUS,Source:SOURCE,DetailType:TYPE,Detail:JSON.stringify(detail)}])]);
  requireValue(response.FailedEntryCount===0&&response.Entries?.[0]?.EventId,'MESSAGING_PROBE_SEND_NOT_CONFIRMED');
  record={...record,phase:'SUBMITTED',eventBridgeEventId:response.Entries[0].EventId};store.save(record);
 }
 const messages=execute(['sqs','receive-message','--queue-url',URL,'--wait-time-seconds','10','--max-number-of-messages','10','--visibility-timeout','30']).Messages||[];
 for(const message of messages){
  let detail;try{detail=JSON.parse(message.Body);}catch{continue;}
  if(detail.diagnosticSchema!==SCHEMA||detail.probeId!==record.probeId)continue;
  requireValue(typeof message.ReceiptHandle==='string'&&message.ReceiptHandle.length>0,'MESSAGING_PROBE_RECEIPT_MISSING');
  execute(['sqs','delete-message','--queue-url',URL,'--receipt-handle',message.ReceiptHandle]);
  store.save({...record,phase:'PASSED',receivedAt:new Date().toISOString()});
  return {status:'MESSAGING_PROBE_PASSED',probeId:record.probeId,revision,reused:!fresh};
 }
 return {status:'MESSAGING_PROBE_WAITING_FOR_DELIVERY',probeId:record.probeId,revision,resubmit:false};
}
module.exports={inspect,probe};
if(require.main===module){try{
 const [mode,revision,attempt,...extra]=process.argv.slice(2);
 requireValue(extra.length===0&&['inspect','probe'].includes(mode)&&!(mode==='inspect'&&attempt),'MESSAGING_COMMAND_INVALID');
 console.log(JSON.stringify(mode==='inspect'?inspect(revision):probe(revision,attempt),null,2));
}catch(error){console.error(JSON.stringify({status:'MESSAGING_NOT_CONFIRMED',code:error.status?'AWS_COMMAND_FAILED':/^[A-Z0-9_]+$/.test(error.message||'')?error.message:'INSPECT_COMMAND_FAILURE'}));process.exitCode=1;}}
