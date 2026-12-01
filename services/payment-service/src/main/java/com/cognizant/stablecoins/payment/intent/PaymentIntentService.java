package com.cognizant.stablecoins.payment.intent;

import com.cognizant.stablecoins.payment.api.dto.CreatePaymentRequest;
import com.cognizant.stablecoins.payment.api.dto.PaymentIntentRequest;
import com.cognizant.stablecoins.payment.config.RoutingPolicyProperties;
import com.cognizant.stablecoins.payment.domain.PaymentRail;
import com.cognizant.stablecoins.payment.exception.PaymentAccessException;
import com.cognizant.stablecoins.payment.exception.PaymentValidationException;
import com.cognizant.stablecoins.payment.model.Account;
import com.cognizant.stablecoins.payment.model.Beneficiary;
import jakarta.validation.Validator;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import java.time.Clock;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

@Service
public class PaymentIntentService {
    private final Validator validator;
    private final RoutingPolicyProperties properties;
    private final Clock clock;
    private final com.cognizant.stablecoins.payment.settlement.ExplicitSettlementService settlements;

    public PaymentIntentService(Validator validator, RoutingPolicyProperties properties) {
        this(validator, properties, Clock.systemUTC());
    }

    PaymentIntentService(Validator validator, RoutingPolicyProperties properties, Clock clock) {
        this(validator, properties, clock, null);
    }

    @Autowired
    public PaymentIntentService(Validator validator, RoutingPolicyProperties properties,
            com.cognizant.stablecoins.payment.settlement.ExplicitSettlementService settlements) {
        this(validator, properties, Clock.systemUTC(), settlements);
    }

    PaymentIntentService(Validator validator, RoutingPolicyProperties properties, Clock clock,
            com.cognizant.stablecoins.payment.settlement.ExplicitSettlementService settlements) {
        this.settlements = settlements;
        this.validator = validator;
        this.properties = properties;
        this.clock = clock;
    }

    public void requireContext(AuthorizedCustomer actor) {
        if (actor == null) {
            throw new PaymentAccessException("AUTHENTICATION_REQUIRED",
                    "Payment intent requires a verified server-side customer identity");
        }
    }

    public void validate(CreatePaymentRequest request) {
        if (!validator.validate(request).isEmpty()) {
            throw new PaymentValidationException("INVALID_INTENT", "Invalid payment intent or instruction");
        }
    }

    public void authorizeReplay(PaymentIntentSnapshot snapshot, AuthorizedCustomer actor) {
        if (snapshot != null && !snapshot.customerId().equals(actor.customerId())) {
            throw new PaymentAccessException("CUSTOMER_SCOPE_MISMATCH", "Payment is outside the authorized customer scope");
        }
    }

    public PaymentIntentSnapshot prepare(CreatePaymentRequest request, Account account,
            Beneficiary beneficiary, AuthorizedCustomer actor) {
        return prepare(request, account, beneficiary, actor, false);
    }

    public void requireBesuAcceptance(CreatePaymentRequest request, AuthorizedCustomer actor) {
        requireContext(actor);
        if (request == null) throw invalid("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED", "A confirmed private instruction is required");
        validate(request);
        if (settlements == null) throw invalid("BESU_PAYMENT_ACCEPTANCE_PENDING", "Private token payment acceptance is pending");
        settlements.requireBesuAcceptance(request, actor);
    }

    public void requireBesuAcceptanceReplay(PaymentIntentSnapshot snapshot, CreatePaymentRequest request, AuthorizedCustomer actor) {
        requireBesuAcceptance(request, actor);
        settlements.requireBesuAcceptanceReplay(snapshot, request, actor);
    }

    public PaymentIntentSnapshot prepareBesuAcceptance(CreatePaymentRequest request, Account account,
            Beneficiary beneficiary, AuthorizedCustomer actor) {
        requireBesuAcceptance(request, actor);
        return prepare(request, account, beneficiary, actor, true);
    }

    private PaymentIntentSnapshot prepare(CreatePaymentRequest request, Account account,
            Beneficiary beneficiary, AuthorizedCustomer actor, boolean acceptance) {
        requireContext(actor);
        validate(request);
        if (!actor.customerId().equals(account.getCustomerId())
                || !actor.customerId().equals(beneficiary.getCustomerId())) {
            throw new PaymentAccessException("CUSTOMER_SCOPE_MISMATCH", "Account and beneficiary must belong to the authorized customer");
        }
        if (!request.getCurrency().name().equals(account.getCurrency())) {
            throw invalid("SOURCE_CURRENCY_MISMATCH", "Account currency must match the USD instruction");
        }
        PaymentIntentRequest intent = request.getIntent();
        if (!intent.deliverBy().isAfter(clock.instant())) {
            throw invalid("DEADLINE_EXPIRED", "Delivery deadline must be in the future");
        }
        CustomerRoutingPolicy policy = properties.getPolicies().get(actor.customerId());
        if (policy == null) {
            throw invalid("ROUTING_POLICY_NOT_CONFIGURED", "No server-side routing policy is configured for this customer");
        }
        Set<BeneficiaryOutcome> outcomes = new HashSet<>(intent.allowedAlternatives());
        outcomes.add(intent.requiredOutcome());
        policy.requireAllowed(outcomes,intent.maximumFee());
        // Ordinary creation stays closed; only the separately guarded engineering entry point permits private instructions.
        if (outcomes.contains(BeneficiaryOutcome.TOKEN_WALLET) && !acceptance)
            throw invalid("BESU_PAYMENT_ACCEPTANCE_PENDING", "Private token payment acceptance is pending");
        if (intent.allowedAlternatives().contains(intent.requiredOutcome())) {
            throw invalid("REDUNDANT_ALTERNATIVE", "An alternative must differ from the required outcome");
        }
        if (acceptance && policy.requiredApprovals() < 2)
            throw invalid("BESU_ACCEPTANCE_TWO_APPROVALS_REQUIRED", "Private acceptance requires at least two independent approvals");
        boolean wallet = intent.requiredOutcome() == BeneficiaryOutcome.USDC_WALLET
                || acceptance && intent.requiredOutcome() == BeneficiaryOutcome.TOKEN_WALLET;
        PaymentRail rail = request.getRequestedRail();
        if (rail == PaymentRail.VISA
                || rail == PaymentRail.STABLECOIN && !wallet
                || rail == PaymentRail.STABLECOIN_PLUS_VISA && wallet) {
            throw invalid("RAIL_OUTCOME_MISMATCH", "Requested rail cannot deliver the required beneficiary outcome");
        }
        if (rail != PaymentRail.AUTO && !intent.allowedAlternatives().isEmpty()) {
            throw invalid("ALTERNATIVES_REQUIRE_AUTO", "Alternative outcomes require AUTO routing");
        }
        for (BeneficiaryOutcome outcome : outcomes) {
            if (outcome == BeneficiaryOutcome.USDC_WALLET || outcome == BeneficiaryOutcome.TOKEN_WALLET) {
                if (beneficiary.getWalletAddress() == null
                        || !beneficiary.getWalletAddress().matches("0x[0-9a-fA-F]{40}")) {
                    throw invalid("BENEFICIARY_WALLET_REQUIRED", "Wallet delivery requires a configured EVM wallet address");
                }
            } else if (!outcome.payoutCurrency().equals(beneficiary.getCurrency())) {
                throw invalid("PAYOUT_CURRENCY_MISMATCH", "Beneficiary must support the requested simulated payout currency");
            }
        }
        var selected = acceptance
                ? settlements.confirmBesuAcceptance(request, actor, beneficiary.getWalletAddress())
                : intent.settlement() == null ? null : confirmSettlement(request, actor, beneficiary);
        return new PaymentIntentSnapshot(UUID.randomUUID(), 1, actor.customerId(), actor.actorId(),
                clock.instant(), acceptance ? SettlementAsset.DEMOUSD : SettlementAsset.USDC, true,
                outcomes.stream().anyMatch(o -> o.payoutCurrency() != null), intent, policy, selected);
    }

    private com.cognizant.stablecoins.payment.settlement.ConfirmedSettlement confirmSettlement(
            CreatePaymentRequest request, AuthorizedCustomer actor, Beneficiary beneficiary) {
        if (settlements == null) throw invalid("SETTLEMENT_SELECTION_NOT_CONFIGURED", "Explicit settlement is not configured");
        return settlements.confirm(request, actor.customerId(), beneficiary.getWalletAddress());
    }

    public void captureSettlement(com.cognizant.stablecoins.payment.model.Payment payment) {
        if (!com.cognizant.stablecoins.payment.settlement.ExplicitSettlementService.isExplicit(payment)) return;
        if (settlements == null) throw invalid("SETTLEMENT_SELECTION_NOT_CONFIGURED", "Explicit settlement is not configured");
        settlements.capture(payment);
    }

    private PaymentValidationException invalid(String code, String message) {
        return new PaymentValidationException(code, message);
    }
}
