// Offline verification of committed measurements. Re-executes all model SQL.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {checker,loadRows,label,groups,asLines} from './data.mjs'
import {counter} from './window.mjs'

const from=process.argv[2]??fileURLToPath(new URL('../../docs/long/',import.meta.url))
const json=name=>JSON.parse(readFileSync(resolve(from,name+'.json'),'utf8'))
const rows=loadRows(process.env.FP_BCD)
const check=checker(rows)
const data=groups(rows).map(asLines)
const t=counter(process.env.FP_TOKENIZER)
try {await t.fill(data)} finally {t.close()}
const rawTokens=data.reduce((sum,chunk)=>sum+t.len(chunk),0)
const revised=rows.filter(r=>label(r,17002)!==label(r,18000)).length
assert.ok(revised>0 && rawTokens>200000)
const summaries=[]
for(const name of ['off','local','balanced','balanced-jev']){
  const r=json(name)
  assert.equal(r.done,true)
  assert.equal(r.dry,false)
  assert.equal(r.cap,200000)
  assert.equal(r.stats.length,14)
  assert.equal(r.rawTokens,rawTokens)
  assert.equal(r.rawIntact,data.length)
  assert.equal(r.revisedRows,revised)
  assert.equal(r.reloaded,true)
  assert.equal(r.summaryCount,1)
  assert.ok(r.manual.after<r.manual.before)
  assert.deepEqual(r.sql.map(s=>s.safari),[17002,18000,18000,18000])
  assert.equal(r.checks.length,9)
  assert.equal(r.lookups.length,3)
  for(const request of r.stats){
    assert.ok(request.input+r.outputBudget<=r.cap && request.output<=r.outputBudget)
  }
  for(const submission of r.sql){
    const result=check(submission.query,submission.safari)
    assert.equal(result.errors,submission.errors)
    assert.equal(result.digest,submission.digest)
  }
  const score=items=>items.filter(q=>q.versions&&q.verdict).length
  summaries.push({name,checks:score(r.checks),recall:score(r.lookups),
    peak:Math.max(...r.stats.map(s=>s.input)),sum:r.stats.reduce((n,s)=>n+s.input,0),
    outputs:r.stats.reduce((n,s)=>n+s.output,0),errors:r.sql.at(-1).errors,
    jev:r.judgments.length})
}
const receipt=json('receipt')
assert.equal(receipt.rawTokens,rawTokens)
assert.equal(receipt.toolMessagesRemaining,0)
assert.ok(receipt.correct && receipt.calls.some(call=>call.found && call.seq===receipt.mark))
assert.deepEqual(receipt.expected,rows.find(row=>row[0]===receipt.target).slice(4))
console.log('Rows',rows.length,'Changed',revised,'Tokens',rawTokens)
console.table(summaries)
