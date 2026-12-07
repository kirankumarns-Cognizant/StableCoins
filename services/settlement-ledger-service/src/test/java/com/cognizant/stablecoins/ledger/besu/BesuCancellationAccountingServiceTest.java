package com.cognizant.stablecoins.ledger.besu;
import com.cognizant.stablecoins.flow.*;
import com.cognizant.stablecoins.ledger.accounting.PostingEvidence;
import com.cognizant.stablecoins.ledger.api.dto.PostJournalRequest;
import com.cognizant.stablecoins.ledger.service.LedgerPostingService;
import com.cognizant.stablecoins.ledger.model.Journal;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import java.math.BigDecimal;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static com.cognizant.stablecoins.ledger.besu.BesuAccountingTestData.*;
class BesuCancellationAccountingServiceTest {
 final JdbcTemplate jdbc=mock(JdbcTemplate.class);final BesuCancellationReads reads=mock(BesuCancellationReads.class);
 final LedgerPostingService ledger=mock(LedgerPostingService.class);final BesuFundingHandler funding=mock(BesuFundingHandler.class);final LifecycleReadModels journals=mock(LifecycleReadModels.class);
 final SettlementBinding.Execution e=execution("PAY-CANCEL-ACCOUNTING");final java.time.Instant now=e.instruction().deliverBy().plusSeconds(1);
 final BesuCancellationReads.Request q=new BesuCancellationReads.Request(UUID.randomUUID(),e,"operator","Expired before signing",now,now.plusSeconds(86400));
 final BesuCancellationAccountingService owner=new BesuCancellationAccountingService(jdbc,reads,ledger,funding,journals);
 @BeforeEach void setup(){when(reads.request(q.requestId())).thenReturn(q);}
 @Test void missingFencePreventsAnyPosting(){
  doThrow(new IllegalStateException("BESU_CANCELLATION_FENCE_REQUIRED")).when(reads).requireFenced(q);
  assertThatThrownBy(()->owner.advance(q.requestId())).hasMessageContaining("FENCE_REQUIRED");verifyNoInteractions(ledger,funding,journals);
 }
 @Test void unpublishedFundingWaitsWithoutManufacturingJournals(){owner.advance(q.requestId());verifyNoInteractions(funding,journals);verify(ledger,never()).postJournal(any());}
 @Test void priorAcknowledgementReplaysProofWithoutReposting(){
  when(jdbc.queryForList(startsWith("select request_id from besu_cancellation_ledger_ack"),eq(UUID.class),eq(e.executionId()))).thenReturn(List.of(q.requestId()));
  owner.advance(q.requestId());verify(reads).requireCompensated(q);verifyNoInteractions(funding,journals);verify(ledger,never()).postJournal(any());
 }
 @Test void compensationSwapsEveryOriginalLineAndRetainsEvidenceAndReferences(){
  when(jdbc.queryForList(startsWith("select o.payload"),eq(String.class),eq(e.executionId()))).thenReturn(List.of("funding-command"));
  var originals=new ArrayList<Journal>();var source=new ArrayList<LifecycleReadModels.Journal>();var mapper=new ObjectMapper().findAndRegisterModules();
  var evidence=new PostingEvidence(PostingEvidence.Mode.SIMULATED,"adr016-control-v1:adr015-v1",null,null,null,null,BesuAccountingEvidence.allocation(e,SettlementFundingReads.reference(e)));
  for(int k=0;k<3;k++){
   var j=new Journal();j.setJournalId(UUID.randomUUID());j.setJournalType(BesuCancellationReads.ORIGINALS.get(k));j.setEvidence(evidence);originals.add(j);
   String asset=k==2?"DEMOUSD":"USD";String dr=k==2?"150001":k==1?"110003":"110002";String cr=k==2?"250001":k==1?"110002":"110001";
   source.add(new LifecycleReadModels.Journal(j.getJournalId(),e.instruction().paymentId(),e.instruction().correlationId(),j.getJournalType(),"POSTED","original",mapper.valueToTree(evidence),List.of(new LifecycleReadModels.Entry(dr,asset,BigDecimal.ONE,BigDecimal.ZERO),new LifecycleReadModels.Entry(cr,asset,BigDecimal.ZERO,BigDecimal.ONE))));
  }
  when(funding.handle("funding-command")).thenReturn(originals);when(journals.journals(e.instruction().paymentId())).thenReturn(source);
  when(ledger.postJournal(any())).thenAnswer(c->{var r=new Journal();r.setJournalId(UUID.randomUUID());return r;});
  owner.advance(q.requestId());var requests=org.mockito.ArgumentCaptor.forClass(PostJournalRequest.class);verify(ledger,times(3)).postJournal(requests.capture());
  for(int k=0;k<3;k++){
   var r=requests.getAllValues().get(k);assertThat(r.getJournalType()).isEqualTo(BesuCancellationReads.COMPENSATIONS.get(k));assertThat(r.getReference()).isEqualTo(BesuCancellationReads.reference(originals.get(k).getJournalId()));assertThat(r.getEvidence()).isSameAs(evidence);
   assertThat(r.getEntries().getFirst().getDebit()).isEqualByComparingTo("0");assertThat(r.getEntries().getFirst().getCredit()).isEqualByComparingTo("1");
  }
  verify(jdbc).update(startsWith("insert into besu_cancellation_ledger_ack"),any(Object[].class));verify(ledger,never()).reverseJournal(any());
 }
}
