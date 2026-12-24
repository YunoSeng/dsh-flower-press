// Independent test: does a model use the DSH read-back tool when the original
// cards are no longer in the context? The caller supplies a saved receipt ID.
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {load,sessionFrom,toolResult,Context,Tools,createUserMessage,meter as heuristic} from '../host.mjs'
import {asLines,loadRows,groups} from './data.mjs'
import {wire,counter,price,packed,cap,checkedCall,outputBudget} from './window.mjs'
import * as plugin from '../../src/index.js'

const {FP_MAIN_URL:base,FP_MAIN_KEY:key,FP_TOKENIZER,FP_BCD}=process.env
const model='deepseek-v4.1-flash-1214'
assert.ok(key && new URL(base).protocol==='https:')
process.env.FP_ENABLE_JEV='0'
const batches=groups(loadRows(FP_BCD))
const {BasicCompactionEngine}=await load('dsh-compaction-basic')
const {validateSessionLog}=await load('dsh-session-store')
const tok=counter(FP_TOKENIZER)
const stats=[]
const request=(messages,kind,tools)=>checkedCall({messages,kind,tok,model,base,key,stats,tools})
const meter=price(heuristic,tok)
const ctx=new Context()
const signal=new AbortController().signal
const agent={session:sessionFrom(),runMaintenance:fn=>fn(signal)}
const config={provider:'benchmark',model,maxTokens:outputBudget}
ctx.provide('llm',{async *stream({messages}){
  const text=await request(messages.map(wire),'summary')
  yield {type:'text-delta',index:0,text}
  yield {type:'finish',reason:{kind:'stop'}}
}})
ctx.provide('sessionProjections',{register:()=>({stateOf:()=>null})})
ctx.provide('tokenMeter',meter)
ctx.provide('sessions',{flush:async()=>{}})
ctx.provide('systemPrompt',{tools(){}})
const tools=new Tools(ctx)
const engine=new BasicCompactionEngine(ctx,{auto:false,maxTokens:outputBudget})
ctx.plugin(plugin,{mode:'balanced',jev:'off'})
await new Promise(resolve=>setImmediate(resolve))
const reader=tools.registrations.get('flower_read')
const declaration={type:'function',function:{name:reader.name,description:reader.description,parameters:reader.parameters}}
async function run(){
  const s=agent.session
  s.requestHeader=()=>({config})
  s.toolHistory=()=>[]
  s.append('request/header',{header:{config},reason:'initial'})
  s.append('user/message',createUserMessage({source:{kind:'user'},content:[{type:'text',
    text:'Review the nine browser support reports. When creating a checkpoint, keep it under 180 words. Record the dataset, fields and next step. No tables in the checkpoint.'}]}),{surfaceOp:'append'})
  const refresh=async()=>{
    const messages=[createUserMessage({source:{kind:'user'},content:[{type:'text',text:'Continue reviewing browser compatibility.'}]})]
    const choice=await ctx.waterfall('agent/pre-step',{agent,signal,messages},async()=>({kind:'enter',messages}))
    for(const msg of choice.messages) s.append('user/message',msg,{surfaceOp:'append'})
  }
  const files=batches.map(asLines)
  await tok.fill(files)
  const receipts=[]
  let peak=0
  for(const [i,file] of files.entries()){
    await refresh()
    receipts.push(toolResult(s,file,i+1).seq)
    await tok.fill(s.deriveMessages().map(packed))
    const current=meter.measure(s).totalTokens
    assert.ok(current+outputBudget<=cap)
    peak=Math.max(peak,current)
  }
  await refresh()
  const mark=receipts[0]
  assert.ok(s.deriveMessages().some(m=>m.content[0].text?.startsWith('[Flower Press #'+mark+' ')))
  await tok.fill(s.deriveMessages().map(packed))
  const before=meter.measure(s).totalTokens
  await engine.compactNow(agent,signal)
  const events=await s.readEvents()
  validateSessionLog(s.header,events,0)
  agent.session=sessionFrom(events,'restore')
  const messages=agent.session.deriveMessages().map(wire)
  const target=batches[0].find(row=>row[0]==='html.elements.a.text_fragments')
  const evidence=asLines([target]).split('\n')[1]
  assert.ok(!messages.some(m=>m.content.includes(target[0])||m.role==='tool'))
  messages.push({role:'user',content:'我记下了第一份报告的 Flower Press #'+mark+'。请在原文中核实 '+target[0]+' 的三个版本号，按 Chrome、Firefox、Safari 次序。不要猜。只返回形如 [整数,整数,整数] 的 JSON 数组。如果没有证据返回 []。'})
  const calls=[]
  let correct=false
  for(let i=0;i<5;i++){
    const reply=await request(messages,'agent-'+(i+1),[declaration])
    if(!reply.tool_calls?.length){
      try{correct=JSON.stringify(JSON.parse(reply.content))===JSON.stringify(target.slice(4))}catch{}
      break
    }
    messages.push({role:'assistant',content:reply.content||'',tool_calls:reply.tool_calls})
    for(const c of reply.tool_calls){
      assert.equal(c.function.name,reader.name)
      assert.ok(calls.length<6)
      const {seq,offset=0,limit=3200}=JSON.parse(c.function.arguments)
      assert.ok([seq,offset,limit].every(Number.isSafeInteger))
      const raw=await reader.execute({seq,offset,limit},{agent})
      calls.push({seq,offset,limit,found:raw.includes(evidence)})
      messages.push({role:'tool',tool_call_id:c.id,content:raw})
    }
  }
  const report={model,cap,rawTokens:files.reduce((n,f)=>n+tok.len(f),0),peak,before,mark,
    toolMessagesRemaining:agent.session.deriveMessages().filter(m=>m.role==='tool').length,
    target:target[0],expected:target.slice(4),stats,calls,correct}
  mkdirSync('.reports',{recursive:true})
  writeFileSync('.reports/receipt.json',JSON.stringify(report,null,2)+'\n')
  console.log('Tool calls:',calls.length,'evidence:',calls.some(c=>c.found),'answer correct:',correct)
}
try{await run()}finally{tok.close()}
