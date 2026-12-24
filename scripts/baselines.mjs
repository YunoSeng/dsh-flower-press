// Run without any provider keys. Pass the unpacked npm package directory
// for dsh-live-compact@1.3.0, installed separately from Flower Press.
import { resolve,join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import {randomUUID} from 'node:crypto'
import {cases} from './fixtures.mjs'
import {nativePrune} from './host.mjs'

mkdirSync('.reports',{recursive:true})
process.env.SPINE_SHADOW_DIR=mkdtempSync(resolve('.reports','shadow-'))
const dir=resolve(process.argv[2])
const pkg=JSON.parse(readFileSync(join(dir,'package.json')))
if(pkg.name !== 'dsh-live-compact' || pkg.version !== '1.3.0') throw Error('Expected dsh-live-compact 1.3.0')
const {offload}=await import(pathToFileURL(join(dir,'penro-ingress.js')))
function preview(text) {
  const engine={shadowProtection:()=>({}),stateFor:()=>({})}
  const exec={name:'read',callId:randomUUID(),arguments:{file_path:'fixture.txt'},agent:{session:{id:randomUUID(),seq:5}}}
  const controller={sealed:()=>false,pending:new Map(),policy:{settings:{preset:'latest'}},
    log:()=>{},estimate:t=>Math.ceil(t.length/3)}
  const result=offload(engine,exec,{content:[{type:'text',text}]},controller,{ingressOffload:true})
  return result?.content[0].text ?? text
}
const out={}
for(const task of cases) out[task.id]={native:nativePrune(task.text),live:preview(task.text)}
writeFileSync('.reports/baselines.json',JSON.stringify(out))
