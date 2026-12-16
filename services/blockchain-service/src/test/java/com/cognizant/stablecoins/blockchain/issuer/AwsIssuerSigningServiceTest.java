package com.cognizant.stablecoins.blockchain.issuer;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import org.web3j.crypto.*;
import software.amazon.awssdk.services.secretsmanager.SecretsManagerClient;
import software.amazon.awssdk.services.secretsmanager.model.*;
import java.math.BigInteger;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class AwsIssuerSigningServiceTest {
    static final String PREFIX = "arn:aws:secretsmanager:us-west-2:640237069320:secret:stablecoins/testing/issuer/minter/";
    static final String KEYSTORE = PREFIX + "keystore-Ab1234", PASSWORD = PREFIX + "password-Cd5678";
    static final String PASSPHRASE = "fixture-password-with-newline\n";
    static final String OTHER = "0x" + "9".repeat(40);

    static class Fixture {
        final Credentials key;
        final SecretsManagerClient client = mock(SecretsManagerClient.class);
        String encrypted, password = PASSPHRASE, responseArn;
        Fixture() throws Exception {
            key = Credentials.create(Keys.createEcKeyPair());
            encrypted = new ObjectMapper().writeValueAsString(Wallet.createLight(password, key.getEcKeyPair()));
            when(client.getSecretValue(any(GetSecretValueRequest.class))).thenAnswer(call -> {
                var request = call.getArgument(0, GetSecretValueRequest.class);
                return GetSecretValueResponse.builder().arn(responseArn == null ? request.secretId() : responseArn)
                        .secretString(request.secretId().equals(KEYSTORE) ? encrypted : password).build();
            });
        }
        AwsIssuerSigningService signer() {
            return new AwsIssuerSigningService(() -> client, KEYSTORE, PASSWORD, key.getAddress(), OTHER);
        }
    }
    @Test void scopedSecretsUnlockOnlyExpectedWalletAndSignOnlyPrivateLegacyTransactions() throws Exception {
        var f = new Fixture(); var signer = f.signer();
        assertThat(signer.getWalletAddress()).isEqualTo(f.key.getAddress());
        var raw = RawTransaction.createEtherTransaction(BigInteger.ZERO, BigInteger.ONE,
                BigInteger.valueOf(21000), OTHER, BigInteger.ONE);
        var signed = (SignedRawTransaction) TransactionDecoder.decode(org.web3j.utils.Numeric.toHexString(signer.signTransaction(raw, 20261125)));
        assertThat(signed.getFrom()).isEqualToIgnoringCase(f.key.getAddress());
        assertThat(signed.getChainId()).isEqualTo(20261125L);
        assertThatThrownBy(() -> signer.signTransaction(raw, 84532)).hasMessage("ISSUER_PRIVATE_CHAIN_REQUIRED");
        assertThatThrownBy(() -> signer.signTransaction(null, 20261125)).hasMessage("ISSUER_LEGACY_TRANSACTION_REQUIRED");
        verify(f.client).getSecretValue(GetSecretValueRequest.builder().secretId(KEYSTORE).build());
        verify(f.client).getSecretValue(GetSecretValueRequest.builder().secretId(PASSWORD).build());
        verify(f.client).close(); verifyNoMoreInteractions(f.client);
    }
    @Test void wrongAccountRegionOrSecretPurposeFailsBeforeAnyClientIsCreated() {
        var count = new AtomicInteger();
        for (String bad : new String[]{KEYSTORE.replace("640237069320", "123456789012"),
                KEYSTORE.replace("us-west-2", "us-east-1"), KEYSTORE.replace("/minter/", "/admin/"),
                "stablecoins/testing/issuer/minter/keystore", PASSWORD}) {
            assertThatThrownBy(() -> new AwsIssuerSigningService(() -> { count.incrementAndGet(); return null; },
                    bad, PASSWORD, OTHER, null)).hasMessage("ISSUER_SCOPED_SECRET_REFERENCES_REQUIRED");
        }
        assertThat(count).hasValue(0);
    }
    @Test void unexpectedResponseArnOrInvalidOrWrongPasswordHasNoSensitiveCause() throws Exception {
        var f = new Fixture(); f.responseArn = PASSWORD;
        assertThatThrownBy(f::signer).hasMessage("ISSUER_SECRET_SIGNER_UNLOCK_FAILED").hasNoCause();
        f.responseArn = null; f.password = "wrong-password-do-not-expose";
        assertThatThrownBy(f::signer).hasMessage("ISSUER_SECRET_SIGNER_UNLOCK_FAILED").hasNoCause();
        f.encrypted = "plaintext-private-key-must-not-be-accepted";
        assertThatThrownBy(f::signer).hasMessage("ISSUER_SECRET_SIGNER_UNLOCK_FAILED").hasNoCause();
    }
    @Test void addressMismatchAndPaymentSignerReuseAreRejected() throws Exception {
        var f = new Fixture();
        assertThatThrownBy(() -> new AwsIssuerSigningService(() -> f.client, KEYSTORE, PASSWORD, OTHER, null))
                .hasMessage("ISSUER_SIGNER_ADDRESS_MISMATCH");
        var count = new AtomicInteger();
        assertThatThrownBy(() -> new AwsIssuerSigningService(() -> { count.incrementAndGet(); return null; },
                KEYSTORE, PASSWORD, OTHER, OTHER)).hasMessage("ISSUER_LEGACY_SIGNER_REUSE");
        assertThat(count).hasValue(0);
    }
    @Test void observerFactoryChecksConfigurationWithoutReadingSecretsOrSigning() {
        var env = new MockEnvironment(); env.setActiveProfiles("aws-dev");
        env.withProperty("app.issuer.runtime", "AWS_PRIVATE_DEMO")
                .withProperty("app.issuer.aws-account-id", "640237069320")
                .withProperty("app.issuer.aws-region", "us-west-2")
                .withProperty("app.issuer.legacy-payment-signer", "0x" + "8".repeat(40))
                .withProperty("app.issuer.signer-type", "SECRETS_MANAGER_KEYSTORE")
                .withProperty("app.issuer.keystore-secret-arn", KEYSTORE)
                .withProperty("app.issuer.password-secret-arn", PASSWORD);
        assertThat(AwsIssuerSigningService.factory(env, OTHER, null)).isNotNull();
        assertThatThrownBy(() -> AwsIssuerSigningService.factory(env, "0x" + "8".repeat(40), null))
                .hasMessage("ISSUER_LEGACY_SIGNER_REUSE");
        assertThatThrownBy(() -> AwsIssuerSigningService.factory(env, OTHER, OTHER))
                .hasMessage("ISSUER_LEGACY_SIGNER_REUSE");
        assertThat(env.getProperty("app.issuer.submission-enabled", Boolean.class, false)).isFalse();
        env.withProperty("app.issuer.keystore-secret-arn", PASSWORD);
        assertThatThrownBy(() -> AwsIssuerSigningService.factory(env, OTHER, null))
                .hasMessage("ISSUER_SCOPED_SECRET_REFERENCES_REQUIRED");
    }
    @Test void awsRpcMustStayInTheApprovedPrivateNetworkAndLocalEndpointRemainsSeparate() {
        var env = new MockEnvironment(); env.setActiveProfiles("aws-dev");
        env.withProperty("app.issuer.runtime", "AWS_PRIVATE_DEMO")
                .withProperty("app.issuer.aws-account-id", "640237069320")
                .withProperty("app.issuer.aws-region", "us-west-2")
                .withProperty("app.issuer.legacy-payment-signer", "0x" + "8".repeat(40))
                .withProperty("app.issuer.signer-type", "SECRETS_MANAGER_KEYSTORE");
        for (String endpoint : new String[]{"http://besu-rpc.stablecoins-testing.internal:8545", "http://10.1.2.10:8545/", "https://besu-rpc.stablecoins-testing.internal"}) {
            env.withProperty("app.issuer.rpc-url", endpoint);
            assertThat(IssuerMintRuntime.rpcEndpoint(env)).isEqualTo(endpoint);
        }
        for (String endpoint : new String[]{"https://public.example", "http://169.254.169.254:8545", "http://localhost:8545", "http://10.2.2.10:8545", "http://10.1.999.10:8545", "http://besu-rpc.stablecoins-testing.internal:80", "http://besu-rpc.stablecoins-testing.internal:8545/?token=forbidden"}) {
            env.withProperty("app.issuer.rpc-url", endpoint);
            assertThatThrownBy(() -> IssuerMintRuntime.rpcEndpoint(env)).hasMessage("ISSUER_AWS_PRIVATE_RPC_REQUIRED");
        }
        var local = new MockEnvironment(); local.setActiveProfiles("local");
        local.withProperty("app.issuer.rpc-url", "http://localhost:8545");
        assertThat(IssuerMintRuntime.rpcEndpoint(local)).isEqualTo("http://localhost:8545");
    }

}
