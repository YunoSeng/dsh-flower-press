import test from 'node:test'
import assert from 'node:assert/strict'
import {press,candidates,expand,render} from '../src/press.js'
import {update, reader, apply} from '../src/index.js'
import {jevClient} from '../src/jev.js'

const text='scanning 1/3\n'.repeat(500)+'jar file iris.jar = cedar\nwarning: retain Java 8\n'+'processing 1/2\n'.repeat(540)
const meter={estimateMessage:m=>Math.ceil(m.content[0].text.length/4)}
function sample(){
  const events=Array.from({length:3},(_,i)=>[
    {type:'tool/call',seq:2*i,data:{name:'read',turn:i,step:1,callId:'c'+i}},
    {type:'tool/result',seq:2*i+1,surfaceOp:'append',sourceEventSeqs:[2*i],data:{
      turn:i,step:1,message:{role:'tool',id:'r'+i,source:{kind:'tool',callId:'c'+i},
        toolCallId:'c'+i,isError:false,content:[{type:'text',text}]}}}
  ]).flat()
  const batches=[]
  return {seq:6,events,surface:{nodes:[1,3,5]},batches,readEvents:async()=>events,
    deriveEventMessage:e=>e.data.message,append:batch=>batches.push(batch)}
}

test('keep warnings, distinct lines, and Unicode while dropping repeated runs',()=>{
  const card=press('🌸\n'+text,1)
  assert.match(card.preview,/iris\.jar/)
  assert.match(card.preview,/retain Java/)
  assert.match(card.preview,/🌸/)
  assert.equal(press('a'.repeat(10000),1),null)
  assert.equal(press('a\n'.repeat(100)+'\0',1),null)
})

test('the local match remains available when the judge scores it low',()=>{
  const card=press(text,1,'balanced')
  assert.doesNotMatch(card.preview,/iris/)
  const rows=candidates([card],'iris.jar')
  assert.match(render(card,expand(rows,rows.map(()=>0)).get(card)),/iris\.jar/)
})

test('host batch retains pricing, call identity and source references',async()=>{
  const s=sample()
  await update(s,meter,'other')
  assert.equal(s.batches.length,1)
  const [price,tool]=s.batches[0]
  assert.equal(s.batches[0].length,2)
  assert.equal(price[1].shadowedTokenCount,meter.estimateMessage(s.events[1].data.message))
  assert.equal(tool[1].message.id,'r0')
  assert.equal(tool[1].message.toolCallId,'c0')
  assert.deepEqual(tool[2].sourceEventSeqs,[1])
  assert.deepEqual(tool[2].surfaceOp,{op:'replace',startSeq:1,endSeq:1})
  assert.equal(s.events[1].data.message.content[0].text,text)
})

test('skip errors, attachments, short or unpaired results, fork history and ambiguous projections',async()=>{
  for(const change of [
    s=>{s.events[1].data.message.isError=true},
    s=>{s.events[1].data.message.content.push({type:'image'})},
    s=>{s.events[1].data.message.content[0].text='short'},
    s=>{s.events[0].data.callId='other'},
    s=>{s.inheritedEventCount=3},
    s=>{s.deriveEventMessage=()=>({content:[{text:'redacted'}]})},
    s=>{s.events[1].type='user/message'},
    s=>{s.events[0].data.name='flower_read'}
  ]){
    const s=sample()
    change(s)
    await update(s,meter,'iris')
    assert.equal(s.batches.length,0)
  }
})

test('no commit after session advances or signal aborts while awaiting judge',async()=>{
  for(const which of ['log','signal']){
    const controller=new AbortController()
    const s=sample()
    await update(s,meter,'iris.jar',{mode:'balanced',signal:controller.signal,judge:async()=>{
      if(which==='log') s.seq++
      else controller.abort()
      return {scores:[1]}
    }})
    assert.equal(s.batches.length,0)
  }
})

test('network failures preserve local recall and shadow never sends data or writes history',async()=>{
  const s=sample()
  let calls=0
  const judge=async()=>{calls++; throw Error('timeout')}
  await update(s,meter,'iris.jar',{mode:'shadow',judge})
  assert.equal(calls,0)
  assert.equal(s.batches.length,0)
  const stats=await update(s,meter,'iris.jar',{mode:'balanced',judge})
  assert.equal(stats.status,'local-fallback')
  assert.match(s.batches[0][1][1].message.content[0].text,/iris\.jar/)
})

test('reader refuses raw events and out-of-range pages',async()=>{
  const exec={agent:{session:sample()}}
  assert.match(await reader.execute({seq:1},exec),/^No Flower/)
  assert.match(await reader.execute({seq:1,limit:6001},exec),/^Invalid/)
  assert.match(await reader.execute({seq:1,offset:-1},exec),/^Invalid/)
})

test('rejected steps do not run compression and upstream errors propagate',async()=>{
  let hook
  apply({on:(_,cb)=>{hook=cb},tools:{register(){}}},{mode:'shadow'})
  const decision={kind:'reject'}
  assert.equal(await hook({},async()=>decision),decision)
  await assert.rejects(hook({},async()=>{throw Error('upstream')}),/upstream/)
})

test('an autonomous tool loop groups six original results without scheduling new messages',async()=>{
  const hooks={}
  const s=sample()
  apply({on:(n,cb)=>{hooks[n]=cb},tools:{register(){}},tokenMeter:meter},{mode:'local'})
  const enter=()=>hooks['agent/pre-step']({agent:{session:s}},async()=>({kind:'enter',messages:[]}))
  for(let i=0;i<5;i++) hooks['session/event'](s,s.events[1])
  hooks['session/event'](s,{type:'tool/result',surfaceOp:{op:'replace'}})
  await enter()
  assert.equal(s.batches.length,0)
  hooks['session/event'](s,s.events[1])
  assert.deepEqual((await enter()).messages,[])
  assert.equal(s.batches.length,1)
  await enter()
  assert.equal(s.batches.length,1)
})

const env={FP_JEV_URL:'https://example.invalid/v1',FP_JEV_KEY:'fixture'}
test('judge rejects insecure transport, recognizable secrets and malformed replies',async()=>{
  assert.throws(()=>jevClient({...env,FP_JEV_URL:'http://example.invalid'}))
  let count=0
  const judge=jevClient(env,async (url,opts)=>{
    count++
    assert.equal(url.pathname,'/v1/systemone')
    assert.equal(opts.redirect,'error')
    return Response.json({answers:{q0:{noul:1.5}}})
  })
  await assert.rejects(judge('api_key=fixture',['a']),/sensitive/)
  assert.equal(count,0)
  await assert.rejects(judge('test',['a']),/incomplete/)
})

test('judge honors the time budget',async()=>{
  const judge=jevClient(env,async(_,{signal})=>{
    return new Promise((_,reject)=>{
      const timer=setTimeout(()=>reject(Error('deadline missed')),500)
      signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)})
    })
  })
  await assert.rejects(judge('x',['a'],undefined,25),{name:'TimeoutError'})
})
