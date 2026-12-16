package com.cognizant.stablecoins.ledger.besu;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.ledger.accounting.*;
import com.cognizant.stablecoins.ledger.service.LedgerPostingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.cognizant.stablecoins.ledger.besu.BesuAccountingTestData.*;
/** Real ledger posting/constraints; upstream committed command and cancellation authority are explicit fixtures. */
@DataJpaTest(properties="app.besu.accounting.enabled=true") @ActiveProfiles("test")
@AutoConfigureTestDatabase(replace=AutoConfigureTestDatabase.Replace.NONE) @Testcontainers
@Transactional(propagation=Propagation.NOT_SUPPORTED)
@Import({LedgerPostingService.class,AccountingProperties.class,AccountingPolicy.class,BesuAccountingPolicy.class,BesuAccountingService.class})
class BesuCancellationAccountingPersistenceIT {
 @Container static PostgreSQLContainer<?> postgres=new PostgreSQLContainer<>(org.testcontainers.utility.DockerImageName.parse("public.ecr.aws/docker/library/postgres:16-alpine").asCompatibleSubstituteFor("postgres"));
 @DynamicPropertySource static void database(DynamicPropertyRegistry r){r.add("spring.datasource.url",postgres::getJdbcUrl);r.add("spring.datasource.username",postgres::getUsername);r.add("spring.datasource.password",postgres::getPassword);}
 @Autowired JdbcTemplate jdbc;@Autowired LedgerPostingService ledger;@Autowired BesuAccountingService accounting;@Autowired PlatformTransactionManager manager;
 @MockBean BesuAccountingStore originals;
 final ObjectMapper mapper=new ObjectMapper().findAndRegisterModules();
 BesuCancellationReads reads;BesuFundingHandler handler;BesuCancellationAccountingService owner;BesuCancellationReads.Request q;TransactionTemplate tx;
 @BeforeEach void setup(){
  reset(originals);var e=execution("PAY-"+UUID.randomUUID());var now=e.instruction().deliverBy().plusSeconds(10);
  q=new BesuCancellationReads.Request(UUID.randomUUID(),e,"operator","Expired before signing",now,now.plusSeconds(86400));
  jdbc.execute("create table if not exists payment_besu_funding(execution_id uuid primary key,event_id text)");
  jdbc.execute("create table if not exists payment_outbox_event(event_id text primary key,payload text,status text)");
  String event=UUID.randomUUID().toString();jdbc.update("insert into payment_besu_funding values(?,?)",e.executionId(),event);jdbc.update("insert into payment_outbox_event values(?,'funding-command','PUBLISHED')",event);
  reads=mock(BesuCancellationReads.class);when(reads.request(q.requestId())).thenReturn(q);
  handler=mock(BesuFundingHandler.class);when(handler.handle("funding-command")).thenAnswer(c->accounting.fundAndAllocate(e,SettlementFundingReads.reference(e)));
  owner=new BesuCancellationAccountingService(jdbc,reads,ledger,handler,new LifecycleReadModels(jdbc,mapper));tx=new TransactionTemplate(manager);tx.setTimeout(20);tx.setIsolationLevel(org.springframework.transaction.TransactionDefinition.ISOLATION_READ_COMMITTED);
 }
 int journals(){return jdbc.queryForObject("select count(*) from ledger_journal where payment_id=?",Integer.class,q.execution().instruction().paymentId());}
 @Test void compensationIsBalancedPerAccountAndAssetAndOriginalsRemainPosted(){
  tx.executeWithoutResult(t->owner.advance(q.requestId()));tx.executeWithoutResult(t->owner.advance(q.requestId()));
  assertThat(journals()).isEqualTo(6);
  assertThat(jdbc.queryForObject("select count(*) from ledger_journal where payment_id=? and status<>'POSTED'",Integer.class,q.execution().instruction().paymentId())).isZero();
  assertThat(jdbc.queryForList("select e.ledger_account_id,e.asset from ledger_entry e where e.payment_id=? group by e.ledger_account_id,e.asset having sum(e.debit-e.credit)<>0",q.execution().instruction().paymentId())).isEmpty();
  assertThat(jdbc.queryForObject("select count(*) from besu_cancellation_ledger_ack where execution_id=?",Integer.class,q.execution().executionId())).isOne();
  assertThatThrownBy(()->jdbc.update("delete from besu_cancellation_ledger_ack where execution_id=?",q.execution().executionId())).hasMessageContaining("IMMUTABLE");
 }
 @Test void acknowledgementFailureRollsBackAllNewPostings(){
  jdbc.execute("alter table besu_cancellation_ledger_ack add constraint cancellation_test_ack_failure check(false) not valid");
  try{assertThatThrownBy(()->tx.executeWithoutResult(t->owner.advance(q.requestId()))).isInstanceOf(RuntimeException.class);assertThat(journals()).isZero();}
  finally{jdbc.execute("alter table besu_cancellation_ledger_ack drop constraint cancellation_test_ack_failure");}
 }
 @Test void concurrentCompensationCommitsOneSetOfJournals() throws Exception {
  var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
  try{Callable<Void> run=()->{start.await();tx.executeWithoutResult(t->owner.advance(q.requestId()));return null;};var a=pool.submit(run);var b=pool.submit(run);start.countDown();a.get(30,TimeUnit.SECONDS);b.get(30,TimeUnit.SECONDS);assertThat(journals()).isEqualTo(6);}
  finally{pool.shutdownNow();}
 }
}
