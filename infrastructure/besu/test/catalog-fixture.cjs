'use strict';
module.exports={
 customer:'11111111-1111-1111-1111-111111111111',
 manifest:()=>({networkId:'besu-local',chainId:20261125,classification:'PRIVATE_DEMO',feeModel:'EXECUTION_ONLY',gasAsset:'BESU_GAS',
 genesisHash:'0x'+'a'.repeat(64),treasury:'0x'+'1'.repeat(40),beneficiary:'0x'+'2'.repeat(40),
 validators:[3,4,5,6].map(i=>'0x'+String(i).repeat(40)),token:{contract:'0x'+'7'.repeat(40),codeHash:'0x'+'b'.repeat(64),symbol:'DEMOUSD',decimals:6}}),
 snapshot:()=>({customerId:'11111111-1111-1111-1111-111111111111',actorId:'fictional-operator',
 policy:{version:'public-demo-v1',allowedOutcomes:['USDC_WALLET','SIMULATED_BANK_USD'],
 allowedProviderIds:['SIMULATED-PROVIDER-A','SIMULATED-PROVIDER-B'],maximumFeeUsd:'50.00',requiredApprovals:2}})
};
