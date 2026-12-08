import {test} from 'node:test'
import assert from 'node:assert/strict'
import validation from '../validate.cjs'
test('validation plan contains only dependency, unit/build and disposable database checks',()=>{const plan=validation.main(['--plan']);assert.equal(plan.financialOperations,false);assert.equal(plan.retainedStateChanged,false);assert.equal(plan.commands.length,8);assert.equal(plan.commands.some(([cmd,args])=>cmd.includes('setup.cjs')||args.includes('start')||args.includes('deploy')),false);assert.throws(()=>validation.main(['reset']),/USAGE/)})
test('report verification requires explicit test and zero-result attributes',()=>{assert.deepEqual(validation.counts('<testsuite tests="5" failures="0" errors="0" skipped="0">'),{tests:5,failures:0,errors:0,skipped:0});assert.throws(()=>validation.counts('<testsuite tests="5">'));assert.throws(()=>validation.counts('<not-a-test/>'))})
