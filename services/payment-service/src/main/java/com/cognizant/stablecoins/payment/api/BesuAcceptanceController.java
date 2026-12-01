package com.cognizant.stablecoins.payment.api;

import com.cognizant.stablecoins.payment.api.dto.CreatePaymentRequest;
import com.cognizant.stablecoins.payment.api.dto.CreatePaymentResponse;
import com.cognizant.stablecoins.payment.security.CustomerAccess;
import com.cognizant.stablecoins.payment.service.PaymentService;
import jakarta.validation.Valid;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import static com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.PAYMENT_OPERATOR;

/** Engineering acceptance entry point, not general customer activation or execution authorization. */
@RestController
@Profile("local")
@ConditionalOnProperty(name = {"app.flow.enabled", "app.besu.acceptance.enabled"}, havingValue = "true")
@RequestMapping("/api/v1/besu-acceptance/payments")
public class BesuAcceptanceController {
    private final PaymentService payments;
    private final CustomerAccess access;
    private final com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions options;
    public BesuAcceptanceController(PaymentService payments, CustomerAccess access,
            com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions options) {
        this.payments = payments;
        this.access = access;
        this.options = options;
    }
    @GetMapping("/options")
    public com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions.View options(Authentication authentication) {
        return options.current(access.require(authentication, PAYMENT_OPERATOR));
    }
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreatePaymentResponse create(@RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody CreatePaymentRequest request, Authentication authentication) {
        var actor = access.require(authentication, PAYMENT_OPERATOR);
        options.requireRequest(request, actor);
        return payments.createBesuAcceptancePayment(key, request, actor);
    }
}
