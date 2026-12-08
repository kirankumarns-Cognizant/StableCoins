import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Wallet,Transaction,keccak256} from 'ethers'
import setup from '../setup.cjs'
import transport from '../transaction.cjs'
const uuid=n=>n.repeat(8)+'-'+n.repeat(4)+'-'+n.repeat(4)+'-'+n.repeat(4)+'-'+n.repeat(12)
const address=n=>'0x'+n.repeat(40)
const m={chainId:20261125,genesisHash:'0x'+'1'.repeat(64),roles:{admin:address('1'),minter:address('2'),policy:address('3'),pauser:address('4'),customer:address('5')},maximumMintUsd:'100.00',maximumSupplyUsd:'1000.00',token:{contract:address('6'),codeHash:'0x'+'7'.repeat(64)}}
function input(){const customerId=uuid('1'),operator=uuid('2'),approverOne=uuid('3'),approverTwo=uuid('4'),customerActor=uuid('5');return {customerId,operator,approverOne,approverTwo,customerActor,simulatedScreeningResult:'APPROVED',maximumGasWei:'1000000000',memberships:{[operator]:{customerId,roles:['PAYMENT_OPERATOR','ISSUER_OPERATOR']},[approverOne]:{customerId,roles:['ISSUER_APPROVER']},[approverTwo]:{customerId,roles:['ISSUER_APPROVER']},[customerActor]:{customerId,roles:['ISSUER_CUSTOMER']}}}}
test('configuration requires explicit independent issuer roles and defaults first mint off',()=>{
 const text=setup.configuration(m,input(),{validators:[address('a'),address('b'),address('c'),address('d')]});
 assert.ok(text.includes('submission-enabled='+String.fromCharCode(36)+'{BESU_ISSUER_SUBMISSION_ENABLED:false}'));
 assert.match(text,/simulated-screening-result=APPROVED/);assert.match(text,/maximum-operation-usd=100.00/);
 const changed=input();changed.approverTwo=changed.operator;assert.throws(()=>setup.configuration(m,changed,{}),/INDEPENDENT/);
 const noRole=input();noRole.memberships[noRole.operator].roles=['PAYMENT_OPERATOR'];assert.throws(()=>setup.configuration(m,noRole,{}),/MEMBERSHIP_MISSING/);
 assert.throws(()=>setup.amount('0.001'),/WHOLE_CENT/);
})
function fixture(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'issuer-transport-'));const signer=Wallet.createRandom();const request={to:address('9'),value:1n,data:'0x'};let sends=0,accepted,unknown=false,mined=false;
 const rpc=async(method,args)=>{switch(method){case 'eth_getTransactionCount':return '0x0';case 'eth_gasPrice':return '0x3e8';case 'eth_estimateGas':return '0x5208';case 'eth_getBalance':return '0xde0b6b3a7640000';case 'eth_sendRawTransaction':sends++;accepted=Transaction.from(args[0]);if(unknown)throw Error('TIMEOUT_AFTER_ACCEPTANCE');return keccak256(args[0]);case 'eth_getTransactionReceipt':return mined?{transactionHash:accepted.hash,from:signer.address,blockNumber:'0x1',blockHash:'0x'+'a'.repeat(64),status:'0x1',to:request.to}:null;case 'eth_getTransactionByHash':return {hash:accepted.hash,from:signer.address,to:request.to,input:'0x',value:'0x1',nonce:'0x0',gas:'0x'+accepted.gasLimit.toString(16),gasPrice:'0x3e8',blockHash:'0x'+'a'.repeat(64)};case 'eth_getBlockByNumber':return {hash:'0x'+'a'.repeat(64)};default:throw Error(method)}};
 return {directory,signer,request,rpc,identity:async()=>{},tag:'fund',get sends(){return sends},unknown(){unknown=true},mine(){mined=true},close(){for(const name of fs.readdirSync(directory))fs.unlinkSync(path.join(directory,name));fs.rmdirSync(directory)}}
}
test('unknown broadcast is observed against its retained hash and never sent again',async()=>{const f=fixture();try{f.unknown();const first=await transport.transaction(f);assert.equal(first.state,'UNKNOWN');assert.equal(f.sends,1);await transport.transaction(f);assert.equal(f.sends,1);f.mine();const done=await transport.transaction(f);assert.equal(done.state,'CONFIRMED');assert.equal(done.hash,first.hash);assert.equal(f.sends,1);if(process.platform!=='win32')assert.equal((fs.statSync(path.join(f.directory,'fund.json')).mode&0o077),0)}finally{f.close()}})
test('a changed setup instruction cannot consume a retained transaction identity',async()=>{const f=fixture();try{await transport.transaction(f);await assert.rejects(()=>transport.transaction({...f,request:{...f.request,value:2n}}),/SIGNED_IDENTITY_CHANGED/);assert.equal(f.sends,1)}finally{f.close()}})
