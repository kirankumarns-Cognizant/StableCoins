package com.cognizant.stablecoins.blockchain.besu;
import com.cognizant.stablecoins.flow.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import java.time.*;
import java.util.*;
import static org.mockito.Mockito.*;
import static org.assertj.core.api.Assertions.*;
import static com.cognizant.stablecoins.blockchain.besu.BesuLiquidityStoreTest.*;
class BesuCancellationChainServiceTest {
 final JdbcTemplate jdbc=mock(JdbcTemplate.class);final BesuCancellationReads reads=mock(BesuCancellationReads.class);final BesuLiquidityStore liquidity=mock(BesuLiquidityStore.class);
 final SettlementBinding.Execution e=execution(CONTEXT,"PAY-CANCEL-CHAIN","1","0.1");final Instant now=e.instruction().deliverBy().plusSeconds(1);
 final BesuCancellationReads.Request q=new BesuCancellationReads.Request(UUID.randomUUID(),e,"operator","Expired before signing",now,now.plusSeconds(86400));
 final com.cognizant.stablecoins.platform.security.CustomerMembershipProperties access=new com.cognizant.stablecoins.platform.security.CustomerMembershipProperties();
 final BesuCancellationChainService owner=new BesuCancellationChainService(jdbc,liquidity,reads,Clock.fixed(now,ZoneOffset.UTC),access);
 @BeforeEach void setup(){when(reads.request(q.requestId())).thenReturn(q);when(reads.requireApproved(q,now)).thenReturn(List.of("one","two"));
  var members=new HashMap<String,com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Membership>();
  members.put("operator",new com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Membership(e.instruction().customerId(),Set.of(com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.PAYMENT_OPERATOR)));
  for(String actor:List.of("one","two"))members.put(actor,new com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Membership(e.instruction().customerId(),Set.of(com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.PAYMENT_APPROVER)));access.setMemberships(members);
 }
 @Test void revokedApproverCannotAcquireSigningFence(){
  var changed=new HashMap<>(access.getMemberships());changed.remove("two");access.setMemberships(changed);
  assertThatThrownBy(()->owner.advance(q.requestId())).hasMessage("BESU_CANCELLATION_CURRENT_MEMBERSHIP_REQUIRED");verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void lockPrecedesApprovalValidationAndFenceCommitsBeforeAnyRelease(){
  owner.advance(q.requestId());var order=inOrder(liquidity,reads,jdbc);order.verify(liquidity).lock(e.context());order.verify(reads).requireApproved(q,now);order.verify(reads).requireEligible(e,now);
  verify(jdbc).update(startsWith("insert into besu_cancellation_fence"),any(Object[].class));verify(reads,never()).requireRefunded(any());
  verify(jdbc,never()).update(startsWith("insert into besu_cancellation_release"),any(Object[].class));
 }
 @Test void priorSignatureOrExpiredRecoveryApprovalPreventsFence(){
  doThrow(new IllegalStateException("BESU_CANCELLATION_UNSIGNED_REQUIRED")).when(reads).requireEligible(e,now);
  assertThatThrownBy(()->owner.advance(q.requestId())).hasMessageContaining("UNSIGNED_REQUIRED");verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void fenceDoesNotReleaseWithoutRefundAcknowledgement(){
  when(jdbc.queryForList(startsWith("select request_id from besu_cancellation_fence"),eq(UUID.class),eq(e.executionId()))).thenReturn(List.of(q.requestId()));
  owner.advance(q.requestId());verify(reads).requireFenced(q);verify(jdbc,never()).update(anyString(),any(Object[].class));
 }
 @Test void releaseRequiresExactOwnerAcknowledgementsAndPreservesPinnedRecord(){
  when(jdbc.queryForList(startsWith("select request_id from besu_cancellation_fence"),eq(UUID.class),eq(e.executionId()))).thenReturn(List.of(q.requestId()));
  when(jdbc.queryForList(startsWith("select execution_id from payment_besu_cancellation_refund"),eq(UUID.class),eq(e.executionId()))).thenReturn(List.of(e.executionId()));
  owner.advance(q.requestId());verify(reads).requireRefunded(q);verify(jdbc).update(startsWith("insert into besu_cancellation_release"),any(Object[].class));
  verify(jdbc,never()).update(startsWith("update besu_liquidity_commitment"),any(Object[].class));
 }
}
