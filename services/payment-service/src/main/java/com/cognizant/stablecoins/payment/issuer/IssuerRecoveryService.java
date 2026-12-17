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
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
import java.sql.Timestamp;
import java.util.*;

/** Payment-owned recovery of unsigned simulated deposits; never cancels a signed hash. */
@Service @ConditionalOnProperty(name="app.issuer.enabled",havingValue="true")
public class IssuerRecoveryService {
 private final JdbcTemplate jdbc; private final CustomerAccessProperties access; private final IssuerSettings settings;
 private final Clock clock; private final IssuerReads reads; private final IssuanceService issuance;
 @org.springframework.beans.factory.annotation.Autowired
 public IssuerRecoveryService(JdbcTemplate jdbc,CustomerAccessProperties access,Environment env,IssuanceService issuance){
  this(jdbc,access,IssuerSettings.load(env),Clock.systemUTC(),issuance);
 }
 IssuerRecoveryService(JdbcTemplate jdbc,CustomerAccessProperties access,IssuerSettings settings,Clock clock,IssuanceService issuance){
  this.jdbc=jdbc;this.access=access;this.settings=settings;this.clock=clock;this.issuance=issuance;reads=new IssuerReads(jdbc);
 }
 private void member(String actor,UUID customer,Role role){var m=access.getMemberships().get(actor);
  if(m==null||!m.customerId().equals(customer)||!customer.equals(settings.customerId())||!m.roles().contains(role))
   throw new PaymentAccessException("ISSUER_ACCESS_DENIED","Current issuer membership is required");
 }
 private IssuerContract.Instruction locked(UUID id,AuthorizedCustomer actor,Role role){
  member(actor.actorId(),actor.customerId(),role);reads.lockOperation(id);var i=reads.instruction(id);
  if(!i.customerId().equals(actor.customerId())||!i.identity().equals(settings.identity()))throw new PaymentAccessException("ISSUER_ACCESS_DENIED","Issuer operation unavailable");
  reads.deposit(i);reads.unsigned(i);return i;
 }
 private static void fingerprint(IssuerContract.Instruction i,String expected){if(!IssuerContract.fingerprint(i).equals(expected))throw IssuerContract.invalid("RECOVERY_FINGERPRINT_CHANGED");}
 @Transactional
 public Object requestRefund(UUID id,UUID key,String expected,String reason,boolean confirmed,AuthorizedCustomer actor){
  if(!confirmed)throw IssuerContract.invalid("SIMULATED_REFUND_CONFIRMATION_REQUIRED");
  var i=locked(id,actor,Role.ISSUER_OPERATOR);fingerprint(i,expected);var now=IssuerContract.micros(clock.instant());
  if(reads.refundRequested(id)){var r=reads.refundRequest(i);
   if(!r.refundId().equals(key)||!r.requester().equals(actor.actorId())||!r.reason().equals(reason))throw IssuerContract.invalid("IDEMPOTENCY_CONFLICT");
   return issuance.view(id,actor);
  }
  reads.journal(i,"DEPOSIT");
  if("AUTHORIZATION_EXPIRED".equals(reason)&&now.isBefore(i.expiresAt()))throw IssuerContract.invalid("REFUND_REASON_CHANGED");
  if(Set.of("SCREENING_REJECTED","SCREENING_UNAVAILABLE").contains(reason)){
   var screening=reads.screeningEvidence(i);String required=reason.equals("SCREENING_REJECTED")?"REJECTED":"UNAVAILABLE";
   if(screening.size()!=1||!required.equals(screening.getFirst().get("status")))throw IssuerContract.invalid("REFUND_REASON_CHANGED");
  }
  var r=new IssuerRecovery.RefundRequest(key,i,actor.actorId(),reason,now);var fp=IssuerContract.fingerprint(r);
  jdbc.update("insert into issuer_refund_request(operation_id,refund_id,requester,fingerprint,document,requested_at) values(?,?,?,?,?::jsonb,?)",id,key,r.requester(),fp,IssuerContract.json(r),Timestamp.from(now));
  issuance.event(i,"IssuerSimulatedRefundRequested",actor.actorId());return issuance.view(id,actor);
 }
 @Transactional
 public Object approveRefund(UUID id,String expected,AuthorizedCustomer actor){
  var i=locked(id,actor,Role.ISSUER_APPROVER);var r=reads.refundRequest(i);var fp=IssuerContract.fingerprint(r);
  if(!fp.equals(expected)||Set.of(r.requester()).contains(actor.actorId())||i.requester().equals(actor.actorId()))throw IssuerContract.invalid("INDEPENDENT_REFUND_APPROVAL_REQUIRED");
  var votes=jdbc.queryForList("select actor_id from issuer_refund_approval where operation_id=?",String.class,id);
  if(votes.contains(actor.actorId()))return issuance.view(id,actor);
  if(votes.size()>=2)throw IssuerContract.invalid("REFUND_ALREADY_APPROVED");
  reads.journal(i,"DEPOSIT");var now=IssuerContract.micros(clock.instant());
  jdbc.update("insert into issuer_refund_approval(operation_id,actor_id,fingerprint,approved_at) values(?,?,?,?)",id,actor.actorId(),fp,Timestamp.from(now));
  issuance.event(i,"IssuerSimulatedRefundApprovalRecorded",actor.actorId());
  votes=jdbc.queryForList("select actor_id from issuer_refund_approval where operation_id=?",String.class,id);
  if(votes.size()==2){
   member(r.requester(),i.customerId(),Role.ISSUER_OPERATOR);for(var voter:votes)member(voter,i.customerId(),Role.ISSUER_APPROVER);
   var receipt=new IssuerRecovery.RefundReceipt(r,"SIM-REFUND-"+id,i.amount(),true,now);
   jdbc.update("insert into issuer_refund_confirmation(operation_id,reference,fingerprint,amount,simulated,document,confirmed_at) values(?,?,?,?,true,?::jsonb,?)",id,receipt.reference(),fp,receipt.amount(),IssuerContract.json(receipt),Timestamp.from(now));
   reads.refund(i);issuance.event(i,"IssuerSimulatedRefundConfirmed",actor.actorId());
  }
  return issuance.view(id,actor);
 }
 @Transactional
 public Object requestRescreen(UUID id,UUID key,String expected,AuthorizedCustomer actor){
  var i=locked(id,actor,Role.ISSUER_OPERATOR);fingerprint(i,expected);reads.notRecovering(i);settings.require(i);
  var prior=jdbc.queryForList("select operation_id,requester,fingerprint from issuer_rescreen_request where request_id=?",key);
  if(!prior.isEmpty()){
   var r=prior.getFirst();if(!id.equals(r.get("operation_id"))||!actor.actorId().equals(r.get("requester"))||!expected.equals(r.get("fingerprint")))throw IssuerContract.invalid("IDEMPOTENCY_CONFLICT");
   return issuance.view(id,actor);
  }
  var now=IssuerContract.micros(clock.instant());i.fresh(now);var screening=reads.screeningEvidence(i);
  if(screening.size()!=1)throw IssuerContract.invalid("SCREENING_OR_REVIEW_PENDING");
  var current=screening.getFirst();if("APPROVED".equals(current.get("status"))&&now.isBefore(((Timestamp)current.get("expires_at")).toInstant()))throw IssuerContract.invalid("FRESH_SCREENING_ALREADY_AVAILABLE");
  int revision=jdbc.queryForObject("select coalesce(max(revision),0)+1 from issuer_rescreen_request where operation_id=?",Integer.class,id);
  jdbc.update("insert into issuer_rescreen_request(request_id,operation_id,revision,fingerprint,requester,requested_at) values(?,?,?,?,?,?)",key,id,revision,expected,actor.actorId(),Timestamp.from(now));
  issuance.event(i,"IssuerRescreenRequested",actor.actorId());return issuance.view(id,actor);
 }
}
