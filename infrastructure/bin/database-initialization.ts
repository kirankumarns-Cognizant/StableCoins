#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { DatabaseInitializationStack } from '../lib/database-initialization-stack';
const app=new cdk.App();
new DatabaseInitializationStack(app,'StableCoinsDatabaseInitialization',{
 targetAccount:app.node.tryGetContext('targetAccount'),imageDigest:app.node.tryGetContext('imageDigest'),
 sourceRevision:app.node.tryGetContext('sourceRevision'),
});
