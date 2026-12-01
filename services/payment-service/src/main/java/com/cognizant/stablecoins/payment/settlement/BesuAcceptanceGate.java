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
    private void requireScope(AuthorizedCustomer actor) {
        if (!acceptance.isEnabled() || !environment.acceptsProfiles(Profiles.of("local"))
                || !environment.getProperty("app.flow.enabled", Boolean.class, false))
            throw invalid("BESU_PAYMENT_ACCEPTANCE_PENDING");
        if (actor == null || acceptance.getCustomerId() == null
                || !acceptance.getCustomerId().equals(actor.customerId()))
            throw new PaymentAccessException("BESU_ACCEPTANCE_CUSTOMER_NOT_ALLOWED",
                    "Besu engineering acceptance is outside the authorized customer scope");
    }
    private void requireCatalog() {
        if (acceptance.getSourceAccountId() == null || acceptance.getBeneficiaryId() == null)
            throw invalid("BESU_ACCEPTANCE_CATALOG_REQUIRED");
    }
    private SettlementNetwork.Context context(String networkId, AuthorizedCustomer actor) {
        if (!selections.getAllowedNetworks().getOrDefault(actor.customerId(), java.util.Set.of())
                .contains(networkId))
            throw invalid("SETTLEMENT_NETWORK_NOT_ALLOWED");
        SettlementNetwork.Context configured;
        try {
            configured = new SettlementNetworkRegistry(selections.getNetworks()).forNewWork(networkId);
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
        recipient();
        return configured;
    }
    public SettlementNetwork.Context configuration(AuthorizedCustomer actor) {
        requireScope(actor);
        if (acceptance.getExpectedContext() == null) throw invalid("BESU_ACCEPTANCE_IDENTITY_MISMATCH");
        var configured = context(acceptance.getExpectedContext().token().chain().networkId(), actor);
        requireCatalog();
        return configured;
    }
    public SettlementNetwork.Context require(CreatePaymentRequest request, AuthorizedCustomer actor) {
        requireScope(actor);
        var intent = request == null ? null : request.getIntent();
        if (intent == null || intent.requiredOutcome() != BeneficiaryOutcome.TOKEN_WALLET
                || !intent.allowedAlternatives().isEmpty() || intent.settlement() == null)
            throw invalid("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED");
        var selected = intent.settlement();
        var configured = context(selected.networkId(), actor);
        if (!configured.token().contract().equals(selected.tokenContract()))
            throw invalid("SETTLEMENT_TOKEN_NOT_ALLOWED");
        requireCatalog();
        if (!acceptance.getSourceAccountId().equals(request.getSenderAccountId())
                || !acceptance.getBeneficiaryId().equals(request.getBeneficiaryId()))
            throw invalid("BESU_ACCEPTANCE_CATALOG_MISMATCH");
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
