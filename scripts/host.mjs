import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import * as plugin from '../src/index.js'

const root = resolve(process.env.FP_DSH_MODULES ?? 'node_modules','@deepseek-ai')
const load = id=>import(pathToFileURL(join(root,id,'lib','index.js')))
const {Context} = await load('cordis')
const {ArraySessionData} = await load('dsh-session-data')
const {Session, validateSessionLog} = await load('dsh-session-store')
const {buildSessionHeader} = await load('dsh-session')
const {createAssistantMessage,createToolResultMessage,createUserMessage} = await load('dsh-llm')
const {TokenMeter} = await load('dsh-token-meter')
const {ToolResultPruner} = await load('dsh-compaction-tool-result-pruner')
const {default:Tools} = await load('dsh-tools')
const header = buildSessionHeader('fp-integration')
const sessionFrom = (events=[],mode='create')=>Session.fromData(
  new ArraySessionData({header,inheritedEventCount:0,events:events.slice()}),{mode})
const toolResult = (session,text,i=1) => {
  const position={turn:i,step:1}
  session.append('turn/start',{turn:i})
  session.append('step/start',position)
  const callId='fp-'+i
  const call={type:'tool-call',id:callId,name:'read',arguments:JSON.stringify({file_path:'sample-'+i+'.txt'})}
  session.append('assistant/message',{...position,stream:[],message:createAssistantMessage({
    content:[call],source:{provider:'fixture',model:'test'}})},{surfaceOp:'append'})
  const ref=session.append('tool/call',{...position,callId,name:call.name,arguments:call.arguments})
  const result=session.append('tool/result',{...position,message:createToolResultMessage({
    content:[{type:'text',text}],callId,isError:false})},{surfaceOp:'append',sourceEventSeqs:[ref.seq]})
  session.append('step/end',position)
  session.append('turn/end',{turn:i,reason:{kind:'completed'}})
  return result
}
const meter = Object.create(TokenMeter.prototype)
export function nativePrune(text){
  const ctx=new Context()
  ctx.provide('tokenMeter',meter)
  const pruner=new ToolResultPruner(ctx)
  const session=sessionFrom()
  toolResult(session,text)
  pruner.pruneSession(session)
  return session.deriveMessages().at(-1).content[0].text
}
export async function check() {
  console.log('DSH',JSON.parse(readFileSync(join(root,'dsh-session-store','package.json'))).version)
  const ctx=new Context()
  ctx.provide('tokenMeter',meter)
  ctx.provide('systemPrompt',{tools(){}})
  ctx.provide('credentials',{resolve:async ref => {
    assert.match(ref,/^FLOWER_PRESS_JEV_/)
    return {value:'dsh-fixture',source:'file'}
  }})
  const tools = new Tools(ctx)
  const entry=process.env.FP_ENTRY ? await import(pathToFileURL(resolve(process.env.FP_ENTRY))) : plugin
  if (process.env.FP_ENTRY) {
    const {bundlePatchPaths, loadOverlayPatches, composeEntries,evaluatePluginCompatibility} = await load('dsh-app-boot')
    const dir=resolve(process.env.FP_ENTRY,'../..')
    const pkg=JSON.parse(readFileSync(join(dir,'package.json')))
    assert.equal(evaluatePluginCompatibility(pkg,{},'0.3.0-rc.5'),undefined)
    const patches=bundlePatchPaths(dir,pkg.dsh.bundle).flatMap(file=>loadOverlayPatches('dsh',file))
    assert.equal(composeEntries([patches])[0].name,pkg.name)
  }
  const {Loader} = await load('cordis-plugin-loader')
  const loader = new Loader(ctx)
  loader.builtins.flower = entry
  // The Loader installs its entry isolation hooks in a child fiber.
  await new Promise(resolve=>setImmediate(resolve))
  const name='cordis:flower'
  const id='flower-press'
  await loader.root.create({id,name,config:{mode:'balanced',jev:'off'}})
  await loader.await()
  const row=loader.store[id]
  const fiber=row.fiber
  const configure=async (mode,fields={})=>{
    await row.update({config:{mode,jev:'off',...fields}})
    assert.equal(row.fiber,fiber,'live edits must not remount the plugin')
    assert.equal(fiber.effectiveConfig.mode.get(),mode)
    assert.equal(!!tools.registrations.get('flower_read'),['local','balanced'].includes(mode))
  }
  const reader=tools.registrations.get('flower_read')
  assert.ok(reader, 'tool registration')
  const {assertObjectJsonSchema} = await load('dsh-tools')
  assertObjectJsonSchema(reader.parameters)
  const s=sessionFrom()
  const text='progress 1/9\n'.repeat(600)+'orchid module = azul-381\n'+'progress 3/9\n'.repeat(600)
  const result=toolResult(s,text)
  toolResult(s,'recent',2)
  toolResult(s,'recent',3)
  const query=async (session,body)=>{
    const messages=[createUserMessage({source:{kind:'user'},content:[{type:'text',text:body}]})]
    const d=await ctx.waterfall('agent/pre-step',{agent:{session},messages,signal:new AbortController().signal},
      async()=>({kind:'enter',messages}))
    assert.deepEqual(d.messages,messages)
  }
  await query(s,'Review tests')
  const first = s.deriveMessages().filter(m=>m.role==='tool')[0]
  assert.match(first.content[0].text,/Flower Press/)
  assert.doesNotMatch(first.content[0].text,/azul-381/)
  const events=await s.readEvents()
  validateSessionLog(header,events,0)
  const restored=sessionFrom(events,'restore')
  await query(restored,'Which orchid module?')
  const after=restored.deriveMessages().filter(m=>m.role==='tool')
  assert.equal(after.length,3)
  assert.match(after[0].content[0].text,/azul-381/)
  assert.equal(after[0].toolCallId, result.data.message.toolCallId)
  const end=restored.seq
  await query(restored,'Which orchid module?')
  assert.equal(restored.seq,end,'same recall must not grow the log')
  const exec={agent:{session:restored}}
  const part=await reader.execute({seq:result.seq,offset:7700},exec)
  assert.equal(JSON.parse(part).text,text.slice(7700,10900))
  assert.equal((await restored.readEvents())[result.seq].data.message.content[0].text,text)
  validateSessionLog(header,await restored.readEvents(),0)
  assert.ok(nativePrune(text).includes('middle pruned'))
  const fresh = sessionFrom()
  toolResult(fresh,text)
  toolResult(fresh,'recent',2)
  const before=fresh.seq
  for (const [mode, fields] of [['off',{recent:1}],['shadow',{recent:1}],['local',{recent:2}],
    ['balanced',{recent:1,minChars:25000}]]) {
    await configure(mode,fields)
    await query(fresh,'Review tests')
    assert.equal(fresh.seq,before)
  }
  await configure('balanced',{recent:1})
  await query(fresh,'Review tests')
  assert.equal(fresh.seq,before+2)
  await configure('balanced',{recent:1,minChars:25000})
  await query(fresh,'Which orchid module?')
  assert.match(fresh.deriveMessages().filter(m=>m.role==='tool')[0].content[0].text,/azul-381/)
  assert.equal(JSON.parse(await tools.registrations.get('flower_read').execute({seq:result.seq},exec)).text,text.slice(0,3200))
  validateSessionLog(header,await fresh.readEvents(),0)
  // Exercise the credential service, live tool registration and cancellation
  // together without sending prompts or credentials to an external service.
  const fetchBefore=globalThis.fetch
  let request
  globalThis.fetch=async (url,options)=>{
    request={url:url.href,auth:options.headers.Authorization,signal:options.signal}
    return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason)))
  }
  try {
    await configure('balanced',{recent:1,jev:'dsh',jevUrl:'https://example.invalid/v1'})
    const pending=sessionFrom()
    toolResult(pending,text)
    toolResult(pending,'latest',2)
    const start=pending.seq
    const work=query(pending,'Which orchid module?')
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(request?.url,'https://example.invalid/v1/systemone')
    assert.equal(request.auth,'Bearer dsh-fixture')
    await configure('off')
    await work
    assert.equal(request.signal.aborted,true)
    assert.equal(pending.seq,start,'an in-flight step cannot write after pause')
    await configure('balanced',{interval:2,recent:1})
    for (const result of (await pending.readEvents()).filter(e=>e.type==='tool/result'))
      ctx.emit('session/event',pending,result)
    await ctx.waterfall('agent/pre-step',{agent:{session:pending}},async()=>({kind:'enter',messages:[]}))
    assert.equal(pending.seq,start+2,'the new autonomous interval applies to the next tool batch')
  } finally { globalThis.fetch=fetchBefore }
  await fiber.dispose()
  assert.ok(!tools.registrations.get('flower_read'))
  console.log('PASS Cordis, live configuration, registration, pre-step, batch replacement, replay, exact page, DSH pruner')
}
export { sessionFrom, toolResult, meter, createUserMessage, Context, Tools, load }
if (import.meta.url===pathToFileURL(process.argv[1]).href) await check()
