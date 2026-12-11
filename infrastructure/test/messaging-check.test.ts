import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { MESSAGING_ROUTES, messagingRuleName } from '../lib/testing-messaging-contract';
const revision='a'.repeat(40),bus='stablecoins-testing-payment-bus';
const queueUrl='https://sqs.us-west-2.amazonaws.com/640237069320/stablecoins-testing-messaging-check-queue';
const queueArn='arn:aws:sqs:us-west-2:640237069320:stablecoins-testing-messaging-check-queue';
const ruleArn=`arn:aws:events:us-west-2:640237069320:rule/${bus}/stablecoins-testing-messaging-check`;
function fixture(bad=''){
 const calls:string[][]=[];const module={exports:{} as any};let record:any=null;
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../scripts/messaging-check.cjs'),'utf8'),{module,require,process:{argv:[]},console});
 const store={read:()=>record,create:(r:any)=>{if(record)return false;record=r;return true;},save:(r:any)=>{record=r;}};
 function execute(args:string[]):any{
  calls.push(args);const operation=args.slice(0,2).join(' ');
  if(operation==='sts get-caller-identity')return {Account:bad==='account'?'other':'640237069320'};
  if(operation==='cloudformation describe-stacks')return {Stacks:[{StackStatus:'CREATE_COMPLETE',Outputs:Object.entries({SourceRevision:bad==='revision'?'wrong':revision,MessagingContract:'stablecoins-testing-messaging-v1',EventBusName:bus,ProbeQueueUrl:queueUrl}).map(([OutputKey,OutputValue])=>({OutputKey,OutputValue}))}]};
  if(operation==='events describe-event-bus')return {Name:bus,Arn:`arn:aws:events:us-west-2:640237069320:event-bus/${bus}`};
  if(operation==='events list-rules')return {Rules:MESSAGING_ROUTES.map(r=>({Name:messagingRuleName(r.id),State:'ENABLED',EventPattern:JSON.stringify({source:[bad==='isolation'&&r.id==='payment-created'?'stablecoins.infrastructure-check':r.source],'detail-type':r.types})}))};
  if(operation==='events list-targets-by-rule')return {Targets:[{Arn:bad==='target'?'other':queueArn,InputPath:'$.detail',DeadLetterConfig:{Arn:'arn:aws:sqs:us-west-2:640237069320:stablecoins-testing-eventbridge-delivery-dlq'}}]};
  if(operation==='sqs get-queue-attributes')return {Attributes:{QueueArn:queueArn,SqsManagedSseEnabled:'true',RedrivePolicy:JSON.stringify({maxReceiveCount:3,deadLetterTargetArn:'arn:aws:sqs:us-west-2:640237069320:stablecoins-testing-messaging-check-dlq'}),Policy:JSON.stringify({Statement:[{Effect:'Deny',Principal:'*',Action:'sqs:*',Resource:queueArn,Condition:{Bool:{'aws:SecureTransport':'false'}}},{Effect:'Allow',Principal:{Service:'events.amazonaws.com'},Action:'sqs:SendMessage',Resource:queueArn,Condition:{ArnEquals:{'aws:SourceArn':[ruleArn]},StringEquals:{'aws:SourceAccount':'640237069320'}}}]})}};
  if(operation==='events put-events'){if(bad==='ambiguous')throw Object.assign(Error('private-response'),{status:1});return {FailedEntryCount:0,Entries:[{EventId:'event-bridge-id'}]};}
  if(operation==='sqs receive-message')return {Messages:bad==='ambiguous'?[]:[{Body:JSON.stringify({diagnosticSchema:'stablecoins-infrastructure-check-v1',probeId:bad==='unrelated'?'other':record.probeId}),ReceiptHandle:'probe-receipt'}]};
  if(operation==='sqs delete-message')return {};
  throw Error('UNEXPECTED_CALL');
 }
 return {calls,execute,store,inspect:()=>module.exports.inspect(revision,execute),probe:()=>module.exports.probe(revision,'first',execute,store)};
}
test('inspection is metadata-only',()=>{
 const f=fixture();expect(f.inspect().mutations).toBe(false);
 expect(f.calls.some(a=>['put-events','receive-message','delete-message'].includes(a[1]))).toBe(false);
});
test('probe round-trip publishes no domain event and rerun does not resubmit',()=>{
 const f=fixture();expect(f.probe().status).toBe('MESSAGING_PROBE_PASSED');expect(f.probe().reused).toBe(true);
 const put=f.calls.filter(a=>a[1]==='put-events');expect(put).toHaveLength(1);
 const entry=JSON.parse(put[0][put[0].indexOf('--entries')+1])[0];
 expect(entry.Source).toBe('stablecoins.infrastructure-check');expect(entry.DetailType).toBe('InfrastructureConnectivityCheck');
 expect(Object.keys(JSON.parse(entry.Detail)).sort()).toEqual(['createdAt','diagnosticSchema','probeId']);
 const deletes=f.calls.filter(a=>a[1]==='delete-message');expect(deletes).toHaveLength(1);expect(deletes[0]).toContain(queueUrl);
});
test.each(['account','revision','isolation','target'])('refuses %s drift before publishing',bad=>{
 const f=fixture(bad);expect(()=>f.probe()).toThrow();expect(f.calls.some(a=>a[1]==='put-events')).toBe(false);
});
test('ambiguous publish failure preserves intent and never auto-resubmits',()=>{
 const f=fixture('ambiguous');expect(()=>f.probe()).toThrow();expect(f.probe().status).toBe('MESSAGING_PROBE_WAITING_FOR_DELIVERY');
 expect(f.calls.filter(a=>a[1]==='put-events')).toHaveLength(1);
});
test('unrelated messages are not acknowledged',()=>{
 const f=fixture('unrelated');expect(f.probe().status).toBe('MESSAGING_PROBE_WAITING_FOR_DELIVERY');
 expect(f.calls.some(a=>a[1]==='delete-message')).toBe(false);
});

test('CLI transport accepts empty successful DeleteMessage output',()=>{
 const f=fixture();const module={exports:{} as any};
 const transport={execFileSync:(_command:string,args:string[])=>{
  const response=f.execute(args);return args[1]==='delete-message'?'':JSON.stringify(response);
 }};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../scripts/messaging-check.cjs'),'utf8'),{
  module,require:(name:string)=>name==='node:child_process'?transport:require(name),process:{argv:[]},console,
 });
 expect(module.exports.probe(revision,'first',undefined,f.store).status).toBe('MESSAGING_PROBE_PASSED');
});
