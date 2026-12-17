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
 private final JdbcTemplate jdbc;private final IssuerSettings settings;private final IssuerReads reads;private final TransactionTemplate tx;private final String result;private final Clock clock;
 @org.springframework.beans.factory.annotation.Autowired
 public IssuerScreeningWorker(JdbcTemplate jdbc,Environment env,PlatformTransactionManager manager){this(jdbc,IssuerSettings.load(env),env.getProperty("app.issuer.simulated-screening-result","UNAVAILABLE"),new TransactionTemplate(manager),Clock.systemUTC());}
 IssuerScreeningWorker(JdbcTemplate jdbc,IssuerSettings settings,String result,TransactionTemplate tx,Clock clock){this.jdbc=jdbc;this.settings=settings;this.tx=tx;this.clock=clock;this.result=result;reads=new IssuerReads(jdbc);if(!Set.of("APPROVED","REJECTED","UNAVAILABLE").contains(result))throw IssuerContract.invalid("SCREENING_POLICY_INVALID");}
 @Scheduled(fixedDelayString="${app.issuer.poll-ms:3000}") public void poll(){
  for(var id:reads.scan(settings.customerId()))try{tx.executeWithoutResult(t->screen(id));}catch(RuntimeException e){org.slf4j.LoggerFactory.getLogger(getClass()).warn("issuer_screening_deferred operationId={} correlationId={}",id,"ISS-"+id);}
 }
 void screen(UUID id){
  var pending=jdbc.queryForList("select q.* from issuer_rescreen_request q where operation_id=? and not exists(select 1 from issuer_screening_review r where r.request_id=q.request_id) order by revision desc limit 1",id);
  boolean original=!reads.exists("issuer_screening",id);if(!original&&pending.isEmpty())return;
  reads.lockOperation(id);var i=reads.instruction(id);settings.require(i);reads.deposit(i);
  if(reads.refundRequested(id))return;reads.unsigned(i);var now=IssuerContract.micros(clock.instant());
  String decision=now.isBefore(i.expiresAt())?result:"REJECTED";
  var expiry=now.plusSeconds(900);if(i.expiresAt().isAfter(now)&&i.expiresAt().isBefore(expiry))expiry=i.expiresAt();
  if(original){jdbc.update("insert into issuer_screening(operation_id,fingerprint,status,policy_version,simulated,checked_at,expires_at) values(?,?,?,?,true,?,?) on conflict(operation_id) do nothing",id,IssuerContract.fingerprint(i),decision,settings.policyVersion(),Timestamp.from(now),Timestamp.from(expiry));return;}
  var r=pending.getFirst();if(!IssuerContract.fingerprint(i).equals(r.get("fingerprint"))||now.isBefore(((Timestamp)r.get("requested_at")).toInstant()))throw IssuerContract.invalid("RESCREEN_SOURCE_CHANGED");
  jdbc.update("insert into issuer_screening_review(request_id,operation_id,revision,fingerprint,policy_version,status,simulated,checked_at,expires_at) values(?,?,?,?,?,?,true,?,?) on conflict(request_id) do nothing",r.get("request_id"),id,r.get("revision"),IssuerContract.fingerprint(i),settings.policyVersion(),decision,Timestamp.from(now),Timestamp.from(expiry));
 }
}
