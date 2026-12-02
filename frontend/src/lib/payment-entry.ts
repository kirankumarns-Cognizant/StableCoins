/** Deployment display metadata only: never grants authority or changes a backend adapter. */
export type LegacyPaymentMode='REAL_TESTNET'|'MOCK'|'UNAVAILABLE'
export const paymentChoices=[
 {path:'/payments/new-testnet',label:'New public testnet payment',description:'Base Sepolia · Real transaction using test USDC',mode:'REAL_TESTNET'},
 {path:'/payments/new-simulated',label:'New simulated payment',description:'MOCK · No blockchain transaction',mode:'MOCK'},
 {path:'/payments/new-besu',label:'New private Besu payment',description:'Private network · Real DEMOUSD transaction',mode:'PRIVATE_DEMO'},
] as const
export function checkedLegacyMode(value:unknown,chainId:number):LegacyPaymentMode {
 if(value==='MOCK')return 'MOCK'
 return value==='REAL_TESTNET'&&[84532,11155111].includes(chainId)?'REAL_TESTNET':'UNAVAILABLE'
}
export function publicNetworkName(chainId:number){return chainId===84532?'Base Sepolia':chainId===11155111?'Ethereum Sepolia':'Unconfigured public network'}
export function legacyEntry(page:string,configured:LegacyPaymentMode){
 if(page==='/payments/new')return configured
 if(page==='/payments/new-testnet')return 'REAL_TESTNET'
 if(page==='/payments/new-simulated')return 'MOCK'
 return null
}
