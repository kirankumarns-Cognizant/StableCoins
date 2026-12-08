package com.cognizant.stablecoins.flow;
import org.springframework.jdbc.core.JdbcTemplate;
import java.math.*;
import java.time.*;
import java.util.*;

/** Shared-schema reads only; issuer owner services write only their own tables. */
public final class IssuerReads {
 private final JdbcTemplate jdbc;
 private UUID cursor=new UUID(0,0);
 public synchronized List<UUID> scan(UUID customer){
  var ids=jdbc.queryForList("select operation_id from issuer_operation where customer_id=? and operation_id>? order by operation_id limit 20",UUID.class,customer,cursor);
  if(ids.isEmpty()){cursor=new UUID(0,0);return ids;}cursor=ids.getLast();return ids;
 }
 public IssuerReads(JdbcTemplate jdbc){this.jdbc=jdbc;}
 public IssuerContract.Instruction instruction(UUID id){
  var rows=jdbc.queryForList("select document::text,fingerprint,customer_id,correlation_id,requester,created_at,expires_at from issuer_operation where operation_id=?",id);
  if(rows.size()!=1)throw IssuerContract.invalid("OPERATION_NOT_FOUND");var row=rows.getFirst();
  var i=IssuerContract.read((String)row.get("document"),IssuerContract.Instruction.class);
  if(!id.equals(i.operationId())||!i.customerId().equals(row.get("customer_id"))||!i.correlationId().equals(row.get("correlation_id"))||!i.requester().equals(row.get("requester"))||!i.createdAt().equals(((java.sql.Timestamp)row.get("created_at")).toInstant())||!i.expiresAt().equals(((java.sql.Timestamp)row.get("expires_at")).toInstant())||!IssuerContract.fingerprint(i).equals(row.get("fingerprint")))throw IssuerContract.invalid("SOURCE_CHANGED");return i;
 }
 public List<UUID> pending(String ownerTable){
  if(!Set.of("issuer_screening","issuer_reconciliation").contains(ownerTable))throw new IllegalArgumentException();
  return jdbc.queryForList("select o.operation_id from issuer_operation o where not exists(select 1 from "+ownerTable+" x where x.operation_id=o.operation_id) order by o.created_at limit 20",UUID.class);
 }
 public void deposit(IssuerContract.Instruction i){
  var rows=jdbc.queryForList("select customer_id,simulated,fingerprint,amount,deposit_reference from issuer_deposit_confirmation where operation_id=?",i.operationId());
  if(rows.size()!=1||!i.customerId().equals(rows.getFirst().get("customer_id"))||!Boolean.TRUE.equals(rows.getFirst().get("simulated"))||!Objects.equals(rows.getFirst().get("fingerprint"),IssuerContract.fingerprint(i))||i.amount().compareTo((BigDecimal)rows.getFirst().get("amount"))!=0||!i.depositReference().equals(rows.getFirst().get("deposit_reference")))throw IssuerContract.invalid("QUALIFIED_SIMULATED_DEPOSIT_REQUIRED");
 }
 public void approved(IssuerContract.Instruction i,Instant now){
  i.fresh(now);deposit(i);
  var screening=jdbc.queryForList("select fingerprint,status,expires_at from issuer_screening where operation_id=?",i.operationId());
  if(screening.size()!=1||!IssuerContract.fingerprint(i).equals(screening.getFirst().get("fingerprint"))||!"APPROVED".equals(screening.getFirst().get("status"))||!now.isBefore(((java.sql.Timestamp)screening.getFirst().get("expires_at")).toInstant()))throw IssuerContract.invalid("FRESH_SCREENING_REQUIRED");
  var votes=jdbc.queryForList("select actor_id,fingerprint,approved_at from issuer_approval where operation_id=?",i.operationId());
  if(votes.size()!=2||votes.stream().map(r->r.get("actor_id")).distinct().count()!=2||votes.stream().anyMatch(r->i.requester().equals(r.get("actor_id"))||!IssuerContract.fingerprint(i).equals(r.get("fingerprint"))||((java.sql.Timestamp)r.get("approved_at")).toInstant().isAfter(now)))throw IssuerContract.invalid("TWO_INDEPENDENT_APPROVALS_REQUIRED");
  journal(i,"DEPOSIT");
 }
 public IssuerContract.Journal journal(IssuerContract.Instruction i,String type){
  var rows=jdbc.queryForList("select journal_id,customer_id,status,document::text,fingerprint from issuer_journal where operation_id=? and journal_type=?",i.operationId(),type);
  if(rows.size()!=1||!IssuerContract.fingerprint(i).equals(rows.getFirst().get("fingerprint")))throw IssuerContract.invalid("ACCOUNTING_REQUIRED");
  var j=IssuerContract.read((String)rows.getFirst().get("document"),IssuerContract.Journal.class);
  if(!j.journalId().equals(rows.getFirst().get("journal_id"))||!i.customerId().equals(rows.getFirst().get("customer_id"))||!"POSTED".equals(rows.getFirst().get("status"))||!i.equals(j.instruction())||!type.equals(j.type()))throw IssuerContract.invalid("ACCOUNTING_SOURCE_CHANGED");
  var lines=jdbc.queryForList("select account_code,asset,debit,credit from issuer_journal_entry where journal_id=? order by line_no",j.journalId());
  var actual=lines.stream().map(r->new IssuerContract.Line((String)r.get("account_code"),(String)r.get("asset"),(BigDecimal)r.get("debit"),(BigDecimal)r.get("credit"))).toList();
  if(!actual.equals(j.lines()))throw IssuerContract.invalid("ACCOUNTING_LINES_CHANGED");
  if(!type.equals("DEPOSIT")){var r=type.equals("MINT_GAS")?receiptOutcome(i):receipt(i);if(!j.transactionHash().equals(r.get("tx_hash"))||j.feeWei().compareTo(((BigDecimal)r.get("fee_wei")).toBigIntegerExact())!=0)throw IssuerContract.invalid("ACCOUNTING_RECEIPT_CHANGED");}
  return j;
 }
 public Map<String,Object> receipt(IssuerContract.Instruction i){
  var r=receiptOutcome(i);if(!Boolean.TRUE.equals(r.get("success")))throw IssuerContract.invalid("CONFIRMED_MINT_REQUIRED");return r;
 }
 public Map<String,Object> receiptOutcome(IssuerContract.Instruction i){
  var rows=jdbc.queryForList("select r.*,r.document::text as receipt_document,s.status as submission_status,s.before_supply,s.before_balance,s.gas_limit,s.gas_price as signed_gas_price,s.fingerprint as signed_fingerprint from issuer_mint_receipt r join issuer_mint_submission s using(operation_id,tx_hash) where r.operation_id=?",i.operationId());
  if(rows.size()!=1||!IssuerContract.fingerprint(i).equals(rows.getFirst().get("fingerprint"))||!(Boolean.TRUE.equals(rows.getFirst().get("success"))?"CONFIRMED":"REVERTED").equals(rows.getFirst().get("submission_status")))throw IssuerContract.invalid("CONFIRMED_MINT_REQUIRED");
  var row=rows.getFirst();var r=IssuerContract.read((String)row.get("receipt_document"),IssuerContract.MintReceipt.class);
  if(!i.equals(r.instruction())||!r.transactionHash().equals(row.get("tx_hash"))||!r.blockHash().equals(row.get("block_hash"))||r.blockNumber()!=((Number)row.get("block_number")).longValue()||r.success()!=Boolean.TRUE.equals(row.get("success"))||!IssuerContract.fingerprint(i).equals(row.get("signed_fingerprint")))throw IssuerContract.invalid("RECEIPT_SOURCE_CHANGED");
  for(var pair:Map.of("gas_used",r.gasUsed(),"gas_price",r.gasPrice(),"fee_wei",r.feeWei(),"supply_after",r.supplyAfter(),"balance_after",r.balanceAfter(),"before_supply",r.supplyBefore(),"before_balance",r.balanceBefore(),"signed_gas_price",r.gasPrice()).entrySet())if(!pair.getValue().equals(((BigDecimal)row.get(pair.getKey())).toBigIntegerExact()))throw IssuerContract.invalid("RECEIPT_NUMBERS_CHANGED");
  if(r.gasUsed().compareTo(((BigDecimal)row.get("gas_limit")).toBigIntegerExact())>0)throw IssuerContract.invalid("RECEIPT_GAS_CHANGED");return row;
 }
 public boolean exists(String table,UUID id){
  if(!Set.of("issuer_deposit_confirmation","issuer_screening","issuer_mint_receipt","issuer_reconciliation").contains(table))throw new IllegalArgumentException();
  return !jdbc.queryForList("select operation_id from "+table+" where operation_id=?",UUID.class,id).isEmpty();
 }
}
