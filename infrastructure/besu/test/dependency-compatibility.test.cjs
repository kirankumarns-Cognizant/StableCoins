'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createRequire}=require('node:module');

test('solc temporary-directory dependency retains synchronous cleanup API',()=>{
  const tmp=createRequire(require.resolve('solc'))('tmp');
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'besu-solc-tmp-'));
  let directory;
  try{
    directory=tmp.dirSync({tmpdir:parent,unsafeCleanup:true});
    assert.equal(path.dirname(directory.name),parent);
    fs.writeFileSync(path.join(directory.name,'compiler-output.txt'),'compatibility fixture');
    directory.removeCallback();
    assert.equal(fs.existsSync(directory.name),false);
  }finally{
    directory?.removeCallback();
    fs.rmdirSync(parent);
  }
});

test('ethers WebSocket dependency preserves fragmented text-message handling',{timeout:10000},async t=>{
  const {WebSocket,WebSocketServer}=createRequire(require.resolve('ethers'))('ws');
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  let client;
  t.after(async()=>{
    client?.terminate();
    for(const socket of server.clients)socket.terminate();
    await new Promise(resolve=>server.close(resolve));
  });
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  server.once('connection',socket=>{
    socket.send('{"jsonrpc":"2.0",',{fin:false});
    socket.send('"id":1,"result":"0x1"}',{fin:true});
  });
  const message=await new Promise((resolve,reject)=>{
    client=new WebSocket('ws://127.0.0.1:'+server.address().port);
    client.once('message',data=>resolve(data.toString()));
    client.once('error',reject);
  });
  assert.deepEqual(JSON.parse(message),{jsonrpc:'2.0',id:1,result:'0x1'});
});
