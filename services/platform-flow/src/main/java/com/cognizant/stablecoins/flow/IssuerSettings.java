package com.cognizant.stablecoins.flow;
import org.springframework.core.env.*;
import java.math.BigDecimal;
import java.util.*;

/** Loaded only by explicitly enabled issuer components. No ambient payment authority reuse. */
public record IssuerSettings(UUID customerId,String customerActor,IssuerContract.Identity identity,
                             BigDecimal maximumOperation,BigDecimal maximumOutstanding,String policyVersion,java.math.BigInteger maximumGasWei){
 public IssuerSettings {
  Objects.requireNonNull(customerId);Objects.requireNonNull(identity);
  maximumOperation=IssuerContract.usd(maximumOperation);maximumOutstanding=IssuerContract.usd(maximumOutstanding);
  if(customerActor==null||customerActor.isBlank()||policyVersion==null||policyVersion.isBlank()||maximumGasWei==null||maximumGasWei.signum()<=0||maximumOutstanding.compareTo(maximumOperation)<0)throw IssuerContract.invalid("POLICY_INVALID");
 }
 public static IssuerSettings load(Environment env){
  if(!env.acceptsProfiles(Profiles.of("local"))||env.acceptsProfiles(Profiles.of("aws","aws-dev","prod","production")))throw IssuerContract.invalid("LOCAL_ONLY");
  var id=new IssuerContract.Identity(Long.parseLong(required(env,"chain-id")),required(env,"genesis-hash"),required(env,"contract"),required(env,"code-hash"),required(env,"minter"),required(env,"customer-wallet"));
  for(String legacy:List.of("BESU_TOKEN_CONTRACT","blockchain.token-contract"))if(id.contract().equalsIgnoreCase(env.getProperty(legacy,"")))throw IssuerContract.invalid("LEGACY_TOKEN_REUSE");
  for(String legacy:List.of("BESU_TREASURY_ADDRESS","blockchain.wallet-address"))if(id.minter().equalsIgnoreCase(env.getProperty(legacy,"")))throw IssuerContract.invalid("LEGACY_SIGNER_REUSE");
  return new IssuerSettings(UUID.fromString(required(env,"customer-id")),required(env,"customer-actor"),id,new BigDecimal(required(env,"maximum-operation-usd")),new BigDecimal(required(env,"maximum-outstanding-usd")),required(env,"policy-version"),new java.math.BigInteger(required(env,"maximum-gas-wei")));
 }
 private static String required(Environment e,String key){String v=e.getProperty("app.issuer."+key);if(v==null||v.isBlank())throw IssuerContract.invalid("CONFIGURATION_REQUIRED");return v;}
 public void require(IssuerContract.Instruction i){if(!customerId.equals(i.customerId())||!customerActor.equals(i.customerActor())||!identity.equals(i.identity())||!policyVersion.equals(i.policyVersion())||!maximumGasWei.equals(i.maximumGasWei())||i.amount().compareTo(maximumOperation)>0)throw IssuerContract.invalid("POLICY_OR_IDENTITY_CHANGED");}
}
