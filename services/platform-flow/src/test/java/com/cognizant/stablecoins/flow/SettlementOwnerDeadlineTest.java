package com.cognizant.stablecoins.flow;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.time.Instant;
import java.math.BigDecimal;
import static org.assertj.core.api.Assertions.*;

class SettlementOwnerDeadlineTest {
    private SettlementBinding.Instruction instruction(String deadline) {
        var i=SettlementBindingTest.instruction();
        return new SettlementBinding.Instruction(i.intentId(),i.intentVersion(),i.customerId(),
                i.paymentId(),i.correlationId(),i.context(),i.recipient(),i.sourceUsd(),i.tokenAmount(),
                i.outcome(),i.maximumFeeUsd(),Instant.parse(deadline));
    }
    @Test void actualJacksonIsoAndEpochSecondsSnapshotsRetainTheSameDeadline() throws Exception {
        var mapper=new ObjectMapper().findAndRegisterModules()
                .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
        var reads=new SettlementPreparationReads(new JdbcTemplate(),mapper);
        for(var date:new String[]{"2026-12-03T05:35:22.848Z","2030-01-01T00:00:00Z",
                "2030-01-01T00:00:00.123456789Z"}) {
            var i=instruction(date);
            for(boolean timestamps:new boolean[]{false,true}) {
                var writer=mapper.copy().configure(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS,timestamps);
                var snapshot=SettlementPreparationTest.intent(i);
                ((ObjectNode)snapshot.path("instruction")).set("deliverBy",
                        mapper.readTree(writer.writeValueAsString(i.deliverBy())));
                assertThat(reads.matchesIntent(i,snapshot.toString())).as(date+" timestamps="+timestamps).isTrue();
            }
        }
    }
    @Test void numericDeadlineCannotHideChangedTermsOrInvalidPrecision() throws Exception {
        var mapper=new ObjectMapper().enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
        var reads=new SettlementPreparationReads(new JdbcTemplate(),mapper);
        var i=instruction("2026-12-03T05:35:22.848Z");
        for(var value:new String[]{"1796277922.848000001","1796277922.8480000001",
                "1796277922848","-0.000000001","1e100","null","true","{}","[]","\"1796277922.848\""}) {
            var snapshot=SettlementPreparationTest.intent(i);
            ((ObjectNode)snapshot.path("instruction")).set("deliverBy",mapper.readTree(value));
            assertThat(reads.matchesIntent(i,snapshot.toString())).as(value).isFalse();
        }
        var snapshot=SettlementPreparationTest.intent(i);
        ((ObjectNode)snapshot.path("instruction")).put("deliverBy",new BigDecimal("1796277922.848000000"));
        ((ObjectNode)snapshot.path("instruction")).put("maximumFee",999);
        assertThat(reads.matchesIntent(i,snapshot.toString())).isFalse();
    }
}
