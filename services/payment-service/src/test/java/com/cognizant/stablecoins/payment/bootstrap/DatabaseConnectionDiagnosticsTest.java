package com.cognizant.stablecoins.payment.bootstrap;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.ResourceLock;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.Properties;
import java.util.logging.Logger;
import static org.assertj.core.api.Assertions.*;

@ResourceLock("SYSTEM_OUT")
class DatabaseConnectionDiagnosticsTest {
    @Test void networkProbeConnectsAndClosesWithoutSendingDatabaseTraffic() throws Exception {
        try (var listener = new java.net.ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress())) {
            listener.setSoTimeout(3000);
            DatabaseInitialization.networkCheck(listener.getInetAddress().getHostAddress(), listener.getLocalPort(), 2000);
            try (var accepted = listener.accept()) {
                accepted.setSoTimeout(3000);
                assertThat(accepted.getInputStream().read()).isEqualTo(-1);
            }
        }
    }
    @Test void nestedConnectionCausesHaveFixedCategories() {
        Object[][] cases = {
            {new java.net.UnknownHostException("private-host"), "DNS_LOOKUP_FAILED"},
            {new java.net.NoRouteToHostException("private-route"), "NETWORK_ROUTE_FAILED"},
            {new java.net.ConnectException("private-address"), "TCP_CONNECTION_FAILED"},
            {new java.net.SocketTimeoutException("private-timeout"), "SOCKET_TIMEOUT"},
            {new java.io.FileNotFoundException("private-path"), "CONNECTION_FILE_UNAVAILABLE"},
            {new java.nio.file.AccessDeniedException("private-path"), "CONNECTION_ACCESS_DENIED"},
            {new javax.net.ssl.SSLHandshakeException("private-peer"), "TLS_NEGOTIATION_FAILED"},
            {new java.net.SocketException("private-socket"), "SOCKET_IO_FAILED"},
            {new java.io.IOException("private-io"), "CONNECTION_IO_FAILED"},
            {new SQLException("private-user", "28P01"), "DATABASE_AUTHENTICATION_FAILED"}
        };
        for (Object[] item : cases) {
            SQLException wrapper = new SQLException("password=DO_NOT_LOG", "08001", (Throwable) item[0]);
            assertThat(DatabaseInitialization.connectionFailureCode(wrapper)).isEqualTo(item[1]);
        }
    }

    @Test void certificateCauseTakesPrecedenceOverSslWrapper() {
        var ssl = new javax.net.ssl.SSLHandshakeException("private-host-and-secret");
        ssl.initCause(new java.security.cert.CertificateException("private-certificate"));
        assertThat(DatabaseInitialization.connectionFailureCode(new SQLException("secret", "08001", ssl)))
            .isEqualTo("TLS_CERTIFICATE_FAILURE");
    }

    @Test void jdbcNextExceptionsAreInspectedAndCauseCyclesTerminate() {
        var outer = new SQLException("private-outer", "08001");
        outer.setNextException(new SQLException("private-inner", "08001", new java.net.ConnectException()));
        assertThat(DatabaseInitialization.connectionFailureCode(outer)).isEqualTo("TCP_CONNECTION_FAILED");
        var first = new Exception("private-one");
        var second = new Exception("private-two", first);
        first.initCause(second);
        assertThat(DatabaseInitialization.connectionFailureCode(first)).isEqualTo("CONNECTION_FAILURE_UNCLASSIFIED");
        assertThat(DatabaseInitialization.connectionFailureCode(null)).isEqualTo("CONNECTION_FAILURE_UNCLASSIFIED");
    }

    @Test void connectionLoggingPreservesFailureAndNeverPrintsSecretOrExceptionMessage() throws Exception {
        String url = "jdbc:stablecoins-diagnostic:test";
        var failure = new SQLException("password=SENSITIVE_PASSWORD host=PRIVATE_HOST", "08001",
            new java.net.SocketTimeoutException("SENSITIVE_CAUSE"));
        Driver driver = new Driver() {
            public Connection connect(String candidate, Properties properties) throws SQLException {
                if (!acceptsURL(candidate)) return null;
                throw failure;
            }
            public boolean acceptsURL(String candidate) { return url.equals(candidate); }
            public DriverPropertyInfo[] getPropertyInfo(String candidate, Properties properties) { return new DriverPropertyInfo[0]; }
            public int getMajorVersion() { return 1; }
            public int getMinorVersion() { return 0; }
            public boolean jdbcCompliant() { return false; }
            public Logger getParentLogger() { return Logger.getGlobal(); }
        };
        DriverManager.registerDriver(driver);
        var output = new ByteArrayOutputStream();
        PrintStream original = System.out;
        try (var capture = new PrintStream(output, true, StandardCharsets.UTF_8)) {
            System.setOut(capture);
            assertThatThrownBy(() -> DatabaseInitialization.connect(url,
                new DatabaseInitialization.Credential("SENSITIVE_USER", "SENSITIVE_PASSWORD"))).isSameAs(failure);
        } finally {
            System.setOut(original);
            DriverManager.deregisterDriver(driver);
        }
        assertThat(output.toString(StandardCharsets.UTF_8))
            .contains("DRIVER_LOOKUP", "CONNECT", "SOCKET_TIMEOUT", "java.sql.SQLException",
                "java.net.SocketTimeoutException", "08001", "A connection or socket operation timed out.")
            .doesNotContain("SENSITIVE", "PRIVATE_HOST", url, "CONNECTED");
    }

    @Test void missingDriverIsReportedSeparatelyWithoutPrintingUrl() {
        var output = new ByteArrayOutputStream();
        PrintStream original = System.out;
        try (var capture = new PrintStream(output, true, StandardCharsets.UTF_8)) {
            System.setOut(capture);
            assertThatThrownBy(() -> DatabaseInitialization.connect("jdbc:no-such-driver:PRIVATE_HOST",
                new DatabaseInitialization.Credential("SENSITIVE_USER", "SENSITIVE_PASSWORD")))
                .isInstanceOf(SQLException.class);
        } finally {
            System.setOut(original);
        }
        assertThat(output.toString(StandardCharsets.UTF_8))
            .contains("JDBC_DRIVER_UNAVAILABLE").doesNotContain("PRIVATE_HOST", "SENSITIVE");
    }

    @Test void unclassifiedFailureStillHasSafeTypeAndDescription() {
        var output = new ByteArrayOutputStream();
        PrintStream original = System.out;
        try (var capture = new PrintStream(output, true, StandardCharsets.UTF_8)) {
            System.setOut(capture);
            DatabaseInitialization.connectionDiagnostic(
                new SQLException("SENSITIVE_UNCLASSIFIED_MESSAGE", "08001", new IllegalStateException("SENSITIVE_CAUSE")),
                "CONNECTION_FAILURE_UNCLASSIFIED");
        } finally {
            System.setOut(original);
        }
        assertThat(output.toString(StandardCharsets.UTF_8))
            .contains("java.sql.SQLException", "java.lang.IllegalStateException", "08001", "without a recognized cause")
            .doesNotContain("SENSITIVE");
    }
}
