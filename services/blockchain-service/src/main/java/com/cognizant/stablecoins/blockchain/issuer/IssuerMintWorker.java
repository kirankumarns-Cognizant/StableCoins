package com.cognizant.stablecoins.blockchain.issuer;

import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import jakarta.annotation.PreDestroy;
import java.math.*;
import java.util.*;

/** SIGNED is persisted first. Only the process that commits ATTEMPTED may broadcast once. */
@Component @EnableScheduling
@ConditionalOnProperty(name={"app.issuer.enabled","app.issuer.workers-enabled"},havingValue="true")
public class IssuerMintWorker {
 private final JdbcTemplate jdbc;private final IssuerReads reads;private final IssuerSettings settings;
 private final TransactionTemplate tx;private final IssuerMintRuntime runtime;private final Environment env;private final String scope;
 public IssuerMintWorker(JdbcTemplate jdbc,Environment env,PlatformTransactionManager manager){this.jdbc=jdbc;this.env=env;settings=IssuerSettings.load(env);reads=new IssuerReads(jdbc);tx=new TransactionTemplate(manager);runtime=new IssuerMintRuntime(env,settings);scope=settings.identity().chainId()+":"+settings.identity().genesisHash()+":"+settings.identity().minter();}
 @PreDestroy public void close(){runtime.close();}
 @Scheduled(fixedDelayString="${app.issuer.poll-ms:3000}") public void poll(){
  for(var id:reads.scan(settings.customerId()))try{process(id);}catch(RuntimeException error){org.slf4j.LoggerFactory.getLogger(getClass()).warn("issuer_mint_deferred operationId={} correlationId={}",id,"ISS-"+id);}
 }
 void process(UUID id){
  var i=reads.instruction(id);settings.require(i);
  if(reads.exists("issuer_mint_receipt",id)||reads.refundRequested(id))return;
  var rows=jdbc.queryForList("select status from issuer_mint_submission where operation_id=?",id);
  if(rows.isEmpty()){
   if(!enabled())return;
   tx.executeWithoutResult(t->{lock();if(!jdbc.queryForList("select operation_id from issuer_mint_submission where operation_id=?",id).isEmpty())return;
    if(!jdbc.queryForList("select s.operation_id from issuer_mint_submission s where scope_key=? and not exists(select 1 from issuer_reconciliation r where r.operation_id=s.operation_id)",scope).isEmpty())throw IssuerContract.invalid("PREVIOUS_ISSUANCE_UNRESOLVED");
    authority(i);var p=runtime.prepare(i);
    jdbc.update("insert into issuer_mint_submission(operation_id,scope_key,fingerprint,tx_hash,signed_payload,nonce,gas_limit,gas_price,before_supply,before_balance,status) values(?,?,?,?,?,?,?,?,?,?,'SIGNED')",id,scope,IssuerContract.fingerprint(i),p.hash(),p.payload(),p.nonce(),p.gas(),p.price(),p.supply(),p.balance());audit(id,p.hash(),"SIGNED");});
  }
  var prepared=prepared(i);
  boolean attempt=Boolean.TRUE.equals(tx.execute(t->{lock();var status=jdbc.queryForObject("select status from issuer_mint_submission where operation_id=?",String.class,id);
   if(!"SIGNED".equals(status)||!enabled())return false;
   authority(i);runtime.beforeAttempt(i,prepared);
   if(jdbc.update("update issuer_mint_submission set status='ATTEMPTED' where operation_id=? and status='SIGNED'",id)!=1)return false;
   audit(id,prepared.hash(),"ATTEMPTED");return true;}));
  if(attempt){
   boolean sent=false;try{runtime.broadcast(prepared);sent=true;}catch(RuntimeException error){/* Never retry send; observe the original hash. */}
   final String state=sent?"SUBMITTED":"UNKNOWN";
   tx.executeWithoutResult(t->{lock();if(jdbc.update("update issuer_mint_submission set status=? where operation_id=? and status='ATTEMPTED'",state,id)==1)audit(id,prepared.hash(),state);});
  }
  var status=jdbc.queryForObject("select status from issuer_mint_submission where operation_id=?",String.class,id);
  if(Set.of("ATTEMPTED","SUBMITTED","UNKNOWN").contains(status)){
   var receipt=runtime.observe(i,prepared);if(receipt==null)return;
   tx.executeWithoutResult(t->{lock();if(reads.exists("issuer_mint_receipt",id))return;
    String terminal=receipt.success()?"CONFIRMED":"REVERTED";
    jdbc.update("insert into issuer_mint_receipt(operation_id,fingerprint,tx_hash,block_number,block_hash,success,gas_used,gas_price,fee_wei,supply_after,balance_after,document) values(?,?,?,?,?,?,?,?,?,?,?,?::jsonb)",id,IssuerContract.fingerprint(i),receipt.transactionHash(),receipt.blockNumber(),receipt.blockHash(),receipt.success(),receipt.gasUsed(),receipt.gasPrice(),receipt.feeWei(),receipt.supplyAfter(),receipt.balanceAfter(),IssuerContract.json(receipt));
    jdbc.update("update issuer_mint_submission set status=? where operation_id=?",terminal,id);audit(id,prepared.hash(),terminal);});
  }
 }
 private boolean enabled(){return env.getProperty("app.issuer.submission-enabled",Boolean.class,false);}
 private void authority(IssuerContract.Instruction i){
  reads.lockOperation(i.operationId());settings.require(i);reads.approved(i,java.time.Instant.now());
  var memberships=Binder.get(env).bind("app.access",CustomerMembershipProperties.class).orElseGet(CustomerMembershipProperties::new).getMemberships();
  requireMember(memberships,i.requester(),i.customerId(),Role.ISSUER_OPERATOR);
  requireMember(memberships,i.customerActor(),i.customerId(),Role.ISSUER_CUSTOMER);
  for(var approval:reads.approvalEvidence(i))requireMember(memberships,(String)approval.get("actor_id"),i.customerId(),Role.ISSUER_APPROVER);
 }
 private static void requireMember(Map<String,CustomerMembershipProperties.Membership> all,String actor,UUID customer,Role role){var m=all.get(actor);if(m==null||!customer.equals(m.customerId())||!m.roles().contains(role))throw IssuerContract.invalid("CURRENT_ISSUER_MEMBERSHIP_REQUIRED");}
 private void lock(){jdbc.update("insert into issuer_signer_scope(scope_key) values(?) on conflict do nothing",scope);jdbc.queryForList("select scope_key from issuer_signer_scope where scope_key=? for update",scope);}
 private IssuerMintRuntime.Prepared prepared(IssuerContract.Instruction i){
  var row=jdbc.queryForMap("select * from issuer_mint_submission where operation_id=?",i.operationId());
  if(!scope.equals(row.get("scope_key"))||!IssuerContract.fingerprint(i).equals(row.get("fingerprint")))throw IssuerContract.invalid("SIGNED_SOURCE_CHANGED");
  var p=new IssuerMintRuntime.Prepared((String)row.get("tx_hash"),(String)row.get("signed_payload"),integer(row,"nonce"),integer(row,"gas_limit"),integer(row,"gas_price"),integer(row,"before_supply"),integer(row,"before_balance"));runtime.validateSigned(i,p);return p;
 }
 private static BigInteger integer(Map<String,Object> row,String key){return ((BigDecimal)row.get(key)).toBigIntegerExact();}
 private void audit(UUID id,String hash,String state){jdbc.update("insert into issuer_chain_audit(audit_id,operation_id,tx_hash,state) values(?,?,?,?)",UUID.randomUUID(),id,hash,state);}
}
