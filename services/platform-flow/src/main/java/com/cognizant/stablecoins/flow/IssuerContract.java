package com.cognizant.stablecoins.flow;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.math.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** ADR-018 immutable operation material. Distinct from payment and DEMOUSD contracts. */
public final class IssuerContract {
 private IssuerContract(){}
 private static final ObjectMapper JSON=JsonMapper.builder().addModule(new JavaTimeModule())
   .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
   .enable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY).enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS)
   .enable(com.fasterxml.jackson.core.JsonParser.Feature.STRICT_DUPLICATE_DETECTION).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build();
 public record Identity(long chainId,String genesisHash,String contract,String codeHash,String minter,String customerWallet){
  public Identity {if(chainId!=20261125)throw invalid("PRIVATE_CHAIN_REQUIRED");genesisHash=hash(genesisHash);contract=address(contract);codeHash=hash(codeHash);minter=address(minter);customerWallet=address(customerWallet);if(minter.equals(customerWallet)||contract.equals(customerWallet))throw invalid("WALLET_SEPARATION_REQUIRED");}
 }
 public record Instruction(UUID operationId,UUID customerId,String correlationId,String depositReference,
   String requester,String customerActor,Identity identity,String policyVersion,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger maximumGasWei,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal amount,Instant createdAt,Instant expiresAt){
  public Instruction {
   Objects.requireNonNull(operationId);Objects.requireNonNull(customerId);Objects.requireNonNull(identity);
   amount=usd(amount);createdAt=micros(createdAt);expiresAt=micros(expiresAt);
   if(policyVersion==null||policyVersion.isBlank()||maximumGasWei==null||maximumGasWei.signum()<=0||requester==null||requester.isBlank()||customerActor==null||customerActor.isBlank()
     ||!Objects.equals(correlationId,"ISS-"+operationId)||depositReference==null||!depositReference.matches("[A-Za-z0-9_-]{8,64}")
     ||!createdAt.isBefore(expiresAt)||expiresAt.isAfter(createdAt.plusSeconds(86400)))throw invalid("INSTRUCTION_INVALID");
  }
  public BigInteger tokenUnits(){return amount.movePointRight(6).toBigIntegerExact();}
  public void fresh(Instant now){if(now.isBefore(createdAt)||!now.isBefore(expiresAt))throw invalid("AUTHORITY_EXPIRED");}
 }
 public record MintReceipt(IssuerContract.Instruction instruction,String transactionHash,String blockHash,long blockNumber,boolean success,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger gasUsed,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger gasPrice,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger feeWei,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger supplyBefore,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger supplyAfter,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger balanceBefore,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger balanceAfter,String finality){
  public MintReceipt{transactionHash=IssuerContract.hash(transactionHash);blockHash=IssuerContract.hash(blockHash);Objects.requireNonNull(instruction);if(supplyBefore.signum()<0||supplyAfter.signum()<0||balanceBefore.signum()<0||balanceAfter.signum()<0||blockNumber<=0||gasUsed.signum()<=0||gasPrice.signum()<=0||!gasUsed.multiply(gasPrice).equals(feeWei)||!"QBFT_COMMITTED".equals(finality))throw IssuerContract.invalid("RECEIPT_INVALID");var delta=success?instruction.tokenUnits():BigInteger.ZERO;if(!supplyBefore.add(delta).equals(supplyAfter)||!balanceBefore.add(delta).equals(balanceAfter))throw IssuerContract.invalid("SUPPLY_OR_DELIVERY_CHANGED");}
 }
 public record Reconciliation(Instruction instruction,MintReceipt receipt,List<Journal> journals,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal reserve,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal pendingDeposit,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal outstandingLiability,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger confirmedSupply,Instant matchedAt){
  public Reconciliation{journals=List.copyOf(journals);Objects.requireNonNull(matchedAt);
   if(!instruction.equals(receipt.instruction())||!receipt.success()||journals.size()!=4||!journals.stream().map(Journal::type).collect(java.util.stream.Collectors.toSet()).equals(Set.of("DEPOSIT","ISSUANCE","TOKEN_ISSUANCE","MINT_GAS"))||journals.stream().anyMatch(j->!instruction.equals(j.instruction())||(!j.type().equals("DEPOSIT")&&(!receipt.transactionHash().equals(j.transactionHash())||!receipt.feeWei().equals(j.feeWei())))))throw invalid("RECONCILIATION_SOURCE_CHANGED");
   reserve=reserve.setScale(2,RoundingMode.UNNECESSARY);pendingDeposit=pendingDeposit.setScale(2,RoundingMode.UNNECESSARY);outstandingLiability=outstandingLiability.setScale(2,RoundingMode.UNNECESSARY);
   if(reserve.signum()<0||pendingDeposit.signum()<0||outstandingLiability.signum()<0||reserve.compareTo(pendingDeposit.add(outstandingLiability))!=0||!outstandingLiability.movePointRight(6).toBigIntegerExact().equals(confirmedSupply)||!receipt.supplyAfter().equals(confirmedSupply))throw invalid("RESERVE_OR_SUPPLY_MISMATCH");
  }
 }
 public record Line(String account,String asset,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal debit,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal credit){
  public Line {int scale=switch(asset){case "USD"->2;case "IDEMOUSD"->6;case "BESU_GAS"->18;default->throw invalid("ASSET_INVALID");};debit=debit.setScale(scale,RoundingMode.UNNECESSARY);credit=credit.setScale(scale,RoundingMode.UNNECESSARY);if(debit.signum()<0||credit.signum()<0||(debit.signum()>0)==(credit.signum()>0))throw invalid("LINE_INVALID");}
 }
 public record Journal(UUID journalId,Instruction instruction,String type,List<Line> lines,String transactionHash,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger feeWei,@com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String recoverySourceHash){
  public Journal {Objects.requireNonNull(journalId);Objects.requireNonNull(instruction);lines=List.copyOf(lines);if(!lines.equals(entries(instruction,type,feeWei)))throw invalid("JOURNAL_TEMPLATE_CHANGED");if(type.equals("DEPOSIT")||type.equals("REFUND")){if(transactionHash!=null||feeWei!=null)throw invalid("DEPOSIT_IS_SIMULATED");if(type.equals("REFUND")&&(recoverySourceHash==null||!recoverySourceHash.matches("[0-9a-f]{64}")))throw invalid("REFUND_SOURCE_REQUIRED");if(type.equals("DEPOSIT")&&recoverySourceHash!=null)throw invalid("REFUND_SOURCE_UNEXPECTED");}else{if(recoverySourceHash!=null)throw invalid("REFUND_SOURCE_UNEXPECTED");transactionHash=hash(transactionHash);if(feeWei==null||feeWei.signum()<=0)throw invalid("RECEIPT_FEE_REQUIRED");}}
  public Journal(UUID id,Instruction i,String type,List<Line> lines,String hash,BigInteger fee){this(id,i,type,lines,hash,fee,null);}
 }
 public static List<Line> entries(Instruction i,String type,@com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigInteger feeWei){
  String debit,credit,asset;BigDecimal value=i.amount();
  switch(type){
   case "DEPOSIT"->{debit="ISSUER_SIM_RESERVE";credit="ISSUER_PENDING_DEPOSIT";asset="USD";}
   case "REFUND"->{debit="ISSUER_PENDING_DEPOSIT";credit="ISSUER_SIM_RESERVE";asset="USD";}
   case "ISSUANCE"->{debit="ISSUER_PENDING_DEPOSIT";credit="ISSUER_OUTSTANDING_LIABILITY";asset="USD";}
   case "TOKEN_ISSUANCE"->{debit="ISSUER_CIRCULATING_UNITS_CONTROL";credit="ISSUER_ISSUED_UNITS_CONTROL";asset="IDEMOUSD";}
   case "MINT_GAS"->{debit="ISSUER_GAS_EXPENSE_CONTROL";credit="ISSUER_GAS_CLEARING_CONTROL";asset="BESU_GAS";value=new BigDecimal(Objects.requireNonNull(feeWei)).movePointLeft(18);}
   default->throw invalid("JOURNAL_TYPE_INVALID");
  }
  return List.of(new Line(debit,asset,value,BigDecimal.ZERO),new Line(credit,asset,BigDecimal.ZERO,value));
 }
 public static BigDecimal usd(BigDecimal value){try{value=value.setScale(2,RoundingMode.UNNECESSARY);if(value.signum()<=0||value.precision()>16)throw invalid("AMOUNT_INVALID");return value;}catch(ArithmeticException|NullPointerException e){throw invalid("AMOUNT_INVALID");}}
 public static Instant micros(Instant value){return Objects.requireNonNull(value).truncatedTo(ChronoUnit.MICROS);}
 public static String address(String v){if(v==null||!v.matches("0x[0-9a-fA-F]{40}")||v.matches("0x0{40}"))throw invalid("ADDRESS_INVALID");return v.toLowerCase(Locale.ROOT);}
 public static String hash(String v){if(v==null||!v.matches("0x[0-9a-fA-F]{64}")||v.matches("0x0{64}"))throw invalid("HASH_INVALID");return v.toLowerCase(Locale.ROOT);}
 public static String json(Object value){try{return JSON.writeValueAsString(value);}catch(Exception e){throw invalid("SERIALIZATION_FAILED");}}
 public static <T>T read(String value,Class<T> type){try{return JSON.readValue(value,type);}catch(Exception e){throw invalid("DOCUMENT_INVALID");}}
 public static String fingerprint(Object value){return FlowJson.fingerprint(JSON,value);}
 public static IllegalStateException invalid(String suffix){return new IllegalStateException("ISSUER_"+suffix);}
}
