package com.cognizant.stablecoins.ledger.besu;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.ledger.api.dto.*;
import com.cognizant.stablecoins.ledger.service.LedgerPostingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.util.*;
/** Ledger-owned compensation of exactly three original allocation journals; originals remain POSTED. */
@Service
@ConditionalOnProperty(name={"app.besu.accounting.enabled","app.besu.unsigned-recovery.enabled"},havingValue="true")
public class BesuCancellationAccountingService {
    private final JdbcTemplate jdbc;private final BesuCancellationReads reads;private final LedgerPostingService ledger;private final BesuFundingHandler funding;private final LifecycleReadModels journals;
    @org.springframework.beans.factory.annotation.Autowired
    public BesuCancellationAccountingService(JdbcTemplate jdbc,ObjectMapper mapper,LedgerPostingService ledger,BesuFundingHandler funding,org.springframework.core.env.Environment env){
        this(jdbc,new BesuCancellationReads(jdbc,mapper,env),ledger,funding,new LifecycleReadModels(jdbc,mapper));BesuCancellationReads.requireLocal(env);
    }
    BesuCancellationAccountingService(JdbcTemplate jdbc,BesuCancellationReads reads,LedgerPostingService ledger,BesuFundingHandler funding,LifecycleReadModels journals){this.jdbc=jdbc;this.reads=reads;this.ledger=ledger;this.funding=funding;this.journals=journals;}
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void advance(UUID id){
        var q=reads.request(id);var e=q.execution();reads.requireFenced(q);
        ledger.lockPayment(e.instruction().paymentId(),e.instruction().correlationId());
        if(!jdbc.queryForList("select request_id from besu_cancellation_ledger_ack where execution_id=?",UUID.class,e.executionId()).isEmpty()){
            reads.requireCompensated(q);return;
        }
        var commands=jdbc.queryForList("""
            select o.payload from payment_besu_funding f join payment_outbox_event o on o.event_id=f.event_id
            where f.execution_id=? and o.status='PUBLISHED'
            """,String.class,e.executionId());
        if(commands.isEmpty())return;
        if(commands.size()!=1)throw BesuCancellationReads.conflict();
        var originals=funding.handle(commands.getFirst());
        if(originals.size()!=3)throw BesuCancellationReads.conflict();
        var source=journals.journals(e.instruction().paymentId());
        var originalIds=new ArrayList<UUID>();var reversals=new ArrayList<UUID>();
        for(int k=0;k<3;k++){
            var original=originals.get(k);
            if(!BesuCancellationReads.ORIGINALS.get(k).equals(original.getJournalType()))throw BesuCancellationReads.conflict();
            var request=new PostJournalRequest();request.setPaymentId(e.instruction().paymentId());request.setCorrelationId(e.instruction().correlationId());
            request.setJournalType(BesuCancellationReads.COMPENSATIONS.get(k));request.setReference(BesuCancellationReads.reference(original.getJournalId()));
            request.setDescription("Approved expired unsigned Besu compensation: "+original.getJournalType());request.setEvidence(original.getEvidence());
            var journal=BesuCancellationReads.one(source,original.getJournalType());
            if(journal.entries().size()!=2)throw BesuCancellationReads.conflict();
            request.setEntries(journal.entries().stream().map(line->{var reverse=new JournalEntryRequest();reverse.setAccountCode(line.accountCode());reverse.setAsset(line.asset());reverse.setDebit(line.credit());reverse.setCredit(line.debit());return reverse;}).toList());
            var reversal=ledger.postJournal(request);originalIds.add(original.getJournalId());reversals.add(reversal.getJournalId());
        }
        jdbc.update("insert into besu_cancellation_ledger_ack(execution_id,request_id,request_fingerprint,original_ids,compensation_ids) values(?,?,?,?::jsonb,?::jsonb)",
            e.executionId(),q.requestId(),SettlementBindingJson.fingerprint(q),SettlementBindingJson.write(originalIds.toArray(UUID[]::new)),SettlementBindingJson.write(reversals.toArray(UUID[]::new)));
        reads.requireCompensated(q);
    }
}
