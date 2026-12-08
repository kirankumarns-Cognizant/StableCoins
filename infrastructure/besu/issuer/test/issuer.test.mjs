import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {network} from 'hardhat';
import {BrowserProvider, ContractFactory, ZeroAddress, ZeroHash, id, AbiCoder} from 'ethers';
import compiler from '../compile.cjs';

let connection, provider, actors, artifact;
before(async()=>{
  artifact=compiler.compile();
  connection=await network.connect('issuerTest');
  provider=new BrowserProvider(connection.provider,undefined,{cacheTimeout:-1});
  provider.pollingInterval=10;
  actors=await Promise.all(Array.from({length:7},(_,n)=>provider.getSigner(n)));
});
after(async()=>{await provider?.destroy();await connection?.close();});
async function fixture(supply=5000000n, limit=2000000n){
  const [admin,minter,policy,pauser,customer,other,attacker]=actors;
  const token=await new ContractFactory(artifact.abi,artifact.bytecode,admin).deploy(
    await admin.getAddress(),await minter.getAddress(),await policy.getAddress(),await pauser.getAddress(),supply,limit);
  await token.waitForDeployment();
  for(const wallet of [customer,other])await (await token.connect(policy).setWalletPolicy(await wallet.getAddress(),true,false,false)).wait();
  return {token,admin,minter,policy,pauser,customer,other,attacker};
}
async function reject(call){await assert.rejects(async()=>{const result=await call();if(result?.wait)await result.wait();});}

test('new issuer token has zero opening supply and a distinct six-decimal identity',async()=>{
  const {token}=await fixture();
  assert.equal(await token.name(),'Besu Issuer Demo USD');
  assert.equal(await token.symbol(),'IDEMOUSD');assert.equal(await token.decimals(),6n);
  assert.equal(await token.totalSupply(),0n);
  assert.equal(await provider.getCode(await token.getAddress()),compiler.runtimeCode(artifact,{maximumSupply:5000000n,maximumMint:2000000n}));
});
test('mint binds operation, fingerprint, recipient and amount and emits exact delivery evidence',async()=>{
  const {token,minter,customer}=await fixture();const wallet=await customer.getAddress();
  const op=id('deposit-001'),fp=id('instruction-001');
  const receipt=await (await token.connect(minter).mint(op,fp,wallet,1000000n)).wait();
  const logs=receipt.logs.map(log=>token.interface.parseLog(log));
  assert.equal(await token.totalSupply(),1000000n);assert.equal(await token.balanceOf(wallet),1000000n);
  assert.equal(logs[0].name,'Transfer');assert.equal(logs[0].args.from,ZeroAddress);
  assert.equal(logs[0].args.to,wallet);assert.equal(logs[0].args.value,1000000n);
  assert.equal(logs[1].name,'Issuance');assert.equal(logs[1].args.operationId,op);assert.equal(logs[1].args.fingerprint,fp);
  assert.notEqual(await token.mintOperations(op),ZeroHash);
  await reject(()=>token.connect(minter).mint(op,fp,wallet,1000000n));
  await reject(()=>token.connect(minter).mint(op,id('changed'),wallet,2000000n));
  assert.equal(await token.totalSupply(),1000000n);
});
test('mint rejects non-minters, zero identifiers, dust and per-operation/supply limit violations',async()=>{
  const {token,minter,customer,attacker}=await fixture(2000000n,1000000n);const wallet=await customer.getAddress();
  await reject(()=>token.connect(attacker).mint(id('a'),id('f'),wallet,1000000n));
  for(const [op,fp,amount] of [[ZeroHash,id('f'),10000n],[id('a'),ZeroHash,10000n],[id('b'),id('f'),0n],[id('c'),id('f'),10001n],[id('d'),id('f'),1010000n]])
    await reject(()=>token.connect(minter).mint(op,fp,wallet,amount));
  await (await token.connect(minter).mint(id('one'),id('f'),wallet,1000000n)).wait();
  await (await token.connect(minter).mint(id('two'),id('f'),wallet,1000000n)).wait();
  await reject(()=>token.connect(minter).mint(id('three'),id('f'),wallet,10000n));
  assert.equal(await token.totalSupply(),2000000n);
});
test('allowlist, blocklist and freeze cover mint and both ends of transfers',async()=>{
  const {token,minter,policy,customer,other,attacker}=await fixture();const wallet=await customer.getAddress(),recipient=await other.getAddress();
  await reject(()=>token.connect(minter).mint(id('unknown'),id('f'),awaitAddress(attacker),10000n));
  await (await token.connect(minter).mint(id('one'),id('f'),wallet,1000000n)).wait();
  for(const [eligible,blocked,frozen] of [[false,false,false],[true,true,false],[true,false,true]]){
    await (await token.connect(policy).setWalletPolicy(wallet,eligible,blocked,frozen)).wait();
    await reject(()=>token.connect(minter).mint(id('restricted'),id('f'),wallet,10000n));
    await reject(()=>token.connect(customer).transfer(recipient,1n));
    await reject(()=>token.connect(other).transfer(wallet,1n));
  }
  await (await token.connect(policy).setWalletPolicy(wallet,true,false,false)).wait();
  await (await token.connect(customer).transfer(recipient,123n)).wait();
  assert.equal(await token.balanceOf(recipient),123n);assert.equal(await token.totalSupply(),1000000n);
});
function awaitAddress(actor){return actor.getAddress();}
test('pause prevents mint, transfer and delegated transfer; only the pauser can resume',async()=>{
  const {token,minter,pauser,customer,other,attacker}=await fixture();const wallet=await customer.getAddress(),recipient=await other.getAddress();
  await (await token.connect(minter).mint(id('one'),id('f'),wallet,1000000n)).wait();
  await (await token.connect(customer).approve(recipient,100n)).wait();
  await (await token.connect(pauser).pause()).wait();
  await reject(()=>token.connect(minter).mint(id('two'),id('f'),wallet,10000n));
  await reject(()=>token.connect(customer).transfer(recipient,100n));
  await reject(()=>token.connect(other).transferFrom(wallet,recipient,100n));
  await reject(()=>token.connect(attacker).unpause());
  await (await token.connect(pauser).unpause()).wait();
  await (await token.connect(other).transferFrom(wallet,recipient,100n)).wait();
  assert.equal(await token.balanceOf(recipient),100n);
});
test('policy and role administration reject unauthorized privilege escalation',async()=>{
  const {token,admin,minter,policy,customer,attacker}=await fixture();const wallet=await customer.getAddress();
  await reject(()=>token.connect(attacker).setWalletPolicy(wallet,true,false,false));
  await reject(()=>token.connect(minter).pause());
  const role=await token.MINTER_ROLE();
  await reject(()=>token.connect(policy).grantRole(role,awaitAddress(attacker)));
  await (await token.connect(admin).revokeRole(await token.MINTER_ROLE(),await minter.getAddress())).wait();
  await reject(()=>token.connect(minter).mint(id('one'),id('f'),wallet,10000n));
  await reject(()=>token.connect(policy).setWalletPolicy(ZeroAddress,true,false,false));
  await reject(()=>token.connect(policy).setWalletPolicy(token.getAddress(),true,false,false));
});

test('future redemption primitive locks only caller tokens, burns once and rejects arbitrary escrow transfers',async()=>{
 const {token,admin,minter,customer,attacker}=await fixture();const wallet=await customer.getAddress();const escrow=await token.getAddress();
 await (await token.connect(minter).mint(id('one'),id('f'),wallet,1000000n)).wait();
 await reject(()=>token.connect(customer).transfer(escrow,10000n));
 await reject(()=>token.connect(attacker).lockRedemption(id('steal'),id('f'),10000n));
 await (await token.connect(customer).lockRedemption(id('redeem'),id('f'),500000n)).wait();
 assert.equal(await token.balanceOf(escrow),500000n);assert.equal(await token.totalSupply(),1000000n);
 await reject(()=>token.connect(customer).lockRedemption(id('redeem'),id('changed'),10000n));
 await reject(()=>token.connect(minter).burnRedemption(id('redeem'),id('f')));
 await (await token.connect(admin).grantRole(await token.BURNER_ROLE(),await minter.getAddress())).wait();
 await reject(()=>token.connect(minter).burnRedemption(id('redeem'),id('changed')));
 await (await token.connect(minter).burnRedemption(id('redeem'),id('f'))).wait();
 await reject(()=>token.connect(minter).burnRedemption(id('redeem'),id('f')));
 await reject(()=>token.connect(minter).releaseRedemption(id('redeem'),id('f')));
 assert.equal(await token.totalSupply(),500000n);assert.equal(await token.balanceOf(escrow),0n);
});
test('custody release is source-bound and remains blocked by pause or frozen customer',async()=>{
 const {token,admin,minter,policy,pauser,customer,attacker}=await fixture();const wallet=await customer.getAddress();
 await (await token.connect(admin).grantRole(await token.BURNER_ROLE(),await minter.getAddress())).wait();
 await (await token.connect(minter).mint(id('one'),id('f'),wallet,1000000n)).wait();
 await (await token.connect(customer).lockRedemption(id('redeem'),id('f'),500000n)).wait();
 await reject(()=>token.connect(attacker).releaseRedemption(id('redeem'),id('f')));
 await (await token.connect(pauser).pause()).wait();await reject(()=>token.connect(minter).releaseRedemption(id('redeem'),id('f')));
 await (await token.connect(pauser).unpause()).wait();
 await (await token.connect(policy).setWalletPolicy(wallet,true,false,true)).wait();
 await reject(()=>token.connect(minter).burnRedemption(id('redeem'),id('f')));
 await reject(()=>token.connect(minter).releaseRedemption(id('redeem'),id('f')));
 await (await token.connect(policy).setWalletPolicy(wallet,true,false,false)).wait();
 await (await token.connect(minter).releaseRedemption(id('redeem'),id('f'))).wait();
 assert.equal(await token.balanceOf(wallet),1000000n);assert.equal(await token.totalSupply(),1000000n);
 await reject(()=>token.connect(minter).burnRedemption(id('redeem'),id('f')));
});
