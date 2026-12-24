import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {Config, ranker, snapshot} from '../src/config.js'
import {destination, endpointParts, limits} from '../src/preferences.js'
import {addressOf, changes} from '../client/form.js'

const defaults = snapshot(Config({mode:'local',stats:false,jev:'off'}))
const api = 'https://example.invalid/v1'
const settings = {...defaults, mode:'balanced', jev:'dsh', jevUrl:api, jevModel:'demo-judge'}
const legacy = {FP_ENABLE_JEV:'1', FP_JEV_URL:'https://legacy.invalid/v1', FP_JEV_KEY:'legacy'}

test('the host exposes only live, bounded preferences and no credential field',()=>{
  assert.deepEqual(defaults, {mode:'local',recent:2,interval:6,minChars:8192,stats:false,
    jev:'off',jevUrl:'',jevModel:'jev-latest',jevTimeout:3500})
  for(const field of Object.values(Config.dict)) assert.equal(field.meta.volatile,true)
  for(const [name,[min,max]] of Object.entries(limits)){
    for(const value of [min,max]) assert.equal(snapshot(Config({[name]:value}))[name],value)
    for(const value of [min-1,max+1,min+0.5]) assert.throws(()=>Config({[name]:value}))
  }
  for (const bad of [{mode:'random'},{jev:'yes'},{jevUrl:'http://example.invalid'},{jevModel:'a b'}])
    assert.throws(()=>Config(bad))
})

test('staged edits are minimal, revision checked, resettable and never include a key',()=>{
  const state={value:defaults,base:defaults,user:{},revision:3}
  const draft={revision:3,values:{...defaults,mode:'balanced',recent:'5'}}
  assert.deepEqual(changes(state,draft).ops,[{op:'set',path:['mode'],value:'balanced'},{op:'set',path:['recent'],value:5}])
  assert.ok(changes({...state,revision:4},draft).error)
  for(const recent of ['','1.5','20']) assert.ok(changes(state,{...draft,values:{...draft.values,recent}}).error)
  const reset = changes({...state,user:{stats:false,mode:'local'}},{revision:3,values:defaults,reset:true})
  assert.deepEqual(reset.ops,[{op:'unset',path:['mode']},{op:'unset',path:['stats']}])
  const typed={...settings,jevUrl:api+'/',jevModel:' demo-judge '}
  const ops=changes(state,{revision:3,values:typed}).ops
  assert.deepEqual(ops.map(op=>op.value),['balanced','dsh',api,'demo-judge'])
  assert.deepEqual(changes(state,{revision:3,values:{...typed,mode:'local',jev:'off',jevTimeout:''}}).ops,[])
})

test('credential references are endpoint-specific and cannot select arbitrary DSH keys',()=>{
  assert.equal(destination(api+'///').ref,destination(api).ref)
  for(const other of ['https://another.invalid/v1','https://example.invalid/v2','https://example.invalid:555/v1'])
    assert.notEqual(destination(api).ref,destination(other).ref)
  assert.match(destination(api).ref,/^FLOWER_PRESS_JEV_[0-9a-f]+$/)
  for(const bad of ['','file:///tmp','http://example.invalid','https://user:pass@example.invalid',api+'?x=1',
    api+'#fragment',api+'/systemone',api+'\\test','https://']) assert.throws(()=>destination(bad))
})

test('the optional port updates the URL without changing the host or the version path',()=>{
  const parts=endpointParts(api)
  assert.equal(parts.port,'')
  const explicit=parts.withPort('8443')
  assert.equal(explicit,'https://example.invalid:8443/v1')
  assert.equal(endpointParts(explicit).port,'8443')
  assert.equal(endpointParts(explicit).withPort(''),api)
  assert.equal(endpointParts('http://[::1]:8000/jev/v1').withPort('9100'),'http://[::1]:9100/jev/v1')
  assert.equal(addressOf(explicit+'/systemone/').base,explicit)
  assert.equal(addressOf(parts.withPort('443')).ref,destination(api).ref)
  assert.notEqual(addressOf(explicit).ref,destination(api).ref)
  const state={value:settings,base:defaults,user:settings,revision:1}
  const edit=jevUrl=>changes(state,{revision:1,values:{...settings,jevUrl}})
  assert.deepEqual(edit(explicit+'/systemone').ops,[{op:'set',path:['jevUrl'],value:explicit}])
  for (const port of ['0','65536','-5','1.5','1e2','abc']) {
    assert.match(edit(parts.withPort(port)).error,/端口/)
    assert.throws(()=>destination(parts.withPort(port)))
  }
  for (const port of ['1','65535']) assert.equal(edit(parts.withPort(port)).error,undefined)
})

test('plain HTTP is restricted to explicit loopback addresses',()=>{
  for(const host of ['localhost','127.0.0.1','[::1]']) {
    const jevUrl='http://'+host+':8080/api/v1'
    assert.equal(snapshot(Config({jevUrl})).jevUrl,jevUrl)
    assert.equal(destination(jevUrl).base,jevUrl)
  }
  for(const host of ['example.invalid','localhost.example.invalid','127.0.0.1.example.invalid','127.0.0.1@other.invalid',
    '192.168.0.1','0.0.0.0','[::]','127.1','[::1]@other.invalid']){
    const jevUrl='http://'+host+':8080/v1'
    assert.throws(()=>Config({jevUrl}))
    assert.throws(()=>destination(jevUrl))
  }
})

test('two real loopback ports receive only their own Jev credentials, never the main model key',async t=>{
  const calls=[]
  async function endpoint(){
    const server=createServer(async (request,response)=>{
      let body=''
      for await (const chunk of request) body+=chunk
      calls.push([request.socket.localPort,request.url,request.headers.authorization,JSON.parse(body).model])
      response.writeHead(200,{'Content-Type':'application/json'})
      response.end(JSON.stringify({answers:{q0:{noul:0.91}}}))
    })
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    t.after(()=>new Promise(resolve=>server.close(resolve)))
    return server.address().port
  }
  const a=await endpoint(), b=await endpoint()
  const url=port=>'http://127.0.0.1:'+port+'/judge/v1'
  const keys=new Map([[destination(url(a)).ref,'first']])
  const provider=()=>({resolve:async ref=>({value:keys.get(ref),source:'file'})})
  const env={...legacy,FP_MAIN_URL:url(a), FP_MAIN_KEY:'main-only'}
  const request=port=>ranker({...settings,jevUrl:url(port)},provider,env)('question',['snippet'])
  assert.deepEqual((await request(a)).scores,[0.91])
  await assert.rejects(request(b),/Missing DSH credential/)
  assert.equal(calls.length,1)
  keys.set(destination(url(b)).ref,'second')
  await request(b)
  assert.deepEqual(calls,[[a,'/judge/v1/systemone','Bearer first','demo-judge'],
    [b,'/judge/v1/systemone','Bearer second','demo-judge']])
})

test('DSH keys rotate per request, never use project fallbacks and never redirect legacy keys',async()=>{
  let value='fixture-1', source='file'
  const credential=()=>({resolve:async ref=>{
    assert.equal(ref,destination(api).ref)
    return {value,source}
  }})
  const calls=[]
  const send=async(url,options)=>{
    calls.push([url.href,options.headers.Authorization,JSON.parse(options.body).model])
    return Response.json({answers:{q0:{noul:0.91}}})
  }
  const judge=ranker(settings,credential,legacy,send)
  await judge('question',['fixture'])
  value='fixture-2'
  await judge('question',['fixture'])
  source='env'
  await assert.rejects(judge('question',['fixture']))
  await assert.rejects(ranker(settings,()=>undefined,legacy,send)('question',['fixture']))
  await ranker({...settings,jev:'env'},credential,legacy,send)('question',['fixture'])
  assert.deepEqual(calls,[[api+'/systemone','Bearer fixture-1','demo-judge'],
    [api+'/systemone','Bearer fixture-2','demo-judge'],[legacy.FP_JEV_URL+'/systemone','Bearer legacy','jev-latest']])
  for(const overrides of [{mode:'shadow'},{mode:'off'},{jev:'off'}])
    assert.equal(ranker({...settings,...overrides},credential,legacy,send),undefined)
})

test('disabling the judge during credential lookup cancels the outgoing request',async()=>{
  const cancel=new AbortController()
  let sent=false
  const judge=ranker(settings,()=>({resolve:async()=>({value:'fixture',source:'file'})}),legacy,()=>{sent=true})
  const pending=judge('question',['fixture'],cancel.signal)
  cancel.abort()
  await assert.rejects(pending,{name:'AbortError'})
  assert.equal(sent,false)
})

test('the distributed DSH client loads shared React and registers the settings section and icon',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))
  let module
  const js=readFileSync(new URL('../'+pkg.exports['./client'],import.meta.url),'utf8')
  vm.runInNewContext(js,{window:{__ModuleLoader__:{load:record=>{module=record}}}})
  assert.equal(module.id,pkg.name)
  const imports=[]
  const client=module.factory(spec=>{imports.push(spec);return {}})
  assert.deepEqual(imports,['react','@deepseek-ai/dsh-client-ui-primitives/client'])
  const pages=[]
  client.apply({configForms:{get:id=>{assert.equal(id,'flower-press');return {}}}, remote:{credentials:{}},
    slots:{inject:(_,register)=>register(),register:({name,id},component)=>pages.push([name,id,typeof component])}})
  assert.deepEqual(pages,[['settings.section','flower-press','function'],['settings.section.icon','flower-press','function']])
})
