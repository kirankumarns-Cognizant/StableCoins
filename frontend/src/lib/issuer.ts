import {units} from './safety.ts'
export type IssuerDeposit={depositReference:string;amount:string;expiresAt:string;simulatedDepositConfirmed:boolean}
export function validateIssuerDeposit(body:IssuerDeposit,maximum:string,now=Date.now()):IssuerDeposit{
 if(!/^[A-Za-z0-9_-]{8,64}$/.test(body.depositReference))throw new Error('A unique 8?64 character deposit reference is required')
 const amount=units(body.amount,2)
 if(amount<=0n||amount>units(maximum,2))throw new Error('Amount exceeds the displayed issuance policy')
 const expiry=Date.parse(body.expiresAt)
 if(!Number.isFinite(expiry)||expiry<=now||expiry>now+86400000)throw new Error('Authorization must expire within the next 24 hours')
 if(body.simulatedDepositConfirmed!==true)throw new Error('Confirm the simulated deposit')
 return {...body}
}

export type IssuerRecoveryAction='refund'|'refund-approval'|'rescreen'
export type IssuerRecoveryEvidence={instruction:{operationId:string};fingerprint:string;canRequestRefund?:boolean;canApproveRefund?:boolean;canRequestRescreen?:boolean;refundRequests?:{fingerprint:string}[]}
export function issuerRecoveryCommand(action:IssuerRecoveryAction,evidence:IssuerRecoveryEvidence){
 const id=evidence.instruction.operationId
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!/^[0-9a-f]{64}$/.test(evidence.fingerprint))throw new Error('Recovery evidence is invalid')
 if(action==='refund'&&evidence.canRequestRefund===true)return {path:`/${id}/refunds`,body:{fingerprint:evidence.fingerprint,reason:'CUSTOMER_CANCELLED',simulatedRefundConfirmed:true}}
 if(action==='rescreen'&&evidence.canRequestRescreen===true)return {path:`/${id}/rescreenings`,body:{fingerprint:evidence.fingerprint}}
 if(action==='refund-approval'&&evidence.canApproveRefund===true&&evidence.refundRequests?.length===1&&/^[0-9a-f]{64}$/.test(evidence.refundRequests[0].fingerprint))return {path:`/${id}/refund-approvals`,body:{fingerprint:evidence.refundRequests[0].fingerprint}}
 throw new Error('This recovery action is not available for the selected operation')
}
