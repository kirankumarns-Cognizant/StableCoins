package com.cognizant.stablecoins.ledger.issuer;

import com.cognizant.stablecoins.flow.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.math.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Separate issuer book. Every posting is source-bound and sealed in its owner transaction. */
@Component @EnableScheduling
@ConditionalOnProperty(name={"app.issuer.enabled","app.issuer.workers-enabled"},havingValue="true")
public class IssuerLedgerWorker {
 private final JdbcTemplate jdbc;private final IssuerReads reads;private final IssuerSettings settings;private final TransactionTemplate tx;
 @org.springframework.beans.factory.annotation.Autowired
 public IssuerLedgerWorker(JdbcTemplate jdbc,Environment env,PlatformTransactionManager manager){this(jdbc,IssuerSettings.load(env),new TransactionTemplate(manager));}
 IssuerLedgerWorker(JdbcTemplate jdbc,IssuerSettings settings,TransactionTemplate tx){this.jdbc=jdbc;this.settings=settings;this.tx=tx;reads=new IssuerReads(jdbc);}
 @Scheduled(fixedDelayString="${app.issuer.poll-ms:3000}") public void poll(){
  for(var id:reads.scan(settings.customerId()))try{tx.executeWithoutResult(t->post(id));}catch(RuntimeException error){org.slf4j.LoggerFactory.getLogger(getClass()).warn("issuer_accounting_deferred operationId={} correlationId={}",id,"ISS-"+id);}
 }
 void post(UUID id){
  var i=reads.instruction(id);
  if(reads.refundRequested(id)){if(!settings.customerId().equals(i.customerId())||!settings.identity().equals(i.identity()))throw IssuerContract.invalid("REFUND_IDENTITY_CHANGED");reads.refundRequest(i);reads.unsigned(i);}else settings.require(i);
  reads.deposit(i);
  jdbc.queryForObject("select pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,"issuer-books:"+i.customerId()+":"+i.identity().contract());
  post(i,"DEPOSIT",null,null);
  var refunds=jdbc.queryForList("select operation_id from issuer_refund_confirmation where operation_id=?",id);
  if(!refunds.isEmpty()){postRefund(i);return;}
  if(!reads.exists("issuer_mint_receipt",id))return;
  var r=reads.receiptOutcome(i);var hash=(String)r.get("tx_hash");var fee=((BigDecimal)r.get("fee_wei")).toBigIntegerExact();
  if(Boolean.TRUE.equals(r.get("success"))){post(i,"ISSUANCE",hash,fee);post(i,"TOKEN_ISSUANCE",hash,fee);}
  post(i,"MINT_GAS",hash,fee);
 }
 private void postRefund(IssuerContract.Instruction i){
  var refund=reads.refund(i);
  if(!jdbc.queryForList("select journal_id from issuer_journal where operation_id=? and journal_type='REFUND'",i.operationId()).isEmpty()){reads.journal(i,"REFUND");return;}
  var id=UUID.nameUUIDFromBytes(("issuer-v1:"+i.operationId()+":REFUND").getBytes(StandardCharsets.UTF_8));
  var journal=new IssuerContract.Journal(id,i,"REFUND",IssuerContract.entries(i,"REFUND",null),null,null,IssuerContract.fingerprint(refund));
  jdbc.update("insert into issuer_journal(journal_id,operation_id,customer_id,journal_type,fingerprint,document) values(?,?,?,'REFUND',?,?::jsonb)",id,i.operationId(),i.customerId(),IssuerContract.fingerprint(i),IssuerContract.json(journal));
  int n=0;for(var line:journal.lines())jdbc.update("insert into issuer_journal_entry(journal_id,line_no,account_code,asset,debit,credit) values(?,?,?,?,?,?)",id,++n,line.account(),line.asset(),line.debit(),line.credit());
 }
 private void post(IssuerContract.Instruction i,String type,String hash,BigInteger fee){
  var existing=jdbc.queryForList("select journal_id from issuer_journal where operation_id=? and journal_type=?",UUID.class,i.operationId(),type);
  if(!existing.isEmpty()){reads.journal(i,type);return;}
  var id=UUID.nameUUIDFromBytes(("issuer-v1:"+i.operationId()+":"+type).getBytes(StandardCharsets.UTF_8));
  var j=new IssuerContract.Journal(id,i,type,IssuerContract.entries(i,type,fee),hash,fee);
  jdbc.update("insert into issuer_journal(journal_id,operation_id,customer_id,journal_type,fingerprint,document) values(?,?,?,?,?,?::jsonb)",id,i.operationId(),i.customerId(),type,IssuerContract.fingerprint(i),IssuerContract.json(j));
  int n=0;for(var line:j.lines())jdbc.update("insert into issuer_journal_entry(journal_id,line_no,account_code,asset,debit,credit) values(?,?,?,?,?,?)",id,++n,line.account(),line.asset(),line.debit(),line.credit());
 }
}
