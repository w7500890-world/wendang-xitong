import { join } from 'node:path'
import { appendFileSync,existsSync,readFileSync } from 'node:fs'
import { atomic,day } from './files.js'

// Bounded append-only journal. Only keep the fields needed for operations, never request URLs or headers.
export function journal(data,settings){
  const file=join(data,'records.ndjson')
  let rows=[]
  if(existsSync(file)){
    for(const line of readFileSync(file,'utf8').split('\n')){
      if(line)try{rows.push(JSON.parse(line))}catch{ /* incomplete last record after interruption */ }
    }
  }
  let date=''
  function compact(){
    date=day()
    const since=day(Date.now()-(settings.retention-1)*86400000)
    const next=rows.slice(-50000).filter(row=>day(row.at)>=since)
    if(next.length!==rows.length)atomic(file,next.map(row=>JSON.stringify(row)+'\n').join(''))
    rows=next
  }
  compact()
  function record(row){
    const event={...row,at:Date.now()}
    appendFileSync(file,JSON.stringify(event)+'\n',{mode:0o600});rows.push(event)
    if(day()!==date||rows.length>51000)compact()
  }
  function query(params){
    if(day()!==date)compact()
    const q=(params.get('q')||'').toLowerCase().slice(0,64),lang=params.get('lang'),status=params.get('status')
    const kind=params.get('kind')==='audit'?'audit':'access'
    const from=params.get('from')||'',to=params.get('to')||day()
    const list=rows.filter(r=>r.kind===kind && (!q||[r.ip,r.user,r.event].some(x=>x?.toLowerCase().includes(q))) && (!lang||r.lang===lang) && (!status||r.status===Number(status)) && day(r.at)>=from && day(r.at)<=to).reverse()
    const page=Math.max(1,parseInt(params.get('page'))||1), size=params.get('export')==='1'?51000:20
    return {total:list.length,items:list.slice((page-1)*size,page*size)}
  }
  function report(params){
    if(day()!==date)compact()
    const now=Date.now(),span=Math.min(settings.retention,Math.max(1,parseInt(params.get('days'))||7))
    const days=new Map(),ips=new Set()
    for(let i=0;i<span;i++){
      const date=day(now-i*86400000)
      days.set(date,{date,zh:0,en:0,denied:0,views:0,ips:new Set()})
    }
    let views=0,denied=0,zh=0
    for(const row of rows){
      if(row.kind!=='access')continue
      const item=days.get(day(row.at));if(!item)continue
      if(row.status===200){ips.add(row.ip);item.ips.add(row.ip);item[row.lang]++;item.views++;views++;if(row.lang==='zh')zh++}
      else{item.denied++;denied++}
    }
    return {views,zh,en:views-zh,denied,unique:ips.size,days:[...days.values()].map(({ips,...item})=>({...item,unique:ips.size}))}
  }
  return {record,query,report,compact}
}
