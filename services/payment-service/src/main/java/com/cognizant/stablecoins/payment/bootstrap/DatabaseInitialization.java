package com.cognizant.stablecoins.payment.bootstrap;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.secretsmanager.SecretsManagerClient;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.util.*;

/** One-off operational entry point. Does not start Spring, consumers or payment flows. */
public final class DatabaseInitialization {
    static final String HOST = "stablecoins-testing-db.cluster-c3gw0ysgmbas.us-west-2.rds.amazonaws.com";
    static final String ADMIN = "arn:aws:secretsmanager:us-west-2:640237069320:secret:rds!cluster-85ca6282-ef27-4116-ad34-90f5a70dfd6b-bpuRhC";
    static final String PREFIX = "arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/database/";
    static final List<String> SERVICES = List.of("payment-service", "compliance-quote-service", "blockchain-service", "settlement-ledger-service", "reconciliation-service", "visa-simulator");
    static final List<String> USERS = List.of("sc_payment", "sc_compliance", "sc_blockchain", "sc_ledger", "sc_reconciliation", "sc_visa");
    static final List<String> HISTORIES = List.of("flyway_schema_history_payment", "flyway_schema_history_compliance", "flyway_schema_history_blockchain", "flyway_schema_history_ledger", "flyway_schema_history_reconciliation", "flyway_schema_history_visa");
    static final String MARKER = "sc_database_bootstrap";
    static final ObjectMapper JSON = new ObjectMapper();
    private DatabaseInitialization() { }
    // Deliberately not a record: never generate a password-bearing toString().
    static final class Credential {
        final String username, password;
        Credential(String username, String password) { this.username = username; this.password = password; }
    }
    public static void main(String[] args) {
        try {
            if (args.length == 1 && args[0].equals("package-check")) {
                Path root = Path.of("/app/db-migrations");
                readOwnership(root.resolve("ownership.json"));
                for (String service : SERVICES) if (!Files.isDirectory(root.resolve(service))) fail("MIGRATIONS_MISSING");
                String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(root.resolve("us-west-2-bundle.pem"))));
                if (!hash.equals("733b52e4b589586377e3e00f7c4625b61e14cbf0b5e08cace28b4f8aecc27c66")) fail("CA_BUNDLE_MISMATCH");
                Class.forName("org.postgresql.Driver");
                event("INITIALIZATION_PACKAGE_VALID", "NO_DATABASE_ACCESS"); return;
            }
            boolean networkOnly = args.length == 1 && args[0].equals("network-check");
            if (args.length != 0 && !networkOnly) fail("UNKNOWN_ARGUMENTS");
            Thread deadline = new Thread(() -> { try { Thread.sleep(900000); event("DATABASE_INITIALIZATION_FAILED", "DEADLINE"); Runtime.getRuntime().halt(1); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); } });
            deadline.setDaemon(true); deadline.start();
            var env = System.getenv();
            if (!"us-west-2".equals(env.get("AWS_REGION")) || !HOST.equals(env.get("DB_HOST")) ||
                !"stablecoins".equals(env.get("DB_NAME")) || !"stablecoins-testing-db".equals(env.get("DB_INIT_CONFIRMATION")) ||
                !env.getOrDefault("SOURCE_REVISION", "").matches("[a-f0-9]{40}")) fail("TARGET_NOT_CONFIRMED");
            if (networkOnly) {
                networkCheck(HOST, 5432, 15000);
                return;
            }
            String mode = env.getOrDefault("DB_INIT_MODE", "verify");
            if (!Set.of("apply", "verify").contains(mode)) fail("INVALID_MODE");
            Path root = Path.of("/app/db-migrations");
            var ownership = readOwnership(root.resolve("ownership.json"));
            List<String> arns = JSON.readValue(env.get("SERVICE_SECRET_ARNS"), new TypeReference<List<String>>() { });
            if (arns.size() != 6) fail("SECRET_BINDINGS_INVALID");
            for (int i = 0; i < 6; i++) if (!arns.get(i).matches(java.util.regex.Pattern.quote(PREFIX + SERVICES.get(i)) + "-[A-Za-z0-9]{6}")) fail("SECRET_BINDINGS_INVALID");
            try (var client = SecretsManagerClient.builder().region(Region.US_WEST_2).build()) {
                Credential admin = secret(client, ADMIN, "stablecoins_admin", false);
                var users = new ArrayList<Credential>();
                for (int i = 0; i < 6; i++) users.add(secret(client, arns.get(i), USERS.get(i), true));
                String url = jdbcUrl(HOST, "stablecoins", root.resolve("us-west-2-bundle.pem"));
                initialize(url, admin, users, root, ownership, mode.equals("apply"));
            }
            event("DATABASE_INITIALIZATION_SUCCEEDED", mode);
        } catch (Exception error) {
            // No messages, SQL text, credentials, SDK response bodies or stack traces in logs.
            event("DATABASE_INITIALIZATION_FAILED", error instanceof InitializationException known ? known.code : error instanceof SQLException sql && sql.getSQLState() != null && sql.getSQLState().matches("[A-Z0-9]{5}") ? "SQLSTATE_" + sql.getSQLState() : "INSPECT_LAST_PHASE");
            System.exit(1);
        }
    }
    static Credential secret(SecretsManagerClient client, String arn, String username, boolean generated) throws Exception {
        var value = JSON.readTree(client.getSecretValue(r -> r.secretId(arn)).secretString());
        String password = value.path("password").asText();
        if (!username.equals(value.path("username").asText()) || password.isEmpty() || (generated && !password.matches("[A-Za-z0-9]{32}"))) fail("CREDENTIAL_INVALID");
        return new Credential(username, password);
    }
    static String jdbcUrl(String host, String database, Path certificate) {
        if (!HOST.equals(host) || !"stablecoins".equals(database) || !Files.isRegularFile(certificate)) throw new IllegalArgumentException("TLS_TARGET_INVALID");
        return "jdbc:postgresql://" + host + ":5432/" + database + "?sslmode=verify-full&sslrootcert=" + certificate.toAbsolutePath().toString().replace('\\', '/') + "&connectTimeout=20&socketTimeout=180&ApplicationName=stablecoins-db-init";
    }
    static Map<String, List<String>> readOwnership(Path file) throws Exception {
        Map<String, List<String>> result = JSON.readValue(Files.readString(file), new TypeReference<LinkedHashMap<String, List<String>>>() { });
        if (!new ArrayList<>(result.keySet()).equals(SERVICES)) fail("OWNERSHIP_SERVICE_MISMATCH");
        var seen = new HashSet<String>();
        for (var tables : result.values()) for (var table : tables) {
            identifier(table); if (!seen.add(table) || table.startsWith("flyway_") || table.equals(MARKER)) fail("OWNERSHIP_INVALID");
        }
        return result;
    }
    static Connection connect(String url, Credential credential) throws SQLException {
        Properties p = new Properties(); p.setProperty("user", credential.username); p.setProperty("password", credential.password);
        event("DATABASE_CONNECTION_PHASE", "DRIVER_LOOKUP");
        try {
            DriverManager.getDriver(url);
        } catch (SQLException error) {
            connectionDiagnostic(error, "JDBC_DRIVER_UNAVAILABLE");
            throw error;
        }
        event("DATABASE_CONNECTION_PHASE", "CONNECT");
        try {
            Connection connection = DriverManager.getConnection(url, p);
            event("DATABASE_CONNECTION_PHASE", "CONNECTED");
            return connection;
        } catch (SQLException error) {
            connectionDiagnostic(error, connectionFailureCode(error));
            throw error;
        }
    }
    /** DNS and TCP only; called before constructing the AWS secret client. */
    static void networkCheck(String host, int port, int timeoutMillis) throws SQLException {
        try {
            event("DATABASE_NETWORK_PHASE", "DNS_LOOKUP");
            var addresses = java.net.InetAddress.getAllByName(host);
            event("DATABASE_NETWORK_PHASE", "DNS_RESOLVED");
            try (var socket = new java.net.Socket()) {
                socket.connect(new java.net.InetSocketAddress(addresses[0], port), timeoutMillis);
                event("DATABASE_NETWORK_SUCCEEDED", "TCP_CONNECTED");
            }
        } catch (java.io.IOException error) {
            var failure = new SQLException("NETWORK_CHECK_FAILED", "08001", error);
            connectionDiagnostic(failure, connectionFailureCode(failure));
            throw failure;
        }
    }
    static void connectionDiagnostic(SQLException error, String code) {
        event("DATABASE_CONNECTION_DIAGNOSTIC", code);
        Throwable cause = error;
        var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
        for (int i = 0; i < 16 && cause.getCause() != null && seen.add(cause); i++) cause = cause.getCause();
        String description = switch (code) {
            case "JDBC_DRIVER_UNAVAILABLE" -> "No registered JDBC driver accepts the connection URL.";
            case "TLS_CERTIFICATE_FAILURE" -> "The TLS certificate could not be validated.";
            case "TLS_NEGOTIATION_FAILED" -> "The TLS handshake or peer verification failed.";
            case "DNS_LOOKUP_FAILED" -> "The database hostname could not be resolved.";
            case "NETWORK_ROUTE_FAILED" -> "The client could not route to the database.";
            case "TCP_CONNECTION_FAILED" -> "The TCP connection could not be established.";
            case "SOCKET_TIMEOUT" -> "A connection or socket operation timed out.";
            case "CONNECTION_FILE_UNAVAILABLE" -> "A file required for the connection could not be opened.";
            case "CONNECTION_ACCESS_DENIED" -> "The runtime denied access required for the connection.";
            case "DATABASE_AUTHENTICATION_FAILED" -> "The database rejected authentication or authorization.";
            case "SOCKET_IO_FAILED", "CONNECTION_IO_FAILED" -> "An input or output operation failed during connection.";
            default -> "Connection failed without a recognized cause; inspect exception types and SQL state.";
        };
        String state = error.getSQLState();
        try {
            System.out.println(JSON.writeValueAsString(Map.of(
                "status", "DATABASE_CONNECTION_EXCEPTION", "exceptionType", error.getClass().getName(),
                "causeType", cause.getClass().getName(), "description", description,
                "sqlState", state != null && state.matches("[A-Z0-9]{5}") ? state : "UNKNOWN")));
        } catch (java.io.IOException ignored) {
            event("DATABASE_CONNECTION_DIAGNOSTIC", "DIAGNOSTIC_SERIALIZATION_FAILED");
        }
    }
    /** Fixed categories only: exception messages can contain credentials, URLs or SQL. */
    static String connectionFailureCode(Throwable error) {
        var causes = new ArrayList<Throwable>();
        var seen = Collections.newSetFromMap(new IdentityHashMap<Throwable, Boolean>());
        var pending = new ArrayDeque<Throwable>();
        if (error != null) pending.add(error);
        while (!pending.isEmpty() && causes.size() < 16) {
            Throwable cause = pending.removeFirst();
            if (!seen.add(cause)) continue;
            causes.add(cause);
            if (cause.getCause() != null) pending.addLast(cause.getCause());
            if (cause instanceof SQLException sql && sql.getNextException() != null) pending.addLast(sql.getNextException());
        }
        // Prefer the specific cause to its generic JDBC/SSL wrapper.
        for (Throwable cause : causes) {
            if (cause instanceof java.security.cert.CertificateException ||
                cause instanceof java.security.cert.CertPathValidatorException ||
                cause instanceof java.security.cert.CertPathBuilderException) return "TLS_CERTIFICATE_FAILURE";
        }
        for (Throwable cause : causes) {
            if (cause instanceof java.net.UnknownHostException) return "DNS_LOOKUP_FAILED";
            if (cause instanceof java.net.NoRouteToHostException) return "NETWORK_ROUTE_FAILED";
            if (cause instanceof java.net.ConnectException) return "TCP_CONNECTION_FAILED";
            if (cause instanceof java.net.SocketTimeoutException) return "SOCKET_TIMEOUT";
            if (cause instanceof java.io.FileNotFoundException || cause instanceof NoSuchFileException) return "CONNECTION_FILE_UNAVAILABLE";
            if (cause instanceof AccessDeniedException || cause instanceof SecurityException) return "CONNECTION_ACCESS_DENIED";
        }
        for (Throwable cause : causes) {
            if (cause instanceof javax.net.ssl.SSLException) return "TLS_NEGOTIATION_FAILED";
            if (cause instanceof java.net.SocketException) return "SOCKET_IO_FAILED";
        }
        for (Throwable cause : causes) {
            if (cause instanceof SQLException sql && sql.getSQLState() != null && sql.getSQLState().startsWith("28")) return "DATABASE_AUTHENTICATION_FAILED";
            if (cause instanceof java.io.IOException) return "CONNECTION_IO_FAILED";
        }
        return "CONNECTION_FAILURE_UNCLASSIFIED";
    }
    static void initialize(String url, Credential admin, List<Credential> users, Path root, Map<String,List<String>> ownership, boolean apply) throws Exception {
        try (Connection c = connect(url, admin)) {
            exec(c, "SET lock_timeout='10s'"); exec(c, "SET statement_timeout='120s'");
            if (!scalar(c, "SELECT pg_try_advisory_lock(640237069320)").equals("t")) fail("INITIALIZATION_ALREADY_RUNNING");
            event("DATABASE_INITIALIZATION_PHASE", "PREFLIGHT");
            var expected = new HashSet<String>(); ownership.values().forEach(expected::addAll); expected.addAll(HISTORIES); expected.add(MARKER);
            boolean marked = scalar(c, "SELECT to_regclass('public.sc_database_bootstrap') IS NOT NULL").equals("t");
            for (String table : relations(c)) if (!marked || !expected.contains(table)) fail("UNRECOGNIZED_DATABASE_OBJECTS");
            if (!marked && !scalar(c,"SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='S'").equals("0")) fail("UNRECOGNIZED_DATABASE_SEQUENCES");
            if (!marked && !scalar(c,"SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'").equals("0")) fail("UNRECOGNIZED_DATABASE_ROUTINES");
            if (marked && !scalar(c, "SELECT target FROM public.sc_database_bootstrap WHERE singleton=1").equals("stablecoins-testing-db")) fail("BOOTSTRAP_MARKER_MISMATCH");
            if (!apply && !marked) fail("DATABASE_NOT_INITIALIZED");
            if (apply) {
                c.setAutoCommit(false);
                try {
                    exec(c, "REVOKE CREATE ON SCHEMA public FROM PUBLIC");
                    exec(c, "REVOKE CONNECT, TEMPORARY ON DATABASE stablecoins FROM PUBLIC");
                    if (!marked) {
                        exec(c, "CREATE TABLE public.sc_database_bootstrap(singleton integer PRIMARY KEY CHECK(singleton=1), target text NOT NULL)");
                        exec(c, "INSERT INTO public.sc_database_bootstrap VALUES(1,'stablecoins-testing-db')");
                    }
                    for (Credential user : users) provision(c, user);
                    c.commit();
                } catch (Exception e) { c.rollback(); throw e; } finally { c.setAutoCommit(true); }
            }
            for (int i = 0; i < SERVICES.size(); i++) {
                String service = SERVICES.get(i), history = HISTORIES.get(i);
                event("DATABASE_INITIALIZATION_PHASE", "MIGRATE_" + service);
                var flyway = Flyway.configure().dataSource(url, admin.username, admin.password).defaultSchema("public").schemas("public")
                    .createSchemas(false).table(history).locations("filesystem:" + root.resolve(service).toString().replace('\\','/'))
                    .baselineOnMigrate(false).baselineVersion("0").cleanDisabled(true).outOfOrder(false).validateMigrationNaming(true)
                    .initSql("SET lock_timeout='10s'; SET statement_timeout='120s'; SET search_path=public,pg_catalog").load();
                if (apply) {
                    if (scalar(c, "SELECT to_regclass('public." + history + "') IS NULL").equals("t")) {
                        for (String table : ownership.get(service)) if (relations(c).contains(table)) fail("OWNER_TABLE_WITHOUT_HISTORY");
                        // Dedicated database provenance checked above; explicit v0 baseline preserves V1.
                        flyway.baseline();
                    }
                    flyway.migrate();
                }
                flyway.validate();
                if (flyway.info().pending().length != 0) fail("PENDING_MIGRATIONS");
            }
            if (!relations(c).equals(expected)) fail("MIGRATED_TABLE_MANIFEST_MISMATCH");
            if (apply) {
                event("DATABASE_INITIALIZATION_PHASE", "GRANTS");
                c.setAutoCommit(false);
                try { grants(c, ownership); c.commit(); } catch (Exception e) { c.rollback(); throw e; } finally { c.setAutoCommit(true); }
            }
            verify(c, url, users, ownership);
        }
    }
    static Set<String> relations(Connection c) throws SQLException {
        var found = new HashSet<String>();
        try (var s=c.createStatement(); var r=s.executeQuery("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')")) { while(r.next()) found.add(r.getString(1)); }
        return found;
    }
    static void provision(Connection c, Credential user) throws Exception {
        String role = identifier(user.username);
        if (scalar(c, "SELECT count(*) FROM pg_roles WHERE rolname='"+role+"'").equals("0"))
            exec(c, "CREATE ROLE " + role + " LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '" + scram(user.password) + "'");
        if (!scalar(c,"SELECT NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit AND rolcanlogin FROM pg_roles WHERE rolname='"+role+"'").equals("t") ||
            !scalar(c,"SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='"+role+"')").equals("0")) fail("RUNTIME_ROLE_DRIFT");
        exec(c, "GRANT CONNECT ON DATABASE stablecoins TO " + role);
        exec(c, "GRANT USAGE ON SCHEMA public TO " + role);
        exec(c, "ALTER ROLE " + role + " IN DATABASE stablecoins SET search_path=public,pg_catalog");
    }
    static void grants(Connection c, Map<String,List<String>> ownership) throws Exception {
        for (int i=0;i<SERVICES.size();i++) {
            String role=USERS.get(i);
            exec(c,"REVOKE ALL ON ALL TABLES IN SCHEMA public FROM "+role);
            exec(c,"REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM "+role);
            for (var tables:ownership.values()) for(String table:tables) exec(c,"GRANT SELECT ON public."+identifier(table)+" TO "+role);
            for (String history:HISTORIES) exec(c,"GRANT SELECT ON public."+history+" TO "+role);
            for (String table:ownership.get(SERVICES.get(i))) {
                exec(c,"GRANT INSERT,UPDATE,DELETE ON public."+identifier(table)+" TO "+role);
                // SERIAL/identity sequence usage stays with the owning table's service.
                try(var s=c.createStatement();var r=s.executeQuery("SELECT pg_get_serial_sequence('public."+table+"',a.attname) FROM pg_attribute a WHERE a.attrelid='public."+table+"'::regclass AND a.attnum>0 AND NOT a.attisdropped")) {
                    var seq=new ArrayList<String>();while(r.next()){String name=r.getString(1);if(name!=null)seq.add(name);}for(String name:seq){if(!name.matches("public\\.[a-z_][a-z0-9_]*"))fail("SEQUENCE_NAME_INVALID");exec(c,"GRANT USAGE,SELECT ON SEQUENCE "+name+" TO "+role);}
                }
            }
        }
    }
    static void verify(Connection admin, String url, List<Credential> users, Map<String,List<String>> ownership) throws Exception {
        event("DATABASE_INITIALIZATION_PHASE", "VERIFY");
        for (int i=0;i<6;i++) {
            String role=USERS.get(i);
            if (!scalar(admin,"SELECT NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit AND rolcanlogin FROM pg_roles WHERE rolname='"+role+"'").equals("t") ||
                !scalar(admin,"SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='"+role+"')").equals("0")) fail("RUNTIME_ROLE_DRIFT");
            if (scalar(admin,"SELECT has_schema_privilege('"+role+"','public','CREATE') OR has_database_privilege('"+role+"','stablecoins','CREATE') OR has_database_privilege('"+role+"','stablecoins','TEMP')").equals("t")) fail("RUNTIME_DDL_ACCESS");
            try(Connection c=connect(url,users.get(i))) {
                for(var entry:ownership.entrySet()) for(String table:entry.getValue()) {
                    boolean own=entry.getKey().equals(SERVICES.get(i));
                    if(!scalar(c,"SELECT has_table_privilege(current_user,'public."+table+"','SELECT')").equals("t"))fail("READ_GRANT_MISSING");
                    for(String action:List.of("INSERT","UPDATE","DELETE")) if(scalar(c,"SELECT has_table_privilege(current_user,'public."+table+"','"+action+"')").equals("t")!=own)fail("WRITE_OWNERSHIP_MISMATCH");
                    if(scalar(c,"SELECT has_table_privilege(current_user,'public."+table+"','TRUNCATE')").equals("t"))fail("RUNTIME_TRUNCATE_ACCESS");
                }
                if(url.contains("sslmode=verify-full") && !scalar(c,"SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()").equals("t"))fail("TLS_NOT_ACTIVE");
                // Actual read, not only a privilege calculation. No financial writes are used as probes.
                exec(c,"SELECT 1 FROM public.customer LIMIT 1");
            }
        }
    }
    static String identifier(String value) { if(value==null || !value.matches("[a-z_][a-z0-9_]{0,62}"))throw new IllegalArgumentException("INVALID_IDENTIFIER");return value; }
    static void exec(Connection c,String sql) throws SQLException { try(var s=c.createStatement()){s.execute(sql);} }
    static String scalar(Connection c,String sql) throws SQLException {try(var s=c.createStatement();var r=s.executeQuery(sql)){if(!r.next())throw new SQLException("NO_RESULT");return r.getString(1);}}
    static final class InitializationException extends SQLException { final String code; InitializationException(String code) { super(code); this.code=code; } }
    static void fail(String code) throws SQLException {throw new InitializationException(code);}
    static void event(String status,String phase) {System.out.println("{\"status\":\""+status+"\",\"phase\":\""+phase+"\"}");}
    // PostgreSQL SCRAM verifier avoids sending the plaintext password in CREATE ROLE SQL.
    static String scram(String password) throws GeneralSecurityException {
        byte[] salt=new byte[16];new SecureRandom().nextBytes(salt);int iterations=4096;
        var spec=new PBEKeySpec(password.toCharArray(),salt,iterations,256);
        byte[] salted=SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();spec.clearPassword();
        var mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(salted,"HmacSHA256"));
        byte[] client=mac.doFinal("Client Key".getBytes(StandardCharsets.UTF_8));byte[] stored=MessageDigest.getInstance("SHA-256").digest(client);
        byte[] server=mac.doFinal("Server Key".getBytes(StandardCharsets.UTF_8));Arrays.fill(salted,(byte)0);Arrays.fill(client,(byte)0);
        var b=Base64.getEncoder();return "SCRAM-SHA-256$"+iterations+":"+b.encodeToString(salt)+"$"+b.encodeToString(stored)+":"+b.encodeToString(server);
    }
}
