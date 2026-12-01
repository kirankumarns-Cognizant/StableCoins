package com.cognizant.stablecoins.payment.integration;

import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.nio.file.*;
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

/** Executes the actual operator SQL against disposable PostgreSQL, never a running demo DB. */
@Testcontainers(disabledWithoutDocker=true)
class BesuDemoCatalogPersistenceIT {
    @Container static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    static JdbcTemplate jdbc;
    static Path root;
    static final String CUSTOMER="11111111-1111-1111-1111-111111111111";
    static final String ACCOUNT="aaaaaaaa-aaaa-5aaa-aaaa-aaaaaaaaaaaa";
    static final String BENEFICIARY="bbbbbbbb-bbbb-5bbb-abbb-bbbbbbbbbbbb";
    static final String RECIPIENT="0x"+"2".repeat(40);
    @BeforeAll static void schema() throws Exception {
        root=Path.of("").toAbsolutePath();
        while(root!=null&&!Files.isRegularFile(root.resolve("infrastructure/besu/demo-catalog.sql")))root=root.getParent();
        if(root==null)throw new IllegalStateException("REPOSITORY_SQL_REQUIRED");
        jdbc=new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword()));
        var migrations=root.resolve("services/payment-service/src/main/resources/db/migration");
        for(String name:List.of("V1__create_customer.sql","V2__create_account.sql","V3__create_beneficiary.sql"))
            jdbc.execute(Files.readString(migrations.resolve(name)));
    }
    @BeforeEach void clear() { jdbc.execute("truncate table beneficiary,account,customer"); }
    String sql(boolean apply) throws Exception {
        String json="'{\"customerId\":\""+CUSTOMER+"\",\"accountId\":\""+ACCOUNT+
                "\",\"beneficiaryId\":\""+BENEFICIARY+"\",\"recipient\":\""+RECIPIENT+"\"}'";
        return Files.readString(root.resolve("infrastructure/besu/demo-catalog.sql"))
                .replace("__CATALOG_JSON__",json).replace("__APPLY__",apply?"true":"false")
                .replace("__READ_ONLY__",apply?"":"SET TRANSACTION READ ONLY;");
    }
    int count(String table) { return jdbc.queryForObject("select count(*) from "+table,Integer.class); }
    @Test void repeatApplyPreservesSpentBalanceAndExistingPublicCatalog() throws Exception {
        jdbc.execute("insert into customer(customer_id,name,customer_type) values ('"+CUSTOMER+"','Existing Fictional Customer','CORPORATE')");
        String publicAccount="22222222-2222-2222-2222-222222222222";
        String publicBeneficiary="33333333-3333-3333-3333-333333333333";
        jdbc.execute("insert into account(account_id,customer_id,currency,account_type,balance) values ('"+publicAccount+"','"+CUSTOMER+"','USD','DEMO_SIMULATED_USD',98999)");
        jdbc.execute("insert into beneficiary(beneficiary_id,customer_id,name,country,currency,wallet_address) values ('"+publicBeneficiary+"','"+CUSTOMER+"','Public Fictional Supplier','USA','USD','0x"+"3".repeat(40)+"')");
        String before=jdbc.queryForObject("select row_to_json(b)::text from beneficiary b where beneficiary_id='"+publicBeneficiary+"'",String.class);
        jdbc.execute(sql(true));jdbc.update("update account set balance=99998.00 where account_id=?::uuid",ACCOUNT);
        jdbc.execute(sql(true));jdbc.execute(sql(false));
        assertThat(count("customer")).isEqualTo(1);assertThat(count("account")).isEqualTo(2);assertThat(count("beneficiary")).isEqualTo(2);
        assertThat(jdbc.queryForObject("select balance from account where account_id=?::uuid",BigDecimal.class,ACCOUNT)).isEqualByComparingTo("99998.00");
        assertThat(jdbc.queryForObject("select balance from account where account_id=?::uuid",BigDecimal.class,publicAccount)).isEqualByComparingTo("98999");
        assertThat(jdbc.queryForObject("select row_to_json(b)::text from beneficiary b where beneficiary_id='"+publicBeneficiary+"'",String.class)).isEqualTo(before);
        assertThat(jdbc.queryForObject("select name from customer where customer_id=?::uuid",String.class,CUSTOMER)).isEqualTo("Existing Fictional Customer");
    }
    @Test void conflictRollsBackAllNewRowsRatherThanChangingExistingBeneficiary() throws Exception {
        jdbc.execute("insert into customer(customer_id,name,customer_type) values ('"+CUSTOMER+"','Existing','CORPORATE')");
        jdbc.execute("insert into beneficiary(beneficiary_id,customer_id,name,country,currency,wallet_address) values ('"+BENEFICIARY+"','"+CUSTOMER+"','Preserve Existing','USA','USD','0x"+"9".repeat(40)+"')");
        assertThatThrownBy(()->jdbc.execute(sql(true))).hasStackTraceContaining("BESU_CATALOG_BENEFICIARY_CONFLICT");
        assertThat(count("account")).isZero();assertThat(count("beneficiary")).isEqualTo(1);
        assertThat(jdbc.queryForObject("select name from beneficiary",String.class)).isEqualTo("Preserve Existing");
    }
    @Test void checkDoesNotCreateMissingRecords() {
        assertThatThrownBy(()->jdbc.execute(sql(false))).hasStackTraceContaining("BESU_CATALOG_CUSTOMER_CONFLICT");
        assertThat(count("customer")).isZero();assertThat(count("account")).isZero();assertThat(count("beneficiary")).isZero();
    }
    @Test void existingRecipientUnderDifferentIdIsRejectedWithoutDuplicates() throws Exception {
        jdbc.execute("insert into customer(customer_id,name,customer_type) values ('"+CUSTOMER+"','Existing','CORPORATE')");
        jdbc.execute("insert into beneficiary(beneficiary_id,customer_id,name,country,currency,wallet_address) values ('33333333-3333-3333-3333-333333333333','"+CUSTOMER+"','Preserve Existing','USA','USD','"+RECIPIENT+"')");
        assertThatThrownBy(()->jdbc.execute(sql(true))).hasStackTraceContaining("BESU_CATALOG_DUPLICATE_RECIPIENT");
        assertThat(count("account")).isZero();assertThat(count("beneficiary")).isEqualTo(1);
    }
    @Test void concurrentApplyCreatesOneCatalogSet() throws Exception {
        String statement=sql(true);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var start=new CountDownLatch(1);var tasks=new ArrayList<Future<?>>();
            for(int n=0;n<2;n++)tasks.add(pool.submit(()->{try{start.await();jdbc.execute(statement);}catch(InterruptedException e){Thread.currentThread().interrupt();throw new RuntimeException(e);}}));
            start.countDown();for(var task:tasks)task.get(30,TimeUnit.SECONDS);
        }
        assertThat(count("customer")).isEqualTo(1);assertThat(count("account")).isEqualTo(1);assertThat(count("beneficiary")).isEqualTo(1);
        jdbc.execute(sql(false));
    }
}
