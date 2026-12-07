package com.cognizant.stablecoins.payment.settlement;

import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.payment.intent.AuthorizedCustomer;
import com.cognizant.stablecoins.payment.security.CustomerAccessProperties;
import com.cognizant.stablecoins.payment.repository.*;
import com.cognizant.stablecoins.payment.service.PaymentService;
import com.cognizant.stablecoins.payment.approval.ApprovalConflictException;
import com.cognizant.stablecoins.payment.exception.PaymentAccessException;
import com.cognizant.stablecoins.payment.model.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.time.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import static com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.*;

/** Payment-owned ADR-017 authorization, exact-event replay audit and simulated account compensation. */
@Service
@ConditionalOnProperty(name={"app.flow.enabled","app.besu.unsigned-recovery.enabled"},havingValue="true")
public class BesuCancellationService {
    private final PaymentService payments;private final PaymentRepository repository;private final AccountRepository accounts;
    private final PaymentStatusHistoryRepository history;private final CustomerAccessProperties access;
    private final JdbcTemplate jdbc;private final ObjectMapper mapper;private final BesuCancellationReads reads;
    private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired
    public BesuCancellationService(PaymentService payments,PaymentRepository repository,AccountRepository accounts,
            PaymentStatusHistoryRepository history,CustomerAccessProperties access,JdbcTemplate jdbc,ObjectMapper mapper,org.springframework.core.env.Environment env) {
        this(payments,repository,accounts,history,access,jdbc,mapper,new BesuCancellationReads(jdbc,mapper,env),Clock.systemUTC());
        BesuCancellationReads.requireLocal(env);
    }
    BesuCancellationService(PaymentService payments,PaymentRepository repository,AccountRepository accounts,
            PaymentStatusHistoryRepository history,CustomerAccessProperties access,JdbcTemplate jdbc,ObjectMapper mapper,BesuCancellationReads reads,Clock clock) {
        this.payments=payments;this.repository=repository;this.accounts=accounts;this.history=history;this.access=access;
        this.jdbc=jdbc;this.mapper=mapper;this.reads=reads;this.clock=clock;
    }
    private void member(AuthorizedCustomer actor,com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role role) {
        var m=actor==null?null:access.getMemberships().get(actor.actorId());
        if(m==null||!m.customerId().equals(actor.customerId())||!m.roles().contains(role))
            throw new PaymentAccessException("BESU_CANCELLATION_ROLE_REQUIRED","Current customer membership is required");
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public BesuCancellationReads.Request request(String paymentId,UUID key,UUID executionId,String expected,String reason,AuthorizedCustomer actor) {
        member(actor,PAYMENT_OPERATOR);payments.getPayment(paymentId,actor);
        var p=repository.lockByPaymentId(paymentId).orElseThrow();
        var e=reads.execution(executionId);
        if(!paymentId.equals(e.instruction().paymentId())||!actor.customerId().equals(e.instruction().customerId())
            ||!Objects.equals(expected,SettlementBindingJson.fingerprint(e)))throw BesuCancellationReads.conflict();
        var prior=jdbc.queryForList("select request_id from payment_besu_cancellation_request where request_id=?",UUID.class,key);
        if(!prior.isEmpty()){
            var saved=reads.request(key);
            if(!saved.execution().equals(e)||!saved.requester().equals(actor.actorId())||!saved.reason().equals(reason))throw BesuCancellationReads.conflict();return saved;
        }
        var now=clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        if(!"FUNDED".equals(p.getStatus())||!e.instruction().equals(ExplicitSettlementService.instruction(p)))throw BesuCancellationReads.conflict();
        reads.requireEligible(e,now);
        if(exists("besu_cancellation_fence",e.executionId()))throw new ApprovalConflictException("BESU_CANCELLATION_ALREADY_FENCED");
        Integer active=jdbc.queryForObject("select count(*) from payment_besu_cancellation_request where execution_id=? and expires_at>?",Integer.class,e.executionId(),java.sql.Timestamp.from(now));
        if(active==null||active!=0)throw new ApprovalConflictException("BESU_CANCELLATION_REQUEST_EXISTS");
        var q=new BesuCancellationReads.Request(key,e,actor.actorId(),reason,now,now.plusSeconds(86400));
        jdbc.update("""
            insert into payment_besu_cancellation_request(request_id,execution_id,payment_id,customer_id,requester,reason,request_document,request_fingerprint,requested_at,expires_at)
            values(?,?,?,?,?,?,?::jsonb,?,?,?)
            """,key,executionId,paymentId,actor.customerId(),actor.actorId(),reason,SettlementBindingJson.write(q),SettlementBindingJson.fingerprint(q),
            java.sql.Timestamp.from(now),java.sql.Timestamp.from(q.expiresAt()));
        event(q,"BesuCancellationRequested",actor.actorId());
        return q;
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void approve(String paymentId,UUID requestId,String fingerprint,AuthorizedCustomer actor) {
        member(actor,PAYMENT_APPROVER);payments.getPayment(paymentId,actor);repository.lockByPaymentId(paymentId).orElseThrow();
        var q=reads.request(requestId);var e=q.execution();
        if(!paymentId.equals(e.instruction().paymentId())||!actor.customerId().equals(e.instruction().customerId())
            ||actor.actorId().equals(q.requester())||!SettlementBindingJson.fingerprint(q).equals(fingerprint))
            throw new PaymentAccessException("BESU_CANCELLATION_INDEPENDENT_APPROVER_REQUIRED","An independent customer approver is required");
        var prior=jdbc.queryForList("select actor_id from payment_besu_cancellation_approval where request_id=? and actor_id=?",String.class,requestId,actor.actorId());
        if(!prior.isEmpty())return;
        var now=clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS);q.requireCurrent(now);reads.requireEligible(e,now);
        Integer count=jdbc.queryForObject("select count(*) from payment_besu_cancellation_approval where request_id=?",Integer.class,requestId);
        if(count==null||count>=2)throw new ApprovalConflictException("BESU_CANCELLATION_APPROVALS_COMPLETE");
        jdbc.update("insert into payment_besu_cancellation_approval(request_id,actor_id,actor_role,request_fingerprint,approved_at) values(?,?,'PAYMENT_APPROVER',?,?)",
            requestId,actor.actorId(),fingerprint,java.sql.Timestamp.from(now));
        event(q,"BesuCancellationApproved",actor.actorId());
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> view(String paymentId,AuthorizedCustomer actor) {
        payments.getPayment(paymentId,actor);
        var executions=jdbc.queryForList("select execution_id from payment_settlement_execution_claim where payment_id=?",UUID.class,paymentId);
        if(executions.size()!=1)return Map.of("enabled",true,"eligible",false,"reason","EXECUTION_REQUIRED");
        var e=reads.execution(executions.getFirst());
        if(!e.instruction().customerId().equals(actor.customerId()))throw BesuCancellationReads.conflict();
        var result=new LinkedHashMap<String,Object>();result.put("enabled",true);result.put("executionId",e.executionId());
        result.put("executionFingerprint",SettlementBindingJson.fingerprint(e));
        var requests=jdbc.queryForList("select request_id from payment_besu_cancellation_request where execution_id=? order by requested_at desc,request_id desc limit 1",UUID.class,e.executionId());
        var m=access.getMemberships().get(actor.actorId());
        boolean operator=m!=null&&m.customerId().equals(actor.customerId())&&m.roles().contains(PAYMENT_OPERATOR);
        boolean approver=m!=null&&m.customerId().equals(actor.customerId())&&m.roles().contains(PAYMENT_APPROVER);
        if(requests.isEmpty()){
            try{reads.requireEligible(e,clock.instant());result.put("eligible",operator);result.put("stage","RECOVERY_AVAILABLE");}
            catch(IllegalStateException conflict){result.put("eligible",false);result.put("stage","RECOVERY_UNAVAILABLE");result.put("reason",safe(conflict));}
            return result;
        }
        var q=reads.request(requests.getFirst());
        var actors=jdbc.queryForList("select actor_id from payment_besu_cancellation_approval where request_id=? order by actor_id",String.class,q.requestId());
        result.put("requestId",q.requestId());result.put("requestFingerprint",SettlementBindingJson.fingerprint(q));
        result.put("requester",q.requester());result.put("requesterRole","PAYMENT_OPERATOR");result.put("reason",q.reason());result.put("expiresAt",q.expiresAt());result.put("approvals",actors);
        result.put("approvalDetails",jdbc.query("select actor_id,actor_role,approved_at from payment_besu_cancellation_approval where request_id=? order by approved_at,actor_id",
            (r,n)->Map.of("actorId",r.getString(1),"role",r.getString(2),"approvedAt",r.getTimestamp(3).toInstant().toString()),q.requestId()));
        boolean current=clock.instant().isBefore(q.expiresAt());
        result.put("canApprove",approver&&!q.requester().equals(actor.actorId())&&!actors.contains(actor.actorId())&&actors.size()<2&&current);
        result.put("eligible",operator&&!current&&!exists("besu_cancellation_fence",e.executionId()));
        String stage=actors.size()==2?"AWAITING_SIGNING_FENCE":"AWAITING_APPROVALS";
        if(!current)stage="REQUEST_EXPIRED";
        for(var step:List.of(Map.entry("besu_cancellation_fence","SIGNING_BLOCKED"),Map.entry("besu_cancellation_ledger_ack","ACCOUNTING_COMPENSATED"),
            Map.entry("payment_besu_cancellation_refund","SIMULATED_USD_RESTORED"),Map.entry("besu_cancellation_release","LIQUIDITY_RELEASED"),Map.entry("payment_besu_cancellation_completed","CANCELLED")))
            if(exists(step.getKey(),e.executionId()))stage=step.getValue();
        result.put("stage",stage);return result;
    }
    /** Polling is separate from the transaction so each owner step commits independently. */
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void advance(UUID requestId) {
        var q=reads.request(requestId);var e=q.execution();var p=repository.lockByPaymentId(e.instruction().paymentId()).orElseThrow();
        if(!e.instruction().equals(ExplicitSettlementService.instruction(p)))throw BesuCancellationReads.conflict();
        reads.requireFenced(q);replay(q);
        if(!exists("besu_cancellation_ledger_ack",e.executionId()))return;
        reads.requireCompensated(q);
        if(!exists("payment_besu_cancellation_refund",e.executionId())){
            if(!"FUNDED".equals(p.getStatus()))throw BesuCancellationReads.conflict();
            var f=jdbc.queryForMap("select account_id,source_usd from payment_besu_funding where execution_id=?",e.executionId());
            UUID accountId=(UUID)f.get("account_id");var amount=(java.math.BigDecimal)f.get("source_usd");
            var account=accounts.lockByAccountId(accountId).orElseThrow();
            if(!accountId.equals(p.getSenderAccountId())||!account.getCustomerId().equals(e.instruction().customerId())
                ||!"USD".equals(account.getCurrency())||!"DEMO_SIMULATED_USD".equals(account.getAccountType())||!"ACTIVE".equals(account.getStatus())
                ||amount.compareTo(e.instruction().sourceUsd())!=0||account.getBalance()==null)throw BesuCancellationReads.conflict();
            var before=account.getBalance();account.setBalance(before.add(amount));accounts.saveAndFlush(account);
            jdbc.update("""
                insert into payment_besu_cancellation_refund(execution_id,request_id,request_fingerprint,account_id,source_usd,balance_before,balance_after)
                values(?,?,?,?,?,?,?)
                """,e.executionId(),q.requestId(),SettlementBindingJson.fingerprint(q),accountId,amount,before,account.getBalance());
        }
        reads.requireRefunded(q);
        if(!exists("besu_cancellation_release",e.executionId()))return;
        var releases=jdbc.queryForList("select request_id from besu_cancellation_release where execution_id=? and request_fingerprint=?",UUID.class,e.executionId(),SettlementBindingJson.fingerprint(q));
        if(releases.size()!=1||!q.requestId().equals(releases.getFirst()))throw BesuCancellationReads.conflict();
        if(exists("payment_besu_cancellation_completed",e.executionId())){
            if(!"CANCELLED".equals(p.getStatus()))throw BesuCancellationReads.conflict();return;
        }
        if(!"FUNDED".equals(p.getStatus()))throw BesuCancellationReads.conflict();
        var h=new PaymentStatusHistory();h.setPaymentId(p.getPaymentId());h.setOldStatus(p.getStatus());h.setNewStatus("CANCELLED");
        h.setReason("Approved expired unsigned recovery completed; simulated USD restored and liquidity released");h.setActorService("payment-service");history.save(h);
        p.setStatus("CANCELLED");repository.saveAndFlush(p);
        jdbc.update("insert into payment_besu_cancellation_completed(execution_id,request_id) values(?,?)",e.executionId(),q.requestId());
        event(q,"BesuCancellationCompleted","payment-service");
    }
    private void event(BesuCancellationReads.Request q,String type,String actor){
        var e=q.execution();var event=new com.cognizant.stablecoins.payment.event.DomainEvent<>(UUID.randomUUID().toString(),type,"1.0",e.instruction().paymentId(),e.instruction().correlationId(),
            Map.of("executionId",e.executionId(),"requestId",q.requestId(),"requestFingerprint",SettlementBindingJson.fingerprint(q),"actorId",actor,"simulated",true));
        event.setTimestamp(clock.instant().atOffset(ZoneOffset.UTC));
        jdbc.update("insert into payment_outbox_event(event_id,event_type,event_version,aggregate_id,correlation_id,payload,status) values(?,?,'1.0',?,?,?,'PENDING')",
            event.getEventId(),type,e.instruction().paymentId(),e.instruction().correlationId(),FlowJson.json(mapper,event));
    }
    private void replay(BesuCancellationReads.Request q) {
        var e=q.execution();var rows=jdbc.queryForList("select event_id,event_type,payload,status,retry_count,last_error,published_at from payment_outbox_event where aggregate_id=? and event_type in ('BesuFundingAuthorized','SettlementRecommendationExecuted') order by event_id for update",e.instruction().paymentId());
        if(rows.size()!=2)throw BesuCancellationReads.conflict();
        for(var row:rows){
            String id=(String)row.get("event_id"),type=(String)row.get("event_type"),payload=(String)row.get("payload");
            var event=FlowJson.value(mapper,payload,com.fasterxml.jackson.databind.JsonNode.class);
            if(!id.equals(event.path("eventId").asText())||!type.equals(event.path("eventType").asText())
                ||!e.instruction().paymentId().equals(event.path("paymentId").asText())||!e.instruction().correlationId().equals(event.path("correlationId").asText()))throw BesuCancellationReads.conflict();
            if("BesuFundingAuthorized".equals(type)){
                var validated=reads.requireFundingCommand(payload);
                if(!validated.equals(e))throw BesuCancellationReads.conflict();
            }
            if(!"1.0".equals(event.path("eventVersion").asText()))throw BesuCancellationReads.conflict();
            if("SettlementRecommendationExecuted".equals(type)){
                var review=SettlementBindingJson.read(event.path("payload").path("review").toString(),SettlementBinding.Review.class);
                if(!e.review().equals(review)||!"EXECUTED".equals(event.path("payload").path("state").asText()))throw BesuCancellationReads.conflict();
            }
            if(Set.of("PENDING","PUBLISHED").contains((String)row.get("status")))continue;
            if(!"FAILED".equals(row.get("status"))||!Integer.valueOf(5).equals(row.get("retry_count"))||row.get("published_at")!=null
                ||!("No configured queue for event type "+type).equals(row.get("last_error")))throw new ApprovalConflictException("BESU_CANCELLATION_EVENT_REPLAY_REVIEW_REQUIRED");
            if(!jdbc.queryForList("select event_id from payment_besu_event_replay_audit where request_id=? and event_id=?",String.class,q.requestId(),id).isEmpty())
                throw new ApprovalConflictException("BESU_CANCELLATION_EVENT_REPLAY_EXHAUSTED");
            jdbc.update("insert into payment_besu_event_replay_audit(request_id,event_id,payload_hash,previous_status,previous_retry_count,previous_error) values(?,?,?,'FAILED',?,?)",
                q.requestId(),id,hash(payload),row.get("retry_count"),row.get("last_error"));
            jdbc.update("update payment_outbox_event set status='PENDING',retry_count=0 where event_id=? and status='FAILED'",id);
        }
    }
    private boolean exists(String table,UUID id){return Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from "+table+" where execution_id=?)",Boolean.class,id));}
    private static String hash(String value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}catch(java.security.NoSuchAlgorithmException failure){throw new IllegalStateException(failure);}}
    private static String safe(RuntimeException failure){return failure.getMessage()!=null&&failure.getMessage().matches("[A-Z][A-Z0-9_]{1,100}")?failure.getMessage():"BESU_CANCELLATION_REVIEW_REQUIRED";}
}
