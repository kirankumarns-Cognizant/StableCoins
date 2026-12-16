package com.cognizant.stablecoins.flow;

import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

/** Explicit A03-I1 AWS adaptation; absence of the AWS opt-in preserves the local-only boundary. */
public final class IssuerRuntimePolicy {
    private IssuerRuntimePolicy() {}

    public static boolean aws(Environment env) {
        String runtime = env.getProperty("app.issuer.runtime", "LOCAL_PRIVATE_DEMO");
        if (runtime.equals("LOCAL_PRIVATE_DEMO")) {
            if (!env.acceptsProfiles(Profiles.of("local")) ||
                    env.acceptsProfiles(Profiles.of("aws", "aws-dev", "prod", "production")))
                throw IssuerContract.invalid("LOCAL_ONLY");
            return false;
        }
        if (!runtime.equals("AWS_PRIVATE_DEMO") ||
                !env.acceptsProfiles(Profiles.of("aws-dev")) ||
                env.acceptsProfiles(Profiles.of("local", "aws", "prod", "production")))
            throw IssuerContract.invalid("AWS_PRIVATE_RUNTIME_REQUIRED");
        if (!"640237069320".equals(env.getProperty("app.issuer.aws-account-id")) ||
                !"us-west-2".equals(env.getProperty("app.issuer.aws-region")))
            throw IssuerContract.invalid("AWS_DEPLOYMENT_TARGET_REQUIRED");
        if (!"SECRETS_MANAGER_KEYSTORE".equals(env.getProperty("app.issuer.signer-type")) ||
                env.containsProperty("app.issuer.keystore-file") || env.containsProperty("app.issuer.password-file"))
            throw IssuerContract.invalid("AWS_SECRET_SIGNER_REQUIRED");
        String legacy = env.getProperty("app.issuer.legacy-payment-signer");
        if (legacy == null || !legacy.matches("0x[0-9a-fA-F]{40}") || legacy.matches("0x0{40}"))
            throw IssuerContract.invalid("PAYMENT_SIGNER_REFERENCE_REQUIRED");
        String minter = env.getProperty("app.issuer.minter");
        if (legacy.equalsIgnoreCase(minter)) throw IssuerContract.invalid("LEGACY_SIGNER_REUSE");
        return true;
    }
}
