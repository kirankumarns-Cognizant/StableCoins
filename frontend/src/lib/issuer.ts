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
