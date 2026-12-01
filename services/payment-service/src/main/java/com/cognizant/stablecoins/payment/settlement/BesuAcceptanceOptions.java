package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.SettlementNetwork;
import com.cognizant.stablecoins.payment.api.dto.CreatePaymentRequest;
import com.cognizant.stablecoins.payment.config.RoutingPolicyProperties;
import com.cognizant.stablecoins.payment.exception.PaymentValidationException;
import com.cognizant.stablecoins.payment.intent.*;
import com.cognizant.stablecoins.payment.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.util.Set;
import java.util.UUID;

/** Customer-scoped creation configuration, never an RPC/capacity observation or execution permit. */
@Service
public class BesuAcceptanceOptions {
    private final BesuAcceptanceGate gate;
    private final BesuAcceptanceProperties properties;
    private final RoutingPolicyProperties policies;
    private final SettlementQuoteProperties quotes;
    private final CustomerRepository customers;
    private final AccountRepository accounts;
    private final BeneficiaryRepository beneficiaries;
    public BesuAcceptanceOptions(BesuAcceptanceGate gate, BesuAcceptanceProperties properties,
            RoutingPolicyProperties policies, SettlementQuoteProperties quotes, CustomerRepository customers,
            AccountRepository accounts, BeneficiaryRepository beneficiaries) {
        this.gate=gate;this.properties=properties;this.policies=policies;this.quotes=quotes;
        this.customers=customers;this.accounts=accounts;this.beneficiaries=beneficiaries;
    }
    public record View(String status, boolean creationEnabled, boolean executionEnabled, boolean liveReadinessChecked,
            UUID customerId, UUID sourceAccountId, UUID beneficiaryId, SettlementNetwork.Context context,
            String recipient, String maximumFeeUsd, int requiredApprovals, String policyVersion) {}
    @Transactional(readOnly=true)
    public View current(AuthorizedCustomer actor) {
        var context=gate.configuration(actor); // Scope and full configuration identity precede catalog reads.
        var customer=customers.findById(actor.customerId()).orElseThrow(BesuAcceptanceOptions::catalog);
        var account=accounts.findById(properties.getSourceAccountId()).orElseThrow(BesuAcceptanceOptions::catalog);
        var beneficiary=beneficiaries.findById(properties.getBeneficiaryId()).orElseThrow(BesuAcceptanceOptions::catalog);
        if (!"ACTIVE".equals(customer.getStatus()) || !"CORPORATE".equals(customer.getCustomerType())
                || !actor.customerId().equals(account.getCustomerId()) || !"ACTIVE".equals(account.getStatus())
                || !"USD".equals(account.getCurrency()) || !"DEMO_SIMULATED_USD".equals(account.getAccountType())
                || !actor.customerId().equals(beneficiary.getCustomerId()) || !"ACTIVE".equals(beneficiary.getStatus())
                || !"USD".equals(beneficiary.getCurrency()) || beneficiary.getWalletAddress()==null
                || !properties.getRecipient().equalsIgnoreCase(beneficiary.getWalletAddress()))
            throw catalog();
        var policy=policies.getPolicies().get(actor.customerId());
        if (policy==null) throw invalid("ROUTING_POLICY_NOT_CONFIGURED");
        policy.requireAllowed(Set.of(BeneficiaryOutcome.TOKEN_WALLET), BigDecimal.ZERO);
        if (policy.requiredApprovals()<2) throw invalid("BESU_ACCEPTANCE_TWO_APPROVALS_REQUIRED");
        if (quotes.getTerms()==null || !policy.allowedProviderIds().contains(quotes.getTerms().providerId()))
            throw invalid("SETTLEMENT_PROVIDER_NOT_ALLOWED");
        return new View("AVAILABLE",true,false,false,actor.customerId(),account.getAccountId(),
                beneficiary.getBeneficiaryId(),context,context.token().chain().classification()==SettlementNetwork.Classification.PRIVATE_DEMO
                ? properties.getRecipient().toLowerCase(java.util.Locale.ROOT) : "",
                policy.maximumFeeUsd().toPlainString(),policy.requiredApprovals(),policy.version());
    }
    @Transactional(readOnly=true)
    public void requireRequest(CreatePaymentRequest request, AuthorizedCustomer actor) {
        current(actor);
        gate.require(request,actor);
    }
    private static PaymentValidationException catalog() { return invalid("BESU_ACCEPTANCE_CATALOG_UNAVAILABLE"); }
    private static PaymentValidationException invalid(String code) {
        return new PaymentValidationException(code,"Besu customer creation configuration is unavailable");
    }
}
