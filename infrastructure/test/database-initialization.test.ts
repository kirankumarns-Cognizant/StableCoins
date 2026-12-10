import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { DatabaseInitializationStack } from '../lib/database-initialization-stack';
import * as fs from 'fs';
import * as path from 'path';
const props={targetAccount:'640237069320',imageDigest:'sha256:'+'a'.repeat(64),sourceRevision:'b'.repeat(40)};
test('only registers a digest-pinned private-task definition with no automatic execution or new grants',()=>{
 const t=Template.fromStack(new DatabaseInitializationStack(new cdk.App(),'Init',props)).toJSON();
 expect(Object.values(t.Resources).map((r:any)=>r.Type)).toEqual(['AWS::ECS::TaskDefinition']);
 const task:any=Object.values(t.Resources)[0];expect(task.Properties.RequiresCompatibilities).toEqual(['FARGATE']);
 expect(task.Properties.TaskRoleArn).toMatch(/migration-task$/);expect(task.Properties.ExecutionRoleArn).toMatch(/migration-execution$/);
 const c=task.Properties.ContainerDefinitions[0];
 expect(c.Image).toBe('640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/payment-service@'+props.imageDigest);
 expect(c.ReadonlyRootFilesystem).toBe(true);expect(c.PortMappings).toBeUndefined();expect(c.Secrets).toBeUndefined();
 expect(c.Environment.find((v:any)=>v.Name==='DB_INIT_MODE').Value).toBe('verify');
 expect(c.EntryPoint).toContain('-Dloader.main=com.cognizant.stablecoins.payment.bootstrap.DatabaseInitialization');
 expect(c.Environment.some((v:any)=>/password/i.test(v.Name))).toBe(false);
});
test('rejects unpinned images, ambiguous revisions and other deployment accounts/regions',()=>{
 for(const override of [{imageDigest:'latest'},{sourceRevision:'main'},{targetAccount:'123456789012'},{env:{region:'us-east-1'}}])
 expect(()=>new DatabaseInitializationStack(new cdk.App(),'Bad',{...props,...override})).toThrow();
});
test('explicit table manifest covers exactly the six source migration sets without duplicate owners',()=>{
 const root=path.resolve(__dirname,'../..');const manifest=JSON.parse(fs.readFileSync(path.join(root,'services/payment-service/bootstrap-assets/ownership.json'),'utf8'));
 const all:string[]=[];
 for(const [service,tables] of Object.entries(manifest)){
  const dir=path.join(root,'services',service,'src/main/resources/db/migration');const created:string[]=[];
  for(const file of fs.readdirSync(dir))for(const m of fs.readFileSync(path.join(dir,file),'utf8').replace(/--[^\n]*/g,'').matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi))created.push(m[1]);
  expect([...(tables as string[])].sort()).toEqual(created.sort());all.push(...tables as string[]);
 }
 expect(Object.keys(manifest)).toHaveLength(6);expect(new Set(all).size).toBe(all.length);
});
