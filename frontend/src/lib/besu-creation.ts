import {ApiError} from './api.ts'
import {units} from './safety.ts'
import type {SettlementContext} from './model.ts'

export const besuCreatePath='/besu-acceptance/payments'
export const besuCreateOperation='create-besu'
export interface BesuCreationOptions {
 status:'AVAILABLE';creationEnabled:true;executionEnabled:false;liveReadinessChecked:false
 customerId:string;sourceAccountId:string;beneficiaryId:string;context:SettlementContext
 recipient:string;maximumFeeUsd:string;requiredApprovals:number;policyVersion:string
}
export type BesuCreationState={status:'AVAILABLE';options:BesuCreationOptions}|{status:'UNAVAILABLE';reason:string}
export interface BesuCreateBody {
 senderAccountId:string;beneficiaryId:string;amount:string;currency:'USD';purpose:'SUPPLIER_INVOICE';requestedRail:'STABLECOIN'
 intent:{requiredOutcome:'TOKEN_WALLET';deliverBy:string;maximumFee:string;feeCurrency:'USD';priority:string
 allowedAlternatives:string[];confirmed:boolean;settlement:{networkId:string;tokenContract:string;tokenAmount:string}}
}
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)
const address=(v:unknown)=>typeof v==='string'&&/^0x[0-9a-f]{40}$/i.test(v)&&!/^0x0{40}$/i.test(v)
const hash=(v:unknown)=>typeof v==='string'&&/^0x[0-9a-f]{64}$/i.test(v)&&!/^0x0{64}$/i.test(v)
export function checkedBesuOptions(value:unknown,customer:string):BesuCreationOptions {
 const o=value as BesuCreationOptions,c=o?.context,t=c?.token
 if(o?.status!=='AVAILABLE'||o.creationEnabled!==true||o.executionEnabled!==false||o.liveReadinessChecked!==false
  ||o.customerId!==customer||!uuid(o.customerId)||!uuid(o.sourceAccountId)||!uuid(o.beneficiaryId)
  ||!address(o.recipient)||!address(c?.treasury)||!address(t?.contract)||!hash(t?.codeHash)||!hash(t?.chain?.genesisHash)
  ||t.chain.classification!=='PRIVATE_DEMO'||!Number.isSafeInteger(t.chain.chainId)||t.chain.chainId<=0
  ||!/^[-a-z0-9]{2,50}$/.test(t.chain.networkId)||t.symbol!=='DEMOUSD'||t.decimals!==6
  ||c.nativeAsset?.symbol!=='BESU_GAS'||c.nativeAsset.decimals!==18||c.feeModel!=='EXECUTION_ONLY'
  ||typeof o.maximumFeeUsd!=='string'||!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(o.maximumFeeUsd)
  ||!Number.isInteger(o.requiredApprovals)||o.requiredApprovals<2||typeof o.policyVersion!=='string'||!o.policyVersion)
  throw new Error('Besu creation configuration is invalid or belongs to another customer')
 return o
}
export async function loadBesuCreation(get:(path:string)=>Promise<unknown>,customer:string):Promise<BesuCreationState> {
 try{return {status:'AVAILABLE',options:checkedBesuOptions(await get(besuCreatePath+'/options'),customer)}}
 catch(error){
  if(error instanceof ApiError&&error.status===401)throw error
  const reason=error instanceof ApiError&&/^[A-Z][A-Z0-9_]{1,99}$/.test(error.code)?error.code:'BESU_CREATION_UNAVAILABLE'
  return {status:'UNAVAILABLE',reason}
 }
}
export function newBesuBody(o:BesuCreationOptions,now=Date.now()):BesuCreateBody {
 return {senderAccountId:o.sourceAccountId,beneficiaryId:o.beneficiaryId,amount:'1.00',currency:'USD',
 purpose:'SUPPLIER_INVOICE',requestedRail:'STABLECOIN',intent:{requiredOutcome:'TOKEN_WALLET',
 deliverBy:new Date(now+3600000).toISOString(),maximumFee:units(o.maximumFeeUsd,2)<50n?o.maximumFeeUsd:'0.50',feeCurrency:'USD',
 priority:'LOWEST_COST',allowedAlternatives:[],confirmed:true,
 settlement:{networkId:o.context.token.chain.networkId,tokenContract:o.context.token.contract,tokenAmount:'1.000000'}}}
}
export function validateBesuBody(body:BesuCreateBody,rawOptions:BesuCreationOptions,customer:string,now=Date.now(),replay=false):void {
 const o=checkedBesuOptions(rawOptions,customer),i=body?.intent,s=i?.settlement
 if(body?.senderAccountId!==o.sourceAccountId||body.beneficiaryId!==o.beneficiaryId
  ||s?.networkId!==o.context.token.chain.networkId||s?.tokenContract!==o.context.token.contract
  ||body.currency!=='USD'||body.purpose!=='SUPPLIER_INVOICE'||body.requestedRail!=='STABLECOIN'
  ||i?.requiredOutcome!=='TOKEN_WALLET'||i.feeCurrency!=='USD'||i.confirmed!==true
  ||!Array.isArray(i.allowedAlternatives)||i.allowedAlternatives.length)
  throw new Error('The instruction no longer matches the server-authorized Besu configuration. Preserve any unresolved request for review.')
 if(!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(body.amount)||units(body.amount,2)<=0n)
  throw new Error('Enter a positive simulated USD amount with at most two decimal places')
 if(!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(s.tokenAmount)||units(s.tokenAmount,6)<=0n)
  throw new Error('Enter a positive DEMOUSD amount with at most six decimal places')
 if(!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(i.maximumFee)||(!replay&&units(i.maximumFee,2)>units(o.maximumFeeUsd,2)))
  throw new Error('Enter a nonnegative USD fee cap within the current customer policy')
 const date=Date.parse(i.deliverBy)
 if(!Number.isFinite(date)||new Date(date).toISOString().replace('.000Z','Z')!==i.deliverBy.replace('.000Z','Z')||(!replay&&date<=now))
  throw new Error('Enter a future UTC ISO 8601 delivery deadline')
 if(!['LOWEST_COST','MEET_DEADLINE'].includes(i.priority))throw new Error('Unsupported routing priority')
}
