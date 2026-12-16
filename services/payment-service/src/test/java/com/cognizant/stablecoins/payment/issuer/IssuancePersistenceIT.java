package com.cognizant.stablecoins.payment.issuer;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.*;
import org.flywaydb.core.Flyway;import org.junit.jupiter.api.*;import org.springframework.jdbc.core.JdbcTemplate;import org.springframework.jdbc.datasource.*;import org.springframework.transaction.support.TransactionTemplate;import org.testcontainers.containers.PostgreSQLContainer;import org.testcontainers.junit.jupiter.*;
import java.math.*;import java.time.*;import java.sql.Timestamp;import java.util.*;import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
@Testcontainers class IssuancePersistenceIT {

 @Container static final PostgreSQLContainer<?> POSTGRES=new PostgreSQLContainer<>(org.testcontainers.utility.DockerImageName.parse("public.ecr.aws/docker/library/postgres:16-alpine").asCompatibleSubstituteFor("postgres"));
 static JdbcTemplate jdbc;static TransactionTemplate tx;
 @BeforeAll static void schema(){var ds=new DriverManagerDataSource(POSTGRES.getJdbcUrl(),POSTGRES.getUsername(),POSTGRES.getPassword());
  int n=0;for(var module:List.of("payment-service","compliance-quote-service","blockchain-service","settlement-ledger-service","reconciliation-service")){
   var location=java.nio.file.Path.of(System.getProperty("basedir"),"..",module,"src/main/resources/db/migration").normalize().toAbsolutePath();
   Flyway.configure().dataSource(ds).table("issuer_it_history_"+(++n)).locations("filesystem:"+location).baselineOnMigrate(true).baselineVersion("0").load().migrate();
  }jdbc=new JdbcTemplate(ds);tx=new TransactionTemplate(new DataSourceTransactionManager(ds));tx.setTimeout(20);
  // Owner migrations intentionally contain no demo customer data. Seed the parent before issuer operations.
  jdbc.update("insert into customer(customer_id,name,customer_type) values (?,'Fictional issuer test customer','CORPORATE')",UUID.fromString("11111111-1111-1111-1111-111111111111"));
 }

 static final UUID CUSTOMER=UUID.fromString("11111111-1111-1111-1111-111111111111");
 final Instant now=IssuerContract.micros(Instant.now());
 IssuanceService service(){var access=new CustomerAccessProperties();access.setMemberships(Map.of("operator",new Membership(CUSTOMER,Set.of(Role.ISSUER_OPERATOR,Role.ISSUER_APPROVER)),"one",new Membership(CUSTOMER,Set.of(Role.ISSUER_APPROVER)),"two",new Membership(CUSTOMER,Set.of(Role.ISSUER_APPROVER)),"three",new Membership(CUSTOMER,Set.of(Role.ISSUER_APPROVER)),"payment-only",new Membership(CUSTOMER,Set.of(Role.PAYMENT_OPERATOR))));return new IssuanceService(jdbc,access,settings(),Clock.fixed(now,ZoneOffset.UTC));}
 IssuerSettings settings(){return new IssuerSettings(CUSTOMER,"customer",new IssuerContract.Identity(20261125,"0x"+"1".repeat(64),"0x"+"2".repeat(40),"0x"+"3".repeat(64),"0x"+"4".repeat(40),"0x"+"5".repeat(40)),new BigDecimal("10"),new BigDecimal("1000"),"v1",BigInteger.valueOf(1000000000));}
 AuthorizedCustomer actor(String name){return new AuthorizedCustomer(CUSTOMER,name);}
 UUID seed(){var id=UUID.randomUUID();tx.executeWithoutResult(t->service().request(id,"DEP_"+id,new BigDecimal("1.00"),now.plusSeconds(3600),true,actor("operator")));return id;}
 void qualify(UUID id){var i=new IssuerReads(jdbc).instruction(id);tx.executeWithoutResult(t->{
  var journal=new IssuerContract.Journal(UUID.randomUUID(),i,"DEPOSIT",IssuerContract.entries(i,"DEPOSIT",null),null,null);
  jdbc.update("insert into issuer_journal(journal_id,operation_id,customer_id,journal_type,fingerprint,document) values(?,?,?,'DEPOSIT',?,?::jsonb)",journal.journalId(),id,CUSTOMER,IssuerContract.fingerprint(i),IssuerContract.json(journal));int n=0;for(var line:journal.lines())jdbc.update("insert into issuer_journal_entry values(?,?,?,?,?,?)",journal.journalId(),++n,line.account(),line.asset(),line.debit(),line.credit());
  jdbc.update("insert into issuer_screening(operation_id,fingerprint,status,policy_version,simulated,checked_at,expires_at) values(?,?,'APPROVED','v1',true,?,?)",id,IssuerContract.fingerprint(i),Timestamp.from(now),Timestamp.from(now.plusSeconds(900)));
 });}
 @Test void depositReplayIsExactAndCannotCreateDuplicateReserveObligations(){var id=seed();var i=new IssuerReads(jdbc).instruction(id);tx.executeWithoutResult(t->service().request(id,i.depositReference(),i.amount(),i.expiresAt(),true,actor("operator")));assertThat(jdbc.queryForObject("select count(*) from issuer_deposit_confirmation where operation_id=?",Integer.class,id)).isOne();assertThatThrownBy(()->tx.executeWithoutResult(t->service().request(id,i.depositReference(),new BigDecimal("2"),i.expiresAt(),true,actor("operator")))).hasMessage("ISSUER_IDEMPOTENCY_CONFLICT");assertThatThrownBy(()->tx.executeWithoutResult(t->service().request(UUID.randomUUID(),i.depositReference(),i.amount(),i.expiresAt(),true,actor("operator")))).hasMessage("ISSUER_DEPOSIT_ALREADY_CONSUMED");}
 @Test void paymentRolesDoNotGrantIssuanceAndRequesterCannotApprove(){var id=seed();qualify(id);var fp=IssuerContract.fingerprint(new IssuerReads(jdbc).instruction(id));assertThatThrownBy(()->tx.executeWithoutResult(t->service().approve(id,fp,actor("operator")))).hasMessage("ISSUER_INDEPENDENT_APPROVAL_REQUIRED");assertThatThrownBy(()->tx.executeWithoutResult(t->service().request(UUID.randomUUID(),"DEPOSIT_ONLY",BigDecimal.ONE,now.plusSeconds(3600),true,actor("payment-only")))).hasMessageContaining("issuer membership");}
 @Test void concurrentApprovalsCannotExceedTwoAndOriginalHistoryIsSealed() throws Exception{var id=seed();qualify(id);var fp=IssuerContract.fingerprint(new IssuerReads(jdbc).instruction(id));var pool=Executors.newFixedThreadPool(3);var start=new CountDownLatch(1);try{var jobs=new ArrayList<Future<Boolean>>();for(var name:List.of("one","two","three"))jobs.add(pool.submit(()->{start.await();try{tx.executeWithoutResult(t->service().approve(id,fp,actor(name)));return true;}catch(RuntimeException e){return false;}}));start.countDown();int count=0;for(var job:jobs)if(job.get(30,TimeUnit.SECONDS))count++;assertThat(count).isEqualTo(2);}finally{pool.shutdownNow();}assertThatThrownBy(()->jdbc.update("delete from issuer_approval where operation_id=?",id)).hasMessageContaining("IMMUTABLE");assertThatThrownBy(()->jdbc.update("delete from issuer_deposit_confirmation where operation_id=?",id)).hasMessageContaining("IMMUTABLE");}
 @Test void missingAccountingPreventsApprovalAndFailureRollsBackDepositAndAudit(){var id=seed();var fp=IssuerContract.fingerprint(new IssuerReads(jdbc).instruction(id));assertThatThrownBy(()->tx.executeWithoutResult(t->service().approve(id,fp,actor("one")))).hasMessage("ISSUER_ACCOUNTING_REQUIRED");var rollback=UUID.randomUUID();assertThatThrownBy(()->tx.executeWithoutResult(t->{service().request(rollback,"DEP_"+rollback,BigDecimal.ONE,now.plusSeconds(3600),true,actor("operator"));throw new IllegalStateException("FAIL_AFTER_DEPOSIT");})).hasMessage("FAIL_AFTER_DEPOSIT");assertThat(jdbc.queryForObject("select count(*) from issuer_operation where operation_id=?",Integer.class,rollback)).isZero();assertThat(jdbc.queryForObject("select count(*) from issuer_operation_audit where operation_id=?",Integer.class,rollback)).isZero();}
}
