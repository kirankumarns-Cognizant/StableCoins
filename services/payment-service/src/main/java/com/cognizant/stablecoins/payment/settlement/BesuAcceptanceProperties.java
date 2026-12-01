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
    private UUID sourceAccountId;
    private UUID beneficiaryId;
    private SettlementNetwork.Context expectedContext;
    private String recipient;
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean value) { enabled = value; }
    public UUID getCustomerId() { return customerId; }
    public void setCustomerId(UUID value) { customerId = value; }
    public UUID getSourceAccountId() { return sourceAccountId; }
    public void setSourceAccountId(UUID value) { sourceAccountId = value; }
    public UUID getBeneficiaryId() { return beneficiaryId; }
    public void setBeneficiaryId(UUID value) { beneficiaryId = value; }
    public SettlementNetwork.Context getExpectedContext() { return expectedContext; }
    public void setExpectedContext(SettlementNetwork.Context value) { expectedContext = value; }
    public String getRecipient() { return recipient; }
    public void setRecipient(String value) { recipient = value; }
}
