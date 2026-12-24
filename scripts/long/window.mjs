import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

export const cap=200000, outputBudget=2048, threshold=160000
export function counter(file){
  const hash=createHash('sha256').update(readFileSync(file)).digest('hex')
  assert.equal(hash,'c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b')
  const env={...process.env}
  for(const name of Object.keys(env)) if(name.startsWith('FP_')) delete env[name]
  const child=spawn('python',['-u',fileURLToPath(new URL('count.py',import.meta.url)),file],
    {stdio:['pipe','pipe','inherit'],windowsHide:true,env})
  const stream=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const memo=new Map()
  const len=x=>{
    // Native pruning can synchronously introduce new strings mid-measurement.
    if (!memo.has(x)){
      const counted=execFileSync('python',[fileURLToPath(new URL('count.py',import.meta.url)),file],
        {env,input:JSON.stringify([x])+'\n',encoding:'utf8',windowsHide:true})
      memo.set(x,JSON.parse(counted)[0])
    }
    return memo.get(x)
  }
  async function fill(strings){
    const pending=[...new Set(strings.filter(s=>!memo.has(s)))]
    if(!pending.length) return
    child.stdin.write(JSON.stringify(pending)+'\n')
    const {value,done}=await stream.next()
    if(done) throw Error('Tokenizer process stopped')
    const sizes=JSON.parse(value)
    pending.forEach((s,i)=>memo.set(s,sizes[i]))
  }
  return {len,fill,close:()=>child.stdin.end()}
}

export function wire(m){
  const content=m.content.filter(b=>b.type==='text').map(b=>b.text).join('\n')
  const {role}=m
  if(role==='tool') return {role,content,tool_call_id:m.toolCallId}
  const calls=m.content.filter(b=>b.type==='tool-call').map(b=>({
    id:b.id,type:'function',function:{name:b.name,arguments:b.arguments}
  }))
  return calls.length?{role,content,tool_calls:calls}:{role,content}
}

export const packed=m=>JSON.stringify(wire(m))
// DSH selects real surface boundaries. Price each message with the pinned
// tokenizer and a small framing allowance; also check each complete wire body.
export function price(hostMeter,tok){
  return {estimateMessage:m=>hostMeter.estimateMessage(m),measure(session){
    const messages=session.deriveMessages()
    assert.equal(messages.length,session.surface.nodes.length)
    const nodes=messages.map((m,i)=>{
      const tokens=tok.len(packed(m))+6
      assert.ok(Number.isSafeInteger(tokens),'price missing')
      return {seq:session.surface.nodes[i],tokens,heuristicTokens:hostMeter.estimateMessage(m)}
    })
    return {nodes,totalTokens:nodes.reduce((sum,n)=>sum+n.tokens,0)+128}
  }}
}

export async function checkedCall({messages,kind,tok,model,base,key,stats,dry,fixture,tools}){
  const envelope=JSON.stringify(tools?{messages,tools}:messages)
  await tok.fill([envelope])
  const measured=tok.len(envelope)
  assert.ok(measured+outputBudget+2048<=cap,'200K guard: abort before transmission')
  if(dry) return fixture
  assert.ok(stats.length<18,'request count guard')
  const started=Date.now()
  const payload={model,messages,temperature:0,stream:false,max_tokens:outputBudget,thinking:{type:'disabled'}}
  if(tools) payload.tools=tools
  else if(kind!=='summary') payload.response_format={type:'json_object'}
  const response=await fetch(base.replace(/\/+$/,'')+'/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(160000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(payload)
  })
  if(!response.ok) throw Error('Gateway HTTP '+response.status+' on '+kind)
  const data=await response.json()
  const {prompt_tokens:input,completion_tokens:output}=data.usage
  assert.ok(input+outputBudget<=cap && output<=outputBudget)
  assert.equal(data.model,model)
  assert.notEqual(data.choices[0].finish_reason,'length')
  stats.push({kind,measured,input,output,ms:Date.now()-started})
  console.log(kind,'input',input,'output',output)
  return tools?data.choices[0].message:data.choices[0].message.content.trim()
}
