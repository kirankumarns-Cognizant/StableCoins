package com.cognizant.stablecoins.payment.api;

import com.cognizant.stablecoins.payment.security.CustomerAccess;
import com.cognizant.stablecoins.payment.service.PaymentService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class BesuAcceptanceActivationTest {
    final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withBean(PaymentService.class, () -> mock(PaymentService.class))
            .withBean(CustomerAccess.class, () -> mock(CustomerAccess.class))
            .withBean(com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions.class,
                    () -> mock(com.cognizant.stablecoins.payment.settlement.BesuAcceptanceOptions.class))
            .withUserConfiguration(BesuAcceptanceController.class);
    @Test void routeIsAbsentByDefault() {
        runner.withPropertyValues("spring.profiles.active=local","app.flow.enabled=true")
                .run(c -> assertThat(c).doesNotHaveBean(BesuAcceptanceController.class));
    }
    @Test void flagCannotRegisterRouteOutsideLocalProfile() {
        runner.withPropertyValues("spring.profiles.active=aws","app.flow.enabled=true","app.besu.acceptance.enabled=true")
                .run(c -> assertThat(c).doesNotHaveBean(BesuAcceptanceController.class));
    }
    @Test void disabledFlowCannotRegisterRoute() {
        runner.withPropertyValues("spring.profiles.active=local","app.flow.enabled=false","app.besu.acceptance.enabled=true")
                .run(c -> assertThat(c).doesNotHaveBean(BesuAcceptanceController.class));
    }
    @Test void explicitLocalAcceptanceRegistersOnlyScopedRoute() {
        runner.withPropertyValues("spring.profiles.active=local","app.flow.enabled=true","app.besu.acceptance.enabled=true")
                .run(c -> assertThat(c).hasSingleBean(BesuAcceptanceController.class));
    }
}
