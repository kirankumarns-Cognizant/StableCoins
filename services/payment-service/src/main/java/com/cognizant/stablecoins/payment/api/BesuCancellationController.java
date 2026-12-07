package com.cognizant.stablecoins.payment.api;
import com.cognizant.stablecoins.payment.security.CustomerAccess;
import com.cognizant.stablecoins.payment.settlement.BesuCancellationService;
import com.cognizant.stablecoins.payment.approval.ApprovalConflictException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.*;
import static com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.*;
@RestController
@RequestMapping("/api/v1/payments/{paymentId}/private-settlement/unsigned-cancellation")
@ConditionalOnProperty(name={"app.flow.enabled","app.besu.application-api.enabled","app.besu.unsigned-recovery.enabled"},havingValue="true")
public class BesuCancellationController {
    private final BesuCancellationService service;private final CustomerAccess access;
    public BesuCancellationController(BesuCancellationService service,CustomerAccess access){this.service=service;this.access=access;}
    public record Request(@NotNull UUID executionId,@NotNull @Pattern(regexp="[0-9a-f]{64}") String executionFingerprint,
        @NotNull @Pattern(regexp="[A-Za-z0-9 .,:;_()/+-]{10,240}") String reason){}
    public record Approval(@NotNull @Pattern(regexp="[0-9a-f]{64}") String requestFingerprint){}
    private static <T>T guarded(java.util.function.Supplier<T> call){
        try{return call.get();}catch(IllegalStateException failure){
            String code=com.cognizant.stablecoins.flow.BesuCancellationReads.errorCode(failure);
            if(!"BESU_CANCELLATION_STEP_DEFERRED".equals(code))throw new ApprovalConflictException(code);throw failure;
        }
    }
    @PostMapping public Object request(@PathVariable String paymentId,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Request body,Authentication auth){
        var actor=access.require(auth,PAYMENT_OPERATOR);
        return guarded(()->service.request(paymentId,key,body.executionId(),body.executionFingerprint(),body.reason(),actor));
    }
    @PostMapping("/{requestId}/approvals") public Object approve(@PathVariable String paymentId,@PathVariable UUID requestId,@Valid @RequestBody Approval body,Authentication auth){
        var actor=access.require(auth,PAYMENT_APPROVER);return guarded(()->{service.approve(paymentId,requestId,body.requestFingerprint(),actor);return Map.of("status","APPROVED");});
    }
}
