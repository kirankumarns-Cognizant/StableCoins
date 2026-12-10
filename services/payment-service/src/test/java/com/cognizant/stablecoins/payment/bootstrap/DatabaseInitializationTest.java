package com.cognizant.stablecoins.payment.bootstrap;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import static org.assertj.core.api.Assertions.*;
class DatabaseInitializationTest {
 @TempDir Path tmp;
 @Test void tlsCannotBeDowngradedOrRedirected() throws Exception {
  Path ca=Files.writeString(tmp.resolve("ca.pem"),"public-test-ca");
  assertThat(DatabaseInitialization.jdbcUrl(DatabaseInitialization.HOST,"stablecoins",ca)).contains("sslmode=verify-full&sslrootcert=").doesNotContain("password=");
  assertThatThrownBy(()->DatabaseInitialization.jdbcUrl("other.example","stablecoins",ca)).hasMessage("TLS_TARGET_INVALID");
  assertThatThrownBy(()->DatabaseInitialization.jdbcUrl(DatabaseInitialization.HOST,"postgres",ca)).hasMessage("TLS_TARGET_INVALID");
 }
 @Test void scramIsSaltedAndDoesNotIncludePlaintext() throws Exception {
  String password="A".repeat(32);String one=DatabaseInitialization.scram(password),two=DatabaseInitialization.scram(password);
  assertThat(one).matches("SCRAM-SHA-256\\$4096:[A-Za-z0-9+/=]+\\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+").doesNotContain(password).isNotEqualTo(two);
 }
 @Test void runtimeSqlIdentifiersCannotEscapeAndManifestRejectsDuplicateOwnership() throws Exception {
  assertThatThrownBy(()->DatabaseInitialization.identifier("public.customer;DROP ROLE x")).isInstanceOf(IllegalArgumentException.class);
  String json=Files.readString(Path.of(System.getProperty("basedir"),"bootstrap-assets/ownership.json"));
  assertThat(DatabaseInitialization.readOwnership(Files.writeString(tmp.resolve("ok.json"),json))).hasSize(6);
  assertThatThrownBy(()->DatabaseInitialization.readOwnership(Files.writeString(tmp.resolve("bad.json"),json.replace("\"compliance_check\"","\"customer\"")))).hasMessage("OWNERSHIP_INVALID");
 }
}
