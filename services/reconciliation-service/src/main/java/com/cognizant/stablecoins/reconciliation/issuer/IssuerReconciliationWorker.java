package com.cognizant.stablecoins.reconciliation.issuer;
import com.cognizant.stablecoins.flow.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import java.math.*;
import java.time.*;
import java.util.*;
@Component @EnableScheduling
@ConditionalOnProperty(name={"app.issuer.enabled","app.issuer.workers-enabled"},havingValue="true")
public class IssuerReconciliationWorker {
 private final JdbcTemplate jdbc;private final IssuerReads reads;private final IssuerSettings settings;private final TransactionTemplate tx;
 public IssuerReconciliationWorker(JdbcTemplate jdbc,Environment env,PlatformTransactionManager manager){this.jdbc=jdbc;settings=IssuerSettings.load(env);reads=new IssuerReads(jdbc);tx=new TransactionTemplate(manager);tx.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);}
 @Scheduled(fixedDelayString="${app.issuer.poll-ms:3000}") public void poll(){
  for(var id:reads.scan(settings.customerId()))try{tx.executeWithoutResult(t->reconcile(id));}catch(RuntimeException error){
   var code=error.getMessage()!=null&&error.getMessage().matches("ISSUER_[A-Z0-9_]{1,100}")?error.getMessage():"ISSUER_EVIDENCE_UNAVAILABLE";
   jdbc.update("insert into issuer_reconciliation_finding(operation_id,reason) values(?,?) on conflict(operation_id,reason) do nothing",id,code);
  }
 }
 void reconcile(UUID id){
  var i=reads.instruction(id);settings.require(i);if(reads.exists("issuer_reconciliation",id)||!reads.exists("issuer_mint_receipt",id))return;
  reads.deposit(i);var row=reads.receipt(i);var receipt=IssuerContract.read((String)row.get("receipt_document"),IssuerContract.MintReceipt.class);
  var journals=List.of("DEPOSIT","ISSUANCE","TOKEN_ISSUANCE","MINT_GAS").stream().map(type->reads.journal(i,type)).toList();
  var deposits=jdbc.queryForObject("select coalesce(sum(d.amount),0) from issuer_deposit_confirmation d join issuer_operation o using(operation_id) where d.customer_id=? and o.document->'identity'->>'contract'=?",BigDecimal.class,i.customerId(),i.identity().contract());
  var confirmed=jdbc.queryForObject("select coalesce(sum(d.amount),0) from issuer_mint_receipt r join issuer_deposit_confirmation d using(operation_id) join issuer_operation o using(operation_id) where r.success and d.customer_id=? and o.document->'identity'->>'contract'=?",BigDecimal.class,i.customerId(),i.identity().contract());
  var reserve=balance(i,"ISSUER_SIM_RESERVE",true);var pending=balance(i,"ISSUER_PENDING_DEPOSIT",false);var outstanding=balance(i,"ISSUER_OUTSTANDING_LIABILITY",false);
  if(reserve.compareTo(deposits)!=0||outstanding.compareTo(confirmed)!=0)throw IssuerContract.invalid("DEPOSIT_OR_ISSUANCE_BOOKS_MISMATCH");
  var report=new IssuerContract.Reconciliation(i,receipt,journals,reserve,pending,outstanding,confirmed.movePointRight(6).toBigIntegerExact(),IssuerContract.micros(Instant.now()));
  jdbc.update("insert into issuer_reconciliation(operation_id,fingerprint,status,document,source_hash) values(?,?,'MATCHED',?::jsonb,?) on conflict(operation_id) do nothing",id,IssuerContract.fingerprint(i),IssuerContract.json(report),IssuerContract.fingerprint(report));
 }
 private BigDecimal balance(IssuerContract.Instruction i,String account,boolean debit){
  var value=jdbc.queryForObject("select coalesce(sum(e.debit-e.credit),0) from issuer_journal_entry e join issuer_journal j using(journal_id) where j.customer_id=? and j.document->'instruction'->'identity'->>'contract'=? and e.account_code=? and e.asset='USD'",BigDecimal.class,i.customerId(),i.identity().contract(),account);return debit?value:value.negate();
 }
}
