import {useCallback,useEffect,useRef,useState} from 'react'
import {ApiError,request} from '../lib/api'
import {operation,clearOperation,pending} from '../lib/safety'
import {validateIssuerDeposit,issuerRecoveryCommand} from '../lib/issuer'
import type {IssuerRecoveryAction} from '../lib/issuer'
import {Card,Badge} from './common'

type Options={actorId:string;roles:string[];customerId:string;identity:{contract:string;customerWallet:string;chainId:number};maximumOperationUsd:string;maximumOutstandingUsd:string;requiredApprovals:number;canRequest:boolean}
type Instruction={operationId:string;customerId:string;depositReference:string;amount:string;expiresAt:string;identity:Options['identity']}
type Issuance={instruction:Instruction;fingerprint:string;stage:string;canApprove:boolean;approvals:unknown[];screening:unknown[];submission:unknown[];receipt:unknown[];journals:unknown[];reconciliation:unknown[];findings:unknown[];canRequestRefund?:boolean;canApproveRefund?:boolean;canRequestRescreen?:boolean;refundRequests?:{fingerprint:string;document:string}[];refundApprovals?:unknown[];refundConfirmations?:unknown[];refundReconciliation?:unknown[];rescreenRequests?:unknown[]}
type Deposit={depositReference:string;amount:string;expiresAt:string;simulatedDepositConfirmed:boolean}
const root='/issuer/issuances',name='issuer-deposit-v1'
export function IssuerIssuance({base,getToken,onUnauthorized}:{base:string;getToken:()=>Promise<string>;onUnauthorized:()=>void}){
 const [options,setOptions]=useState<Options|null>(null),[rows,setRows]=useState<Issuance[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[updated,setUpdated]=useState('')
 const [body,setBody]=useState<Deposit>(()=>({depositReference:'',amount:'1.00',expiresAt:new Date(Date.now()+3600000).toISOString(),simulatedDepositConfirmed:false}))
 const [selected,setSelected]=useState(''),[approvalConsent,setApprovalConsent]=useState('')
 const alive=useRef(true),reading=useRef(false),sending=useRef(false),restored=useRef(false),owner=useRef('')
 const load=useCallback(async()=>{
  if(reading.current||sending.current)return;reading.current=true
  try{const token=await getToken();const o=await request<Options>(base,token,root+'/options');const r=await request<Issuance[]>(base,token,root)
   if(!alive.current)return
   if(r.some(x=>x.instruction.customerId!==o.customerId))throw new Error('Issuer customer evidence mismatch')
   if(owner.current&&owner.current!==o.customerId){setRows([]);setSelected('');setApprovalConsent('');restored.current=false}
   owner.current=o.customerId
   if(!restored.current){const retained=pending(sessionStorage,o.customerId,name);if(retained)setBody(JSON.parse(retained.body) as Deposit);restored.current=true}
   setOptions(o);setRows(r);setUpdated(new Date().toISOString());setError('')
  }catch(e){if(!alive.current)return;if(e instanceof ApiError&&e.status===401)onUnauthorized();setError(e instanceof ApiError&&e.status===404?'Issuer functionality is disabled for this deployment. Complete the reviewed issuer setup before using this screen.':e instanceof Error?e.message:'Issuer evidence unavailable')}
  finally{reading.current=false}
 },[base,getToken,onUnauthorized])
 useEffect(()=>{alive.current=true;void load();const timer=setInterval(()=>{if(!document.hidden)void load()},5000);return()=>{alive.current=false;clearInterval(timer)}},[load])
 async function submit(approve?:Issuance){
  if(!options||sending.current||error)return;sending.current=true;setBusy(true)
  try{
   if(approve&&!approvalConfirmed)throw new Error('Confirm the exact issuance instruction before approving')
   if(!approve)validateIssuerDeposit(body,options.maximumOperationUsd)
   const op=approve?null:operation(sessionStorage,options.customerId,name,body)
   const result=await request<Issuance>(base,await getToken(),approve?root+'/'+encodeURIComponent(approve.instruction.operationId)+'/approvals':root,{method:'POST',body:approve?{fingerprint:approve.fingerprint}:body,key:op?.key})
   if(!alive.current)return
   if(result.instruction.customerId!==options.customerId)throw new Error('Issuer customer evidence mismatch')
   if(!approve)clearOperation(sessionStorage,options.customerId,name)
   setSelected(result.instruction.operationId);setApprovalConsent('');setRows(old=>[result,...old.filter(x=>x.instruction.operationId!==result.instruction.operationId)])
  }catch(e){if(alive.current){if(e instanceof ApiError&&e.status===401)onUnauthorized();setError((e instanceof Error?e.message:'Issuer command failed')+'. An uncertain deposit request retains its original idempotency key; refresh and retry the same instruction.')}}
  finally{sending.current=false;if(alive.current)setBusy(false)}
 }
 async function recover(action:IssuerRecoveryAction,row:Issuance){
  if(!options||sending.current||error)return
  if(!approvalConfirmed){setError('Confirm the selected recovery action and exact evidence first');return}
  sending.current=true;setBusy(true)
  try{
   const command=issuerRecoveryCommand(action,row),scope=`issuer-recovery-v1:${row.instruction.operationId}:${action}`
   const retained=operation(sessionStorage,options.customerId,scope,command.body)
   const result=await request<Issuance>(base,await getToken(),root+command.path,{method:'POST',body:command.body,key:retained.key})
   if(!alive.current)return
   if(result.instruction.customerId!==options.customerId)throw new Error('Issuer customer evidence mismatch')
   clearOperation(sessionStorage,options.customerId,scope);setApprovalConsent('')
   setRows(old=>[result,...old.filter(x=>x.instruction.operationId!==result.instruction.operationId)])
  }catch(e){if(alive.current){if(e instanceof ApiError&&e.status===401)onUnauthorized();setError((e instanceof Error?e.message:'Recovery command failed')+'. Refresh evidence before retrying; uncertain requests retain their original key.')}}
  finally{sending.current=false;if(alive.current)setBusy(false)}
 }
 const current=rows.find(x=>x.instruction.operationId===selected)
 const approvalContext=JSON.stringify([selected,current?.stage,current?.fingerprint,current?.refundRequests?.[0]?.fingerprint,options?.actorId,options?.roles])
 const approvalConfirmed=approvalConsent===approvalContext
 function exportEvidence(){if(!current)return;const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),classification:'PRIVATE_DEMO',fiatAndScreening:'SIMULATED',issuance:current},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=current.instruction.operationId+'-issuance-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <>
  {error&&<p className="alert" role="alert">{error}</p>}
  <button className="secondary" disabled={busy} onClick={()=>void load()}>Refresh issuer evidence</button><p className="muted">Last successful issuer refresh: {updated||'pending'}</p>
  {options&&<><Card title="Issuer policy and delivery wallet"><p>Issuer actor: {options.actorId} | {options.roles.join(' + ')}</p><p>Qualified simulated deposits issue IDEMOUSD at one token per simulated USD. Existing DEMOUSD payments use a separate token.</p><dl><dt>Network</dt><dd>Private Besu / {options.identity.chainId}</dd><dt>Issuer token</dt><dd>{options.identity.contract}</dd><dt>Customer wallet</dt><dd>{options.identity.customerWallet}</dd><dt>Maximum issuance</dt><dd>USD {options.maximumOperationUsd}</dd><dt>Maximum outstanding</dt><dd>USD {options.maximumOutstandingUsd}</dd></dl></Card>
   {options.canRequest&&<Card title="Record simulated deposit and request issuance"><form onSubmit={event=>{event.preventDefault();void submit()}}><label>Unique simulated deposit reference<input required minLength={8} maxLength={64} pattern="[A-Za-z0-9_-]+" value={body.depositReference} onChange={e=>setBody({...body,depositReference:e.target.value})}/></label><label>Deposit and mint amount (USD / IDEMOUSD)<input required inputMode="decimal" value={body.amount} onChange={e=>setBody({...body,amount:e.target.value})}/></label><label>Authorization expires (UTC, ISO 8601)<input required value={body.expiresAt} onChange={e=>setBody({...body,expiresAt:e.target.value})}/></label><label className="check"><input type="checkbox" checked={body.simulatedDepositConfirmed} onChange={e=>setBody({...body,simulatedDepositConfirmed:e.target.checked})}/>I confirm this qualified deposit is simulated, and approve this exact quantity, customer wallet and deadline.</label><button disabled={busy||Boolean(error)}>Record deposit and request issuance</button></form></Card>}
   <Card title="Issuer operations"><label>Select issuance<select value={selected} onChange={e=>{setSelected(e.target.value);setApprovalConsent('')}}><option value="">Select an operation</option>{rows.map(row=><option key={row.instruction.operationId} value={row.instruction.operationId}>{row.instruction.depositReference} | {row.instruction.amount} IDEMOUSD | {row.stage}</option>)}</select></label>{rows.length===0&&<p>No issuer operations have been recorded for this customer.</p>}</Card>
   {current&&<Card title="Issuance review and evidence"><Badge>{current.stage}</Badge><dl><dt>Operation</dt><dd>{current.instruction.operationId}</dd><dt>Qualified deposit</dt><dd>{current.instruction.depositReference}</dd><dt>Quantity</dt><dd>{current.instruction.amount} IDEMOUSD</dd><dt>Customer wallet</dt><dd>{current.instruction.identity.customerWallet}</dd><dt>Expires</dt><dd>{current.instruction.expiresAt}</dd><dt>Independent approvals</dt><dd>{current.approvals.length} / {options.requiredApprovals}</dd></dl><p>Two distinct issuer approvers must approve this exact instruction. Authorized workers mint directly to the customer wallet after fresh checks. No second execution click is needed.</p>
    {current.canApprove&&<><label className="check"><input type="checkbox" checked={approvalConfirmed} onChange={e=>setApprovalConsent(e.target.checked?approvalContext:'')}/>I reviewed the deposit, amount, token, recipient and expiry and approve this exact issuance.</label><button disabled={busy||Boolean(error)||!approvalConfirmed} onClick={()=>void submit(current)}>Approve this issuance</button></>}
    {(current.canRequestRefund||current.canApproveRefund||current.canRequestRescreen)&&<fieldset disabled={busy||Boolean(error)}><legend>Unsigned issuance recovery</legend><p>Refunds are simulated fiat only and permanently prevent this operation from minting. Two independent refund approvers are required. Rescreening preserves the original deadline and requires fresh issuance approvals; expired instructions cannot be revived.</p><label className="check"><input type="checkbox" checked={approvalConfirmed} onChange={e=>setApprovalConsent(e.target.checked?approvalContext:'')}/>I confirm the exact selected recovery action and displayed operation evidence.</label>{current.canRequestRefund&&<button className="secondary" disabled={!approvalConfirmed} onClick={()=>void recover('refund',current)}>Request simulated refund and cancel unsigned issuance</button>}{current.canApproveRefund&&<button disabled={!approvalConfirmed} onClick={()=>void recover('refund-approval',current)}>Approve simulated refund</button>}{current.canRequestRescreen&&<button className="secondary" disabled={!approvalConfirmed} onClick={()=>void recover('rescreen',current)}>Request fresh simulated screening</button>}</fieldset>}
    <button className="secondary" onClick={exportEvidence}>Export issuance evidence</button>
    {(['screening','approvals','submission','receipt','journals','reconciliation','findings','refundRequests','refundApprovals','refundConfirmations','refundReconciliation','rescreenRequests'] as const).map(key=><details key={key}><summary>{key==='findings'?'Historical reconciliation observations':key.replaceAll('_',' ')}</summary><pre>{JSON.stringify(current[key],null,2)}</pre></details>)}
   </Card>}
  </>}
 </>
}
