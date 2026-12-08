'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Transaction,keccak256,getCreateAddress}=require('ethers');
function fail(code){throw Error('ISSUER_SETUP_'+code);}
function atomic(file,value){const temp=file+'.'+require('node:crypto').randomUUID()+'.tmp';const fd=fs.openSync(temp,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);}
function validateRecord(record,from,request){
 const tx=Transaction.from(record.payload);
 if(tx.hash!==record.hash||record.from!==from||tx.from?.toLowerCase()!==from||tx.chainId!==20261125n||tx.value!==request.value||tx.data!==request.data||tx.to?.toLowerCase()!==(request.to?.toLowerCase()??undefined)||record.intent!==keccak256(Buffer.from(JSON.stringify(request,(_,v)=>typeof v==='bigint'?v.toString():v))))fail('SIGNED_IDENTITY_CHANGED');
 return tx;
}
/** At most one first broadcast. An attempted/unknown hash is observed, never resent. */
async function transaction({directory,tag,signer,request,rpc,identity}){
 if(!/^[a-z][a-z0-9-]{0,60}$/.test(tag))fail('TAG_INVALID');
 await identity();
 const file=path.join(directory,tag+'.json');const from=signer.address.toLowerCase();let record;
 if(fs.existsSync(file)){record=JSON.parse(fs.readFileSync(file,'utf8'));validateRecord(record,from,request);}
 else{
  await identity();const latest=BigInt(await rpc('eth_getTransactionCount',[from,'latest']));const pending=BigInt(await rpc('eth_getTransactionCount',[from,'pending']));if(latest!==pending||latest>BigInt(Number.MAX_SAFE_INTEGER))fail('SIGNER_PENDING');
  for(const name of fs.readdirSync(directory).filter(x=>x.endsWith('.json'))){const prior=JSON.parse(fs.readFileSync(path.join(directory,name),'utf8'));if(prior.from===from&&!['CONFIRMED','REVERTED'].includes(prior.state))fail('PREVIOUS_SETUP_TRANSACTION_UNRESOLVED');}
  const input={from,...request,value:'0x'+request.value.toString(16)};const price=BigInt(await rpc('eth_gasPrice',[]));const estimate=BigInt(await rpc('eth_estimateGas',[input]));const gas=estimate*120n/100n+1000n;
  if(price<=0n||price>1000000n||gas>5000000n||gas*price>1000000000000000n||BigInt(await rpc('eth_getBalance',[from,'latest']))<gas*price+request.value)fail('GAS_OR_BALANCE_LIMIT');
  const payload=await signer.signTransaction({chainId:20261125,type:0,nonce:Number(latest),gasLimit:gas,gasPrice:price,...request});
  record={from,intent:keccak256(Buffer.from(JSON.stringify(request,(_,v)=>typeof v==='bigint'?v.toString():v))),payload,hash:keccak256(payload),state:'SIGNED',createdAt:new Date().toISOString()};validateRecord(record,from,request);atomic(file,record);
 }
 if(record.state==='SIGNED'){
  await identity();const tx=validateRecord(record,from,request);if(BigInt(await rpc('eth_getTransactionCount',[from,'pending']))!==BigInt(tx.nonce)||BigInt(await rpc('eth_getTransactionCount',[from,'latest']))!==BigInt(tx.nonce))fail('NONCE_CHANGED');
  record.state='ATTEMPTED';atomic(file,record);
  try{const hash=await rpc('eth_sendRawTransaction',[record.payload]);if(hash!==record.hash)fail('BROADCAST_HASH_CHANGED');record.state='SUBMITTED';}catch{record.state='UNKNOWN';}atomic(file,record);
 }
 const receipt=await rpc('eth_getTransactionReceipt',[record.hash]);if(!receipt)return {state:record.state,hash:record.hash};
 const chainTx=await rpc('eth_getTransactionByHash',[record.hash]);const expected=Transaction.from(record.payload);
 if(receipt.transactionHash!==record.hash||receipt.from?.toLowerCase()!==from||chainTx.hash!==record.hash||chainTx.from?.toLowerCase()!==from||(chainTx.to?.toLowerCase()??undefined)!==(request.to?.toLowerCase()??undefined)||chainTx.input?.toLowerCase()!==request.data.toLowerCase()||BigInt(chainTx.value)!==request.value||BigInt(chainTx.nonce)!==BigInt(expected.nonce)||BigInt(chainTx.gas)!==expected.gasLimit||BigInt(chainTx.gasPrice)!==expected.gasPrice||chainTx.blockHash!==receipt.blockHash)fail('RECEIPT_IDENTITY_CHANGED');
 const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);if(block.hash!==receipt.blockHash)fail('NONCANONICAL_RECEIPT');
 if(receipt.status!=='0x1'&&receipt.status!=='0x0')fail('STATUS_INVALID');
 if(receipt.status==='0x1'&&!request.to&&receipt.contractAddress?.toLowerCase()!==getCreateAddress({from,nonce:expected.nonce}).toLowerCase())fail('DEPLOYMENT_ADDRESS_CHANGED');
 record.state=receipt.status==='0x1'?'CONFIRMED':'REVERTED';record.receipt=receipt;atomic(file,record);
 if(record.state==='REVERTED')fail('TRANSACTION_REVERTED_REVIEW_REQUIRED');return {state:record.state,hash:record.hash,receipt};
}
module.exports={transaction,atomic,validateRecord};
