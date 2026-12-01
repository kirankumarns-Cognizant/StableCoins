package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.SettlementNetwork;
import com.cognizant.stablecoins.flow.SettlementNetworkRegistry;
import com.cognizant.stablecoins.payment.api.dto.CreatePaymentRequest;
import com.cognizant.stablecoins.payment.exception.PaymentAccessException;
import com.cognizant.stablecoins.payment.exception.PaymentValidationException;
import com.cognizant.stablecoins.payment.intent.*;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/** Configuration readiness only; RPC evidence, compliance, approvals and execution remain separate gates. */
@Component
public final class BesuAcceptanceGate {
    private final BesuAcceptanceProperties acceptance;
    private final SettlementSelectionProperties selections;
    private final Environment environment;
    public BesuAcceptanceGate(BesuAcceptanceProperties acceptance, SettlementSelectionProperties selections,
            Environment environment) {
        this.acceptance = acceptance;
        this.selections = selections;
        this.environment = environment;
    }
    public SettlementNetwork.Context require(CreatePaymentRequest request, AuthorizedCustomer actor) {
        if (!acceptance.isEnabled() || !environment.acceptsProfiles(Profiles.of("local"))
                || !environment.getProperty("app.flow.enabled", Boolean.class, false))
            throw invalid("BESU_PAYMENT_ACCEPTANCE_PENDING");
        if (actor == null || acceptance.getCustomerId() == null
                || !acceptance.getCustomerId().equals(actor.customerId()))
            throw new PaymentAccessException("BESU_ACCEPTANCE_CUSTOMER_NOT_ALLOWED",
                    "Besu engineering acceptance is outside the authorized customer scope");
        var intent = request == null ? null : request.getIntent();
        if (intent == null || intent.requiredOutcome() != BeneficiaryOutcome.TOKEN_WALLET
                || !intent.allowedAlternatives().isEmpty() || intent.settlement() == null)
            throw invalid("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED");
        var selected = intent.settlement();
        if (!selections.getAllowedNetworks().getOrDefault(actor.customerId(), java.util.Set.of())
                .contains(selected.networkId()))
            throw invalid("SETTLEMENT_NETWORK_NOT_ALLOWED");
        SettlementNetwork.Context configured;
        try {
            configured = new SettlementNetworkRegistry(selections.getNetworks()).forNewWork(selected.networkId());
        } catch (IllegalArgumentException | IllegalStateException error) {
            throw invalid("SETTLEMENT_NETWORK_UNAVAILABLE");
        }
        if (acceptance.getExpectedContext() == null || !acceptance.getExpectedContext().equals(configured))
            throw invalid("BESU_ACCEPTANCE_IDENTITY_MISMATCH");
        var token = configured.token();
        if (token.chain().classification() != SettlementNetwork.Classification.PRIVATE_DEMO
                || !"DEMOUSD".equals(token.symbol()) || token.decimals() != 6
                || !"BESU_GAS".equals(configured.nativeAsset().symbol()))
            throw invalid("BESU_ACCEPTANCE_IDENTITY_MISMATCH");
        if (!token.contract().equals(selected.tokenContract()))
            throw invalid("SETTLEMENT_TOKEN_NOT_ALLOWED");
        recipient(); // Missing or invalid server recipient is never a wildcard.
        return configured;
    }
    public ConfirmedSettlement confirm(CreatePaymentRequest request, AuthorizedCustomer actor, String recipient) {
        var context = require(request, actor);
        if (recipient == null || !recipient().equalsIgnoreCase(recipient))
            throw invalid("BESU_ACCEPTANCE_RECIPIENT_MISMATCH");
        try {
            return new ConfirmedSettlement(context, request.getIntent().settlement().tokenAmount(), recipient);
        } catch (IllegalArgumentException error) {
            throw invalid("INVALID_SETTLEMENT_INSTRUCTION");
        }
    }
    public void requireReplay(PaymentIntentSnapshot snapshot, CreatePaymentRequest request, AuthorizedCustomer actor) {
        var context = require(request, actor);
        var saved = snapshot == null ? null : snapshot.settlement();
        if (snapshot == null || !actor.customerId().equals(snapshot.customerId()) || saved == null
                || snapshot.instruction().requiredOutcome() != BeneficiaryOutcome.TOKEN_WALLET
                || snapshot.settlementAsset() != SettlementAsset.DEMOUSD
                || !context.equals(saved.context()) || !recipient().equals(saved.recipient())
                || saved.tokenAmount().compareTo(request.getIntent().settlement().tokenAmount()) != 0)
            throw invalid("BESU_ACCEPTANCE_REPLAY_BINDING_CHANGED");
    }
    private String recipient() {
        try { return SettlementNetwork.address(acceptance.getRecipient()); }
        catch (IllegalArgumentException error) { throw invalid("BESU_ACCEPTANCE_RECIPIENT_NOT_CONFIGURED"); }
    }
    private static PaymentValidationException invalid(String code) {
        return new PaymentValidationException(code, "Besu engineering acceptance prerequisites are not satisfied");
    }
}
