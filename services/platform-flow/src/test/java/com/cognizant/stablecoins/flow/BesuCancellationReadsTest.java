package com.cognizant.stablecoins.flow;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.*;
import java.math.BigDecimal;
import java.sql.*;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.cognizant.stablecoins.flow.LifecycleReadModels.*;
class BesuCancellationReadsTest {
 final JdbcTemplate jdbc=mock(JdbcTemplate.class);final BesuCancellationReads reads=new BesuCancellationReads(jdbc,new ObjectMapper());
 final SettlementBinding.Execution e=new SettlementBinding.Execution(UUID.randomUUID(),SettlementBindingTest.review(SettlementBindingTest.instruction()));
 final Instant now=e.instruction().deliverBy().plusSeconds(10);
 final BesuCancellationReads.Request q=new BesuCancellationReads.Request(UUID.randomUUID(),e,"operator","Expired before signing",now,now.plusSeconds(86400));
 @Test void recoveryRequestAndJournalLinksRoundTripWithoutChangingExecution(){
  var saved=SettlementBindingJson.read(SettlementBindingJson.write(q),BesuCancellationReads.Request.class);
  assertThat(saved).isEqualTo(q);assertThat(saved.execution()).isEqualTo(e);
  assertThat(SettlementBindingJson.fingerprint(saved)).isEqualTo(SettlementBindingJson.fingerprint(q));
  var ids=new UUID[]{UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID()};
  assertThat(SettlementBindingJson.read(SettlementBindingJson.write(ids),UUID[].class)).containsExactly(ids);
 }
 @Test void requestCannotRenewTransferAuthorityOrLivePastOneDay(){
  assertThatThrownBy(()->e.review().requireFresh(now)).hasMessage("SETTLEMENT_REVIEW_NOT_CURRENT");
  assertThatThrownBy(()->new BesuCancellationReads.Request(q.requestId(),e,"operator",q.reason(),now,now.plusSeconds(86401))).isInstanceOf(IllegalStateException.class);
  assertThatThrownBy(()->q.requireCurrent(q.expiresAt())).hasMessageContaining("REQUEST_EXPIRED");
  assertThatThrownBy(()->new BesuCancellationReads.Request(q.requestId(),e,"operator","bad",now,now.plusSeconds(60))).isInstanceOf(IllegalStateException.class);
 }
 @Test void quoteAndDeliveryDeadlineMustBothHaveExpired(){
  assertThatThrownBy(()->BesuCancellationReads.requireExpired(e,e.review().expiresAt())).hasMessageContaining("EXPIRY_REQUIRED");
  assertThatCode(()->BesuCancellationReads.requireExpired(e,e.instruction().deliverBy())).doesNotThrowAnyException();
 }
 @ParameterizedTest @ValueSource(strings={"besu_signed_submission","besu_final_receipt","besu_submission_audit","besu_ledger_receipt","payment_besu_failure","payment_besu_closure"})
 void anySignedOrConclusiveEvidenceRefusesUnsignedRecovery(String table){
  when(jdbc.queryForObject(anyString(),eq(Integer.class),eq(e.executionId()))).thenAnswer(c->((String)c.getArgument(0)).contains("from "+table+" ")?1:0);
  assertThatThrownBy(()->reads.requireUnsigned(e)).hasMessage("BESU_CANCELLATION_UNSIGNED_REQUIRED");
  verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test @SuppressWarnings({"rawtypes","unchecked"}) void approvalsBindTwoDifferentActorsToExactRequestAndHistoricalFenceTime() throws Exception {
  var actors=new ArrayList<>(List.of("approver-one","approver-two"));
  when(jdbc.query(anyString(),any(RowMapper.class),eq(q.requestId()))).thenAnswer(c->{
   var rows=new ArrayList<String>();for(String actor:actors){var r=mock(ResultSet.class);when(r.getString(1)).thenReturn(actor);
    when(r.getTimestamp(2)).thenReturn(Timestamp.from(now.plusSeconds(1)));when(r.getString(3)).thenReturn(SettlementBindingJson.fingerprint(q));
    rows.add((String)((RowMapper)c.getArgument(1)).mapRow(r,0));}return rows;
  });
  assertThat(reads.requireApproved(q,now.plusSeconds(2))).containsExactlyElementsOf(actors);
  actors.set(1,actors.getFirst());assertThatThrownBy(()->reads.requireApproved(q,now.plusSeconds(2))).hasMessageContaining("TWO_APPROVALS_REQUIRED");
  actors.set(1,"operator");assertThatThrownBy(()->reads.requireApproved(q,now.plusSeconds(2))).hasMessageContaining("EVIDENCE_CONFLICT");
 }
 @Test void compensationMustExactlyReverseOriginalAssetLinesWithOriginalEvidence(){
  var mapper=new ObjectMapper();var id=UUID.randomUUID();
  var old=new Journal(id,"PAY-1","CORR-1","FUNDING","POSTED","funding",mapper.createObjectNode(),List.of(new Entry("110002","USD",BigDecimal.TEN,BigDecimal.ZERO),new Entry("110001","USD",BigDecimal.ZERO,BigDecimal.TEN)));
  var reverse=new Journal(UUID.randomUUID(),"PAY-1","CORR-1","CANCEL_FUNDING","POSTED",BesuCancellationReads.reference(id),old.evidence(),List.of(new Entry("110002","USD",BigDecimal.ZERO,BigDecimal.TEN),new Entry("110001","USD",BigDecimal.TEN,BigDecimal.ZERO)));
  assertThatCode(()->BesuCancellationReads.requireCompensation(old,reverse)).doesNotThrowAnyException();
  var wrong=new Journal(reverse.journalId(),reverse.paymentId(),reverse.correlationId(),reverse.type(),reverse.status(),reverse.reference(),reverse.evidence(),old.entries());
  assertThatThrownBy(()->BesuCancellationReads.requireCompensation(old,wrong)).hasMessageContaining("EVIDENCE_CONFLICT");
 }

 @Test void recoveryIsRestrictedToLocalProfileAndOnlySafeFailureCodesAreExposed(){
  var env=new org.springframework.mock.env.MockEnvironment();
  assertThatThrownBy(()->BesuCancellationReads.requireLocal(env)).hasMessageContaining("LOCAL_PROFILE_REQUIRED");
  env.setActiveProfiles("local");assertThatCode(()->BesuCancellationReads.requireLocal(env)).doesNotThrowAnyException();
  env.setActiveProfiles("local","aws-dev");assertThatThrownBy(()->BesuCancellationReads.requireLocal(env)).hasMessageContaining("LOCAL_PROFILE_REQUIRED");
  assertThat(BesuCancellationReads.errorCode(new IllegalStateException("RPC error https://credential@provider"))).isEqualTo("BESU_CANCELLATION_STEP_DEFERRED");
  assertThat(BesuCancellationReads.errorCode(new IllegalStateException("BESU_CANCELLATION_FENCE_REQUIRED"))).isEqualTo("BESU_CANCELLATION_FENCE_REQUIRED");
 }
}
