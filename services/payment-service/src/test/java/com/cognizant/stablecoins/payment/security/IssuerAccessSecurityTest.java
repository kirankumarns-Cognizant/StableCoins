package com.cognizant.stablecoins.payment.security;
import com.cognizant.stablecoins.payment.api.IssuerController;
import com.cognizant.stablecoins.payment.issuer.IssuanceService;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.event.DomainEvent;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.web.servlet.MockMvc;
import java.util.*;
import static com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.*;
import static org.mockito.Mockito.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
@WebMvcTest(value=IssuerController.class,properties="app.issuer.enabled=true")
@Import({PaymentSecurityConfiguration.class,CustomerAccess.class,CustomerAccessProperties.class})
class IssuerAccessSecurityTest {
 static final UUID CUSTOMER=UUID.fromString("11111111-1111-1111-1111-111111111111");
 @Autowired MockMvc mvc;@Autowired CustomerAccessProperties memberships;@Autowired ObjectMapper json;
 @MockBean IssuanceService issuer;@MockBean com.cognizant.stablecoins.payment.issuer.IssuerRecoveryService recovery;@MockBean JwtDecoder decoder;
 @BeforeEach void setup(){memberships.setMemberships(Map.of("payment-only",new CustomerAccessProperties.Membership(CUSTOMER,Set.of(PAYMENT_OPERATOR)),"issuer",new CustomerAccessProperties.Membership(CUSTOMER,Set.of(ISSUER_OPERATOR)),"approver",new CustomerAccessProperties.Membership(CUSTOMER,Set.of(ISSUER_APPROVER))));}
 @Test void anonymousCannotReadIssuerEvidenceThroughSpoofedHeaders() throws Exception{mvc.perform(get("/api/v1/issuer/issuances/options").header("X-Actor-Id","issuer").header("X-Customer-Id",CUSTOMER)).andExpect(status().isUnauthorized());verifyNoInteractions(issuer);}
 @Test void paymentRolesAndIssuerJwtClaimsDoNotGrantIssuerMembership() throws Exception{mvc.perform(get("/api/v1/issuer/issuances/options").with(jwt().jwt(j->j.subject("payment-only").claim("roles",List.of("ISSUER_OPERATOR"))))).andExpect(status().isForbidden());verifyNoInteractions(issuer);}
 @Test void scopedIssuerUsesVerifiedSubjectAndServerOwnedCustomer() throws Exception{when(issuer.options(any())).thenReturn(Map.of("enabled",true));mvc.perform(get("/api/v1/issuer/issuances/options").with(jwt().jwt(j->j.subject("issuer").claim("customerId",UUID.randomUUID().toString())))).andExpect(status().isOk());verify(issuer).options(new AuthorizedCustomer(CUSTOMER,"issuer"));}
 @Test void issuerOperatorCannotApproveThroughClaimEscalation() throws Exception{mvc.perform(post("/api/v1/issuer/issuances/"+UUID.randomUUID()+"/approvals").with(jwt().jwt(j->j.subject("issuer").claim("roles",List.of("ISSUER_APPROVER")))).contentType("application/json").content(json.writeValueAsString(Map.of("fingerprint","a".repeat(64))))).andExpect(status().isForbidden());verifyNoInteractions(issuer);}
 @Test void issuerNotificationRetainsOperationIdentityWithoutInventingAPayment() throws Exception{var event=new DomainEvent<Map<String,Object>>(UUID.randomUUID().toString(),"IssuerDepositRecorded","issuer-1.0",null,"ISS-"+UUID.randomUUID(),Map.of("fundingSimulated",true));event.setOperationId(UUID.randomUUID().toString());var document=json.writeValueAsString(event);var parsed=json.readValue(document,DomainEvent.class);assertThat(parsed.getOperationId()).isEqualTo(event.getOperationId());assertThat(parsed.getPaymentId()).isNull();var ordinary=new DomainEvent<>("event","PaymentCreated","1.0","PAY-X","CORR-X",Map.of());assertThat(json.readTree(json.writeValueAsString(ordinary)).has("operationId")).isFalse();}

 @Test void paymentOnlyCannotRequestRefundOrRescreenThroughIssuerClaims() throws Exception{for(var suffix:List.of("refunds","rescreenings")){mvc.perform(post("/api/v1/issuer/issuances/"+UUID.randomUUID()+"/"+suffix).header("Idempotency-Key",UUID.randomUUID()).with(jwt().jwt(j->j.subject("payment-only").claim("roles",List.of("ISSUER_OPERATOR")))).contentType("application/json").content(json.writeValueAsString(Map.of("fingerprint","a".repeat(64),"reason","CUSTOMER_CANCELLED","simulatedRefundConfirmed",true)))).andExpect(status().isForbidden());}verifyNoInteractions(recovery);}
 @Test void issuerOperatorCannotApproveRefundThroughClaimEscalation() throws Exception{mvc.perform(post("/api/v1/issuer/issuances/"+UUID.randomUUID()+"/refund-approvals").with(jwt().jwt(j->j.subject("issuer").claim("roles",List.of("ISSUER_APPROVER")))).contentType("application/json").content(json.writeValueAsString(Map.of("fingerprint","b".repeat(64))))).andExpect(status().isForbidden());verifyNoInteractions(recovery);}
 @Test void refundUsesVerifiedActorAndServerOwnedCustomer() throws Exception{var id=UUID.randomUUID();var key=UUID.randomUUID();when(recovery.requestRefund(any(),any(),any(),any(),anyBoolean(),any())).thenReturn(Map.of("stage","AWAITING_REFUND_APPROVALS"));mvc.perform(post("/api/v1/issuer/issuances/"+id+"/refunds").header("Idempotency-Key",key).with(jwt().jwt(j->j.subject("issuer").claim("customerId",UUID.randomUUID().toString()))).contentType("application/json").content(json.writeValueAsString(Map.of("fingerprint","a".repeat(64),"reason","CUSTOMER_CANCELLED","simulatedRefundConfirmed",true)))).andExpect(status().isOk());verify(recovery).requestRefund(id,key,"a".repeat(64),"CUSTOMER_CANCELLED",true,new AuthorizedCustomer(CUSTOMER,"issuer"));}
}
