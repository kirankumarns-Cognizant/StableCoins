package com.cognizant.stablecoins.blockchain.issuer;

import com.cognizant.stablecoins.blockchain.service.WalletSigningService;
import com.cognizant.stablecoins.flow.IssuerContract;
import com.cognizant.stablecoins.flow.IssuerRuntimePolicy;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;
import org.web3j.crypto.*;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.secretsmanager.SecretsManagerClient;
import software.amazon.awssdk.services.secretsmanager.model.GetSecretValueRequest;
import java.time.Duration;
import java.util.function.Supplier;

/** Dedicated issuer signer. Loads encrypted keystore/password from separately scoped secrets, never files or env values. */
public final class AwsIssuerSigningService implements WalletSigningService {
    private final Credentials credentials;
    private static final String PREFIX = "arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/issuer/minter/";

    static Supplier<WalletSigningService> factory(Environment env, String expected, String paymentTreasury) {
        if (!IssuerRuntimePolicy.aws(env)) throw IssuerContract.invalid("AWS_PRIVATE_RUNTIME_REQUIRED");
        String keystore = env.getProperty("app.issuer.keystore-secret-arn");
        String password = env.getProperty("app.issuer.password-secret-arn");
        validateReferences(keystore, password);
        String legacy = env.getProperty("app.issuer.legacy-payment-signer");
        String address = IssuerContract.address(expected);
        if (address.equalsIgnoreCase(legacy) || (paymentTreasury != null && !paymentTreasury.isBlank() &&
                address.equals(IssuerContract.address(paymentTreasury))))
            throw IssuerContract.invalid("LEGACY_SIGNER_REUSE");
        return () -> new AwsIssuerSigningService(() -> SecretsManagerClient.builder().region(Region.US_WEST_2)
                .overrideConfiguration(c -> c.apiCallTimeout(Duration.ofSeconds(10))
                        .apiCallAttemptTimeout(Duration.ofSeconds(5))).build(),
                keystore, password, expected, legacy);
    }

    AwsIssuerSigningService(Supplier<SecretsManagerClient> clients, String keystoreArn, String passwordArn,
                            String expected, String paymentTreasury) {
        validateReferences(keystoreArn, passwordArn);
        String address = IssuerContract.address(expected);
        if (paymentTreasury != null && !paymentTreasury.isBlank() &&
                address.equals(IssuerContract.address(paymentTreasury)))
            throw IssuerContract.invalid("LEGACY_SIGNER_REUSE");
        Credentials loaded;
        try (var client = clients.get()) {
            String encrypted = secret(client, keystoreArn, 65_536);
            String password = secret(client, passwordArn, 16_384);
            var mapper = new ObjectMapper().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                    .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
            var wallet = mapper.readValue(encrypted, WalletFile.class);
            if (wallet.getVersion() != 3 || wallet.getCrypto() == null) throw new IllegalArgumentException();
            loaded = Credentials.create(Wallet.decrypt(password, wallet));
        } catch (Exception ignored) {
            // Neither SDK/library messages nor causes may expose credential material.
            throw IssuerContract.invalid("SECRET_SIGNER_UNLOCK_FAILED");
        }
        if (!address.equalsIgnoreCase(loaded.getAddress())) throw IssuerContract.invalid("SIGNER_ADDRESS_MISMATCH");
        if (loaded.getAddress().equalsIgnoreCase(Credentials.create("1").getAddress()))
            throw IssuerContract.invalid("MOCK_SIGNER_REJECTED");
        credentials = loaded;
    }

    private static void validateReferences(String keystore, String password) {
        if (keystore == null || password == null ||
                !keystore.matches(java.util.regex.Pattern.quote(PREFIX) + "keystore-[A-Za-z0-9]{6}") ||
                !password.matches(java.util.regex.Pattern.quote(PREFIX) + "password-[A-Za-z0-9]{6}"))
            throw IssuerContract.invalid("SCOPED_SECRET_REFERENCES_REQUIRED");
    }

    private static String secret(SecretsManagerClient client, String arn, int maximum) {
        var value = client.getSecretValue(GetSecretValueRequest.builder().secretId(arn).build());
        String text = value.secretString();
        if (!arn.equals(value.arn()) || text == null || text.isEmpty() ||
                text.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > maximum)
            throw new IllegalArgumentException();
        return text;
    }

    @Override public String getWalletAddress() { return credentials.getAddress(); }

    @Override public byte[] signTransaction(RawTransaction transaction, long chainId) {
        if (chainId != 20261125L) throw IssuerContract.invalid("PRIVATE_CHAIN_REQUIRED");
        if (transaction == null || !transaction.getType().isLegacy())
            throw IssuerContract.invalid("LEGACY_TRANSACTION_REQUIRED");
        return TransactionEncoder.signMessage(transaction, chainId, credentials);
    }
}
