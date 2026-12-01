const messages:Record<string,string> = {
 INSUFFICIENT_USDC: 'The public treasury does not have enough available USDC for this payment. Check its token balance, then fund the test treasury or create a new instruction for a supported amount.',
 INSUFFICIENT_USDC_AFTER_RESERVATIONS: 'Available treasury USDC is insufficient after existing reservations. Review pending payments and the treasury balance before trying again.',
 INSUFFICIENT_GAS_ETH: 'The public treasury has insufficient test ETH for the estimated network fees. Fund its gas balance and capture fresh readiness.',
 INSUFFICIENT_GAS_ETH_AFTER_RESERVATIONS: 'Available test ETH is insufficient after gas reservations. Review treasury gas capacity and capture fresh readiness.',
 PREPARATION_TIMEOUT: 'Recommendation preparation did not receive all required evidence in time. Inspect the recorded provider and treasury results before preparing again.',
 PREPARATION_DEADLINE_EXPIRED: 'The confirmed payment delivery deadline has passed. Create a new instruction with a future deadline.',
 INTENT_EXPIRED: 'The confirmed payment delivery deadline has passed. Create a new instruction with a future deadline.',
 OWNER_EVIDENCE_REJECTED: 'A required evidence provider could not complete preparation. Inspect its recorded failure; no recommendation is approved.',
 REQUEST_TIMEOUT: 'The API request timed out. Its outcome is not established. Refresh the payment evidence before retrying; do not create a duplicate payment.',
 API_UNREACHABLE: 'The application API could not be reached. Check service and proxy connectivity, then refresh the recorded evidence before retrying.',
 INVALID_API_RESPONSE: 'The API returned an unreadable response. Check service and proxy health before retrying.',
 ACCESS_TOKEN_REQUIRED: 'Sign in securely before using the payment workspace.',
 QUOTE_EXPIRED: 'This quote has expired. Prepare fresh evidence and obtain new approvals before execution.',
 COMPLIANCE_APPROVAL_REQUIRED: 'Compliance approval is required before preparing this payment.',
 BESU_PAYMENT_ACCEPTANCE_PENDING: 'Besu payment creation is not enabled for this environment. Complete the controlled private-payment acceptance setup first.',
 SETTLEMENT_WORKFLOW_ACCEPTANCE_PENDING: 'This explicitly selected settlement path is not enabled in the current workflow.',
 INSUFFICIENT_SIMULATED_USD: 'The simulated corporate USD account has insufficient funds for this instruction.'
}
export function failureMessage(value:unknown):string {
 const code=typeof value==='string'&&/^[A-Z][A-Z0-9_]{1,99}$/.test(value)?value:'UNEXPECTED_API_ERROR'
 return (messages[code]??'The operation could not complete. Keep the payment reference and inspect its recorded evidence before retrying.')+' ('+code+')'
}
