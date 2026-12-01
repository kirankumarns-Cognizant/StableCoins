package com.cognizant.stablecoins.payment.security;

import com.cognizant.stablecoins.payment.api.BesuAcceptanceController;
import com.cognizant.stablecoins.payment.api.dto.CreatePaymentResponse;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.service.PaymentService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import java.util.*;
import static com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.*;
import static com.cognizant.stablecoins.payment.support.IntentFixtures.CUSTOMER;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@ActiveProfiles("local")
@WebMvcTest(controllers=BesuAcceptanceController.class, properties={"app.flow.enabled=true","app.besu.acceptance.enabled=true"})
@Import({PaymentSecurityConfiguration.class,CustomerAccess.class,CustomerAccessProperties.class})
class BesuAcceptanceSecurityTest {
    @Autowired MockMvc mvc;
    @Autowired CustomerAccessProperties memberships;
    @MockBean PaymentService payments;
    @MockBean com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions options;
    @MockBean JwtDecoder decoder;
    final String path="/api/v1/besu-acceptance/payments";
    final String body="""
        {"senderAccountId":"22222222-2222-2222-2222-222222222222",
         "beneficiaryId":"33333333-3333-3333-3333-333333333333",
         "amount":1,"currency":"USD","purpose":"SUPPLIER_INVOICE","requestedRail":"STABLECOIN",
         "intent":{"requiredOutcome":"TOKEN_WALLET","deliverBy":"2099-01-01T00:00:00Z","maximumFee":1,
         "feeCurrency":"USD","priority":"LOWEST_COST","allowedAlternatives":[],"confirmed":true,
         "settlement":{"networkId":"besu-local","tokenContract":"0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","tokenAmount":1}}}
        """;
    @BeforeEach void membership() {
        memberships.setMemberships(Map.of("operator",new CustomerAccessProperties.Membership(CUSTOMER,Set.of(PAYMENT_OPERATOR)),
                "approver",new CustomerAccessProperties.Membership(CUSTOMER,Set.of(PAYMENT_APPROVER))));
    }
    @Test void anonymousCannotUseIdentityHeaders() throws Exception {
        mvc.perform(post(path).header("Idempotency-Key","key").header("X-Customer-Id",CUSTOMER)
                .header("X-Actor-Id","operator").contentType("application/json").content(body))
                .andExpect(status().isUnauthorized()); verifyNoInteractions(payments);
    }
    @Test void forgedBearerCannotReachCreation() throws Exception {
        when(decoder.decode("invalid")).thenThrow(new BadJwtException("private-decoder-detail"));
        mvc.perform(post(path).header("Authorization","Bearer invalid").header("Idempotency-Key","key")
                .contentType("application/json").content(body)).andExpect(status().isUnauthorized())
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("private-decoder-detail"))));
        verifyNoInteractions(payments);
    }
    @Test void claimedOperatorRoleCannotReplaceServerMembership() throws Exception {
        mvc.perform(post(path).with(jwt().jwt(j->j.subject("approver").claim("roles",List.of("PAYMENT_OPERATOR"))))
                .header("Idempotency-Key","key").contentType("application/json").content(body))
                .andExpect(status().isForbidden()); verifyNoInteractions(payments);
    }
    @Test void operatorIdentityComesFromVerifiedServerMembership() throws Exception {
        when(payments.createBesuAcceptancePayment(eq("key"),any(),any()))
                .thenReturn(new CreatePaymentResponse("PAY-ACCEPTANCE","CORR-ACCEPTANCE","COMPLIANCE_PENDING"));
        mvc.perform(post(path).with(jwt().jwt(j->j.subject("operator").claim("customerId",UUID.randomUUID().toString())))
                .header("Idempotency-Key","key").contentType("application/json").content(body))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.paymentId").value("PAY-ACCEPTANCE"));
        verify(payments).createBesuAcceptancePayment(eq("key"),any(),eq(new AuthorizedCustomer(CUSTOMER,"operator")));
    }
    @Test void optionsRequireAnOperatorAndUseVerifiedCustomer() throws Exception {
        mvc.perform(get(path+"/options").with(jwt().jwt(j->j.subject("operator").claim("customerId",UUID.randomUUID().toString()))))
                .andExpect(status().isOk());
        verify(options).current(new AuthorizedCustomer(CUSTOMER,"operator"));
        verifyNoInteractions(payments);
    }
    @Test void approverCannotReadCreationConfigurationByClaimingOperatorRole() throws Exception {
        mvc.perform(get(path+"/options").with(jwt().jwt(j->j.subject("approver").claim("roles",List.of("PAYMENT_OPERATOR")))))
                .andExpect(status().isForbidden());
        verifyNoInteractions(options,payments);
    }
    @Test void missingIdempotencyKeyCannotCreate() throws Exception {
        mvc.perform(post(path).with(jwt().jwt(j->j.subject("operator"))).contentType("application/json").content(body))
                .andExpect(status().isBadRequest()); verifyNoInteractions(payments);
    }
}
