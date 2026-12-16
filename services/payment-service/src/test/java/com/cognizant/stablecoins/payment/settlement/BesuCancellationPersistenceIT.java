package com.cognizant.stablecoins.payment.settlement;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.intent.*;
import com.cognizant.stablecoins.payment.api.dto.PaymentIntentRequest;
import com.cognizant.stablecoins.payment.domain.SupportedCurrency;
import com.cognizant.stablecoins.payment.model.*;
import com.cognizant.stablecoins.payment.repository.*;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.payment.service.PaymentService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
/** PostgreSQL owner storage and account atomicity. External owner proofs are fixtures; full distributed acceptance is separate. */
@Testcontainers
class BesuCancellationPersistenceIT {
 @Container static final PostgreSQLContainer<?> POSTGRES=new PostgreSQLContainer<>(org.testcontainers.utility.DockerImageName.parse("public.ecr.aws/docker/library/postgres:16-alpine").asCompatibleSubstituteFor("postgres"));
 static JdbcTemplate jdbc;static TransactionTemplate tx;static Flyway flyway;
 final ObjectMapper mapper=new ObjectMapper().findAndRegisterModules();
 record Seed(SettlementExecutionClaim claim,BesuCancellationReads.Request request,UUID account){}
 @BeforeAll static void schema(){
  var ds=new DriverManagerDataSource(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());
  flyway=Flyway.configure().dataSource(ds).locations("classpath:db/migration").load();flyway.migrate();
  jdbc=new JdbcTemplate(ds);tx=new TransactionTemplate(new DataSourceTransactionManager(ds));tx.setTimeout(15);
  // Only external acknowledgement presence is modelled here. Their authority/compensation is tested in their owners.
  jdbc.execute("create table besu_cancellation_ledger_ack(execution_id uuid primary key,request_id uuid,request_fingerprint text)");
  jdbc.execute("create table besu_cancellation_release(execution_id uuid primary key,request_id uuid,request_fingerprint text)");
 }
 Seed seed(){
  var c=SettlementExecutionClaimPersistenceIT.seed(jdbc,tx);var e=c.execution();var i=e.instruction();
  tx.executeWithoutResult(t->new SettlementExecutionClaimStore(jdbc).capture(c));
  var account=jdbc.queryForObject("select sender_account_id from payment where payment_id=?",UUID.class,i.paymentId());
  var receipt=new SettlementFundingService.Receipt(e,account,new BigDecimal("20"),new BigDecimal("20").subtract(i.sourceUsd()),"operator",UUID.randomUUID(),c.claimedAt());
  tx.executeWithoutResult(t->{
   jdbc.update("update account set balance=? where account_id=?",receipt.balanceAfter(),account);jdbc.update("update payment set status='FUNDED' where payment_id=?",i.paymentId());
   for(String type:List.of("BesuFundingAuthorized","SettlementRecommendationExecuted")){
    String id=type.equals("BesuFundingAuthorized")?receipt.eventId().toString():UUID.randomUUID().toString();var event=mapper.createObjectNode();
    event.put("eventId",id);event.put("eventType",type);event.put("eventVersion","1.0");event.put("paymentId",i.paymentId());event.put("correlationId",i.correlationId());
    var payload=event.putObject("payload");payload.set("review",FlowJson.value(mapper,SettlementBindingJson.write(e.review()),com.fasterxml.jackson.databind.JsonNode.class));payload.put("state","EXECUTED");
    jdbc.update("insert into payment_outbox_event(event_id,event_type,event_version,aggregate_id,correlation_id,payload,status) values(?,?,'1.0',?,?,?,'PUBLISHED')",id,type,i.paymentId(),i.correlationId(),event.toString());
   }
   new SettlementFundingStore(jdbc).capture(receipt);
  });
  Instant at=i.deliverBy().plusSeconds(10);var q=new BesuCancellationReads.Request(UUID.randomUUID(),e,"operator","Expired before signing",at,at.plusSeconds(86400));
  jdbc.update("insert into payment_besu_cancellation_request(request_id,execution_id,payment_id,customer_id,requester,reason,request_document,request_fingerprint,requested_at,expires_at) values(?,?,?,?,?,?,?::jsonb,?,?,?)",
    q.requestId(),e.executionId(),i.paymentId(),i.customerId(),q.requester(),q.reason(),SettlementBindingJson.write(q),SettlementBindingJson.fingerprint(q),Timestamp.from(at),Timestamp.from(q.expiresAt()));
  return new Seed(c,q,account);
 }
 void approve(Seed f,String actor){var q=f.request();jdbc.update("insert into payment_besu_cancellation_approval(request_id,actor_id,actor_role,request_fingerprint,approved_at) values(?,?,'PAYMENT_APPROVER',?,?)",q.requestId(),actor,SettlementBindingJson.fingerprint(q),Timestamp.from(q.requestedAt().plusSeconds(1)));}
 @Test void requesterAndThirdApproverAreRejectedAndHistoryIsImmutable(){
  var f=seed();assertThatThrownBy(()->approve(f,"operator")).hasMessageContaining("INDEPENDENT_APPROVAL_REQUIRED");approve(f,"one");approve(f,"two");
  assertThatThrownBy(()->approve(f,"three")).hasMessageContaining("INDEPENDENT_APPROVAL_REQUIRED");
  assertThatThrownBy(()->jdbc.update("delete from payment_besu_cancellation_request where request_id=?",f.request().requestId())).hasMessageContaining("IMMUTABLE");
  assertThatThrownBy(()->jdbc.update("delete from payment_besu_cancellation_approval where request_id=?",f.request().requestId())).hasMessageContaining("IMMUTABLE");
 }
 @Test void concurrentApproversCannotCommitMoreThanTwoVotes() throws Exception {
  var f=seed();var pool=Executors.newFixedThreadPool(3);var start=new CountDownLatch(1);
  try{var results=new ArrayList<Future<Boolean>>();for(String actor:List.of("one","two","three"))results.add(pool.submit(()->{start.await();try{tx.executeWithoutResult(t->approve(f,actor));return true;}catch(org.springframework.dao.DataAccessException conflict){return false;}}));start.countDown();
   int successes=0;for(var result:results)if(result.get(20,TimeUnit.SECONDS))successes++;assertThat(successes).isEqualTo(2);
   assertThat(jdbc.queryForObject("select count(*) from payment_besu_cancellation_approval where request_id=?",Integer.class,f.request().requestId())).isEqualTo(2);
  }finally{pool.shutdownNow();}
 }
 BesuCancellationService owner(Seed f,boolean failAfterCredit){
  var e=f.claim().execution();var i=e.instruction();var reads=mock(BesuCancellationReads.class);when(reads.request(f.request().requestId())).thenReturn(f.request());when(reads.requireFundingCommand(anyString())).thenReturn(e);
  var payments=mock(PaymentRepository.class);var accounts=mock(AccountRepository.class);
  when(payments.lockByPaymentId(i.paymentId())).thenAnswer(c->{
   jdbc.queryForObject("select payment_id from payment where payment_id=? for update",String.class,i.paymentId());
   var p=new Payment();p.setPaymentId(i.paymentId());p.setCorrelationId(i.correlationId());p.setAmount(i.sourceUsd());p.setSenderAccountId(f.account());p.setSourceCurrency("USD");p.setPaymentRail("STABLECOIN");p.setStatus("FUNDED");
   var request=new PaymentIntentRequest(BeneficiaryOutcome.TOKEN_WALLET,i.deliverBy(),i.maximumFeeUsd(),SupportedCurrency.USD,RoutingPriority.LOWEST_COST,Set.of(),true,new SettlementSelection("besu-local",i.context().token().contract(),i.tokenAmount()));
   p.setIntent(new PaymentIntentSnapshot(i.intentId(),i.intentVersion(),i.customerId(),"operator",e.review().assessedAt(),SettlementAsset.DEMOUSD,true,false,request,new CustomerRoutingPolicy("private-v1",Set.of(BeneficiaryOutcome.TOKEN_WALLET),Set.of(e.review().providerId()),i.maximumFeeUsd(),2),new ConfirmedSettlement(i.context(),i.tokenAmount(),i.recipient())));return Optional.of(p);
  });
  when(accounts.lockByAccountId(f.account())).thenAnswer(c->{var a=new Account();a.setAccountId(f.account());a.setCustomerId(i.customerId());a.setCurrency("USD");a.setStatus("ACTIVE");a.setAccountType("DEMO_SIMULATED_USD");a.setBalance(jdbc.queryForObject("select balance from account where account_id=? for update",BigDecimal.class,f.account()));return Optional.of(a);});
  when(accounts.saveAndFlush(any())).thenAnswer(c->{Account a=c.getArgument(0);jdbc.update("update account set balance=? where account_id=?",a.getBalance(),a.getAccountId());if(failAfterCredit)throw new IllegalStateException("ROLLBACK_AFTER_CREDIT");return a;});
  return new BesuCancellationService(mock(PaymentService.class),payments,accounts,mock(PaymentStatusHistoryRepository.class),new CustomerAccessProperties(),jdbc,mapper,reads,Clock.fixed(f.request().requestedAt(),ZoneOffset.UTC));
 }
 void acknowledged(Seed f){jdbc.update("insert into besu_cancellation_ledger_ack values(?,?,?)",f.claim().execution().executionId(),f.request().requestId(),SettlementBindingJson.fingerprint(f.request()));}
 @Test void concurrentWorkerReplayRestoresSimulatedPrincipalExactlyOnce() throws Exception {
  var f=seed();acknowledged(f);var owner=owner(f,false);var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
  try{Callable<Void> run=()->{start.await();tx.executeWithoutResult(t->owner.advance(f.request().requestId()));return null;};var a=pool.submit(run);var b=pool.submit(run);start.countDown();a.get(20,TimeUnit.SECONDS);b.get(20,TimeUnit.SECONDS);
   assertThat(jdbc.queryForObject("select balance from account where account_id=?",BigDecimal.class,f.account())).isEqualByComparingTo("20");
   assertThat(jdbc.queryForObject("select count(*) from payment_besu_cancellation_refund where execution_id=?",Integer.class,f.claim().execution().executionId())).isOne();
  }finally{pool.shutdownNow();}
 }
 @Test void failedCreditRollsBackAccountEventReplayAndReplayAudit(){
  var f=seed();acknowledged(f);var owner=owner(f,true);var e=f.claim().execution();
  jdbc.update("update payment_outbox_event set status='FAILED',retry_count=5,last_error='No configured queue for event type '||event_type where aggregate_id=?",e.instruction().paymentId());
  assertThatThrownBy(()->tx.executeWithoutResult(t->owner.advance(f.request().requestId()))).hasMessage("ROLLBACK_AFTER_CREDIT");
  assertThat(jdbc.queryForObject("select balance from account where account_id=?",BigDecimal.class,f.account())).isEqualByComparingTo(new BigDecimal("20").subtract(e.instruction().sourceUsd()));
  assertThat(jdbc.queryForObject("select count(*) from payment_besu_cancellation_refund where execution_id=?",Integer.class,e.executionId())).isZero();
  assertThat(jdbc.queryForObject("select count(*) from payment_besu_event_replay_audit where request_id=?",Integer.class,f.request().requestId())).isZero();
  assertThat(jdbc.queryForObject("select count(*) from payment_outbox_event where aggregate_id=? and status='FAILED' and retry_count=5",Integer.class,e.instruction().paymentId())).isEqualTo(2);
 }
 @Test void fullPaymentMigrationChainValidates(){flyway.validate();assertThat(flyway.info().current().getVersion().toString()).isEqualTo("22");}
}
