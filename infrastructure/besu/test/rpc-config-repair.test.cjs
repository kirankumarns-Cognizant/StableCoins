'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const n=require('../network.cjs'),{repair,main}=require('../repair-rpc-config.cjs');
const expected=n.nodeConfig(5);
const legacy=expected.replace('rpc-ws-enabled=false','rpc-http-cors-origins=[]\nrpc-ws-enabled=false');
function fixture(t,body=legacy){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'besu-rpc-config-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'node.toml');fs.writeFileSync(file,body);return {dir,file};}
test('RPC config uses default-deny CORS without an empty domain or browser hostname',()=>{
  assert.doesNotMatch(expected,/^rpc-http-cors-origins=/m);
  assert.match(expected,/host-allowlist=\["127.0.0.1","localhost","besu-rpc"\]/);
});
test('inspection is read-only; explicit repair preserves the original and is repeatable',t=>{
  const {dir,file}=fixture(t);
  fs.writeFileSync(path.join(dir,'genesis.json'),'retained-genesis');
  assert.equal(repair(file).status,'BESU_RPC_CONFIG_REPAIR_REQUIRED');
  assert.equal(fs.readFileSync(file,'utf8'),legacy);
  assert.equal(fs.existsSync(file+'.before-cors-fix'),false);
  assert.equal(repair(file,true).status,'BESU_RPC_CONFIG_REPAIRED');
  assert.equal(fs.readFileSync(file,'utf8'),expected);
  assert.equal(fs.readFileSync(file+'.before-cors-fix','utf8'),legacy);
  assert.equal(fs.readFileSync(path.join(dir,'genesis.json'),'utf8'),'retained-genesis');
  assert.equal(repair(file,true).status,'BESU_RPC_CONFIG_ALREADY_CURRENT');
});
test('customized config and conflicting backup are preserved for review',t=>{
  const {file}=fixture(t,legacy+'# custom\n');
  assert.throws(()=>repair(file,true),/UNRECOGNIZED_RPC_CONFIG/);
  assert.equal(fs.readFileSync(file,'utf8'),legacy+'# custom\n');
  fs.writeFileSync(file,legacy);fs.writeFileSync(file+'.before-cors-fix','preserve-backup');
  assert.throws(()=>repair(file,true),/RPC_CONFIG_BACKUP_CONFLICT/);
  assert.equal(fs.readFileSync(file,'utf8'),legacy);
  assert.equal(fs.readFileSync(file+'.before-cors-fix','utf8'),'preserve-backup');
});
test('repair rejects reset and extra arguments before reading private state',()=>{
  for(const args of [['--reset'],['--apply','extra']])assert.throws(()=>main(args),/USAGE_REPAIR_RPC_CONFIG/);
});
