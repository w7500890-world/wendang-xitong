import { randomUUID } from 'node:crypto'
import pkg from '../package.json' with {type:'json'}
import { check } from './files.js'

const version=pkg.version.replace(/^(\d+\.\d+)\.0$/, '$1')
const sha=/^[a-f0-9]{40}$/
const transitions={fetching:['ready','current'],building:['backup','changed'],backup:['switching'],switching:['installed','rolledBack','recovery']}
export function updates(db,current=''){
  async function state(){
    const {task,heartbeat}=await db.first('SELECT task,heartbeat FROM docs_update WHERE id=1')
    const waiting=['checking','queued'].includes(task.phase)
    if((waiting||transitions[task.phase]) && Date.now()-task.at>(waiting?60000:1800000))task.phase='expired'
    if(task.phase==='ready' && (task.latest===current || Date.now()-task.at>900000))task.phase='expired'
    return {...task,online:Date.now()-Number(heartbeat)<45000}
  }
  async function save(job,phase,latest){
    const next={job,phase,latest,at:Date.now()}
    await db.run('UPDATE docs_update SET task=$1 WHERE id=1',[next])
    return {...next,current}
  }
  async function status(){
    const {phase,at,latest,online}=await state()
    return {phase,at,latest,current,version,online}
  }
  const enqueue=(action,target)=>db.write(async()=>{
    const prev=await state()
    check(!transitions[prev.phase]&&!['checking','queued'].includes(prev.phase),'已有任务正在执行',409)
    check(action==='check'||action==='install')
    const install=action==='install'
    check(!install||(prev.phase==='ready'&&target===prev.latest&&sha.test(target)),'请重新检查版本',409)
    check(prev.online,'更新代理离线',503)
    await save(randomUUID(),install?'queued':'checking',install?target:'')
    return status()
  })
  const claim=()=>db.write(async()=>{
    await db.run('UPDATE docs_update SET heartbeat=$1 WHERE id=1',[Date.now()])
    const prev=await state()
    if(!['checking','queued'].includes(prev.phase))return null
    return save(prev.job,prev.phase==='checking'?'fetching':'building',prev.latest)
  })
  const advance=(job,phase,latest)=>db.write(async()=>{
    const prev=await state(),allowed=transitions[prev.phase]
    check(prev.job===job&&allowed&&(phase==='failed'||allowed.includes(phase)))
    check(phase==='failed'||(sha.test(latest)&&(prev.phase==='fetching'||latest===prev.latest)))
    check(phase!=='installed'||current===latest)
    return save(job,phase,phase==='failed'?'':latest)
  })
  return {status,enqueue,claim,advance}
}
