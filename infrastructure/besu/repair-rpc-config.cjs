#!/usr/bin/env node
'use strict';
// Repair only the exact generated legacy RPC configuration; never regenerate chain identity.
const fs=require('node:fs'),path=require('node:path');
const n=require('./network.cjs');
function repair(file,apply=false) {
  const expected=n.nodeConfig(5);
  const legacy=expected.replace('rpc-ws-enabled=false','rpc-http-cors-origins=[]\nrpc-ws-enabled=false');
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('RPC_CONFIG_REGULAR_FILE_REQUIRED');
  const original=fs.readFileSync(file,'utf8');
  if(original===expected)return {status:'BESU_RPC_CONFIG_ALREADY_CURRENT',transactionSubmitted:false};
  if(original!==legacy)throw Error('UNRECOGNIZED_RPC_CONFIG_PRESERVE_AND_REVIEW');
  if(!apply)return {status:'BESU_RPC_CONFIG_REPAIR_REQUIRED',transactionSubmitted:false};
  const backup=file+'.before-cors-fix';
  if(fs.existsSync(backup)) {
    const saved=fs.lstatSync(backup);
    if(!saved.isFile()||saved.isSymbolicLink()||fs.readFileSync(backup,'utf8')!==original)
      throw Error('RPC_CONFIG_BACKUP_CONFLICT');
  } else fs.writeFileSync(backup,original,{flag:'wx',mode:0o600});
  // Exclusive temporary file + rename avoids leaving a partially written node config.
  const temporary=file+'.cors-fix-pending';
  fs.writeFileSync(temporary,expected,{flag:'wx',mode:0o600});
  if(fs.readFileSync(file,'utf8')!==original)throw Error('RPC_CONFIG_CHANGED_DURING_REPAIR');
  fs.renameSync(temporary,file);
  return {status:'BESU_RPC_CONFIG_REPAIRED',backup:'node-5/node.toml.before-cors-fix',transactionSubmitted:false};
}
function main(args) {
  if(args.length>1||(args.length===1&&args[0]!=='--apply'))throw Error('USAGE_REPAIR_RPC_CONFIG_OPTIONAL_APPLY');
  if(process.platform==='win32')throw Error('REPAIR_IN_LINUX_CODESPACES_OR_WSL');
  n.manifest(); // Validate retained genesis and wallet identity before any write.
  for(const dir of [n.STATE,path.join(n.STATE,'node-5')])
    if(fs.lstatSync(dir).isSymbolicLink())throw Error('RPC_CONFIG_DIRECTORY_SYMLINK_FORBIDDEN');
  return repair(path.join(n.STATE,'node-5/node.toml'),args[0]==='--apply');
}
if(require.main===module)try {console.log(n.json(main(process.argv.slice(2))));}
catch(error) {console.error(n.json({status:'FAILED',code:/^[A-Z][A-Z0-9_]+$/.test(error.message)?error.message:'BESU_RPC_CONFIG_REPAIR_FAILED'}));process.exitCode=1;}
module.exports={repair,main};
