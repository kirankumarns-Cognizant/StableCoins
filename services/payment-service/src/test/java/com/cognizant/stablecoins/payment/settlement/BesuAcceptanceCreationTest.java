package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.api.dto.*;
import com.cognizant.stablecoins.payment.domain.PaymentRail;
import com.cognizant.stablecoins.payment.exception.*;
import com.cognizant.stablecoins.payment.intent.*;
import com.cognizant.stablecoins.payment.model.*;
import com.cognizant.stablecoins.payment.repository.*;
import com.cognizant.stablecoins.payment.service.PaymentService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static com.cognizant.stablecoins.payment.support.IntentFixtures.*;
import static com.cognizant.stablecoins.flow.SettlementNetwork.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class BesuAcceptanceCreationTest {
    static ValidatorFactory factory;
    final BesuAcceptanceProperties acceptance = new BesuAcceptanceProperties();
    final SettlementSelectionProperties selections = new SettlementSelectionProperties();
    final MockEnvironment environment = new MockEnvironment();
    final SettlementBindingStore bindings = mock(SettlementBindingStore.class);
    final PaymentRepository repository = mock(PaymentRepository.class);
    final AccountRepository accounts = mock(AccountRepository.class);
    final BeneficiaryRepository beneficiaries = mock(BeneficiaryRepository.class);
    final PaymentStatusHistoryRepository history = mock(PaymentStatusHistoryRepository.class);
    final OutboxEventRepository outbox = mock(OutboxEventRepository.class);
    final AtomicReference<Payment> saved = new AtomicReference<>();
    final Context context = BindingFixtures.instruction().context();
    final String recipient = "0x" + "e".repeat(40);
    PaymentService payments;
    PaymentIntentService intents;
    ExplicitSettlementService explicit;
    CreatePaymentRequest request;
    Account account;
    Beneficiary beneficiary;
    @BeforeAll static void validator() { factory = Validation.buildDefaultValidatorFactory(); }
    @AfterAll static void close() { factory.close(); }
    @BeforeEach void setup() {
        environment.setActiveProfiles("local"); environment.setProperty("app.flow.enabled", "true");
        acceptance.setEnabled(true); acceptance.setCustomerId(CUSTOMER);
        acceptance.setExpectedContext(context); acceptance.setRecipient(recipient);
        selections.setNetworks(List.of(new SettlementNetworkRegistry.Entry(context, true)));
        selections.setAllowedNetworks(Map.of(CUSTOMER, Set.of("besu-local")));
        var gate = new BesuAcceptanceGate(acceptance, selections, environment);
        explicit = new ExplicitSettlementService(selections, bindings, gate);
        intents = new PaymentIntentService(factory.getValidator(), policies(), explicit);
        payments = new PaymentService(repository, accounts, beneficiaries, history, outbox,
                new ObjectMapper().findAndRegisterModules(), intents);
        request = request(); request.setAmount(BigDecimal.ONE); request.setRequestedRail(PaymentRail.STABLECOIN);
        var old = intent(BeneficiaryOutcome.TOKEN_WALLET);
        request.setIntent(new PaymentIntentRequest(old.requiredOutcome(), old.deliverBy(), old.maximumFee(),
                old.feeCurrency(), old.priority(), Set.of(), true,
                new SettlementSelection("besu-local", context.token().contract(), BigDecimal.ONE)));
        acceptance.setSourceAccountId(request.getSenderAccountId()); acceptance.setBeneficiaryId(request.getBeneficiaryId());
        account = account(); account.setAccountId(request.getSenderAccountId());
        beneficiary = beneficiary(); beneficiary.setBeneficiaryId(request.getBeneficiaryId()); beneficiary.setWalletAddress(recipient);
        when(repository.findByIdempotencyKey(anyString())).thenAnswer(i -> Optional.ofNullable(saved.get()));
        when(repository.save(any())).thenAnswer(i -> { saved.set(i.getArgument(0)); return i.getArgument(0); });
        when(accounts.findById(account.getAccountId())).thenReturn(Optional.of(account));
        when(beneficiaries.findById(beneficiary.getBeneficiaryId())).thenReturn(Optional.of(beneficiary));
    }
    CreatePaymentResponse create() { return payments.createBesuAcceptancePayment("acceptance-key", request, ACTOR); }
    void rejects(String code) {
        assertThatThrownBy(this::create).isInstanceOf(PaymentException.class).extracting("errorCode").isEqualTo(code);
        verify(repository, never()).save(any()); verifyNoInteractions(bindings, history, outbox);
    }
    @Test void createsBoundDemoInstructionThroughExistingOwnerWritesWithoutFundingOrSubmission() {
        var response = create(); var payment = saved.get(); var snapshot = payment.getIntent();
        assertThat(response.getStatus()).isEqualTo("COMPLIANCE_PENDING");
        assertThat(snapshot.settlementAsset()).isEqualTo(SettlementAsset.DEMOUSD);
        assertThat(snapshot.fundingSimulated()).isTrue(); assertThat(snapshot.fiatPayoutSimulated()).isFalse();
        assertThat(payment.getDestinationCurrency()).isNull();
        assertThat(snapshot.settlement().context()).isEqualTo(context);
        assertThat(snapshot.settlement().recipient()).isEqualTo(recipient);
        assertThat(snapshot.policy().requiredApprovals()).isGreaterThanOrEqualTo(2);
        verify(repository).flush();
        verify(bindings).captureInstruction(ExplicitSettlementService.instruction(payment));
        verify(history, times(2)).save(any());
        verify(outbox).save(argThat(e -> e.getEventType().equals("PaymentCreated") && e.getStatus().equals("PENDING")));
        assertThatThrownBy(() -> ExplicitSettlementService.requireLegacyWorkflow(payment))
                .extracting("errorCode").isEqualTo("SETTLEMENT_WORKFLOW_ACCEPTANCE_PENDING");
    }
    @Test void ordinaryCreateRetainsHardPrivateGateEvenWhenAcceptanceIsEnabled() {
        assertThatThrownBy(() -> payments.createPayment("ordinary", request, ACTOR))
                .extracting("errorCode").isEqualTo("BESU_PAYMENT_ACCEPTANCE_PENDING");
        verify(repository, never()).save(any()); verifyNoInteractions(bindings, history, outbox);
    }
    @Test void ordinaryExplicitConfirmationAlsoRetainsHardGate() {
        assertThatThrownBy(() -> explicit.confirm(request, CUSTOMER, recipient))
                .extracting("errorCode").isEqualTo("BESU_PAYMENT_ACCEPTANCE_PENDING");
    }
    @Test void exactReplayReturnsSamePaymentAndDoesNotRepeatOwnerWrites() {
        var first = create(); var again = create();
        assertThat(again.getPaymentId()).isEqualTo(first.getPaymentId());
        verify(repository).save(any()); verify(repository).flush(); verify(bindings).captureInstruction(any());
        verify(history, times(2)).save(any()); verify(outbox).save(any());
    }
    @Test void replayWithChangedAmountConflictsWithoutAnotherWrite() {
        create(); clearInvocations(repository, bindings, history, outbox);
        request.setAmount(new BigDecimal("2"));
        assertThatThrownBy(this::create).isInstanceOf(IdempotencyConflictException.class);
        verify(repository, never()).save(any()); verifyNoInteractions(bindings, history, outbox);
    }
    @Test void replayCannotReinterpretAnOldInstructionUnderANewGenesis() {
        create(); clearInvocations(repository, bindings, history, outbox);
        var changed = changed("genesis"); acceptance.setExpectedContext(changed);
        selections.setNetworks(List.of(new SettlementNetworkRegistry.Entry(changed, true)));
        rejects("BESU_ACCEPTANCE_REPLAY_BINDING_CHANGED");
    }
    @Test void revokedAcceptanceRejectsReplayBeforeReadingPayment() {
        create(); clearInvocations(repository, bindings, history, outbox);
        acceptance.setEnabled(false); rejects("BESU_PAYMENT_ACCEPTANCE_PENDING"); verifyNoInteractions(repository);
    }
    @ParameterizedTest @ValueSource(strings={"disabled", "profile", "flow", "customer", "missing-pin",
            "missing-recipient", "network-disabled", "network-missing", "network-permission", "token"})
    void failsClosedBeforeAnyPaymentReadOrWrite(String change) {
        String code = switch (change) {
            case "disabled" -> { acceptance.setEnabled(false); yield "BESU_PAYMENT_ACCEPTANCE_PENDING"; }
            case "profile" -> { environment.setActiveProfiles("aws"); yield "BESU_PAYMENT_ACCEPTANCE_PENDING"; }
            case "flow" -> { environment.setProperty("app.flow.enabled", "false"); yield "BESU_PAYMENT_ACCEPTANCE_PENDING"; }
            case "customer" -> { acceptance.setCustomerId(UUID.randomUUID()); yield "BESU_ACCEPTANCE_CUSTOMER_NOT_ALLOWED"; }
            case "missing-pin" -> { acceptance.setExpectedContext(null); yield "BESU_ACCEPTANCE_IDENTITY_MISMATCH"; }
            case "missing-recipient" -> { acceptance.setRecipient(null); yield "BESU_ACCEPTANCE_RECIPIENT_NOT_CONFIGURED"; }
            case "network-disabled" -> { selections.setNetworks(List.of(new SettlementNetworkRegistry.Entry(context, false))); yield "SETTLEMENT_NETWORK_UNAVAILABLE"; }
            case "network-missing" -> { selections.setNetworks(List.of()); yield "SETTLEMENT_NETWORK_UNAVAILABLE"; }
            case "network-permission" -> { selections.setAllowedNetworks(Map.of()); yield "SETTLEMENT_NETWORK_NOT_ALLOWED"; }
            default -> { var old=request.getIntent(); request.setIntent(new PaymentIntentRequest(old.requiredOutcome(),old.deliverBy(),old.maximumFee(),old.feeCurrency(),old.priority(),Set.of(),true,new SettlementSelection("besu-local","0x"+"f".repeat(40),BigDecimal.ONE))); yield "SETTLEMENT_TOKEN_NOT_ALLOWED"; }
        };
        rejects(code); verifyNoInteractions(repository);
    }
    @ParameterizedTest @ValueSource(strings={"genesis", "chain", "contract", "code", "treasury"})
    void exactServerPinRejectsRegistryIdentitySubstitution(String field) {
        selections.setNetworks(List.of(new SettlementNetworkRegistry.Entry(changed(field), true)));
        rejects("BESU_ACCEPTANCE_IDENTITY_MISMATCH"); verifyNoInteractions(repository);
    }
    Context changed(String field) {
        var c=context.token().chain(); var t=context.token();
        var chain=new Chain(c.networkId(), field.equals("chain")?20261126:c.chainId(),
                field.equals("genesis")?"0x"+"f".repeat(64):c.genesisHash(), c.classification());
        return new Context(new Token(chain,field.equals("contract")?"0x"+"f".repeat(40):t.contract(),
                t.symbol(),t.decimals(),field.equals("code")?"0x"+"f".repeat(64):t.codeHash()),
                new NativeAsset(chain,"BESU_GAS",18),field.equals("treasury")?"0x"+"f".repeat(40):context.treasury(),
                context.feeModel(),context.policyVersion());
    }
    @Test void wrongActualRecipientCannotBeSubstitutedForDesignatedBeneficiary() {
        beneficiary.setWalletAddress("0x"+"f".repeat(40)); rejects("BESU_ACCEPTANCE_RECIPIENT_MISMATCH");
    }
    @Test void crossCustomerAccountCannotEnterAcceptance() {
        account.setCustomerId(UUID.randomUUID()); rejects("CUSTOMER_SCOPE_MISMATCH");
    }
    @Test void crossCustomerBeneficiaryCannotEnterAcceptance() {
        beneficiary.setCustomerId(UUID.randomUUID()); rejects("CUSTOMER_SCOPE_MISMATCH");
    }
    @Test void policyCannotReduceIndependentApprovals() {
        var policies=policies();
        policies.setPolicies(Map.of(CUSTOMER,new CustomerRoutingPolicy("weak",Set.of(BeneficiaryOutcome.TOKEN_WALLET),
                Set.of("private-provider"),new BigDecimal("50"),1)));
        intents=new PaymentIntentService(factory.getValidator(),policies,explicit);
        payments=new PaymentService(repository,accounts,beneficiaries,history,outbox,new ObjectMapper().findAndRegisterModules(),intents);
        rejects("BESU_ACCEPTANCE_TWO_APPROVALS_REQUIRED");
    }
    @Test void missingIntentCannotFallThroughToLegacyCreation() {
        request.setIntent(null); rejects("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED"); verifyNoInteractions(repository);
    }
    @Test void missingSelectionCannotCreateUnboundTokenInstruction() {
        request.setIntent(intent(BeneficiaryOutcome.TOKEN_WALLET));
        rejects("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED"); verifyNoInteractions(repository);
    }
    @Test void publicUsdcOutcomeCannotEnterPrivateAcceptance() {
        request.setIntent(intent(BeneficiaryOutcome.USDC_WALLET));
        rejects("BESU_ACCEPTANCE_INSTRUCTION_REQUIRED"); verifyNoInteractions(repository);
    }
    @Test void unsignedOrImpreciseInstructionIsRejected() {
        var old=request.getIntent();
        request.setIntent(new PaymentIntentRequest(old.requiredOutcome(),old.deliverBy(),old.maximumFee(),
                old.feeCurrency(),old.priority(),Set.of(),false,old.settlement()));
        rejects("INVALID_INTENT");
    }
    @Test void defaultPropertiesCannotAuthorizeAcceptance() {
        var defaults = new BesuAcceptanceProperties();
        assertThat(defaults.isEnabled()).isFalse();
        var gate = new BesuAcceptanceGate(defaults,selections,environment);
        assertThatThrownBy(() -> gate.require(request,ACTOR))
                .extracting("errorCode").isEqualTo("BESU_PAYMENT_ACCEPTANCE_PENDING");
        verifyNoInteractions(repository,bindings,history,outbox);
    }
    @Test void pinningAPublicContextDoesNotMakeItPrivateAcceptance() {
        var publicContext=ExplicitSettlementServiceTest.publicContext();
        acceptance.setExpectedContext(publicContext);
        selections.setNetworks(List.of(new SettlementNetworkRegistry.Entry(publicContext,true)));
        selections.setAllowedNetworks(Map.of(CUSTOMER,Set.of("base-sepolia")));
        var old=request.getIntent();
        request.setIntent(new PaymentIntentRequest(old.requiredOutcome(),old.deliverBy(),old.maximumFee(),
                old.feeCurrency(),old.priority(),Set.of(),true,
                new SettlementSelection("base-sepolia",publicContext.token().contract(),BigDecimal.ONE)));
        rejects("BESU_ACCEPTANCE_IDENTITY_MISMATCH"); verifyNoInteractions(repository);
    }
    @Test void tokenPrecisionCannotExceedDeployedDecimals() {
        var old=request.getIntent();
        request.setIntent(new PaymentIntentRequest(old.requiredOutcome(),old.deliverBy(),old.maximumFee(),
                old.feeCurrency(),old.priority(),Set.of(),true,
                new SettlementSelection("besu-local",context.token().contract(),new BigDecimal("0.0000001"))));
        rejects("INVALID_SETTLEMENT_INSTRUCTION");
    }
    @Test void blankIdempotencyKeyCannotReadOrCreatePayment() {
        assertThatThrownBy(() -> payments.createBesuAcceptancePayment(" ",request,ACTOR))
                .extracting("errorCode").isEqualTo("INVALID_IDEMPOTENCY_KEY");
        verifyNoInteractions(repository,bindings,history,outbox);
    }
    @Test void tokenWalletCannotRequestSimulatedVisaPayout() {
        request.setRequestedRail(PaymentRail.STABLECOIN_PLUS_VISA); rejects("RAIL_OUTCOME_MISMATCH");
    }
    @Test void revokedMembershipCannotReadAnotherCustomersReplay() {
        create(); clearInvocations(repository,bindings,history,outbox);
        assertThatThrownBy(() -> payments.createBesuAcceptancePayment("acceptance-key",request,
                new AuthorizedCustomer(UUID.randomUUID(),"foreign-operator")))
                .extracting("errorCode").isEqualTo("BESU_ACCEPTANCE_CUSTOMER_NOT_ALLOWED");
        verifyNoInteractions(repository,bindings,history,outbox);
    }
    @Test void missingVerifiedIdentityCannotCreatePayment() {
        assertThatThrownBy(() -> payments.createBesuAcceptancePayment("key",request,null))
                .extracting("errorCode").isEqualTo("AUTHENTICATION_REQUIRED");
        verifyNoInteractions(repository,bindings,history,outbox);
    }
}
