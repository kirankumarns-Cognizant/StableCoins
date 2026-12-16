package com.cognizant.stablecoins.ledger.issuer;
import com.cognizant.stablecoins.flow.*;
import org.flywaydb.core.Flyway;import org.junit.jupiter.api.*;import org.springframework.jdbc.core.JdbcTemplate;import org.springframework.jdbc.datasource.*;import org.springframework.transaction.support.TransactionTemplate;import org.testcontainers.containers.PostgreSQLContainer;import org.testcontainers.junit.jupiter.*;
import java.math.*;import java.time.*;import java.sql.Timestamp;import java.util.*;import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
@Testcontainers class IssuerLedgerPersistenceIT {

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

 IssuerSettings settings(){return new IssuerSettings(UUID.fromString("11111111-1111-1111-1111-111111111111"),"customer",new IssuerContract.Identity(20261125,"0x"+"1".repeat(64),"0x"+"2".repeat(40),"0x"+"3".repeat(64),"0x"+"4".repeat(40),"0x"+"5".repeat(40)),new BigDecimal("10"),new BigDecimal("1000"),"v1",BigInteger.valueOf(1000000000));}
 IssuerContract.Instruction seed(){var id=UUID.randomUUID();var now=IssuerContract.micros(Instant.now());var settings=settings();var i=new IssuerContract.Instruction(id,settings.customerId(),"ISS-"+id,"DEP_"+id,"operator","customer",settings.identity(),"v1",settings.maximumGasWei(),BigDecimal.ONE,now,now.plusSeconds(3600));tx.executeWithoutResult(t->{jdbc.update("insert into issuer_operation values(?,?,?,?,?::jsonb,?,?,?)",id,i.customerId(),i.correlationId(),i.requester(),IssuerContract.json(i),IssuerContract.fingerprint(i),Timestamp.from(now),Timestamp.from(i.expiresAt()));jdbc.update("insert into issuer_deposit_confirmation(operation_id,customer_id,deposit_reference,amount,fingerprint,simulated) values(?,?,?,?,?,true)",id,i.customerId(),i.depositReference(),i.amount(),IssuerContract.fingerprint(i));});return i;}
 IssuerLedgerWorker owner(){return new IssuerLedgerWorker(jdbc,settings(),tx);}
 @Test void concurrentDepositPostingCommitsOneBalancedJournal() throws Exception{var i=seed();var pool=Executors.newFixedThreadPool(2);try{Callable<Void> work=()->{tx.executeWithoutResult(t->owner().post(i.operationId()));return null;};var a=pool.submit(work);var b=pool.submit(work);a.get(30,TimeUnit.SECONDS);b.get(30,TimeUnit.SECONDS);}finally{pool.shutdownNow();}var j=new IssuerReads(jdbc).journal(i,"DEPOSIT");assertThat(j.lines()).hasSize(2);assertThat(jdbc.queryForObject("select count(*) from issuer_journal where operation_id=?",Integer.class,i.operationId())).isOne();}
 @Test void postedJournalCannotBeChangedOrHaveNewLinesAppended(){var i=seed();tx.executeWithoutResult(t->owner().post(i.operationId()));var j=new IssuerReads(jdbc).journal(i,"DEPOSIT");assertThatThrownBy(()->jdbc.update("delete from issuer_journal_entry where journal_id=?",j.journalId())).hasMessageContaining("IMMUTABLE");assertThatThrownBy(()->jdbc.update("insert into issuer_journal_entry values(?,3,'EXTRA','USD',1,0)",j.journalId())).hasMessageContaining("SEALED");}
 @Test void interruptedPostingRollsBackEveryLineAndParent(){var i=seed();assertThatThrownBy(()->tx.executeWithoutResult(t->{owner().post(i.operationId());throw new IllegalStateException("FAIL_AFTER_POSTING");})).hasMessage("FAIL_AFTER_POSTING");assertThat(jdbc.queryForObject("select count(*) from issuer_journal where operation_id=?",Integer.class,i.operationId())).isZero();}
 @Test void databaseRejectsJournalThatBalancesOnlyAcrossDifferentAssets(){
  var i=seed();var id=UUID.randomUUID();
  // The deferred constraint fails at commit, so Spring wraps the PostgreSQL error.
  assertThatThrownBy(()->tx.executeWithoutResult(t->{
   jdbc.update("insert into issuer_journal(journal_id,operation_id,customer_id,journal_type,fingerprint,document) values(?,?,?,'DEPOSIT',?,'{}')",id,i.operationId(),i.customerId(),IssuerContract.fingerprint(i));
   jdbc.update("insert into issuer_journal_entry values(?,1,'A','USD',1,0)",id);
   jdbc.update("insert into issuer_journal_entry values(?,2,'B','IDEMOUSD',0,1)",id);
  })).rootCause().isInstanceOf(org.postgresql.util.PSQLException.class)
    .hasMessageContaining("ISSUER_JOURNAL_UNBALANCED");
  assertThat(jdbc.queryForObject("select count(*) from issuer_journal where journal_id=?",Integer.class,id)).isZero();
  assertThat(jdbc.queryForObject("select count(*) from issuer_journal_entry where journal_id=?",Integer.class,id)).isZero();
 }

 void confirmedMint(IssuerContract.Instruction i){var hash="0x"+IssuerContract.fingerprint(i);var receipt=new IssuerContract.MintReceipt(i,hash,"0x"+"b".repeat(64),10,true,BigInteger.valueOf(50000),BigInteger.valueOf(1000),BigInteger.valueOf(50000000),BigInteger.ZERO,i.tokenUnits(),BigInteger.ZERO,i.tokenUnits(),"QBFT_COMMITTED");tx.executeWithoutResult(t->{
  var scope=i.operationId().toString();jdbc.update("insert into issuer_signer_scope values(?)",scope);
  jdbc.update("insert into issuer_mint_submission(operation_id,scope_key,fingerprint,tx_hash,signed_payload,nonce,gas_limit,gas_price,before_supply,before_balance,status) values(?,?,?,?,'BLOCKCHAIN_OWNER_FIXTURE',0,60000,1000,0,0,'CONFIRMED')",i.operationId(),scope,IssuerContract.fingerprint(i),hash);
  jdbc.update("insert into issuer_mint_receipt(operation_id,fingerprint,tx_hash,block_number,block_hash,success,gas_used,gas_price,fee_wei,supply_after,balance_after,document) values(?,?,?,10,?,true,50000,1000,50000000,?,?,?::jsonb)",i.operationId(),IssuerContract.fingerprint(i),hash,receipt.blockHash(),i.tokenUnits(),i.tokenUnits(),IssuerContract.json(receipt));
 });}
 @Test void confirmedMintRecognitionIsAtomicAndReplaySafe(){var i=seed();tx.executeWithoutResult(t->owner().post(i.operationId()));confirmedMint(i);
  jdbc.execute("alter table issuer_journal add constraint issuer_test_reject_gas check(journal_type<>'MINT_GAS') not valid");
  try{assertThatThrownBy(()->tx.executeWithoutResult(t->owner().post(i.operationId()))).isInstanceOf(RuntimeException.class);assertThat(jdbc.queryForObject("select count(*) from issuer_journal where operation_id=?",Integer.class,i.operationId())).isOne();}finally{jdbc.execute("alter table issuer_journal drop constraint issuer_test_reject_gas");}
  tx.executeWithoutResult(t->owner().post(i.operationId()));tx.executeWithoutResult(t->owner().post(i.operationId()));
  for(var type:List.of("DEPOSIT","ISSUANCE","TOKEN_ISSUANCE","MINT_GAS"))assertThat(new IssuerReads(jdbc).journal(i,type)).isNotNull();
  assertThat(jdbc.queryForObject("select count(*) from issuer_journal where operation_id=?",Integer.class,i.operationId())).isEqualTo(4);
 }
}
