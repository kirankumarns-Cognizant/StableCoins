package com.cognizant.stablecoins.payment.api;
import com.cognizant.stablecoins.payment.issuer.IssuanceService;
import com.cognizant.stablecoins.payment.issuer.IssuerRecoveryService;
import com.cognizant.stablecoins.payment.security.CustomerAccess;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.payment.approval.ApprovalConflictException;
import com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import java.math.BigDecimal;
import java.time.Instant;
@RestController @RequestMapping("/api/v1/issuer/issuances")
@ConditionalOnProperty(name="app.issuer.enabled",havingValue="true")
public class IssuerController {
 private final IssuanceService service;private final IssuerRecoveryService recovery;private final CustomerAccess access;private final CustomerAccessProperties memberships;
 public IssuerController(IssuanceService service,IssuerRecoveryService recovery,CustomerAccess access,CustomerAccessProperties memberships){this.service=service;this.recovery=recovery;this.access=access;this.memberships=memberships;}
 public record Deposit(@NotNull @Pattern(regexp="[A-Za-z0-9_-]{8,64}") String depositReference,@NotNull @DecimalMin("0.01") BigDecimal amount,@NotNull Instant expiresAt,boolean simulatedDepositConfirmed){}
 public record Approval(@NotNull @Pattern(regexp="[0-9a-f]{64}") String fingerprint){}
 private AuthorizedCustomer reader(Authentication auth){
  for(var role:List.of(Role.ISSUER_OPERATOR,Role.ISSUER_APPROVER,Role.ISSUER_CUSTOMER,Role.ISSUER_ADMIN)){
   if(auth!=null){var m=memberships.getMemberships().get(auth.getName());if(m!=null&&m.roles().contains(role))return access.require(auth,role);}
  }
  return access.require(auth,Role.ISSUER_OPERATOR);
 }
 private static <T>T guarded(java.util.function.Supplier<T> call){try{return call.get();}catch(IllegalStateException e){if(e.getMessage()!=null&&e.getMessage().matches("ISSUER_[A-Z0-9_]{1,100}"))throw new ApprovalConflictException(e.getMessage());throw e;}}
 @GetMapping("/options") public Object options(Authentication auth){return guarded(()->service.options(reader(auth)));}
 @GetMapping public Object list(Authentication auth){return guarded(()->service.list(reader(auth)));}
 @GetMapping("/{id}") public Object view(@PathVariable UUID id,Authentication auth){return guarded(()->service.view(id,reader(auth)));}
 @PostMapping public Object deposit(@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Deposit body,Authentication auth){var actor=access.require(auth,Role.ISSUER_OPERATOR);return guarded(()->service.request(key,body.depositReference(),body.amount(),body.expiresAt(),body.simulatedDepositConfirmed(),actor));}
 @PostMapping("/{id}/approvals") public Object approve(@PathVariable UUID id,@Valid @RequestBody Approval body,Authentication auth){var actor=access.require(auth,Role.ISSUER_APPROVER);return guarded(()->service.approve(id,body.fingerprint(),actor));}
 public record Refund(@NotNull @Pattern(regexp="[0-9a-f]{64}") String fingerprint,@NotNull @Pattern(regexp="CUSTOMER_CANCELLED|SCREENING_REJECTED|AUTHORIZATION_EXPIRED|SCREENING_UNAVAILABLE") String reason,boolean simulatedRefundConfirmed){}
 @PostMapping("/{id}/refunds") public Object refund(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Refund body,Authentication auth){var actor=access.require(auth,Role.ISSUER_OPERATOR);return guarded(()->recovery.requestRefund(id,key,body.fingerprint(),body.reason(),body.simulatedRefundConfirmed(),actor));}
 @PostMapping("/{id}/refund-approvals") public Object approveRefund(@PathVariable UUID id,@Valid @RequestBody Approval body,Authentication auth){var actor=access.require(auth,Role.ISSUER_APPROVER);return guarded(()->recovery.approveRefund(id,body.fingerprint(),actor));}
 @PostMapping("/{id}/rescreenings") public Object rescreen(@PathVariable UUID id,@RequestHeader("Idempotency-Key") UUID key,@Valid @RequestBody Approval body,Authentication auth){var actor=access.require(auth,Role.ISSUER_OPERATOR);return guarded(()->recovery.requestRescreen(id,key,body.fingerprint(),actor));}
}
