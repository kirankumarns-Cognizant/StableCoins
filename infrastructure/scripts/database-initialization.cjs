#!/usr/bin/env node
'use strict';
const {execFileSync}=require('node:child_process');
const crypto=require('node:crypto');
function command(cmd,args){return execFileSync(cmd,args,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']});}
function start(mode,revision,attempt,execute=command){
 if(!['apply','verify','network-check'].includes(mode)||!/^[a-f0-9]{40}$/.test(revision||'')||!/^[a-z0-9-]{1,32}$/.test(attempt||''))throw Error('EXPLICIT_MODE_REVISION_ATTEMPT_REQUIRED');
 const aws=args=>JSON.parse(execute('aws',[...args,'--region','us-west-2','--output','json','--no-cli-pager']));
 if(aws(['sts','get-caller-identity']).Account!=='640237069320')throw Error('INIT_ACCOUNT_MISMATCH');
 if(execute('git',['rev-parse','HEAD']).trim()!==revision)throw Error('INIT_CHECKOUT_MISMATCH');
 const stack=aws(['cloudformation','describe-stacks','--stack-name','StableCoinsDatabaseInitialization']).Stacks?.[0];
 if(!['CREATE_COMPLETE','UPDATE_COMPLETE'].includes(stack?.StackStatus))throw Error('INIT_STACK_NOT_READY');
 const out=Object.fromEntries(stack.Outputs.map(o=>[o.OutputKey,o.OutputValue]));
 if(out.SourceRevision!==revision||!/^sha256:[a-f0-9]{64}$/.test(out.ImageDigest))throw Error('INIT_STACK_REVISION_MISMATCH');
 const digest=aws(['ecr','describe-images','--repository-name','stablecoins-test/payment-service','--image-ids','imageTag='+revision]).imageDetails?.[0]?.imageDigest;
 if(digest!==out.ImageDigest)throw Error('INIT_IMAGE_REVISION_MISMATCH');
 const def=aws(['ecs','describe-task-definition','--task-definition',out.TaskDefinitionArn]).taskDefinition;
 const container=def?.containerDefinitions?.[0];
 if(def?.taskRoleArn!=='arn:aws:iam::640237069320:role/stablecoins-testing-migration-task'||def?.executionRoleArn!=='arn:aws:iam::640237069320:role/stablecoins-testing-migration-execution'||def?.networkMode!=='awsvpc'||
 container?.image!=='640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/payment-service@'+digest||container?.name!=='database-initialization'||
 !container?.entryPoint?.includes('-Dloader.main=com.cognizant.stablecoins.payment.bootstrap.DatabaseInitialization')||
 !container.environment?.some(v=>v.name==='SOURCE_REVISION'&&v.value===revision))throw Error('INIT_TASK_DEFINITION_MISMATCH');
 const pending=aws(['ecs','list-tasks','--cluster','stablecoins-testing-cluster','--family','stablecoins-testing-database-initialization','--desired-status','RUNNING']);
 if(pending.taskArns?.length)throw Error('INIT_TASK_ALREADY_ACTIVE');
 const network={awsvpcConfiguration:{subnets:['subnet-02caba1e30eba8830','subnet-07aa4b42296be359a'],securityGroups:['sg-0681732a6d783a9e0'],assignPublicIp:'DISABLED'}};
 const overrides={containerOverrides:[{name:'database-initialization',environment:[{name:'DB_INIT_MODE',value:mode==='network-check'?'verify':mode}],...(mode==='network-check'?{command:['network-check']}:{})}]};
 const token=crypto.createHash('sha256').update(mode+':'+revision+':'+attempt).digest('hex');
 const result=aws(['ecs','run-task','--cluster','stablecoins-testing-cluster','--task-definition',out.TaskDefinitionArn,'--launch-type','FARGATE','--platform-version','1.4.0',
  '--count','1','--client-token',token,'--started-by','stablecoins-db-init','--network-configuration',JSON.stringify(network),'--overrides',JSON.stringify(overrides)]);
 if(result.failures?.length||result.tasks?.length!==1)throw Error('INIT_TASK_LAUNCH_FAILED');
 return {status:'INITIALIZATION_TASK_REQUESTED',mode,revision,taskArn:result.tasks[0].taskArn};
}
module.exports={start};
if(require.main===module){try{console.log(JSON.stringify(start(...process.argv.slice(2)),null,2));}catch(e){console.error(JSON.stringify({status:'INITIALIZATION_NOT_CONFIRMED',code:e.status?'AWS_COMMAND_FAILED':e.message}));process.exitCode=1;}}
