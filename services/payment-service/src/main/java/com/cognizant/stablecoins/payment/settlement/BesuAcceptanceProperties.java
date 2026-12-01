package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.SettlementNetwork;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import java.util.UUID;

/** Local engineering acceptance only. Empty and disabled by default; never execution authority. */
@Component
@ConfigurationProperties(prefix = "app.besu.acceptance")
public class BesuAcceptanceProperties {
    private boolean enabled;
    private UUID customerId;
    private SettlementNetwork.Context expectedContext;
    private String recipient;
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean value) { enabled = value; }
    public UUID getCustomerId() { return customerId; }
    public void setCustomerId(UUID value) { customerId = value; }
    public SettlementNetwork.Context getExpectedContext() { return expectedContext; }
    public void setExpectedContext(SettlementNetwork.Context value) { expectedContext = value; }
    public String getRecipient() { return recipient; }
    public void setRecipient(String value) { recipient = value; }
}
