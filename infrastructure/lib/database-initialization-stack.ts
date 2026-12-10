import * as cdk from 'aws-cdk-lib';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { Construct } from 'constructs';
export const INIT_SECRETS = [
 'payment-service-LeiC1K','compliance-quote-service-ZanNcG','blockchain-service-WHHkVs',
 'settlement-ledger-service-hWcDdz','reconciliation-service-jeWIgJ','visa-simulator-O8F84H',
].map(name => 'arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/database/' + name);
export interface DatabaseInitializationProps extends cdk.StackProps {
 targetAccount: string; imageDigest: string; sourceRevision: string;
}
/** Registers a one-off task only. Deployment never connects to or initializes Aurora. */
export class DatabaseInitializationStack extends cdk.Stack {
 constructor(scope: Construct, id: string, props: DatabaseInitializationProps) {
  if(props.targetAccount!=='640237069320'||(props.env?.account&&props.env.account!==props.targetAccount))throw Error('INIT_ACCOUNT_MISMATCH');
  if(props.env?.region&&props.env.region!=='us-west-2')throw Error('INIT_REGION_MISMATCH');
  if(!/^sha256:[a-f0-9]{64}$/.test(props.imageDigest||''))throw Error('INIT_IMAGE_DIGEST_REQUIRED');
  if(!/^[a-f0-9]{40}$/.test(props.sourceRevision||''))throw Error('INIT_SOURCE_REVISION_REQUIRED');
  super(scope,id,{...props,env:{account:props.targetAccount,region:'us-west-2'},analyticsReporting:false,
   terminationProtection:true,synthesizer:new cdk.CliCredentialsStackSynthesizer()});
  cdk.Tags.of(this).add('Project','StableCoins');cdk.Tags.of(this).add('Environment','test');
  const task=new ecs.CfnTaskDefinition(this,'InitializationTask',{
   family:'stablecoins-testing-database-initialization',cpu:'512',memory:'1024',networkMode:'awsvpc',requiresCompatibilities:['FARGATE'],
   executionRoleArn:'arn:aws:iam::640237069320:role/stablecoins-testing-migration-execution',
   taskRoleArn:'arn:aws:iam::640237069320:role/stablecoins-testing-migration-task',
   runtimePlatform:{cpuArchitecture:'X86_64',operatingSystemFamily:'LINUX'},
   containerDefinitions:[{name:'database-initialization',essential:true,user:'appuser',readonlyRootFilesystem:true,
    image:'640237069320.dkr.ecr.us-west-2.amazonaws.com/stablecoins-test/payment-service@'+props.imageDigest,
    entryPoint:['java','-XX:-UsePerfData','-XX:MaxRAMPercentage=70.0','-Dlogback.configurationFile=/app/db-migrations/logback.xml',
     '-Dloader.main=com.cognizant.stablecoins.payment.bootstrap.DatabaseInitialization','-cp','/app/app.jar','org.springframework.boot.loader.launch.PropertiesLauncher'],
    environment:[{name:'DB_HOST',value:'stablecoins-testing-db.cluster-c3gw0ysgmbas.us-west-2.rds.amazonaws.com'},
     {name:'DB_NAME',value:'stablecoins'},{name:'AWS_REGION',value:'us-west-2'},
     {name:'SOURCE_REVISION',value:props.sourceRevision},{name:'DB_INIT_MODE',value:'verify'},
     {name:'DB_INIT_CONFIRMATION',value:'stablecoins-testing-db'},{name:'SERVICE_SECRET_ARNS',value:JSON.stringify(INIT_SECRETS)}],
    logConfiguration:{logDriver:'awslogs',options:{'awslogs-group':'/stablecoins/test/migration','awslogs-region':'us-west-2','awslogs-stream-prefix':'database-initialization'}},
   }],
  });
  new cdk.CfnOutput(this,'TaskDefinitionArn',{value:task.ref});
  new cdk.CfnOutput(this,'SourceRevision',{value:props.sourceRevision});
  new cdk.CfnOutput(this,'ImageDigest',{value:props.imageDigest});
 }
}
