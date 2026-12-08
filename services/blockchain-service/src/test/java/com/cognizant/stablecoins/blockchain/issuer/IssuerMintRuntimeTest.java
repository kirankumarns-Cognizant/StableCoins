package com.cognizant.stablecoins.blockchain.issuer;
import com.cognizant.stablecoins.blockchain.besu.BesuRpc;
import com.cognizant.stablecoins.blockchain.service.WalletSigningService;
import com.cognizant.stablecoins.flow.*;
import com.fasterxml.jackson.databind.*;
import org.junit.jupiter.api.Test;
import org.web3j.crypto.*;
import java.math.*;import java.time.*;import java.util.*;
import static org.assertj.core.api.Assertions.*;
class IssuerMintRuntimeTest {
 static final ObjectMapper JSON=new ObjectMapper();
 static String hash(char c){return "0x"+String.valueOf(c).repeat(64);}static String address(char c){return "0x"+String.valueOf(c).repeat(40);}
 static String hex(BigInteger n){return "0x"+n.toString(16);}static String pad(String s){s=s.substring(2);return "0x"+"0".repeat(64-s.length())+s;}
 static String selector(String s){return Hash.sha3String(s).substring(0,10);}
 class Fixture implements BesuRpc {
  final Credentials key;final IssuerSettings settings;final IssuerContract.Instruction i;final IssuerMintRuntime runtime;
  IssuerMintRuntime.Prepared p;boolean mined,wrongRecipient,wrongSupply,wrongCode,removed;int sends;
  Fixture() throws Exception{
   key=Credentials.create(Keys.createEcKeyPair());var id=new IssuerContract.Identity(20261125,hash('1'),address('2'),Hash.sha3("0x6000"),key.getAddress(),address('5'));
   settings=new IssuerSettings(UUID.randomUUID(),"customer",id,new BigDecimal("10"),new BigDecimal("100"),"v1",BigInteger.valueOf(1000000000));var op=UUID.randomUUID();var now=Instant.now();
   i=new IssuerContract.Instruction(op,settings.customerId(),"ISS-"+op,"DEPOSIT_001","operator","customer",id,"v1",settings.maximumGasWei(),BigDecimal.ONE,now,now.plusSeconds(3600));
   WalletSigningService signer=new WalletSigningService(){public String getWalletAddress(){return key.getAddress();}public byte[] signTransaction(RawTransaction raw,long chain){return TransactionEncoder.signMessage(raw,chain,key);}};
   runtime=new IssuerMintRuntime(this,settings,Set.of(address('6'),address('7'),address('8'),address('9')),()->signer);
  }
  JsonNode node(Object value){return JSON.valueToTree(value);}
  public JsonNode call(String method,List<?> args){return switch(method){
   case "eth_chainId"->node(hex(BigInteger.valueOf(20261125)));
   case "eth_getBlockByNumber"->node(Map.of("number","0x10","hash",args.getFirst().equals("0x0")?hash('1'):hash('b')));
   case "eth_getCode"->node(wrongCode?"0x6001":"0x6000");
   case "qbft_getValidatorsByBlockNumber"->node(List.of(address('6'),address('7'),address('8'),address('9')));
   case "eth_getTransactionCount"->node("0x0");case "eth_gasPrice"->node("0x3e8");case "eth_estimateGas"->node("0xea60");case "eth_getBalance"->node("0xde0b6b3a7640000");
   case "eth_call"->{String data=(String)((Map<?,?>)args.getFirst()).get("data");BigInteger value;
    if(data.startsWith(selector("maximumMint()")))value=BigInteger.valueOf(10000000);
    else if(data.startsWith(selector("maximumSupply()")))value=BigInteger.valueOf(100000000);
    else if(data.startsWith(selector("hasRole(bytes32,address)")))value=BigInteger.ONE;
    else if(data.startsWith(selector("mintOperations(bytes32)")))value=BigInteger.ZERO;
    else value=mined?i.tokenUnits().add(wrongSupply?BigInteger.ONE:BigInteger.ZERO):BigInteger.ZERO;
    yield node(hex(value));}
   case "eth_sendRawTransaction"->{sends++;yield node(Hash.sha3((String)args.getFirst()));}
   case "eth_getTransactionByHash"->node(Map.of("hash",p.hash(),"input",IssuerMintRuntime.mintData(i),"nonce",hex(p.nonce()),"gas",hex(p.gas()),"gasPrice",hex(p.price()),"value","0x0","from",i.identity().minter(),"to",i.identity().contract(),"blockHash",hash('b'),"blockNumber","0x10"));
   case "eth_getTransactionReceipt"->{if(!mined)yield com.fasterxml.jackson.databind.node.NullNode.instance;
    var transfer=Map.of("address",i.identity().contract(),"removed",removed,"transactionHash",p.hash(),"blockHash",hash('b'),"topics",List.of(Hash.sha3String("Transfer(address,address,uint256)"),hash('0'),pad(wrongRecipient?address('a'):i.identity().customerWallet())),"data",hex(i.tokenUnits()));
    var issuance=Map.of("address",i.identity().contract(),"removed",false,"transactionHash",p.hash(),"blockHash",hash('b'),"topics",List.of(Hash.sha3String("Issuance(bytes32,bytes32,address,uint256)"),IssuerMintRuntime.operation(i),"0x"+IssuerContract.fingerprint(i),pad(i.identity().customerWallet())),"data",hex(i.tokenUnits()));
    yield node(Map.of("transactionHash",p.hash(),"from",i.identity().minter(),"to",i.identity().contract(),"blockNumber","0x10","blockHash",hash('b'),"status","0x1","gasUsed","0xc350","effectiveGasPrice","0x3e8","logs",List.of(transfer,issuance)));}
   default->throw new AssertionError(method);
  };}
  void prepare(){p=runtime.prepare(i);}
 }
 @Test void signedTransactionIsBoundBeforeAnyBroadcastAndReceiptMustProveExactMint() throws Exception{var f=new Fixture();f.prepare();assertThat(f.sends).isZero();f.runtime.beforeAttempt(f.i,f.p);assertThat(f.runtime.observe(f.i,f.p)).isNull();assertThat(f.runtime.broadcast(f.p)).isEqualTo(f.p.hash());f.mined=true;var r=f.runtime.observe(f.i,f.p);assertThat(r.success()).isTrue();assertThat(r.supplyAfter()).isEqualTo(f.i.tokenUnits());assertThat(r.feeWei()).isEqualTo(BigInteger.valueOf(50000000));assertThat(f.sends).isOne();}
 @Test void wrongRecipientRemovedLogOrSupplyMismatchNeverQualifiesAsDelivery() throws Exception{var f=new Fixture();f.prepare();f.mined=true;f.wrongRecipient=true;assertThatThrownBy(()->f.runtime.observe(f.i,f.p)).hasMessage("ISSUER_MINT_TRANSFER_CHANGED");f.wrongRecipient=false;f.removed=true;assertThatThrownBy(()->f.runtime.observe(f.i,f.p)).hasMessage("ISSUER_MINT_LOG_CHANGED");f.removed=false;f.wrongSupply=true;assertThatThrownBy(()->f.runtime.observe(f.i,f.p)).hasMessage("ISSUER_SUPPLY_OR_DELIVERY_CHANGED");assertThat(f.sends).isZero();}
 @Test void changedCodeAndSignedPayloadAreRejectedBeforeSubmission() throws Exception{var f=new Fixture();f.prepare();f.wrongCode=true;assertThatThrownBy(()->f.runtime.beforeAttempt(f.i,f.p)).hasMessage("ISSUER_CODE_CHANGED");f.wrongCode=false;var changed=new IssuerMintRuntime.Prepared(hash('a'),f.p.payload(),f.p.nonce(),f.p.gas(),f.p.price(),f.p.supply(),f.p.balance());assertThatThrownBy(()->f.runtime.validateSigned(f.i,changed)).hasMessage("ISSUER_SIGNED_IDENTITY_CHANGED");assertThat(f.sends).isZero();}
}
