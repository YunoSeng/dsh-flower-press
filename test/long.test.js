import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {checkedCall,cap,outputBudget} from '../scripts/long/window.mjs'
import {press} from '../src/press.js'

test('the getting-started example keeps the exact key line and visibly folds progress',()=>{
  const lines=Array.from({length:800},(_,i)=>i===399?'module=iris build=R17':'progress '+(i+1)+'/800')
  const text=lines.join('\n')
  assert.equal(readFileSync(new URL('../docs/demo/build.txt',import.meta.url),'utf8')
    .replaceAll('\r\n','\n').trimEnd(),text)
  assert.ok(text.length>=8192)
  const compressed=press(text,7,'local')
  assert.ok(compressed.preview.includes('module=iris build=R17'))
  assert.ok(compressed.preview.length<text.length/5)
  assert.ok(compressed.preview.includes('[Flower Press #7'))
})

test('long task request guard includes output and extra framing space',async()=>{
  const params={dry:true,fixture:'ok',messages:[]}
  const tokenizer=n=>({fill:async()=>{},len:()=>n})
  const allowed=cap-outputBudget-2048
  assert.equal(await checkedCall({...params,tok:tokenizer(allowed)}),'ok')
  await assert.rejects(checkedCall({...params,tok:tokenizer(allowed+1)}),/200K guard/)
})

test('the published comparison includes all four completed runs and real summary calls',()=>{
  for(const name of ['off','local','balanced','balanced-jev']){
    const r=JSON.parse(readFileSync(new URL('../docs/long/'+name+'.json',import.meta.url)))
    assert.equal(r.dry,false)
    assert.equal(r.done,true)
    assert.equal(r.rawTokens,234516)
    assert.equal(r.cap,cap)
    assert.equal(r.rows,7992)
    assert.equal(r.rawIntact,9)
    assert.equal(r.stats.filter(s=>s.kind==='summary').length,1)
    assert.ok(r.stats.every(s=>s.input>0 && s.input+s.output<=cap))
    assert.equal(r.sql.at(-1).errors,0)
  }
})
