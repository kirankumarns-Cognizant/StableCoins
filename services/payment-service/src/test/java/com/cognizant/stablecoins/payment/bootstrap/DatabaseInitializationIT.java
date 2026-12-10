package com.cognizant.stablecoins.payment.bootstrap;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
/** Runs only in explicit verify/CodeBuild gate. Never skips on missing Docker. */
class DatabaseInitializationIT {
 @Test void initializesAllOwnerMigrationsRerunsAndEnforcesRuntimeBoundaries() throws Exception {
  try(var postgres=new PostgreSQLContainer<>(DockerImageName.parse("public.ecr.aws/docker/library/postgres:16-alpine").asCompatibleSubstituteFor("postgres")).withDatabaseName("stablecoins")) {
   postgres.start();
   String url=postgres.getJdbcUrl();var admin=new DatabaseInitialization.Credential(postgres.getUsername(),postgres.getPassword());
   var users=new ArrayList<DatabaseInitialization.Credential>();for(String user:DatabaseInitialization.USERS)users.add(new DatabaseInitialization.Credential(user,"ExampleDbPassword0123456789ABCDEF"));
   Path repo=Path.of(System.getProperty("basedir"),"../..").normalize().toAbsolutePath();
   Path temp=Files.createTempDirectory("db-init-it-");
   try {
    var ownership=DatabaseInitialization.readOwnership(repo.resolve("services/payment-service/bootstrap-assets/ownership.json"));
    for(String svc:DatabaseInitialization.SERVICES){Path target=Files.createDirectory(temp.resolve(svc));try(var sql=Files.list(repo.resolve("services/"+svc+"/src/main/resources/db/migration"))){for(Path f:sql.toList())Files.copy(f,target.resolve(f.getFileName()));}}
    try(var c=DatabaseInitialization.connect(url,admin)){DatabaseInitialization.exec(c,"CREATE TABLE unrecognized_existing_data(id int)");}
    assertThatThrownBy(()->DatabaseInitialization.initialize(url,admin,users,temp,ownership,true)).hasMessage("UNRECOGNIZED_DATABASE_OBJECTS");
    try(var c=DatabaseInitialization.connect(url,admin)){DatabaseInitialization.exec(c,"DROP TABLE unrecognized_existing_data");}
    DatabaseInitialization.initialize(url,admin,users,temp,ownership,true);
    DatabaseInitialization.initialize(url,admin,users,temp,ownership,true);
    DatabaseInitialization.initialize(url,admin,users,temp,ownership,false);
    try(var c=DatabaseInitialization.connect(url,users.get(0))){
     DatabaseInitialization.exec(c,"INSERT INTO customer(customer_id,name,customer_type) VALUES('11111111-1111-1111-1111-111111111111','Bootstrap permission test','CORPORATE')");
     assertThatThrownBy(()->DatabaseInitialization.exec(c,"DELETE FROM compliance_check WHERE false")).isInstanceOf(SQLException.class);
     assertThatThrownBy(()->DatabaseInitialization.exec(c,"CREATE TABLE public.forbidden(id int)")).isInstanceOf(SQLException.class);
     assertThatThrownBy(()->DatabaseInitialization.exec(c,"TRUNCATE customer")).isInstanceOf(SQLException.class);
     assertThatThrownBy(()->DatabaseInitialization.exec(c,"DELETE FROM flyway_schema_history_payment WHERE false")).isInstanceOf(SQLException.class);
    }
    try(var c=DatabaseInitialization.connect(url,users.get(1))){
     assertThat(DatabaseInitialization.scalar(c,"SELECT count(*) FROM customer")).isEqualTo("1");
     assertThatThrownBy(()->DatabaseInitialization.exec(c,"UPDATE customer SET name='forbidden' WHERE false")).isInstanceOf(SQLException.class);
    }
    try(var c=DatabaseInitialization.connect(url,admin)){
     assertThat(DatabaseInitialization.scalar(c,"SELECT count(*) FROM customer")).isEqualTo("1");
     assertThat(DatabaseInitialization.scalar(c,"SELECT count(*) FROM payment")).isEqualTo("0");
     DatabaseInitialization.exec(c,"ALTER ROLE sc_payment CREATEDB");
    }
    assertThatThrownBy(()->DatabaseInitialization.initialize(url,admin,users,temp,ownership,true)).hasMessage("RUNTIME_ROLE_DRIFT");
   } finally {try(var files=Files.walk(temp)){for(Path f:files.sorted(Comparator.reverseOrder()).toList())Files.deleteIfExists(f);}}
  }
 }
}
