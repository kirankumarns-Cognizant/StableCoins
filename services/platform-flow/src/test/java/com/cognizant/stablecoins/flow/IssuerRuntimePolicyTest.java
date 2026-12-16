package com.cognizant.stablecoins.flow;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import static org.assertj.core.api.Assertions.*;

class IssuerRuntimePolicyTest {
    private MockEnvironment aws() {
        var env = new MockEnvironment(); env.setActiveProfiles("aws-dev");
        return env.withProperty("app.issuer.runtime", "AWS_PRIVATE_DEMO")
                .withProperty("app.issuer.aws-account-id", "640237069320")
                .withProperty("app.issuer.aws-region", "us-west-2")
                .withProperty("app.issuer.legacy-payment-signer", "0x" + "8".repeat(40))
                .withProperty("app.issuer.signer-type", "SECRETS_MANAGER_KEYSTORE");
    }
    @Test void oldLocalBoundaryIsPreservedWithoutAwsOptIn() {
        var env = new MockEnvironment(); env.setActiveProfiles("local");
        assertThat(IssuerRuntimePolicy.aws(env)).isFalse();
        env.setActiveProfiles("aws-dev");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(env)).hasMessage("ISSUER_LOCAL_ONLY");
        env.setActiveProfiles();
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(env)).hasMessage("ISSUER_LOCAL_ONLY");
    }
    @Test void awsNeedsExactDeploymentAndProtectedSignerAndDoesNotEnableSubmission() {
        var env = aws(); assertThat(IssuerRuntimePolicy.aws(env)).isTrue();
        assertThat(env.getProperty("app.issuer.submission-enabled", Boolean.class, false)).isFalse();
        var account = aws().withProperty("app.issuer.aws-account-id", "123456789012");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(account)).hasMessage("ISSUER_AWS_DEPLOYMENT_TARGET_REQUIRED");
        var region = aws().withProperty("app.issuer.aws-region", "us-east-1");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(region)).hasMessage("ISSUER_AWS_DEPLOYMENT_TARGET_REQUIRED");
        var signer = aws().withProperty("app.issuer.signer-type", "ENV_PRIVATE_KEY");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(signer)).hasMessage("ISSUER_AWS_SECRET_SIGNER_REQUIRED");
    }
    @Test void mixedOrProductionProfilesAndLocalFilesFailClosed() {
        for (String profile : new String[]{"local", "aws", "prod", "production"}) {
            var env = aws(); env.setActiveProfiles("aws-dev", profile);
            assertThatThrownBy(() -> IssuerRuntimePolicy.aws(env)).hasMessage("ISSUER_AWS_PRIVATE_RUNTIME_REQUIRED");
        }
        for (String property : new String[]{"app.issuer.keystore-file", "app.issuer.password-file"}) {
            var env = aws().withProperty(property, "/tmp/key");
            assertThatThrownBy(() -> IssuerRuntimePolicy.aws(env)).hasMessage("ISSUER_AWS_SECRET_SIGNER_REQUIRED");
        }
        var unknown = aws().withProperty("app.issuer.runtime", "AWS");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(unknown)).hasMessage("ISSUER_AWS_PRIVATE_RUNTIME_REQUIRED");
    }
    @Test void awsRequiresPaymentSignerReferenceAndRejectsIssuerKeyReuse() {
        var absent = aws().withProperty("app.issuer.legacy-payment-signer", "");
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(absent)).hasMessage("ISSUER_PAYMENT_SIGNER_REFERENCE_REQUIRED");
        var zero = aws().withProperty("app.issuer.legacy-payment-signer", "0x" + "0".repeat(40));
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(zero)).hasMessage("ISSUER_PAYMENT_SIGNER_REFERENCE_REQUIRED");
        var reused = aws().withProperty("app.issuer.minter", "0x" + "8".repeat(40));
        assertThatThrownBy(() -> IssuerRuntimePolicy.aws(reused)).hasMessage("ISSUER_LEGACY_SIGNER_REUSE");
    }
}
