package com.cognizant.stablecoins.payment.settlement;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.payment.service.PaymentService;
import com.cognizant.stablecoins.payment.exception.PaymentAccessException;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
class BesuCancellationServiceTest {
 final SettlementFundingServiceTest f=new SettlementFundingServiceTest();
 final PaymentService payments=mock(PaymentService.class);final JdbcTemplate jdbc=mock(JdbcTemplate.class);
 final BesuCancellationReads reads=mock(BesuCancellationReads.class);final CustomerAccessProperties access=new CustomerAccessProperties();
 BesuCancellationReads.Request q;BesuCancellationService service;Instant now;
 @BeforeEach void setup(){
  f.setup();f.payment.setStatus("FUNDED");f.account.setBalance(new BigDecimal("15"));now=f.e.instruction().deliverBy().plusSeconds(10);
  access.setMemberships(Map.of("operator",new Membership(f.actor.customerId(),Set.of(Role.PAYMENT_OPERATOR,Role.PAYMENT_APPROVER)),
   "a",new Membership(f.actor.customerId(),Set.of(Role.PAYMENT_APPROVER)),"b",new Membership(f.actor.customerId(),Set.of(Role.PAYMENT_APPROVER))));
  q=new BesuCancellationReads.Request(UUID.randomUUID(),f.e,"operator","Expired before signing",now,now.plusSeconds(86400));
  when(reads.execution(f.e.executionId())).thenReturn(f.e);when(reads.request(q.requestId())).thenReturn(q);
  when(reads.requireFundingCommand(anyString())).thenReturn(f.e);
  when(jdbc.queryForObject(anyString(),eq(Integer.class),any(Object[].class))).thenReturn(0);
  service=new BesuCancellationService(payments,f.payments,f.accounts,f.history,access,jdbc,f.mapper,reads,Clock.fixed(now,ZoneOffset.UTC));
 }
 AuthorizedCustomer actor(String name){return new AuthorizedCustomer(f.actor.customerId(),name);}
 @Test void requestPreservesOriginalExecutionAndDoesNotDebitOrSign(){
  var saved=service.request(f.e.instruction().paymentId(),q.requestId(),f.e.executionId(),SettlementBindingJson.fingerprint(f.e),q.reason(),f.actor);
  assertThat(saved.execution()).isEqualTo(f.e);assertThat(saved.expiresAt()).isEqualTo(now.plusSeconds(86400));
  verify(reads).requireEligible(f.e,now);verify(jdbc).update(startsWith("insert into payment_besu_cancellation_request"),any(Object[].class));
  verifyNoInteractions(f.accounts,f.history);
 }
 @Test void wrongExecutionFingerprintCannotCreateRequest(){
  assertThatThrownBy(()->service.request(f.e.instruction().paymentId(),q.requestId(),f.e.executionId(),"0".repeat(64),q.reason(),f.actor)).hasMessageContaining("EVIDENCE_CONFLICT");
  verify(reads,never()).requireEligible(any(),any());verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void customerDenialPrecedesCrossOwnerReads(){
  doThrow(new PaymentAccessException("CUSTOMER_SCOPE_MISMATCH","denied")).when(payments).getPayment(f.e.instruction().paymentId(),f.actor);
  assertThatThrownBy(()->service.request(f.e.instruction().paymentId(),q.requestId(),f.e.executionId(),SettlementBindingJson.fingerprint(f.e),q.reason(),f.actor)).isInstanceOf(PaymentAccessException.class);
  verifyNoInteractions(reads,jdbc);
 }
 @Test void requesterCannotApproveEvenWhenTheyAlsoHaveApproverRole(){
  assertThatThrownBy(()->service.approve(f.e.instruction().paymentId(),q.requestId(),SettlementBindingJson.fingerprint(q),f.actor)).hasMessageContaining("independent");
  verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void independentCurrentMemberCanApproveAndDuplicateVoteDoesNotWriteAgain(){
  service.approve(f.e.instruction().paymentId(),q.requestId(),SettlementBindingJson.fingerprint(q),actor("a"));
  verify(jdbc).update(startsWith("insert into payment_besu_cancellation_approval"),any(Object[].class));
  clearInvocations(jdbc);
  when(jdbc.queryForList(startsWith("select actor_id from payment_besu_cancellation_approval"),eq(String.class),eq(q.requestId()),eq("a"))).thenReturn(List.of("a"));
  service.approve(f.e.instruction().paymentId(),q.requestId(),SettlementBindingJson.fingerprint(q),actor("a"));
  verify(jdbc,never()).update(anyString(),any(Object[].class));verifyNoInteractions(f.accounts,f.history);
 }
 @Test void revokedOrForeignMembershipCannotApprove(){
  access.setMemberships(Map.of("a",new Membership(UUID.randomUUID(),Set.of(Role.PAYMENT_APPROVER))));
  assertThatThrownBy(()->service.approve(f.e.instruction().paymentId(),q.requestId(),SettlementBindingJson.fingerprint(q),actor("a"))).isInstanceOf(PaymentAccessException.class);
  verifyNoInteractions(reads,jdbc);
 }
 List<Map<String,Object>> events(String status){
  var rows=new ArrayList<Map<String,Object>>();
  for(String type:List.of("BesuFundingAuthorized","SettlementRecommendationExecuted")){
   String id=UUID.randomUUID().toString();var event=f.mapper.createObjectNode();event.put("eventId",id);event.put("eventType",type);event.put("eventVersion","1.0");event.put("paymentId",f.e.instruction().paymentId());event.put("correlationId",f.e.instruction().correlationId());
   var payload=event.putObject("payload");payload.set("review",FlowJson.value(f.mapper,SettlementBindingJson.write(f.e.review()),com.fasterxml.jackson.databind.JsonNode.class));payload.put("state","EXECUTED");
   var row=new HashMap<String,Object>();row.put("event_id",id);row.put("event_type",type);row.put("payload",event.toString());row.put("status",status);row.put("retry_count",5);row.put("last_error","No configured queue for event type "+type);row.put("published_at",null);rows.add(row);
  }return rows;
 }
 void eventRows(List<Map<String,Object>> rows){when(jdbc.queryForList(startsWith("select event_id,event_type,payload"),eq(f.e.instruction().paymentId()))).thenReturn(rows);}
 @Test void terminalRoutingFailuresAreAuditedAndRequeuedWithSameEventIdsOnlyAfterFence(){
  var rows=events("FAILED");eventRows(rows);service.advance(q.requestId());
  verify(reads).requireFenced(q);verify(jdbc,times(2)).update(startsWith("insert into payment_besu_event_replay_audit"),any(Object[].class));
  for(var row:rows)verify(jdbc).update("update payment_outbox_event set status='PENDING',retry_count=0 where event_id=? and status='FAILED'",row.get("event_id"));
  verifyNoInteractions(f.accounts,f.history);
 }
 @Test void replayRequiresFenceAndRejectsAnotherFailureCause(){
  eventRows(events("FAILED"));doThrow(new IllegalStateException("BESU_CANCELLATION_FENCE_REQUIRED")).when(reads).requireFenced(q);
  assertThatThrownBy(()->service.advance(q.requestId())).hasMessageContaining("FENCE_REQUIRED");verify(jdbc,never()).update(anyString(),any(Object[].class));
  doNothing().when(reads).requireFenced(q);var rows=events("FAILED");rows.getFirst().put("last_error","Unexpected network failure");eventRows(rows);
  assertThatThrownBy(()->service.advance(q.requestId())).hasMessageContaining("REPLAY_REVIEW_REQUIRED");verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void missingLedgerAcknowledgementCannotRestoreAccount(){
  eventRows(events("PUBLISHED"));service.advance(q.requestId());verifyNoInteractions(f.accounts,f.history);
 }
 @Test void refundCreditsExactPrincipalOnceAcrossRepeatedWorkerCalls(){
  eventRows(events("PUBLISHED"));var refunded=new AtomicBoolean();
  when(jdbc.queryForObject(startsWith("select exists(select 1 from "),eq(Boolean.class),eq(f.e.executionId()))).thenAnswer(c->{
   String sql=c.getArgument(0);return sql.contains("besu_cancellation_ledger_ack")||sql.contains("payment_besu_cancellation_refund")&&refunded.get();});
  when(jdbc.queryForMap(startsWith("select account_id,source_usd"),eq(f.e.executionId()))).thenReturn(Map.of("account_id",f.account.getAccountId(),"source_usd",f.e.instruction().sourceUsd()));
  when(jdbc.update(startsWith("insert into payment_besu_cancellation_refund"),any(Object[].class))).thenAnswer(c->{refunded.set(true);return 1;});
  service.advance(q.requestId());service.advance(q.requestId());
  assertThat(f.account.getBalance()).isEqualByComparingTo("20");verify(f.accounts,times(1)).saveAndFlush(f.account);
  verify(reads,times(2)).requireRefunded(q);verifyNoInteractions(f.history);assertThat(f.payment.getStatus()).isEqualTo("FUNDED");
 }
}
