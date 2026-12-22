import {test} from 'node:test'
import assert from 'node:assert/strict'
import validation from '../validate.cjs'
test('validation plan contains only dependency, unit/build and disposable database checks',()=>{const plan=validation.main(['--plan']);assert.equal(plan.financialOperations,false);assert.equal(plan.retainedStateChanged,false);assert.equal(plan.commands.length,9);assert.deepEqual(plan.commands[1],['npm',['--prefix','infrastructure/besu','test']]);assert.equal(plan.commands.some(([cmd,args])=>cmd.includes('setup.cjs')||args.includes('start')||args.includes('deploy')),false);assert.throws(()=>validation.main(['reset']),/USAGE/)})
test('report verification requires explicit test and zero-result attributes',()=>{assert.deepEqual(validation.counts('<testsuite tests="5" failures="0" errors="0" skipped="0">'),{tests:5,failures:0,errors:0,skipped:0});assert.throws(()=>validation.counts('<testsuite tests="5">'));assert.throws(()=>validation.counts('<not-a-test/>'))})


test('managed plan reuses frontend validation but retains contract and all database gates',()=>{
 const plan=validation.main(['--plan','--managed']);
 assert.equal(plan.commands.length,6);
 assert.deepEqual(plan.commands[1],['npm',['--prefix','infrastructure/besu','test']]);
 assert.equal(plan.commands.some(([,args])=>args.includes('frontend')),false);
 const java=plan.commands.at(-1)[1];
 assert.ok(java.some(arg=>arg.includes('AwsIssuerSigningServiceTest')));assert.ok(java.some(arg=>arg.includes('Issuer*Test')));
 const integration=java.find(arg=>arg.startsWith('-Dit.test='));
 for(const name of ['IssuerCustomerSetupIT','IssuancePersistenceIT','IssuerLedgerPersistenceIT','IssuerScreeningPersistenceIT','IssuerRefundReconciliationIT','BesuCancellationPersistenceIT','BesuLiquidityPersistenceIT','BesuCancellationAccountingPersistenceIT'])assert.ok(integration.includes(name));
 assert.throws(()=>validation.main(['--managed','--managed']),/USAGE/);
})
