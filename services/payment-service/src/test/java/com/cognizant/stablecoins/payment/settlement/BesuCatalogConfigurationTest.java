package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.payment.config.RoutingPolicyProperties;
import com.cognizant.stablecoins.payment.intent.BeneficiaryOutcome;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.*;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.core.env.PropertiesPropertySource;
import org.springframework.mock.env.MockEnvironment;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

class BesuCatalogConfigurationTest {
    @Test void stagedNodeConfigurationResolvesOnlyTheExplicitAcceptanceSwitch() throws Exception {
        var properties=new Properties();
        try(var stream=getClass().getResourceAsStream("/besu-staged.properties")) { properties.load(stream); }
        assertThat(properties.getProperty("app.besu.acceptance.enabled"))
                .isEqualTo("${BESU_ACCEPTANCE_ENABLED:false}");
        for(String flag:new String[]{null,"false","true"}) {
            var environment=new MockEnvironment();
            if(flag!=null)environment.setProperty("BESU_ACCEPTANCE_ENABLED",flag);
            environment.getPropertySources().addLast(new PropertiesPropertySource("staged",properties));
            var binder=Binder.get(environment);
            var acceptance=binder.bind("app.besu.acceptance",Bindable.of(BesuAcceptanceProperties.class)).get();
            var selections=binder.bind("app.settlement",Bindable.of(SettlementSelectionProperties.class)).get();
            assertThat(acceptance.isEnabled()).isEqualTo("true".equals(flag));
            assertThat(acceptance.getSourceAccountId()).isNotNull();
            assertThat(acceptance.getBeneficiaryId()).isNotNull().isNotEqualTo(acceptance.getSourceAccountId());
            assertThat(acceptance.getExpectedContext()).isEqualTo(selections.getNetworks().getFirst().context());
            assertThat(acceptance.getCustomerId()).isEqualTo(UUID.fromString("11111111-1111-1111-1111-111111111111"));
        }
    }
    @Test void generatedNodeCandidateBindsCompleteJavaContextAndPreservesPublicPolicy() throws Exception {
        var properties=new Properties();
        try(var stream=getClass().getResourceAsStream("/besu-catalog.properties")) { properties.load(stream); }
        var values=new HashMap<String,Object>();properties.forEach((k,v)->values.put(k.toString(),v));
        var binder=new Binder(new MapConfigurationPropertySource(values));
        var acceptance=binder.bind("app.besu.acceptance",Bindable.of(BesuAcceptanceProperties.class)).get();
        var selections=binder.bind("app.settlement",Bindable.of(SettlementSelectionProperties.class)).get();
        var routing=binder.bind("app.routing",Bindable.of(RoutingPolicyProperties.class)).get();
        var customer=UUID.fromString("11111111-1111-1111-1111-111111111111");
        assertThat(acceptance.isEnabled()).isFalse();
        assertThat(acceptance.getCustomerId()).isEqualTo(customer);
        assertThat(acceptance.getExpectedContext()).isEqualTo(selections.getNetworks().getFirst().context());
        assertThat(acceptance.getRecipient()).isEqualTo("0x"+"2".repeat(40));
        assertThat(acceptance.getExpectedContext().token().symbol()).isEqualTo("DEMOUSD");
        assertThat(acceptance.getExpectedContext().token().decimals()).isEqualTo(6);
        assertThat(acceptance.getExpectedContext().nativeAsset().symbol()).isEqualTo("BESU_GAS");
        assertThat(selections.getAllowedNetworks()).containsEntry(customer,Set.of("besu-local"));
        var policy=routing.getPolicies().get(customer);
        assertThat(policy.allowedOutcomes()).containsExactlyInAnyOrder(BeneficiaryOutcome.USDC_WALLET,
                BeneficiaryOutcome.SIMULATED_BANK_USD,BeneficiaryOutcome.TOKEN_WALLET);
        assertThat(policy.allowedProviderIds()).containsExactlyInAnyOrder("SIMULATED-PROVIDER-A",
                "SIMULATED-PROVIDER-B","BESU-SIMULATED-PROVIDER");
        assertThat(policy.requiredApprovals()).isEqualTo(2);
        assertThat(policy.maximumFeeUsd()).isEqualByComparingTo("50.00");
    }
}
