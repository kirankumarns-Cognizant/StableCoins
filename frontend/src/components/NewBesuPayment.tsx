import {useState} from 'react'
import type {FormEvent} from 'react'
import {ApiError} from '../lib/api'
import {besuCreateOperation,newBesuBody,validateBesuBody} from '../lib/besu-creation'
import type {BesuCreateBody,BesuCreationOptions,BesuCreationState} from '../lib/besu-creation'
import {clearOperation,pending,units} from '../lib/safety'
import {Badge,Card,Fields} from './common'

export function NewBesuPayment({customerId,state,enabled,onCreate}:{
 customerId:string;state:BesuCreationState|null;enabled:boolean;onCreate:(body:BesuCreateBody)=>Promise<unknown>
}){
 if(!state)return <Card title="Loading Besu creation configuration"><p>Reading server-authorized customer, token and catalog configuration.</p></Card>
 if(state.status!=='AVAILABLE')return <Card title="Besu payment creation unavailable"><p>Besu creation is not enabled for this session or its reviewed configuration is incomplete. Refresh after the operator completes setup. Public USDC payments remain separate.</p><p className="muted">{state.reason}</p><a href="#/payments/new">Open public payment creation</a></Card>
 return <BesuForm key={customerId} customerId={customerId} options={state.options} enabled={enabled} onCreate={onCreate}/>
}
function BesuForm({customerId,options:o,enabled,onCreate}:{customerId:string;options:BesuCreationOptions;enabled:boolean;onCreate:(body:BesuCreateBody)=>Promise<unknown>}){
 const existing=pending(sessionStorage,customerId,besuCreateOperation)
 const [body,setBody]=useState<BesuCreateBody>(()=>existing?JSON.parse(existing.body) as BesuCreateBody:newBesuBody(o))
 const [locked,setLocked]=useState(Boolean(existing)),[confirmed,setConfirmed]=useState(false),[error,setError]=useState('')
 function change(value:BesuCreateBody){setBody(value);setConfirmed(false);setError('')}
 function submit(event:FormEvent){event.preventDefault();setError('')
  try{
   validateBesuBody(body,o,customerId,Date.now(),locked)
   if(!confirmed)throw new Error('Confirm the exact Besu instruction first')
   setLocked(true)
   void onCreate(body).catch(failure=>{
    if(failure instanceof ApiError&&[400,422].includes(failure.status)){
     clearOperation(sessionStorage,customerId,besuCreateOperation);setLocked(false)
    }
    setError(failure instanceof Error?failure.message:'Besu instruction creation failed; preserve and retry the original request')
   })
  }catch(failure){setError(failure instanceof Error?failure.message:'Check the Besu instruction')}
 }
 return <><Card title="Besu private DEMOUSD payment"><Badge>PRIVATE_DEMO</Badge><p>Use existing DEMOUSD on the dedicated private Besu network. DEMOUSD is not Circle USDC or fiat-backed USD. USD funding and allocation are simulated; BESU_GAS pays network fees.</p><Fields values={{Network:o.context.token.chain.networkId,'Chain ID':o.context.token.chain.chainId,
 'Token contract':o.context.token.contract,Genesis:o.context.token.chain.genesisHash,Treasury:o.context.treasury,
 'Simulated USD account':o.sourceAccountId,'Besu beneficiary':o.beneficiaryId,'Recipient wallet':o.recipient,'Required independent approvals':o.requiredApprovals,'Customer policy':o.policyVersion}}/>
 <p>Configuration availability does not prove live balances or authorize execution. Creating this instruction starts compliance; treasury readiness, quote, independent approvals and execution follow separately.</p></Card>
 <Card title="Confirm Besu payment instruction">{locked&&<p className="notice">This original instruction and its Besu-specific idempotency key are retained. Editing is disabled until its outcome is resolved.</p>}
 <form onSubmit={submit}><fieldset disabled={!enabled||locked}><div className="form-grid">
 <label>Source USD amount (simulated)<input required inputMode="decimal" value={body.amount} onChange={e=>change({...body,amount:e.target.value})}/></label>
 <label>Beneficiary receives (DEMOUSD, up to 6 decimals)<input required inputMode="decimal" value={body.intent.settlement.tokenAmount} onChange={e=>change({...body,intent:{...body.intent,settlement:{...body.intent.settlement,tokenAmount:e.target.value}}})}/></label>
 <label>Maximum simulated fee (USD)<input required inputMode="decimal" value={body.intent.maximumFee} onChange={e=>change({...body,intent:{...body.intent,maximumFee:e.target.value}})}/></label>
 <label>Deliver by (UTC, ISO 8601)<input required value={body.intent.deliverBy} onChange={e=>change({...body,intent:{...body.intent,deliverBy:e.target.value}})}/></label>
 <label>Routing priority<select value={body.intent.priority} onChange={e=>change({...body,intent:{...body.intent,priority:e.target.value}})}><option>LOWEST_COST</option><option>MEET_DEADLINE</option></select></label>
 </div></fieldset><p>Wallet delivery is fixed to DEMOUSD on the displayed Besu network. Source USD and token quantity are recorded separately; this does not perform a real currency conversion or mint tokens.</p>
 <section className="notice" aria-label="Beneficiary delivery summary" aria-live="polite"><h3>Intended beneficiary delivery</h3>
 <Fields values={{'Beneficiary receives':/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(body.intent.settlement.tokenAmount)&&units(body.intent.settlement.tokenAmount,6)>0n?body.intent.settlement.tokenAmount+' DEMOUSD':'Enter a valid positive DEMOUSD amount',
 'Destination wallet':o.recipient,'Destination network':o.context.token.chain.networkId,
 'Network gas paid by':'Treasury (BESU_GAS)',
 'Estimated gas reserve':'Available after Capture private treasury readiness and Prepare private quote and review',
 'Actual gas expense':'Available in Blockchain evidence after a verified receipt'}}/>
 <p>This is the full intended token delivery; the fee cap is not deducted from this quantity. Delivery is confirmed only after a successful verified blockchain receipt.</p>
 <p>The simulated USD service fee is quoted during review. Currently, only the source USD principal is debited; the quoted service fee is not additionally collected. Treasury pays network gas separately in BESU_GAS; it is not deducted from the beneficiary amount or added to the simulated USD debit. The USD fee cap does not cap native gas. This instruction does not authorize beneficiary fiat credit.</p></section>
 <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm this exact simulated USD instruction and DEMOUSD quantity, the displayed recipient/network, deadline and fee cap.</label>
 {error&&<p role="alert" className="alert">{error}</p>}<button disabled={!enabled||!confirmed}>{locked?'Retry original Besu instruction':'Create Besu payment intent'}</button>
 </form></Card></>
}
