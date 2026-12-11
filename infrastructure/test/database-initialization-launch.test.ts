
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
const revision='a'.repeat(40),digest='sha256:'+'b'.repeat(64),arn='arn:aws:ecs:us-west-2:640237069320:task-definition/stablecoins-testing-database-initialization:1';
function fixture(bad='') {
 const calls:any[]=[]; const module={exports:{} as any};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../scripts/database-initialization.cjs'),'utf8'),{module,require,process:{argv:[]},console});
 function execute(cmd:string,args:string[]) {
  calls.push({cmd,args});if(cmd==='git')return revision;
  const op=args.slice(0,2).join(' ');
  const responses:any={
   'sts get-caller-identity':{Account:bad==='account'?'other':'640237069320'},
   'cloudformation describe-stacks':{Stacks:[{StackStatus:'CREATE_COMPLETE',Outputs:[{OutputKey:'SourceRevision',OutputValue:revision},{OutputKey:'ImageDigest',OutputValue:digest},{OutputKey:'TaskDefinitionArn',OutputValue:arn}]}]},
   'ecr describe-images':{imageDetails:[{imageDigest:bad==='digest'?'wrong':digest}]},
   'ecs describe-task-definition':{taskDefinition:{taskRoleArn:'arn:aws:iam::640237069320:role/stablecoins-testing-migration-task',executionRoleArn:'arn:aws:iam::640237069320:role/stablecoins-testing-migration-execution',networkMode:'awsvpc',containerDefinitions:[{name:'database-initialization',image:'640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/payment-service@'+digest,entryPoint:['-Dloader.main=com.cognizant.stablecoins.payment.bootstrap.DatabaseInitialization'],environment:[{name:'SOURCE_REVISION',value:revision}]}]}},
   'ecs list-tasks':{taskArns:bad==='active'?['existing']:[]},
   'ecs run-task':{tasks:[{taskArn:'test-task'}],failures:[]},
  };
  if(!responses[op])throw Error('UNEXPECTED_CALL '+op);return JSON.stringify(responses[op]);
 }
 return {run:(mode='apply')=>module.exports.start(mode,revision,'first',execute),calls};
}
test('requests exactly one private Fargate task with explicit mode and stable idempotency token',()=>{
 const f=fixture();expect(f.run().taskArn).toBe('test-task');const calls=f.calls.filter(c=>c.args[0]==='ecs'&&c.args[1]==='run-task');expect(calls).toHaveLength(1);
 const a=calls[0].args;const value=(key:string)=>a[a.indexOf(key)+1];
 expect(value('--count')).toBe('1');expect(value('--platform-version')).toBe('1.4.0');
 const network=JSON.parse(value('--network-configuration')).awsvpcConfiguration;
 expect(network.assignPublicIp).toBe('DISABLED');expect(network.securityGroups).toEqual(['sg-0681732a6d783a9e0']);
 expect(JSON.parse(value('--overrides')).containerOverrides[0].environment).toEqual([{name:'DB_INIT_MODE',value:'apply'}]);
 expect(value('--client-token')).toMatch(/^[a-f0-9]{64}$/);
});
test.each(['account','digest','active'])('refuses %s drift before launching',bad=>{
 const f=fixture(bad);expect(()=>f.run()).toThrow();expect(f.calls.some(c=>c.args[1]==='run-task')).toBe(false);
});
test('rejects ambiguous mode before any command',()=>{const f=fixture();expect(()=>f.run('auto')).toThrow('EXPLICIT_MODE_REVISION_ATTEMPT_REQUIRED');expect(f.calls).toHaveLength(0);});

test('network-only launch selects a credential-free argument and preserves safe fallback mode and private networking',()=>{
 const f=fixture();expect(f.run('network-check').mode).toBe('network-check');
 const call=f.calls.find(c=>c.args[0]==='ecs'&&c.args[1]==='run-task');
 const value=(key:string)=>call.args[call.args.indexOf(key)+1];
 expect(JSON.parse(value('--overrides')).containerOverrides).toEqual([{name:'database-initialization',environment:[{name:'DB_INIT_MODE',value:'verify'}],command:['network-check']}]);
 const network=JSON.parse(value('--network-configuration')).awsvpcConfiguration;
 expect(network.assignPublicIp).toBe('DISABLED');expect(network.securityGroups).toEqual(['sg-0681732a6d783a9e0']);
 expect(f.calls.some(c=>c.args[0]==='secretsmanager')).toBe(false);
});
