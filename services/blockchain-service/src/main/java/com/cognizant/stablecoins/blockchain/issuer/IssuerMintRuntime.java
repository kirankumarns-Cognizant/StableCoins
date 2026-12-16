package com.cognizant.stablecoins.blockchain.issuer;

import com.cognizant.stablecoins.blockchain.besu.*;
import com.cognizant.stablecoins.blockchain.service.WalletSigningService;
import com.cognizant.stablecoins.flow.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.core.env.Environment;
import org.web3j.crypto.*;
import org.web3j.utils.Numeric;
import java.math.*;
import java.nio.file.Path;
import java.util.*;

/** Isolated issuer connection and signing identity. No payment signer is substituted. */
public final class IssuerMintRuntime implements AutoCloseable {
 private final BesuRpc rpc;private final IssuerSettings settings;private final Set<String> validators;
 private final java.util.function.Supplier<WalletSigningService> signerFactory;private WalletSigningService signer;
 public IssuerMintRuntime(Environment env,IssuerSettings settings){
  this(new BesuHttpRpc(rpcEndpoint(env)),settings,Set.of(required(env,"validators").toLowerCase(Locale.ROOT).split(",")),
   signerFactory(env,settings));
 }
 static String rpcEndpoint(Environment env){
  String endpoint=required(env,"rpc-url");
  if(IssuerRuntimePolicy.aws(env)){
   try{
    var uri=java.net.URI.create(endpoint);String host=uri.getHost();
    boolean internal=host!=null&&host.endsWith(".stablecoins-testing.internal");
    if(host!=null&&host.matches("10\\.1\\.[0-9]{1,3}\\.[0-9]{1,3}")){
     var octets=host.split("\\.");internal=Integer.parseInt(octets[2])<=255&&Integer.parseInt(octets[3])<=255;
    }
    boolean port=("http".equals(uri.getScheme())&&uri.getPort()==8545)||
      ("https".equals(uri.getScheme())&&(uri.getPort()==-1||uri.getPort()==443||uri.getPort()==8545));
    if(!internal||!port||uri.getUserInfo()!=null||uri.getQuery()!=null||uri.getFragment()!=null||
      !(uri.getPath().isEmpty()||uri.getPath().equals("/")))throw new IllegalArgumentException();
   }catch(Exception ignored){throw IssuerContract.invalid("AWS_PRIVATE_RPC_REQUIRED");}
  }
  return endpoint;
 }
 private static java.util.function.Supplier<WalletSigningService> signerFactory(Environment env,IssuerSettings settings){
  if(IssuerRuntimePolicy.aws(env))return AwsIssuerSigningService.factory(env,settings.identity().minter(),env.getProperty("blockchain.wallet-address"));
  return ()->new BesuKeystoreSigningService(Path.of(required(env,"keystore-file")),Path.of(required(env,"password-file")),settings.identity().minter(),env.getProperty("blockchain.wallet-address"));
 }
 IssuerMintRuntime(BesuRpc rpc,IssuerSettings settings,Set<String> validators,java.util.function.Supplier<WalletSigningService> signer){
  this.rpc=rpc;this.settings=settings;this.validators=Set.copyOf(validators);signerFactory=signer;
  if(validators.size()<4)throw IssuerContract.invalid("VALIDATOR_SET_REQUIRED");for(var address:validators)IssuerContract.address(address);
 }
 private static String required(Environment env,String key){var s=env.getProperty("app.issuer."+key);if(s==null||s.isBlank())throw IssuerContract.invalid("CONFIGURATION_REQUIRED");return s;}
 public void identity(){
  var i=settings.identity();if(number(call("eth_chainId")).longValueExact()!=i.chainId())throw IssuerContract.invalid("CHAIN_CHANGED");
  if(!i.genesisHash().equals(call("eth_getBlockByNumber","0x0",false).path("hash").asText()))throw IssuerContract.invalid("GENESIS_CHANGED");
  var code=call("eth_getCode",i.contract(),"latest").asText();if(!i.codeHash().equals(Hash.sha3(code)))throw IssuerContract.invalid("CODE_CHANGED");
  var found=new HashSet<String>();for(var v:call("qbft_getValidatorsByBlockNumber","latest"))found.add(IssuerContract.address(v.asText()));
  if(!found.equals(validators))throw IssuerContract.invalid("VALIDATORS_CHANGED");
  if(!word("maximumMint()", "latest").equals(settings.maximumOperation().movePointRight(6).toBigIntegerExact())||!word("maximumSupply()","latest").equals(settings.maximumOutstanding().movePointRight(6).toBigIntegerExact()))throw IssuerContract.invalid("LIMITS_CHANGED");

 }
 private void mintAuthority(){if(!word("hasRole(bytes32,address)","latest",Hash.sha3String("MINTER_ROLE"),settings.identity().minter()).equals(BigInteger.ONE))throw IssuerContract.invalid("MINTER_ROLE_REQUIRED");}
 public record Prepared(String hash,String payload,BigInteger nonce,BigInteger gas,BigInteger price,BigInteger supply,BigInteger balance){}
 public Prepared prepare(IssuerContract.Instruction i){
  identity();mintAuthority();var block=call("eth_getBlockByNumber","latest",false).path("number").asText();
  var nonce=number(call("eth_getTransactionCount",i.identity().minter(),"pending"));
  if(!nonce.equals(number(call("eth_getTransactionCount",i.identity().minter(),"latest"))))throw IssuerContract.invalid("SIGNER_HAS_PENDING_TRANSACTION");
  var price=number(call("eth_gasPrice"));if(price.signum()<=0)throw IssuerContract.invalid("GAS_PRICE_REQUIRED");
  var estimate=number(call("eth_estimateGas",Map.of("from",i.identity().minter(),"to",i.identity().contract(),"data",mintData(i))));
  var gas=estimate.multiply(BigInteger.valueOf(120)).divide(BigInteger.valueOf(100)).add(BigInteger.valueOf(1000));
  if(gas.compareTo(BigInteger.valueOf(500000))>0||gas.multiply(price).compareTo(i.maximumGasWei())>0||number(call("eth_getBalance",i.identity().minter(),"latest")).compareTo(gas.multiply(price))<0)throw IssuerContract.invalid("GAS_BUDGET_OR_BALANCE");
  var supply=word("totalSupply()",block);var balance=word("balanceOf(address)",block,i.identity().customerWallet());
  if(signer==null)signer=signerFactory.get();if(!i.identity().minter().equalsIgnoreCase(signer.getWalletAddress()))throw IssuerContract.invalid("SIGNER_CHANGED");
  var raw=RawTransaction.createTransaction(nonce,price,gas,i.identity().contract(),BigInteger.ZERO,mintData(i));
  var bytes=signer.signTransaction(raw,i.identity().chainId());var payload=Numeric.toHexString(bytes);var hash=Hash.sha3(payload);
  validateSigned(i,new Prepared(hash,payload,nonce,gas,price,supply,balance));
  return new Prepared(hash,payload,nonce,gas,price,supply,balance);
 }
 public void validateSigned(IssuerContract.Instruction i,Prepared p){
  try{var raw=(SignedRawTransaction)TransactionDecoder.decode(p.payload());
   if(!p.hash().equals(Hash.sha3(p.payload()))||!i.identity().minter().equalsIgnoreCase(raw.getFrom())||!Long.valueOf(i.identity().chainId()).equals(raw.getChainId())||!p.nonce().equals(raw.getNonce())||!p.gas().equals(raw.getGasLimit())||!p.price().equals(raw.getGasPrice())||!i.identity().contract().equalsIgnoreCase(raw.getTo())||raw.getValue().signum()!=0||!Numeric.cleanHexPrefix(mintData(i)).equalsIgnoreCase(Numeric.cleanHexPrefix(raw.getData()))||p.gas().multiply(p.price()).compareTo(i.maximumGasWei())>0)throw IssuerContract.invalid("SIGNED_IDENTITY_CHANGED");
  }catch(Exception error){throw IssuerContract.invalid("SIGNED_IDENTITY_CHANGED");}
 }
 public void beforeAttempt(IssuerContract.Instruction i,Prepared p){
  identity();mintAuthority();validateSigned(i,p);
  if(!word("mintOperations(bytes32)","latest",operation(i)).equals(BigInteger.ZERO)||!number(call("eth_getTransactionCount",i.identity().minter(),"latest")).equals(p.nonce())||!number(call("eth_getTransactionCount",i.identity().minter(),"pending")).equals(p.nonce()))throw IssuerContract.invalid("NONCE_OR_OPERATION_CHANGED");
  // Re-evaluate policy, allowance, pause, balance and current immutable mint limits.
  call("eth_estimateGas",Map.of("from",i.identity().minter(),"to",i.identity().contract(),"data",mintData(i),"gas",hex(p.gas())));
  if(number(call("eth_getBalance",i.identity().minter(),"latest")).compareTo(p.gas().multiply(p.price()))<0)throw IssuerContract.invalid("GAS_BALANCE_CHANGED");
 }
 public String broadcast(Prepared p){var hash=call("eth_sendRawTransaction",p.payload()).asText();if(!p.hash().equals(hash))throw IssuerContract.invalid("BROADCAST_HASH_CHANGED");return hash;}
 public IssuerContract.MintReceipt observe(IssuerContract.Instruction i,Prepared p){
  identity();validateSigned(i,p);var receipt=call("eth_getTransactionReceipt",p.hash());if(receipt.isNull())return null;
  if(!p.hash().equals(receipt.path("transactionHash").asText())||!i.identity().contract().equalsIgnoreCase(receipt.path("to").asText())||!i.identity().minter().equalsIgnoreCase(receipt.path("from").asText()))throw IssuerContract.invalid("RECEIPT_IDENTITY_CHANGED");
  var tx=call("eth_getTransactionByHash",p.hash());
  if(!mintData(i).equalsIgnoreCase(tx.path("input").asText())||!p.nonce().equals(number(tx.path("nonce")))||!p.gas().equals(number(tx.path("gas")))||!p.price().equals(number(tx.path("gasPrice")))||number(tx.path("value")).signum()!=0||!p.hash().equals(tx.path("hash").asText())||!i.identity().minter().equalsIgnoreCase(tx.path("from").asText())||!i.identity().contract().equalsIgnoreCase(tx.path("to").asText()))throw IssuerContract.invalid("CHAIN_TRANSACTION_CHANGED");
  var block=receipt.path("blockNumber").asText();var blockHash=IssuerContract.hash(receipt.path("blockHash").asText());
  if(!blockHash.equals(call("eth_getBlockByNumber",block,false).path("hash").asText())||!blockHash.equals(tx.path("blockHash").asText())||!block.equals(tx.path("blockNumber").asText()))throw IssuerContract.invalid("NONCANONICAL_RECEIPT");
  var status=number(receipt.path("status"));if(!Set.of(BigInteger.ZERO,BigInteger.ONE).contains(status))throw IssuerContract.invalid("RECEIPT_STATUS_INVALID");boolean success=status.equals(BigInteger.ONE);
  var used=number(receipt.path("gasUsed"));var price=number(receipt.path("effectiveGasPrice"));if(used.compareTo(p.gas())>0||!price.equals(p.price()))throw IssuerContract.invalid("GAS_EVIDENCE_CHANGED");
  int transfers=0,issuances=0;
  for(var log:receipt.path("logs")){
   if(!i.identity().contract().equalsIgnoreCase(log.path("address").asText()))continue;
   if(log.path("removed").asBoolean(true)||!p.hash().equals(log.path("transactionHash").asText())||!blockHash.equals(log.path("blockHash").asText()))throw IssuerContract.invalid("MINT_LOG_CHANGED");
   var topics=log.path("topics");var first=topics.path(0).asText();
   if(first.equals(Hash.sha3String("Transfer(address,address,uint256)"))){
    if(topics.size()!=3||!topics.path(1).asText().equals("0x"+"0".repeat(64))||!topics.path(2).asText().equals(pad(i.identity().customerWallet()))||!number(log.path("data")).equals(i.tokenUnits()))throw IssuerContract.invalid("MINT_TRANSFER_CHANGED");transfers++;
   }else if(first.equals(Hash.sha3String("Issuance(bytes32,bytes32,address,uint256)"))){
    if(topics.size()!=4||!operation(i).equals(topics.path(1).asText())||!("0x"+IssuerContract.fingerprint(i)).equals(topics.path(2).asText())||!pad(i.identity().customerWallet()).equals(topics.path(3).asText())||!number(log.path("data")).equals(i.tokenUnits()))throw IssuerContract.invalid("ISSUANCE_EVENT_CHANGED");issuances++;
   }
  }
  if(success?(transfers!=1||issuances!=1):(transfers!=0||issuances!=0))throw IssuerContract.invalid("EXACT_MINT_EVENTS_REQUIRED");
  var afterSupply=word("totalSupply()",block);var afterBalance=word("balanceOf(address)",block,i.identity().customerWallet());
  if(!blockHash.equals(call("eth_getBlockByNumber",block,false).path("hash").asText()))throw IssuerContract.invalid("BLOCK_CHANGED_DURING_READ");
  return new IssuerContract.MintReceipt(i,p.hash(),blockHash,number(receipt.path("blockNumber")).longValueExact(),success,used,price,used.multiply(price),p.supply(),afterSupply,p.balance(),afterBalance,"QBFT_COMMITTED");
 }
 public static String operation(IssuerContract.Instruction i){return Hash.sha3String(i.operationId().toString());}
 public static String mintData(IssuerContract.Instruction i){return encode("mint(bytes32,bytes32,address,uint256)",operation(i),"0x"+IssuerContract.fingerprint(i),i.identity().customerWallet(),hex(i.tokenUnits()));}
 private BigInteger word(String signature,String block,String...args){return number(call("eth_call",Map.of("to",settings.identity().contract(),"data",encode(signature,args)),block));}
 private static String encode(String signature,String...args){var s=new StringBuilder(Hash.sha3String(signature).substring(0,10));for(var arg:args)s.append(pad(arg).substring(2));return s.toString();}
 private static String pad(String hex){var value=Numeric.cleanHexPrefix(hex);if(value.length()>64||!value.matches("[a-fA-F0-9]+"))throw IssuerContract.invalid("ABI_VALUE_INVALID");return "0x"+"0".repeat(64-value.length())+value.toLowerCase(Locale.ROOT);}
 private static BigInteger number(JsonNode n){var s=n.asText();if(!s.matches("0x[0-9a-fA-F]{1,64}"))throw IssuerContract.invalid("RPC_QUANTITY_INVALID");return new BigInteger(s.substring(2),16);}
 private static String hex(BigInteger n){return Numeric.toHexStringWithPrefixSafe(n);}
 private JsonNode call(String method,Object...args){return rpc.call(method,Arrays.asList(args));}
 @Override public void close(){if(rpc instanceof AutoCloseable c)try{c.close();}catch(Exception ignored){}}
}
