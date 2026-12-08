package com.cognizant.stablecoins.compliance.issuer;
import com.cognizant.stablecoins.flow.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
@Component @org.springframework.scheduling.annotation.EnableScheduling @ConditionalOnProperty(name={"app.issuer.enabled","app.issuer.workers-enabled"},havingValue="true")
public class IssuerScreeningWorker {
 private final JdbcTemplate jdbc;private final IssuerSettings settings;private final IssuerReads reads;private final TransactionTemplate tx;private final String result;
 public IssuerScreeningWorker(JdbcTemplate jdbc,Environment env,PlatformTransactionManager manager){this.jdbc=jdbc;settings=IssuerSettings.load(env);reads=new IssuerReads(jdbc);tx=new TransactionTemplate(manager);result=env.getProperty("app.issuer.simulated-screening-result","UNAVAILABLE");if(!Set.of("APPROVED","REJECTED","UNAVAILABLE").contains(result))throw IssuerContract.invalid("SCREENING_POLICY_INVALID");}
 @Scheduled(fixedDelayString="${app.issuer.poll-ms:3000}") public void poll(){
  for(var id:reads.scan(settings.customerId()))try{tx.executeWithoutResult(t->screen(id));}catch(RuntimeException e){org.slf4j.LoggerFactory.getLogger(getClass()).warn("issuer_screening_deferred operationId={} correlationId={}",id,"ISS-"+id);}
 }
 void screen(UUID id){
  if(reads.exists("issuer_screening",id))return;
  var i=reads.instruction(id);settings.require(i);reads.deposit(i);var now=IssuerContract.micros(Instant.now());
  String decision=now.isBefore(i.expiresAt())?result:"REJECTED";
  var expiry=now.plusSeconds(900);if(i.expiresAt().isAfter(now)&&i.expiresAt().isBefore(expiry))expiry=i.expiresAt();
  jdbc.update("insert into issuer_screening(operation_id,fingerprint,status,policy_version,simulated,checked_at,expires_at) values(?,?,?,?,true,?,?) on conflict(operation_id) do nothing",id,IssuerContract.fingerprint(i),decision,settings.policyVersion(),Timestamp.from(now),Timestamp.from(expiry));
 }
}
