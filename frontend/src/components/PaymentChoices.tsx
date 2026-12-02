import type {ReactNode} from 'react'
import {Badge,Card} from './common'
import {legacyEntry,paymentChoices,publicNetworkName} from '../lib/payment-entry'
import type {LegacyPaymentMode} from '../lib/payment-entry'

export function PaymentChoices({page,mode,chainId=84532}:{page:string;mode:LegacyPaymentMode;chainId?:number}){
 return <>{paymentChoices.map(choice=><a key={choice.path} className={'payment-choice'+(page===choice.path||page==='/payments/new'&&choice.mode===mode?' selected':'')} href={'#'+choice.path} aria-current={page===choice.path?'page':undefined}><span>{choice.label}</span><small>{choice.mode==='REAL_TESTNET'?choice.description.replace('Base Sepolia',publicNetworkName(chainId)):choice.description}</small>{choice.mode!=='PRIVATE_DEMO'&&choice.mode!==mode&&<small className="mode-availability">Unavailable in this deployment</small>}</a>)}</>
}

export function LegacyPaymentEntry({page,mode,children,chainId=84532}:{page:string;mode:LegacyPaymentMode;children:ReactNode;chainId?:number}){
 const selected=legacyEntry(page,mode)
 const network=publicNetworkName(chainId)
 if(!selected||selected==='UNAVAILABLE'||selected!==mode)return <Card title="Payment mode unavailable"><p>{mode==='UNAVAILABLE'?'The deployment has not supplied a supported payment-mode configuration. Creation is unavailable.':`This deployment is configured for ${mode==='MOCK'?'simulated payments':network+' public testnet payments'}. The selected flow is unavailable.`}</p><p>These choices do not switch the backend mode. Concurrent public testnet and MOCK execution is not enabled. No payment has been submitted from this screen.</p></Card>
 return <><div className="notice"><Badge>{mode==='MOCK'?'MOCK — SIMULATED':'PUBLIC TESTNET — '+network.toUpperCase()}</Badge><p>{mode==='MOCK'?'MOCK · No blockchain transaction':network+' · Real transaction using test USDC'}</p><p>This is the configured deployment mode. Recorded execution evidence confirms the actual outcome. Choosing a supplier does not change the mode. Fiat funding and compliance remain simulated.</p></div>{children}</>
}
