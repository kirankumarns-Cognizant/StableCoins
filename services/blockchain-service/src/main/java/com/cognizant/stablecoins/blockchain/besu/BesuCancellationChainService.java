package com.cognizant.stablecoins.blockchain.besu;
import com.cognizant.stablecoins.flow.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.time.*;
import java.util.*;
/** Blockchain owner alone fences signing and resolves reserved capacity; no broadcast or financial writes. */
@Service
@ConditionalOnProperty(name={"app.besu.enabled","app.besu.unsigned-recovery.enabled"},havingValue="true")
public class BesuCancellationChainService {
    private final JdbcTemplate jdbc;private final BesuLiquidityStore liquidity;private final BesuCancellationReads reads;private final Clock clock;private final com.cognizant.stablecoins.platform.security.CustomerMembershipProperties access;
    @org.springframework.beans.factory.annotation.Autowired
    public BesuCancellationChainService(JdbcTemplate jdbc,ObjectMapper mapper,org.springframework.core.env.Environment env){this(jdbc,new BesuLiquidityStore(jdbc,Clock.systemUTC()),new BesuCancellationReads(jdbc,mapper,env),Clock.systemUTC(),org.springframework.boot.context.properties.bind.Binder.get(env).bind("app.access",com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.class).orElseGet(com.cognizant.stablecoins.platform.security.CustomerMembershipProperties::new));BesuCancellationReads.requireLocal(env);}
    BesuCancellationChainService(JdbcTemplate jdbc,BesuLiquidityStore liquidity,BesuCancellationReads reads,Clock clock,com.cognizant.stablecoins.platform.security.CustomerMembershipProperties access){this.jdbc=jdbc;this.liquidity=liquidity;this.reads=reads;this.clock=clock;this.access=access;}
    private void requireMember(String actor,UUID customer,com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role role){
        var member=access.getMemberships().get(actor);
        if(member==null||!customer.equals(member.customerId())||!member.roles().contains(role))throw new IllegalStateException("BESU_CANCELLATION_CURRENT_MEMBERSHIP_REQUIRED");
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void advance(UUID id){
        var q=reads.request(id);var e=q.execution();liquidity.lock(e.context());
        var saved=jdbc.queryForList("select request_id from besu_cancellation_fence where execution_id=?",UUID.class,e.executionId());
        if(saved.isEmpty()){
            var now=clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
            var approvers=reads.requireApproved(q,now);
            requireMember(q.requester(),e.instruction().customerId(),com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.PAYMENT_OPERATOR);
            for(String actor:approvers)requireMember(actor,e.instruction().customerId(),com.cognizant.stablecoins.platform.security.CustomerMembershipProperties.Role.PAYMENT_APPROVER);
            reads.requireEligible(e,now);
            jdbc.update("insert into besu_cancellation_fence(execution_id,request_id,scope_key,request_fingerprint,fenced_at) values(?,?,?,?,?)",
                e.executionId(),q.requestId(),e.context().nonceScope(),SettlementBindingJson.fingerprint(q),java.sql.Timestamp.from(now));
            return; // Commit the fence before permitting any compensation in another service.
        }
        if(saved.size()!=1||!saved.getFirst().equals(q.requestId()))throw BesuCancellationReads.conflict();
        reads.requireFenced(q);
        if(jdbc.queryForList("select execution_id from payment_besu_cancellation_refund where execution_id=?",UUID.class,e.executionId()).isEmpty())return;
        reads.requireRefunded(q);
        var releases=jdbc.queryForList("select request_id from besu_cancellation_release where execution_id=? and request_fingerprint=?",UUID.class,e.executionId(),SettlementBindingJson.fingerprint(q));
        if(!releases.isEmpty()){
            if(releases.size()!=1||!releases.getFirst().equals(q.requestId()))throw BesuCancellationReads.conflict();return;
        }
        jdbc.update("insert into besu_cancellation_release(execution_id,request_id,request_fingerprint) values(?,?,?)",e.executionId(),q.requestId(),SettlementBindingJson.fingerprint(q));
    }
}
