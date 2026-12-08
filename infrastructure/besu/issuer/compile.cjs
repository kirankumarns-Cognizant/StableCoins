'use strict';
const fs=require('node:fs'),path=require('node:path'),solc=require('solc');
function compile(){
 const source=fs.readFileSync(path.join(__dirname,'../contracts/BesuIssuerUSD.sol'),'utf8');
 const input={language:'Solidity',sources:{'BesuIssuerUSD.sol':{content:source}},settings:{optimizer:{enabled:true,runs:200},evmVersion:'london',outputSelection:{'*':{'':['ast'],'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}}};
 const output=JSON.parse(solc.compile(JSON.stringify(input),{import(name){
  if(!name.startsWith('@openzeppelin/contracts/')||name.includes('..'))return {error:'IMPORT_FORBIDDEN'};
  return {contents:fs.readFileSync(path.join(__dirname,'node_modules',name),'utf8')};
 }}));
 if(output.errors?.some(e=>e.severity==='error'))throw Error('ISSUER_CONTRACT_COMPILATION_FAILED');
 const c=output.contracts['BesuIssuerUSD.sol'].BesuIssuerUSD;
 return {schemaVersion:1,compiler:solc.version(),library:'@openzeppelin/contracts@5.4.0',evmVersion:'london',abi:c.abi,bytecode:'0x'+c.evm.bytecode.object,runtimeCodeTemplate:'0x'+c.evm.deployedBytecode.object,immutableReferences:c.evm.deployedBytecode.immutableReferences,immutableNames:Object.fromEntries(output.sources['BesuIssuerUSD.sol'].ast.nodes.find(n=>n.nodeType==='ContractDefinition'&&n.name==='BesuIssuerUSD').nodes.filter(n=>n.nodeType==='VariableDeclaration'&&n.mutability==='immutable').map(n=>[String(n.id),n.name]))};
}
// Runtime contains immutable limit values: pin actual eth_getCode after deployment.
function runtimeCode(artifact,limits){let code=artifact.runtimeCodeTemplate.slice(2);for(const [id,refs] of Object.entries(artifact.immutableReferences)){const value=limits[artifact.immutableNames[id]];if(typeof value!=='bigint'||value<0n)throw Error('ISSUER_IMMUTABLE_VALUE_REQUIRED');for(const ref of refs){const encoded=value.toString(16).padStart(ref.length*2,'0');if(encoded.length!==ref.length*2)throw Error('ISSUER_IMMUTABLE_OVERFLOW');code=code.slice(0,ref.start*2)+encoded+code.slice((ref.start+ref.length)*2);}}return '0x'+code;}
module.exports={compile,runtimeCode};
if(require.main===module){const dir=path.resolve(__dirname,'../../../.local/issuer-build');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'BesuIssuerUSD.json'),JSON.stringify(compile(),null,2)+'\n');console.log('ISSUER_COMPILED_NO_DEPLOYMENT');}
