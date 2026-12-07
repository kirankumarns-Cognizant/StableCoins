import {useState} from 'react'
import type {CancellationEvidence} from '../lib/model'
import {paymentPath} from '../lib/safety'
import {time} from '../lib/format'
import {Badge,Card,Fields} from './common'

type Props={paymentId:string;evidence?:CancellationEvidence;enabled:boolean;act:(path:string,body:unknown,name?:string)=>void}
export function UnsignedRecovery({paymentId,evidence:q,enabled,act}:Props){
 const [reason,setReason]=useState('');const [confirmed,setConfirmed]=useState('')
 if(!q?.enabled)return null
 const api=paymentPath(paymentId)+'/private-settlement/unsigned-cancellation'
 const validReason=/^[A-Za-z0-9 .,:;_()/+-]{10,240}$/.test(reason)
 return <Card title="Expired payment recovery">
  <p>Recovery requires a request and two independent approvals. It restores simulated USD, reverses the allocation in the application books and releases reserved liquidity. The original payment history is retained.</p>
  <Badge>{q.stage??'PENDING'}</Badge>
  <Fields values={{'Execution ID':q.executionId,'Request ID':q.requestId,Requester:q.requester,'Requester role':q.requesterRole,'Approval count':q.approvals?String(q.approvals.length)+' / 2':undefined,'Approved by':q.approvals?.join(', '),'Recovery request expires':q.expiresAt?time(q.expiresAt):undefined,Reason:q.reason}}/>
  {q.approvalDetails?.map(a=><p key={a.actorId}>{a.role}: {a.actorId} | {time(a.approvedAt)}</p>)}
  {q.stage==='CANCELLED'?<p>Recovery completed. Simulated USD was restored and the reserved liquidity was released.</p>:<>
   {q.eligible&&<><label>Reason for recovery<input aria-label="Reason for recovery" maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <label className="checkbox"><input type="checkbox" checked={confirmed==='request'} onChange={e=>setConfirmed(e.target.checked?'request':'')}/>I request cancellation and restoration of the recorded simulated USD funding.</label>
    <button disabled={!enabled||!validReason||confirmed!=='request'} onClick={()=>act(api,{executionId:q.executionId,executionFingerprint:q.executionFingerprint,reason},'besu-cancel-request:'+paymentId+':'+(q.requestId??'initial'))}>Request expired payment recovery</button></>}
   {q.canApprove&&q.requestId&&q.requestFingerprint&&<><label className="checkbox"><input type="checkbox" checked={confirmed===q.requestFingerprint} onChange={e=>setConfirmed(e.target.checked?q.requestFingerprint??'':'')}/>I approve the displayed recovery request and simulated USD restoration.</label>
    <button disabled={!enabled||confirmed!==q.requestFingerprint} onClick={()=>act(api+'/'+encodeURIComponent(q.requestId??'')+'/approvals',{requestFingerprint:q.requestFingerprint},'besu-cancel-approve:'+q.requestId)}>Approve recovery request</button></>}
   {q.approvals&&q.approvals.length===2&&<p>The recovery workers continue from the recorded stage. Refreshing or switching users does not create another refund.</p>}
  </>}
 </Card>
}
