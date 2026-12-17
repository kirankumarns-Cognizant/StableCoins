package com.cognizant.stablecoins.payment.issuer;

import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.payment.exception.PaymentAccessException;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.math.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;

/** Payment owner: simulated deposit intake, immutable mint instruction and approvals. */
@Service @ConditionalOnProperty(name="app.issuer.enabled",havingValue="true")
public class IssuanceService {
 private final JdbcTemplate jdbc;private final CustomerAccessProperties access;
 private final IssuerSettings settings;private final IssuerReads reads;private final Clock clock;
 @org.springframework.beans.factory.annotation.Autowired
 public IssuanceService(JdbcTemplate jdbc,CustomerAccessProperties access,Environment env){this(jdbc,access,IssuerSettings.load(env),Clock.systemUTC());}
 IssuanceService(JdbcTemplate jdbc,CustomerAccessProperties access,IssuerSettings settings,Clock clock){this.jdbc=jdbc;this.access=access;this.settings=settings;this.clock=clock;reads=new IssuerReads(jdbc);}
 private void member(AuthorizedCustomer actor,Role role){
  var m=access.getMemberships().get(actor.actorId());
  if(m==null||!m.customerId().equals(actor.customerId())||!actor.customerId().equals(settings.customerId())||!m.roles().contains(role))throw new PaymentAccessException("ISSUER_ACCESS_DENIED","Current issuer membership is required");
 }
 public Map<String,Object> options(AuthorizedCustomer actor){
  var m=access.getMemberships().get(actor.actorId());if(m==null||!m.customerId().equals(actor.customerId())||Collections.disjoint(m.roles(),Set.of(Role.ISSUER_OPERATOR,Role.ISSUER_APPROVER,Role.ISSUER_CUSTOMER,Role.ISSUER_ADMIN))||!actor.customerId().equals(settings.customerId()))throw new PaymentAccessException("ISSUER_ACCESS_DENIED","Issuer customer mismatch");
  var options=new LinkedHashMap<String,Object>(Map.of("enabled",true,"fundingSimulated",true,"identity",settings.identity(),"customerId",settings.customerId(),"customerActor",settings.customerActor(),"maximumOperationUsd",settings.maximumOperation().toPlainString(),"maximumOutstandingUsd",settings.maximumOutstanding().toPlainString(),"policyVersion",settings.policyVersion(),"requiredApprovals",2,"canRequest",m.roles().contains(Role.ISSUER_OPERATOR)));options.put("actorId",actor.actorId());options.put("roles",m.roles());return options;
 }
 @Transactional(isolation=Isolation.READ_COMMITTED)
 public Object request(UUID key,String deposit,BigDecimal amount,Instant expiresAt,boolean depositConfirmed,AuthorizedCustomer actor){
  member(actor,Role.ISSUER_OPERATOR);if(!depositConfirmed)throw IssuerContract.invalid("SIMULATED_DEPOSIT_CONFIRMATION_REQUIRED");
  jdbc.queryForObject("select pg_advisory_xact_lock(hashtextextended(?,0))",Object.class,"issuer-deposits:"+settings.customerId());
  var prior=jdbc.queryForList("select operation_id from issuer_operation where operation_id=?",UUID.class,key);
  if(!prior.isEmpty()){
   var i=reads.instruction(key);if(!i.customerId().equals(actor.customerId())||!i.requester().equals(actor.actorId())||!i.depositReference().equals(deposit)||i.amount().compareTo(IssuerContract.usd(amount))!=0||!i.expiresAt().equals(IssuerContract.micros(expiresAt)))throw IssuerContract.invalid("IDEMPOTENCY_CONFLICT");return view(key,actor);
  }
  var now=IssuerContract.micros(clock.instant());
  var i=new IssuerContract.Instruction(key,actor.customerId(),"ISS-"+key,deposit,actor.actorId(),settings.customerActor(),settings.identity(),settings.policyVersion(),settings.maximumGasWei(),amount,now,expiresAt);
  i.fresh(now);settings.require(i);
  var existing=jdbc.queryForObject("select coalesce(sum(amount),0) from issuer_deposit_confirmation where customer_id=?",BigDecimal.class,actor.customerId());
  for(var refunded:jdbc.queryForList("select r.operation_id from issuer_refund_reconciliation r join issuer_operation o using(operation_id) where o.customer_id=?",UUID.class,actor.customerId()))existing=existing.subtract(reads.refundReport(reads.instruction(refunded)).refund().amount());
  if(existing.add(i.amount()).compareTo(settings.maximumOutstanding())>0)throw IssuerContract.invalid("SIMULATED_RESERVE_LIMIT_EXCEEDED");
  if(!jdbc.queryForList("select operation_id from issuer_deposit_confirmation where customer_id=? and deposit_reference=?",UUID.class,actor.customerId(),deposit).isEmpty())throw IssuerContract.invalid("DEPOSIT_ALREADY_CONSUMED");
  var fp=IssuerContract.fingerprint(i);
  jdbc.update("insert into issuer_operation(operation_id,customer_id,correlation_id,requester,document,fingerprint,created_at,expires_at) values(?,?,?,?,?::jsonb,?,?,?)",key,actor.customerId(),i.correlationId(),actor.actorId(),IssuerContract.json(i),fp,Timestamp.from(now),Timestamp.from(i.expiresAt()));
  jdbc.update("insert into issuer_deposit_confirmation(operation_id,customer_id,deposit_reference,amount,fingerprint,simulated) values(?,?,?,?,?,true)",key,actor.customerId(),deposit,i.amount(),fp);
  event(i,"IssuerDepositRecorded",actor.actorId());return view(key,actor);
 }
 @Transactional(isolation=Isolation.READ_COMMITTED)
 public Object approve(UUID id,String expected,AuthorizedCustomer actor){
  member(actor,Role.ISSUER_APPROVER);scope(id,actor);reads.lockOperation(id);jdbc.queryForList("select operation_id from issuer_operation where operation_id=? for update",id);
  var i=reads.instruction(id);settings.require(i);reads.notRecovering(i);var fp=IssuerContract.fingerprint(i);var now=IssuerContract.micros(clock.instant());
  if(actor.actorId().equals(i.requester())||!fp.equals(expected))throw IssuerContract.invalid("INDEPENDENT_APPROVAL_REQUIRED");
  var votes=reads.approvalEvidence(i);if(votes.stream().anyMatch(v->actor.actorId().equals(v.get("actor_id"))))return view(id,actor);
  i.fresh(now);reads.deposit(i);reads.journal(i,"DEPOSIT");
  var screened=reads.screeningEvidence(i);
  if(screened.size()!=1||!"APPROVED".equals(screened.getFirst().get("status"))||now.isBefore(((Timestamp)screened.getFirst().get("checked_at")).toInstant())||!now.isBefore(((Timestamp)screened.getFirst().get("expires_at")).toInstant()))throw IssuerContract.invalid("FRESH_SCREENING_REQUIRED");
  if(votes.size()>=2)throw IssuerContract.invalid("ALREADY_APPROVED");
  var review=screened.getFirst().get("request_id");
  if(review==null)jdbc.update("insert into issuer_approval(operation_id,actor_id,actor_role,fingerprint,approved_at) values(?,?,'ISSUER_APPROVER',?,?)",id,actor.actorId(),fp,Timestamp.from(now));
  else jdbc.update("insert into issuer_screening_approval(operation_id,request_id,actor_id,fingerprint,approved_at) values(?,?,?,?,?)",id,review,actor.actorId(),fp,Timestamp.from(now));
  event(i,"IssuerApprovalRecorded",actor.actorId());return view(id,actor);
 }
 private void scope(UUID id,AuthorizedCustomer actor){
  var owners=jdbc.queryForList("select customer_id from issuer_operation where operation_id=?",UUID.class,id);
  if(owners.size()!=1||!actor.customerId().equals(owners.getFirst())||!settings.customerId().equals(actor.customerId()))throw new PaymentAccessException("ISSUER_ACCESS_DENIED","Issuer operation unavailable");
 }
 @Transactional(readOnly=true)
 public List<Map<String,Object>> list(AuthorizedCustomer actor){options(actor);return jdbc.queryForList("select operation_id from issuer_operation where customer_id=? order by created_at desc limit 20",UUID.class,actor.customerId()).stream().map(id->view(id,actor)).toList();}
 @Transactional(readOnly=true)
 public Map<String,Object> view(UUID id,AuthorizedCustomer actor){
  scope(id,actor);var i=reads.instruction(id);var fp=IssuerContract.fingerprint(i);var m=access.getMemberships().get(actor.actorId());
  var votes=reads.approvalEvidence(i);
  var screening=reads.screeningEvidence(i);
  var signed=jdbc.queryForList("select status,tx_hash,nonce,gas_limit,gas_price,signed_at from issuer_mint_submission where operation_id=?",id);
  var receipt=jdbc.queryForList("select tx_hash,block_number,block_hash,success,gas_used,gas_price,fee_wei,supply_after,balance_after from issuer_mint_receipt where operation_id=?",id);
  var recon=jdbc.queryForList("select status,source_hash,document::text as document,matched_at from issuer_reconciliation where operation_id=?",id);
  var journals=jdbc.queryForList("select journal_id,journal_type,status,document::text as document,posted_at from issuer_journal where operation_id=? order by posted_at,journal_type",id);
  if(!recon.isEmpty()){var report=IssuerContract.read((String)recon.getFirst().get("document"),IssuerContract.Reconciliation.class);if(!i.equals(report.instruction())||!IssuerContract.fingerprint(report).equals(recon.getFirst().get("source_hash"))||!"MATCHED".equals(recon.getFirst().get("status")))throw IssuerContract.invalid("RECONCILIATION_CHANGED");}
  var refundRequests=jdbc.queryForList("select fingerprint,document::text as document from issuer_refund_request where operation_id=?",id);
  var refundVotes=jdbc.queryForList("select actor_id,approved_at from issuer_refund_approval where operation_id=? order by approved_at,actor_id",id);
  var refundConfirmations=jdbc.queryForList("select reference,document::text as document,confirmed_at from issuer_refund_confirmation where operation_id=?",id);
  var refundReconciliations=jdbc.queryForList("select status,document::text as document,source_hash from issuer_refund_reconciliation where operation_id=?",id);
  if(!refundConfirmations.isEmpty())reads.refund(i);
  if(!refundReconciliations.isEmpty())reads.refundReport(i);
  var reviews=jdbc.queryForList("select request_id,revision,requested_at from issuer_rescreen_request where operation_id=? order by revision",id);
  String stage=!refundReconciliations.isEmpty()?"SIMULATED_REFUND_RECONCILED":!refundConfirmations.isEmpty()?"SIMULATED_REFUND_ACCOUNTING_PENDING":!refundRequests.isEmpty()?"AWAITING_REFUND_APPROVALS":!recon.isEmpty()?"RECONCILED":!receipt.isEmpty()?(Boolean.TRUE.equals(receipt.getFirst().get("success"))?"MINT_CONFIRMED_ACCOUNTING_PENDING":"MINT_REVERTED_DEPOSIT_OBLIGATION_RETAINED"):!signed.isEmpty()?(String)signed.getFirst().get("status"):!clock.instant().isBefore(i.expiresAt())?"EXPIRED_DEPOSIT_OBLIGATION_RETAINED":screening.isEmpty()?(reviews.isEmpty()?"SCREENING_PENDING":"RESCREEN_PENDING"):!clock.instant().isBefore(((Timestamp)screening.getFirst().get("expires_at")).toInstant())?"SCREENING_EXPIRED_DEPOSIT_OBLIGATION_RETAINED":!"APPROVED".equals(screening.getFirst().get("status"))?"SCREENING_"+screening.getFirst().get("status"):journals.isEmpty()?"DEPOSIT_ACCOUNTING_PENDING":votes.size()==2?"APPROVED":"AWAITING_APPROVALS";
  var result=new LinkedHashMap<String,Object>();result.put("instruction",i);result.put("fingerprint",fp);result.put("stage",stage);result.put("approvals",votes);result.put("screening",screening);result.put("submission",decimalEvidence(signed));result.put("receipt",decimalEvidence(receipt));result.put("journals",journals);result.put("reconciliation",recon);result.put("findings",jdbc.queryForList("select reason,recorded_at from issuer_reconciliation_finding where operation_id=? order by recorded_at",id));
  result.put("refundRequests",refundRequests);result.put("refundApprovals",refundVotes);result.put("refundConfirmations",refundConfirmations);result.put("refundReconciliation",refundReconciliations);result.put("rescreenRequests",reviews);
  result.put("canRequestRefund",m!=null&&m.roles().contains(Role.ISSUER_OPERATOR)&&signed.isEmpty()&&refundRequests.isEmpty()&&journals.stream().anyMatch(j->"DEPOSIT".equals(j.get("journal_type"))));
  var refundRequest=refundRequests.isEmpty()?null:reads.refundRequest(i);
  result.put("canApproveRefund",m!=null&&m.roles().contains(Role.ISSUER_APPROVER)&&refundRequest!=null&&!actor.actorId().equals(i.requester())&&!actor.actorId().equals(refundRequest.requester())&&refundVotes.size()<2&&refundVotes.stream().noneMatch(v->actor.actorId().equals(v.get("actor_id")))&&signed.isEmpty());
  result.put("canRequestRescreen",m!=null&&m.roles().contains(Role.ISSUER_OPERATOR)&&signed.isEmpty()&&refundRequests.isEmpty()&&clock.instant().isBefore(i.expiresAt())&&screening.size()==1&&(!"APPROVED".equals(screening.getFirst().get("status"))||!clock.instant().isBefore(((Timestamp)screening.getFirst().get("expires_at")).toInstant())));
  result.put("canApprove",m!=null&&m.roles().contains(Role.ISSUER_APPROVER)&&!actor.actorId().equals(i.requester())&&votes.stream().noneMatch(v->actor.actorId().equals(v.get("actor_id")))&&votes.size()<2&&signed.isEmpty()&&stage.equals("AWAITING_APPROVALS"));return result;
 }
 private static Object decimalEvidence(Object value){
  if(value instanceof BigDecimal decimal)return decimal.toPlainString();if(value instanceof BigInteger integer)return integer.toString();
  if(value instanceof List<?> list)return list.stream().map(IssuanceService::decimalEvidence).toList();
  if(value instanceof Map<?,?> map){var result=new LinkedHashMap<String,Object>();map.forEach((k,v)->result.put(k.toString(),decimalEvidence(v)));return result;}return value;
 }
 void event(IssuerContract.Instruction i,String type,String actor){
  var id=UUID.randomUUID();var payload=Map.of("actorId",actor,"operationFingerprint",IssuerContract.fingerprint(i),"fundingSimulated",true);
  var envelope=new LinkedHashMap<String,Object>();envelope.put("eventId",id);envelope.put("eventType",type);envelope.put("eventVersion","issuer-1.0");envelope.put("operationId",i.operationId());envelope.put("paymentId",null);envelope.put("correlationId",i.correlationId());envelope.put("timestamp",clock.instant());envelope.put("payload",payload);
  String json=IssuerContract.json(envelope);
  jdbc.update("insert into issuer_operation_audit(event_id,operation_id,event_type,actor_id,envelope) values(?,?,?,?,?::jsonb)",id,i.operationId(),type,actor,json);
  jdbc.update("insert into payment_outbox_event(event_id,event_type,event_version,aggregate_id,correlation_id,payload,status) values(?,?,'issuer-1.0',?,?,?,'PENDING')",id.toString(),type,i.operationId().toString(),i.correlationId(),json);
 }
}
