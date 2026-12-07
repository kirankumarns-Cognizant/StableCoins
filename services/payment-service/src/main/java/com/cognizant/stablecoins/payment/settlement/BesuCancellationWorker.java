package com.cognizant.stablecoins.payment.settlement;
import com.cognizant.stablecoins.flow.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.slf4j.LoggerFactory;
import java.util.*;
@Component @EnableScheduling
@ConditionalOnProperty(name={"app.flow.enabled","app.besu.unsigned-recovery.enabled","app.besu.unsigned-recovery.workers-enabled"},havingValue="true")
public class BesuCancellationWorker {
    private final BesuCancellationReads reads;private final BesuCancellationService service;private UUID cursor;
    public BesuCancellationWorker(JdbcTemplate jdbc,ObjectMapper mapper,BesuCancellationService service){reads=new BesuCancellationReads(jdbc,mapper);this.service=service;}
    @Scheduled(initialDelayString="5000",fixedDelayString="5000") public synchronized void poll(){
        try{var ids=reads.pending(cursor);for(var id:ids){cursor=id;try{service.advance(id);}catch(RuntimeException failure){deferred(id,failure);}}if(ids.size()<10)cursor=null;}
        catch(RuntimeException failure){deferred(null,failure);}
    }
    private void deferred(UUID id,RuntimeException failure){LoggerFactory.getLogger(getClass()).warn("service=payment-service event=besu_cancellation_deferred requestId={} code={}",id,BesuCancellationReads.errorCode(failure));}
}
