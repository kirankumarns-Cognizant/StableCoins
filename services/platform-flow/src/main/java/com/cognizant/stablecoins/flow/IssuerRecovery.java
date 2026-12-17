package com.cognizant.stablecoins.flow;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static com.cognizant.stablecoins.flow.IssuerContract.*;

/** ADR-018 unsigned recovery evidence; never evidence of a bank transfer or token burn. */
public final class IssuerRecovery {
 private IssuerRecovery() {}
 public record RefundRequest(UUID refundId, Instruction instruction, String requester, String reason, Instant requestedAt) {
  public RefundRequest {
   Objects.requireNonNull(refundId); Objects.requireNonNull(instruction); requestedAt=micros(requestedAt);
   if(requester==null||requester.isBlank()||requestedAt.isBefore(instruction.createdAt())||
      (reason==null||!Set.of("CUSTOMER_CANCELLED","SCREENING_REJECTED","AUTHORIZATION_EXPIRED","SCREENING_UNAVAILABLE").contains(reason)))
    throw invalid("REFUND_REQUEST_INVALID");
  }
 }
 public record RefundReceipt(RefundRequest request,String reference,
   @com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal amount,
   boolean simulated,Instant confirmedAt) {
  public RefundReceipt {
   Objects.requireNonNull(request);amount=usd(amount);confirmedAt=micros(confirmedAt);
   if(!simulated||!Objects.equals(reference,"SIM-REFUND-"+request.instruction().operationId())||
      amount.compareTo(request.instruction().amount())!=0||confirmedAt.isBefore(request.requestedAt()))throw invalid("REFUND_RECEIPT_INVALID");
  }
 }
 public record RefundReconciliation(Instruction instruction,RefundReceipt refund,List<Journal> journals,
   @com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal reserve,
   @com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal pendingDeposit,
   @com.fasterxml.jackson.annotation.JsonFormat(shape=com.fasterxml.jackson.annotation.JsonFormat.Shape.STRING) BigDecimal outstandingLiability,Instant matchedAt) {
  public RefundReconciliation {
   Objects.requireNonNull(matchedAt);journals=List.copyOf(journals);
   if(!instruction.equals(refund.request().instruction())||journals.size()!=2||
      !journals.stream().map(Journal::type).collect(java.util.stream.Collectors.toSet()).equals(Set.of("DEPOSIT","REFUND"))||
      journals.stream().anyMatch(j->!instruction.equals(j.instruction())||j.type().equals("REFUND")&&!fingerprint(refund).equals(j.recoverySourceHash())))
    throw invalid("REFUND_RECONCILIATION_SOURCE_CHANGED");
   reserve=reserve.setScale(2,java.math.RoundingMode.UNNECESSARY);pendingDeposit=pendingDeposit.setScale(2,java.math.RoundingMode.UNNECESSARY);
   outstandingLiability=outstandingLiability.setScale(2,java.math.RoundingMode.UNNECESSARY);
   if(reserve.signum()<0||pendingDeposit.signum()<0||outstandingLiability.signum()<0||reserve.compareTo(pendingDeposit.add(outstandingLiability))!=0)
    throw invalid("RESERVE_OR_SUPPLY_MISMATCH");
  }
 }
}
