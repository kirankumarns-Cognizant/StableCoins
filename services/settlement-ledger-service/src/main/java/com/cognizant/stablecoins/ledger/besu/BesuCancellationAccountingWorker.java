package com.cognizant.stablecoins.ledger.besu;
import com.cognizant.stablecoins.flow.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;
import org.slf4j.LoggerFactory;
import java.util.*;
@Component @EnableScheduling
@ConditionalOnProperty(name={"app.besu.accounting.enabled","app.besu.unsigned-recovery.enabled","app.besu.unsigned-recovery.workers-enabled"},havingValue="true")
public class BesuCancellationAccountingWorker {
 private final BesuCancellationReads reads;private final BesuCancellationAccountingService owner;private UUID cursor;
 public BesuCancellationAccountingWorker(JdbcTemplate jdbc,ObjectMapper mapper,BesuCancellationAccountingService owner){reads=new BesuCancellationReads(jdbc,mapper);this.owner=owner;}
 @Scheduled(initialDelayString="5000",fixedDelayString="5000") public synchronized void poll(){
  try{var ids=reads.pending(cursor);for(var id:ids){cursor=id;try{owner.advance(id);}catch(RuntimeException failure){deferred(id,failure);}}if(ids.size()<10)cursor=null;}
  catch(RuntimeException failure){deferred(null,failure);}
 }
 private void deferred(UUID id,RuntimeException failure){LoggerFactory.getLogger(getClass()).warn("service=settlement-ledger-service event=besu_cancellation_deferred requestId={} code={}",id,BesuCancellationReads.errorCode(failure));}
}
