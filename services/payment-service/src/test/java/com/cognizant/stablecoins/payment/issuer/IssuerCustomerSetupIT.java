package com.cognizant.stablecoins.payment.issuer;

import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.nio.file.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

/** Exercises the versioned SQL on disposable PostgreSQL, never the retained application database. */
@Testcontainers
class IssuerCustomerSetupIT {
    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(org.testcontainers.utility.DockerImageName.parse("public.ecr.aws/docker/library/postgres:16-alpine").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("stablecoins");
    static JdbcTemplate jdbc; static String setup;
    static final UUID CUSTOMER = UUID.fromString("11111111-1111-1111-1111-111111111111");
    @BeforeAll static void schema() throws Exception {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        Path module = Path.of(System.getProperty("basedir")).toAbsolutePath();
        jdbc.execute(Files.readString(module.resolve("src/main/resources/db/migration/V1__create_customer.sql")));
        setup = Files.readString(module.resolve("../../scripts/seed-issuer-customer.sql").normalize())
                .lines().filter(line -> !line.startsWith("\\set ")).collect(java.util.stream.Collectors.joining("\n"));
    }
    @BeforeEach void emptyCustomer() { jdbc.update("delete from customer"); }
    @Test void createsOnlyCustomerWithoutAnyFundingOrTokenRecord() {
        jdbc.execute(setup);
        assertThat(jdbc.queryForObject("select count(*) from customer where customer_id=? and status='ACTIVE' and customer_type='CORPORATE'", Integer.class, CUSTOMER)).isOne();
        for (String table : new String[]{"account", "beneficiary", "issuer_operation", "issuer_deposit_confirmation", "issuer_journal"})
            assertThat(jdbc.queryForObject("select to_regclass(?)", String.class, table)).isNull();
    }
    @Test void rerunPreservesExistingMatchingCustomerAndCreatesNoDuplicate() {
        jdbc.update("insert into customer(customer_id,name,customer_type,status) values(?,'Existing fictional name','CORPORATE','ACTIVE')", CUSTOMER);
        jdbc.execute(setup); jdbc.execute(setup);
        assertThat(jdbc.queryForObject("select count(*) from customer", Integer.class)).isOne();
        assertThat(jdbc.queryForObject("select name from customer where customer_id=?", String.class, CUSTOMER)).isEqualTo("Existing fictional name");
    }
    @Test void suspendedOrWrongTypeCustomerIsNotSilentlyReactivatedOrReassigned() {
        for (String type : new String[]{"CORPORATE", "INDIVIDUAL"}) {
            jdbc.update("delete from customer");
            String status = type.equals("CORPORATE") ? "SUSPENDED" : "ACTIVE";
            jdbc.update("insert into customer(customer_id,name,customer_type,status) values(?,'Retain existing reference',?,?)", CUSTOMER, type, status);
            assertThatThrownBy(() -> jdbc.execute(setup)).hasMessageContaining("ISSUER_EXISTING_CUSTOMER_CONFLICT");
            assertThat(jdbc.queryForObject("select customer_type from customer where customer_id=?", String.class, CUSTOMER)).isEqualTo(type);
            assertThat(jdbc.queryForObject("select status from customer where customer_id=?", String.class, CUSTOMER)).isEqualTo(status);
        }
    }
    @Test void wrongDatabaseFailsBeforeCreatingCustomerOrFinancialRecords() {
        String otherUrl = POSTGRES.getJdbcUrl().replace("/stablecoins", "/postgres");
        var other = new JdbcTemplate(new DriverManagerDataSource(otherUrl, POSTGRES.getUsername(), POSTGRES.getPassword()));
        assertThatThrownBy(() -> other.execute(setup)).hasMessageContaining("ISSUER_POC_DATABASE_REQUIRED");
        assertThat(other.queryForObject("select to_regclass('public.customer')", String.class)).isNull();
    }
}
