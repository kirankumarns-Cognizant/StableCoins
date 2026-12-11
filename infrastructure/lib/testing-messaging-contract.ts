/** AWS deployment bindings for the existing public/default payment event contracts. */
export const MESSAGING_ACCOUNT = '640237069320';
export const MESSAGING_REGION = 'us-west-2';
export const MESSAGING_BUS = 'stablecoins-testing-payment-bus';
export const MESSAGING_CONTRACT = 'stablecoins-testing-messaging-v1';
export const PROBE_SOURCE = 'stablecoins.infrastructure-check';
export const PROBE_TYPE = 'InfrastructureConnectivityCheck';
export const QUEUE_OWNERS = {
  'payment-created': 'compliance-quote-service',
  'compliance-completed': 'payment-service',
  'routing-decisions': 'operator',
  'ledger-funding': 'settlement-ledger-service',
  'blockchain-submitted': 'settlement-ledger-service',
  'blockchain-confirmed': 'settlement-ledger-service',
  'flow-quote': 'compliance-quote-service',
  'flow-treasury': 'blockchain-service',
  'flow-validation': 'compliance-quote-service',
  'flow-reservation': 'blockchain-service',
  'flow-submission': 'blockchain-service',
  'receipt-observed': 'settlement-ledger-service',
  'settlement-requested': 'settlement-ledger-service',
  'visa-payout': 'visa-simulator',
  'ledger-payout': 'settlement-ledger-service',
  'reconciliation-requested': 'reconciliation-service',
  'messaging-check': 'operator',
} as const;
export type MessagingQueue = keyof typeof QUEUE_OWNERS;
export interface MessagingRoute {
  id: string; source: string; types: string[]; queues: MessagingQueue[];
}
export const MESSAGING_ROUTES: MessagingRoute[] = [
  { id: 'payment-created', source: 'stablecoins.payment-service', types: ['PaymentCreated'], queues: ['payment-created'] },
  { id: 'compliance-completed', source: 'stablecoins.compliance-quote-service', types: ['ComplianceCompleted'], queues: ['compliance-completed'] },
  { id: 'routing-decisions', source: 'stablecoins.payment-service', types: [
    'RoutingRecommendationProposed', 'RoutingQuoteAccepted', 'RoutingApprovalRecorded',
    'RoutingRecommendationApproved', 'RoutingRecommendationRejected', 'RoutingRecommendationExpired',
    'RoutingRecommendationSuperseded', 'RoutingRecommendationExecuted',
    'SettlementRecommendationProposed', 'SettlementQuoteAccepted', 'SettlementApprovalRecorded',
    'SettlementRecommendationApproved', 'SettlementRecommendationRejected', 'SettlementRecommendationExpired',
    'SettlementRecommendationSuperseded', 'SettlementCompleted', 'ReconciliationCompleted',
  ], queues: ['routing-decisions'] },
  { id: 'ledger-funding', source: 'stablecoins.payment-service', types: ['StablecoinFundingCompleted'], queues: ['ledger-funding'] },
  { id: 'blockchain-submitted', source: 'stablecoins.blockchain-service', types: ['BlockchainTransactionSubmitted'], queues: ['blockchain-submitted'] },
  { id: 'blockchain-confirmed', source: 'stablecoins.blockchain-service', types: ['BlockchainTransactionConfirmed'], queues: ['blockchain-confirmed'] },
  { id: 'flow-evidence', source: 'stablecoins.payment-service', types: ['RoutingEvidenceRequested'], queues: ['flow-quote', 'flow-treasury'] },
  { id: 'settlement-observation', source: 'stablecoins.payment-service', types: ['SettlementObservationRequested'], queues: ['flow-treasury'] },
  { id: 'flow-execution', source: 'stablecoins.payment-service', types: ['StablecoinExecutionRequested'], queues: ['flow-validation', 'flow-reservation'] },
  { id: 'flow-submission', source: 'stablecoins.payment-service', types: ['BlockchainSubmissionRequested'], queues: ['flow-submission'] },
  { id: 'receipt-observed', source: 'stablecoins.blockchain-service', types: ['BlockchainReceiptObserved'], queues: ['receipt-observed'] },
  { id: 'settlement-requested', source: 'stablecoins.payment-service', types: ['SettlementRequested'], queues: ['settlement-requested'] },
  { id: 'visa-payout', source: 'stablecoins.payment-service', types: ['StablecoinExecutionRequested', 'VisaPayoutInitiated'], queues: ['visa-payout'] },
  { id: 'ledger-payout', source: 'stablecoins.payment-service', types: ['VisaPayoutInitiated', 'VisaPayoutCompleted'], queues: ['ledger-payout'] },
  { id: 'reconciliation-requested', source: 'stablecoins.payment-service', types: ['ReconciliationRequested'], queues: ['reconciliation-requested'] },
  { id: 'messaging-check', source: PROBE_SOURCE, types: [PROBE_TYPE], queues: ['messaging-check'] },
];
export const messagingQueueName = (key: MessagingQueue) => 'stablecoins-testing-' + key + '-queue';
export const messagingRuleName = (id: string) => 'stablecoins-testing-' + id;
export const queueArn = (name: string) => `arn:aws:sqs:${MESSAGING_REGION}:${MESSAGING_ACCOUNT}:${name}`;
export const ruleArn = (id: string) => `arn:aws:events:${MESSAGING_REGION}:${MESSAGING_ACCOUNT}:rule/${MESSAGING_BUS}/${messagingRuleName(id)}`;
