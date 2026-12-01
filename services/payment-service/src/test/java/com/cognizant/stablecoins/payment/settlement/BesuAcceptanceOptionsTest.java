package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.SettlementNetwork;
import com.cognizant.stablecoins.payment.config.RoutingPolicyProperties;
import com.cognizant.stablecoins.payment.exception.PaymentValidationException;
import com.cognizant.stablecoins.payment.intent.*;
import com.cognizant.stablecoins.payment.model.*;
import com.cognizant.stablecoins.payment.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class BesuAcceptanceOptionsTest {
    private final UUID customerId = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private final UUID accountId = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private final UUID beneficiaryId = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private final String recipient = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    private final AuthorizedCustomer actor = new AuthorizedCustomer(customerId, "verified-operator");

    private BesuAcceptanceGate gate;
    private BesuAcceptanceProperties properties;
    private RoutingPolicyProperties policies;
    private SettlementQuoteProperties quotes;
    private CustomerRepository customers;
    private AccountRepository accounts;
    private BeneficiaryRepository beneficiaries;
    private Customer customer;
    private Account account;
    private Beneficiary beneficiary;
    private SettlementNetwork.Context context;
    private BesuAcceptanceOptions service;

    @BeforeEach
    void setup() {
        gate = mock(BesuAcceptanceGate.class);
        properties = new BesuAcceptanceProperties();
        properties.setSourceAccountId(accountId);
        properties.setBeneficiaryId(beneficiaryId);
        properties.setRecipient(recipient);
        policies = mock(RoutingPolicyProperties.class);
        quotes = mock(SettlementQuoteProperties.class, RETURNS_DEEP_STUBS);
        customers = mock(CustomerRepository.class);
        accounts = mock(AccountRepository.class);
        beneficiaries = mock(BeneficiaryRepository.class);
        customer = mock(Customer.class);
        account = mock(Account.class);
        beneficiary = mock(Beneficiary.class);
        context = mock(SettlementNetwork.Context.class, RETURNS_DEEP_STUBS);

        when(gate.configuration(actor)).thenReturn(context);
        when(context.token().chain().classification())
                .thenReturn(SettlementNetwork.Classification.PRIVATE_DEMO);
        when(customers.findById(customerId)).thenReturn(Optional.of(customer));
        when(accounts.findById(accountId)).thenReturn(Optional.of(account));
        when(beneficiaries.findById(beneficiaryId)).thenReturn(Optional.of(beneficiary));
        when(customer.getStatus()).thenReturn("ACTIVE");
        when(customer.getCustomerType()).thenReturn("CORPORATE");
        when(account.getAccountId()).thenReturn(accountId);
        when(account.getCustomerId()).thenReturn(customerId);
        when(account.getStatus()).thenReturn("ACTIVE");
        when(account.getCurrency()).thenReturn("USD");
        when(account.getAccountType()).thenReturn("DEMO_SIMULATED_USD");
        when(beneficiary.getBeneficiaryId()).thenReturn(beneficiaryId);
        when(beneficiary.getCustomerId()).thenReturn(customerId);
        when(beneficiary.getStatus()).thenReturn("ACTIVE");
        when(beneficiary.getCurrency()).thenReturn("USD");
        when(beneficiary.getWalletAddress()).thenReturn(recipient.toUpperCase(java.util.Locale.ROOT));
        when(quotes.getTerms().providerId()).thenReturn("BESU-SIMULATED-PROVIDER");
        policy(Set.of(BeneficiaryOutcome.TOKEN_WALLET), Set.of("BESU-SIMULATED-PROVIDER"));

        service = new BesuAcceptanceOptions(gate, properties, policies, quotes,
                customers, accounts, beneficiaries);
        clearInvocations(gate, policies, quotes, customers, accounts, beneficiaries);
    }

    private void policy(Set<BeneficiaryOutcome> outcomes, Set<String> providers) {
        var configuredPolicy = new CustomerRoutingPolicy(
                "besu-options-test", outcomes, providers, new BigDecimal("5.00"), 2);
        when(policies.getPolicies()).thenReturn(Map.of(customerId, configuredPolicy));
    }

    private void rejectsCatalog() {
        assertThatThrownBy(() -> service.current(actor))
                .isInstanceOf(PaymentValidationException.class)
                .hasMessage("Besu customer creation configuration is unavailable");
    }

    @Test
    void availableConfigurationDoesNotAuthorizeExecutionOrClaimLiveReadiness() {
        var view = service.current(actor);
        assertThat(view.status()).isEqualTo("AVAILABLE");
        assertThat(view.creationEnabled()).isTrue();
        assertThat(view.executionEnabled()).isFalse();
        assertThat(view.liveReadinessChecked()).isFalse();
        assertThat(view.customerId()).isEqualTo(customerId);
        assertThat(view.sourceAccountId()).isEqualTo(accountId);
        assertThat(view.beneficiaryId()).isEqualTo(beneficiaryId);
        assertThat(view.context()).isSameAs(context);
        assertThat(view.recipient()).isEqualTo(recipient);
        assertThat(view.maximumFeeUsd()).isEqualTo("5.00");
        assertThat(view.requiredApprovals()).isEqualTo(2);
        assertThat(view.policyVersion()).isEqualTo("besu-options-test");
        verify(customers).findById(customerId);
        verify(accounts).findById(accountId);
        verify(beneficiaries).findById(beneficiaryId);
        verifyNoMoreInteractions(customers, accounts, beneficiaries);
    }

    @Test
    void rejectedScopeStopsBeforeCatalogOrPolicyReads() {
        when(gate.configuration(actor)).thenThrow(new IllegalArgumentException("DENIED"));
        assertThatThrownBy(() -> service.current(actor))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("DENIED");
        verifyNoInteractions(customers, accounts, beneficiaries, policies, quotes);
    }

    @Test
    void missingCustomerStopsBeforeAccountOrBeneficiaryReads() {
        when(customers.findById(customerId)).thenReturn(Optional.empty());
        rejectsCatalog();
        verifyNoInteractions(accounts, beneficiaries);
    }

    @Test
    void missingAccountIsRejected() {
        when(accounts.findById(accountId)).thenReturn(Optional.empty());
        rejectsCatalog();
    }

    @Test
    void missingBeneficiaryIsRejected() {
        when(beneficiaries.findById(beneficiaryId)).thenReturn(Optional.empty());
        rejectsCatalog();
    }

    @Test
    void suspendedCustomerIsRejected() {
        when(customer.getStatus()).thenReturn("SUSPENDED");
        rejectsCatalog();
    }

    @Test
    void anotherCustomersAccountIsRejected() {
        when(account.getCustomerId()).thenReturn(UUID.randomUUID());
        rejectsCatalog();
    }

    @Test
    void ordinaryAccountCannotSubstituteForSimulatedFundingAccount() {
        when(account.getAccountType()).thenReturn("CURRENT");
        rejectsCatalog();
    }

    @Test
    void nonUsdFundingAccountIsRejected() {
        when(account.getCurrency()).thenReturn("EUR");
        rejectsCatalog();
    }

    @Test
    void anotherCustomersBeneficiaryIsRejected() {
        when(beneficiary.getCustomerId()).thenReturn(UUID.randomUUID());
        rejectsCatalog();
    }

    @Test
    void changedBeneficiaryWalletIsRejected() {
        when(beneficiary.getWalletAddress())
                .thenReturn("0x4444444444444444444444444444444444444444");
        rejectsCatalog();
    }

    @Test
    void missingPolicyIsRejected() {
        when(policies.getPolicies()).thenReturn(Map.of());
        rejectsCatalog();
    }

    @Test
    void policyWithoutTokenWalletOutcomeIsRejected() {
        policy(java.util.EnumSet.complementOf(java.util.EnumSet.of(BeneficiaryOutcome.TOKEN_WALLET)), Set.of("BESU-SIMULATED-PROVIDER"));
        assertThatThrownBy(() -> service.current(actor))
                .isInstanceOf(PaymentValidationException.class);
    }

    @Test
    void policyWithoutConfiguredProviderIsRejected() {
        policy(Set.of(BeneficiaryOutcome.TOKEN_WALLET), Set.of("OTHER-PROVIDER"));
        rejectsCatalog();
    }

    @Test
    void fewerThanTwoApprovalsIsRejected() {
        var weakPolicy = mock(CustomerRoutingPolicy.class);
        when(weakPolicy.requiredApprovals()).thenReturn(1);
        when(policies.getPolicies()).thenReturn(Map.of(customerId, weakPolicy));
        rejectsCatalog();
    }

    @Test
    void absentQuoteTermsAreRejected() {
        when(quotes.getTerms()).thenReturn(null);
        rejectsCatalog();
    }
}