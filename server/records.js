import { check, day } from './files.js'

const dayMs=86400000
function midnight(value){
  check(/^\d{4}-\d{2}-\d{2}$/.test(value),'请选择有效的起止日期')
  const time=Date.parse(value+'T00:00:00+08:00')
  check(Number.isFinite(time)&&day(time)===value,'请选择有效的起止日期')
  return time
}

function reportDates(params,retention){
  const today=midnight(day()),retainedFrom=day(today-(retention-1)*dayMs)
  const custom=params.has('from')||params.has('to')
  const preset=params.get('days')??'7'
  check(['days','from','to'].every(key=>params.getAll(key).length<=1)&&!(custom&&params.has('days')),'请勿混用或重复指定报表日期')
  check(['1','7','30'].includes(preset),'请选择有效的时间范围')
  const end=custom?midnight(params.get('to')):today
  const span=custom?(end-midnight(params.get('from')))/dayMs+1:Math.min(retention,Number(preset))
  check(end<=today,'结束日期不能晚于今天（北京时间）')
  check(span>=1,'开始日期不能晚于结束日期')
  check(span<=366,'自定义范围最多为 366 天')
  return {retainedFrom,days:Array.from({length:span},(_,i)=>day(end-i*dayMs))}
}

export function journal(db,settings){
  let date=''
  async function compact(){
    const {retention}=await settings()
    const since=day(Date.now()-(retention-1)*dayMs)
    await db.run('DELETE FROM docs_records WHERE date_key<$1 OR id<=(SELECT id FROM docs_records ORDER BY id DESC OFFSET 50000 LIMIT 1)',[since])
    date=day()
  }
  async function record(row){
    const event={...row,at:Date.now()}
    const {id}=await db.first('INSERT INTO docs_records(kind,date_key,body) VALUES($1,$2,$3) RETURNING id',event.kind,day(event.at),event)
    if(day()!==date||Number(id)%1000===0)await compact()
  }
  async function query(params){
    if(day()!==date)await compact()
    const kind=params.get('kind')==='audit'?'audit':'access'
    const args=[kind,params.get('from')||'',params.get('to')||day(),params.get('lang')||'',params.get('status')||'',(params.get('q')||'').slice(0,64)]
    const where=` FROM docs_records WHERE kind=$1 AND date_key BETWEEN $2 AND $3
      AND ($4='' OR body->>'lang'=$4) AND ($5='' OR body->>'status'=$5)
      AND strpos(lower(concat_ws(' ',body->>'ip',body->>'user',body->>'event')),lower($6))>0`
    const page=Math.min(1000000,Math.max(1,parseInt(params.get('page'))||1)),size=params.get('export')==='1'?51000:20
    const {total}=await db.first('SELECT count(*) total'+where,...args)
    const items=await db.rows('SELECT body'+where+' ORDER BY id DESC LIMIT $7 OFFSET $8',...args,size,(page-1)*size)
    return {total:Number(total),items:items.map(r=>r.body)}
  }
  async function report(params){
    if(day()!==date)await compact()
    const {days,retainedFrom}=reportDates(params,(await settings()).retention)
    const first=days.at(-1)<retainedFrom?retainedFrom:days.at(-1)
    const rows=await db.rows(`SELECT date_key AS date,count(*) FILTER(WHERE body->>'status'='200') AS views,
      count(*) FILTER(WHERE body->>'status'!='200') AS denied,
      count(*) FILTER(WHERE body->>'status'='200' AND body->>'lang'='zh') AS zh,
      count(DISTINCT body->>'ip') FILTER(WHERE body->>'status'='200') AS "unique"
      FROM docs_records WHERE kind='access' AND date_key BETWEEN $1 AND $2 GROUP BY GROUPING SETS ((date_key),())`,first,days[0])
    const byDate=new Map(rows.map(row=>[row.date,row]))
    const stats=date=>{
      if((date??days[0])<retainedFrom)return {views:null,zh:null,en:null,denied:null,unique:null}
      const r=byDate.get(date),views=Number(r?.views||0),zh=Number(r?.zh||0)
      return {views,zh,en:views-zh,denied:Number(r?.denied||0),unique:Number(r?.unique||0)}
    }
    return {...stats(null),retainedFrom,days:days.map(date=>({date,...stats(date)}))}
  }
  return {record,query,report,compact}
}
