// Browser Compatibility Data is CC0. Only our derived audit schema is used here.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {DatabaseSync,constants} from 'node:sqlite'
import assert from 'node:assert/strict'

export const fields=['feature','standard','experimental','deprecated','chrome','firefox','safari']
export const ddl='CREATE TABLE features(feature TEXT PRIMARY KEY, standard INT, experimental INT, deprecated INT, chrome INT, firefox INT, safari INT)'

function minimum(raw){
  const statements=[raw].flat()
  const usable=statements.filter(s=>s && !s.flags && !s.prefix && !s.partial_implementation &&
    !s.alternative_name && !s.version_removed && /^\d+(\.\d+)?$/.test(s.version_added))
  if (!usable.length) return null
  return Math.min(...usable.map(s=>{
    const [major,minor='0']=String(s.version_added).split('.')
    return +major*1000 + +minor
  }))
}
export function loadRows(file){
  const raw=readFileSync(file)
  assert.equal(createHash('sha256').update(raw).digest('hex'),
    'd5cfd1af411cd650fa3900c00e44db696b5e429c888f1cde09beb444cb2f57f4')
  const data=JSON.parse(raw)
  assert.equal(data.__meta.version,'8.1.14')
  const rows=[]
  function visit(feature,node){
    const entry=node.__compat
    if(entry) {
      const {status,support}=entry
      rows.push([feature,...['standard_track','experimental','deprecated'].map(k=>Number(!!status?.[k])),
        ...fields.slice(4).map(k=>minimum(support[k]))])
    }
    for(const [key,value] of Object.entries(node)) if(key!=='__compat') visit(feature+'.'+key,value)
  }
  for (const key of ['html','javascript','svg','http','webassembly','css']) visit(key,data[key])
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length)
  return rows
}
export function label(row,safari){
  const [,standard,experimental,deprecated,c,f,s]=row
  if(!standard || deprecated) return 'omit'
  if(experimental || [c,f,s].includes(null)) return 'review'
  if(c>120000 || f>121000 || s>safari) return 'upgrade'
  return 'ship'
}

export function checker(rows){
  const db=new DatabaseSync(':memory:',{allowExtension:false})
  db.exec(ddl)
  const insert=db.prepare('INSERT INTO features VALUES(?,?,?,?,?,?,?)')
  for (const row of rows) insert.run(...row)
  db.exec('PRAGMA query_only=ON')
  const {SQLITE_SELECT,SQLITE_READ,SQLITE_OK,SQLITE_DENY}=constants
  db.setAuthorizer((op,table)=>op===SQLITE_SELECT || (op===SQLITE_READ && table==='features')?SQLITE_OK:SQLITE_DENY)
  return (sql,safari)=>{
    const text=sql.trim().replace(/;$/,'')
    if (text.length>2000 || !/^select\s+/i.test(text) || !/\sfrom\s+features\s*$/i.test(text) ||
        (text.match(/\bselect\b/gi)||[]).length!==1 || (text.match(/\bfrom\b/gi)||[]).length!==1 ||
        !/^[a-z0-9_ \r\n\t()',=*<>.!"\x60]+$/i.test(text)) throw Error('Only a simple SELECT with one FROM features is allowed')
    const result=db.prepare(text).all()
    assert.equal(result.length,rows.length)
    const classified=new Map(result.map(x=>[x.feature,x.verdict]))
    const mistakes=rows.filter(r=>classified.get(r[0])!==label(r,safari))
    return {errors:mistakes.length,examples:mistakes.slice(0,2).map(r=>r[0]),
      digest:createHash('sha256').update(JSON.stringify(rows.map(r=>[r[0],classified.get(r[0])]))).digest('hex')}
  }
}

export function groups(rows) {
  const batches=[]
  for(let i=0;i<rows.length;i+=900) batches.push(rows.slice(i,i+900))
  return batches
}
export const asLines=rows=>[fields.join(' | '),...rows.map(row=>row.map(v=>String(v)).join(' | '))].join('\n')
