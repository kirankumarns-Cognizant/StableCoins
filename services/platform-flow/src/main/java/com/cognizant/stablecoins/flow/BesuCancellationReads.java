package com.cognizant.stablecoins.flow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static com.cognizant.stablecoins.flow.LifecycleReadModels.*;

/** ADR-017 cross-owner evidence only. No financial writes, signing or expiry renewal. */
public class BesuCancellationReads {
    public static final List<String> ORIGINALS=List.of("FUNDING","CONVERSION_USD","CONVERSION_DEMOUSD");
    public static final List<String> COMPENSATIONS=List.of("CANCEL_FUNDING","CANCEL_CONVERSION_USD","CANCEL_CONVERSION_DEMOUSD");
    private final JdbcTemplate jdbc; private final ObjectMapper mapper; private final SettlementFundingReads funding;
    public BesuCancellationReads(JdbcTemplate jdbc,ObjectMapper mapper) {this(jdbc,mapper,new org.springframework.core.env.StandardEnvironment());}
    public BesuCancellationReads(JdbcTemplate jdbc,ObjectMapper mapper,org.springframework.core.env.Environment env) {
        this.jdbc=jdbc;this.mapper=mapper;
        funding=new SettlementFundingReads(jdbc,mapper,new BesuClosureEvidence.Policy(
            env.getProperty("app.ledger.accounting.version","adr015-v1"),env.getProperty("app.ledger.accounting.accounts.funding-usd","110002"),
            env.getProperty("app.ledger.accounting.accounts.corporate-usd","110001"),env.getProperty("app.ledger.accounting.accounts.conversion-usd","110003")));
    }
    public record Request(UUID requestId,SettlementBinding.Execution execution,String requester,String reason,Instant requestedAt,Instant expiresAt) {
        public Request {
            Objects.requireNonNull(requestId);Objects.requireNonNull(execution);Objects.requireNonNull(requestedAt);Objects.requireNonNull(expiresAt);
            if(requester==null||requester.isBlank()||reason==null||!reason.matches("[A-Za-z0-9 .,:;_()/+-]{10,240}")
                ||!expiresAt.isAfter(requestedAt)||expiresAt.isAfter(requestedAt.plusSeconds(86400)))throw conflict();
        }
        public void requireCurrent(Instant now) {
            if(now.isBefore(requestedAt)||!now.isBefore(expiresAt))throw new IllegalStateException("BESU_CANCELLATION_REQUEST_EXPIRED");
        }
    }
    public SettlementBinding.Execution execution(UUID id) {
        var found=jdbc.query("select execution_document::text from payment_settlement_execution_claim where execution_id=?",
            (r,n)->SettlementBindingJson.read(r.getString(1),SettlementBinding.Execution.class),id);
        if(found.size()!=1||!found.getFirst().executionId().equals(id))throw conflict();
        var e=found.getFirst();new SettlementExecutionReads(jdbc).requireClaimed(e);return e;
    }
    public Request request(UUID id) {
        var rows=jdbc.query("select request_document::text,request_fingerprint from payment_besu_cancellation_request where request_id=?",
            (r,n)->{var q=SettlementBindingJson.read(r.getString(1),Request.class);
                if(!id.equals(q.requestId())||!SettlementBindingJson.fingerprint(q).equals(r.getString(2)))throw conflict();return q;},id);
        if(rows.size()!=1)throw conflict();var q=rows.getFirst();
        if(!execution(q.execution().executionId()).equals(q.execution()))throw conflict();return q;
    }
    public SettlementBinding.Execution requireFundingCommand(String document){return funding.requireCommand(document);}
    public void requireEligible(SettlementBinding.Execution e,Instant now) {
        if(e.context().token().chain().classification()!=SettlementNetwork.Classification.PRIVATE_DEMO
            ||!"DEMOUSD".equals(e.context().token().symbol())||!"BESU_GAS".equals(e.context().nativeAsset().symbol())
            ||!"FUNDED".equals(jdbc.queryForObject("select status from payment where payment_id=?",String.class,e.instruction().paymentId())))throw conflict();
        requireExpired(e,now);new SettlementExecutionReads(jdbc).requireClaimed(e);
        new SettlementPreparationReads(jdbc,mapper).requireFundedInstruction(e.instruction());
        funding.requireFunded(e,SettlementFundingReads.reference(e));requireUnsigned(e);
        var holds=jdbc.query("select document::text,fingerprint,status from besu_liquidity_commitment where execution_id=?",
            (r,n)->e.equals(SettlementBindingJson.read(r.getString(1),SettlementBinding.Execution.class))
                &&SettlementBindingJson.fingerprint(e).equals(r.getString(2))&&"PINNED".equals(r.getString(3)),e.executionId());
        if(holds.size()!=1||!holds.getFirst())throw conflict();
    }
    public static void requireExpired(SettlementBinding.Execution e,Instant now) {
        if(now.isBefore(e.review().expiresAt())||now.isBefore(e.instruction().deliverBy()))
            throw new IllegalStateException("BESU_CANCELLATION_EXPIRY_REQUIRED");
    }
    public void requireUnsigned(SettlementBinding.Execution e) {
        for(String table:List.of("besu_signed_submission","besu_final_receipt","besu_submission_audit","besu_ledger_receipt","payment_besu_failure","payment_besu_closure")) {
            Integer count=jdbc.queryForObject("select count(*) from "+table+" where execution_id=?",Integer.class,e.executionId());
            if(count==null||count!=0)throw new IllegalStateException("BESU_CANCELLATION_UNSIGNED_REQUIRED");
        }
    }
    public List<String> requireApproved(Request q,Instant at) {
        q.requireCurrent(at);
        var actors=jdbc.query("select actor_id,approved_at,request_fingerprint from payment_besu_cancellation_approval where request_id=? order by actor_id",
            (r,n)->{var time=r.getTimestamp(2).toInstant();var actor=r.getString(1);
                if(actor==null||actor.isBlank()||actor.equals(q.requester())||time.isBefore(q.requestedAt())||time.isAfter(at)
                    ||!time.isBefore(q.expiresAt())||!SettlementBindingJson.fingerprint(q).equals(r.getString(3)))throw conflict();return actor;},q.requestId());
        if(actors.size()!=2||new HashSet<>(actors).size()!=2)throw new IllegalStateException("BESU_CANCELLATION_TWO_APPROVALS_REQUIRED");return actors;
    }
    public void requireFenced(Request q) {
        var rows=jdbc.query("select request_id,request_fingerprint,fenced_at from besu_cancellation_fence where execution_id=?",
            (r,n)->{if(!q.requestId().equals(r.getObject(1,UUID.class))||!SettlementBindingJson.fingerprint(q).equals(r.getString(2)))throw conflict();
                return r.getTimestamp(3).toInstant();},q.execution().executionId());
        if(rows.size()!=1)throw new IllegalStateException("BESU_CANCELLATION_FENCE_REQUIRED");
        requireApproved(q,rows.getFirst());requireUnsigned(q.execution());
    }
    public List<Journal> requireCompensated(Request q) {
        requireFenced(q);var e=q.execution();funding.requireAllocated(e);
        var rows=jdbc.query("select request_id,request_fingerprint,original_ids::text,compensation_ids::text from besu_cancellation_ledger_ack where execution_id=?",
            (r,n)->{if(!q.requestId().equals(r.getObject(1,UUID.class))||!SettlementBindingJson.fingerprint(q).equals(r.getString(2)))throw conflict();
                return List.of(SettlementBindingJson.read(r.getString(3),UUID[].class),SettlementBindingJson.read(r.getString(4),UUID[].class));},e.executionId());
        if(rows.size()!=1)throw new IllegalStateException("BESU_CANCELLATION_LEDGER_REQUIRED");
        var all=new LifecycleReadModels(jdbc,mapper).journals(e.instruction().paymentId());
        var originals=new ArrayList<Journal>();var reversals=new ArrayList<Journal>();
        for(int k=0;k<3;k++) {
            final int index=k;
            var original=one(all,ORIGINALS.get(k));var reversal=one(all,COMPENSATIONS.get(k));
            if(rows.getFirst().get(0).length!=3||rows.getFirst().get(1).length!=3
                ||!rows.getFirst().get(0)[index].equals(original.journalId())||!rows.getFirst().get(1)[index].equals(reversal.journalId()))throw conflict();
            requireCompensation(original,reversal);originals.add(original);reversals.add(reversal);
        }
        if(all.size()!=6)throw conflict();return reversals;
    }
    public static Journal one(List<Journal> all,String type) {
        var rows=all.stream().filter(j->type.equals(j.type())).toList();if(rows.size()!=1)throw conflict();return rows.getFirst();
    }
    public static void requireCompensation(Journal original,Journal reversal) {
        if(!"POSTED".equals(original.status())||!"POSTED".equals(reversal.status())||!original.paymentId().equals(reversal.paymentId())
            ||!original.correlationId().equals(reversal.correlationId())||!reference(original.journalId()).equals(reversal.reference())
            ||!BesuClosureEvidence.canonical(original.evidence()).equals(BesuClosureEvidence.canonical(reversal.evidence())))throw conflict();
        var expected=original.entries().stream().map(x->new Entry(x.accountCode(),x.asset(),x.credit(),x.debit())).toList();
        if(!lines(expected).equals(lines(reversal.entries())))throw conflict();
    }
    private static List<String> lines(List<Entry> entries) {
        return entries.stream().map(x->x.accountCode()+":"+x.asset()+":"+x.debit().stripTrailingZeros().toPlainString()+":"+x.credit().stripTrailingZeros().toPlainString()).sorted().toList();
    }
    public void requireRefunded(Request q) {
        requireCompensated(q);
        var rows=jdbc.query("""
            select a.request_id,a.request_fingerprint,a.account_id,a.source_usd,a.balance_before,a.balance_after,f.account_id,f.source_usd
            from payment_besu_cancellation_refund a join payment_besu_funding f using(execution_id) where a.execution_id=?
            """,(r,n)->q.requestId().equals(r.getObject(1,UUID.class))&&SettlementBindingJson.fingerprint(q).equals(r.getString(2))
                &&r.getObject(3,UUID.class).equals(r.getObject(7,UUID.class))&&r.getBigDecimal(4).compareTo(r.getBigDecimal(8))==0
                &&r.getBigDecimal(6).subtract(r.getBigDecimal(5)).compareTo(r.getBigDecimal(8))==0,q.execution().executionId());
        if(rows.size()!=1||!rows.getFirst())throw new IllegalStateException("BESU_CANCELLATION_REFUND_REQUIRED");
    }
    public List<UUID> pending(UUID after) {
        return jdbc.query("""
            select q.request_id from payment_besu_cancellation_request q
            where (select count(*) from payment_besu_cancellation_approval a where a.request_id=q.request_id)=2
              and not exists(select 1 from payment_besu_cancellation_completed c where c.request_id=q.request_id)
              and (cast(? as uuid) is null or q.request_id>cast(? as uuid)) order by q.request_id limit 10
            """,(r,n)->r.getObject(1,UUID.class),after,after);
    }
    public static void requireLocal(org.springframework.core.env.Environment env){
        if(!env.acceptsProfiles(org.springframework.core.env.Profiles.of("local"))
            ||env.acceptsProfiles(org.springframework.core.env.Profiles.of("aws","aws-dev","prod","production")))
            throw new IllegalStateException("BESU_CANCELLATION_LOCAL_PROFILE_REQUIRED");
    }
    public static String errorCode(RuntimeException failure){
        String code=failure.getMessage();return code!=null&&code.matches("(?:BESU|SETTLEMENT)_[A-Z0-9_]{1,90}")?code:"BESU_CANCELLATION_STEP_DEFERRED";
    }
    public static String reference(UUID journal){return "BESU-CANCEL:"+journal;}
    public static IllegalStateException conflict(){return new IllegalStateException("BESU_CANCELLATION_EVIDENCE_CONFLICT");}
}
