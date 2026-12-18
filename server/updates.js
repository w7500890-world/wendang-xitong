import { randomUUID } from 'node:crypto'
import { closeSync, openSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, Problem, readJson, writeJson } from './files.js'

const sha=/^[a-f0-9]{40}$/
const transitions={fetching:['ready','current'],building:['backup','changed'],backup:['switching'],switching:['installed','rolledBack','recovery']}
export function updates(dir,current=''){
  const file=join(dir,'update.json'),heartbeat=join(dir,'.agent'),lock=file+'.lock'
  const age=path=>{try{return Date.now()-statSync(path).mtimeMs}catch{return Infinity}}
  function state(){
    const value=readJson(file,{phase:'idle',at:0,latest:''})
    const waiting=['checking','queued'].includes(value.phase)
    if((waiting||transitions[value.phase]) && Date.now()-value.at>(waiting?60000:1800000))value.phase='expired'
    if(value.phase==='ready' && (value.latest===current || Date.now()-value.at>900000))value.phase='expired'
    return value
  }
  // The HTTP service and the local worker share a single, atomically replaced job file.
  function mutate(fn){
    let fd
    try{fd=openSync(lock,'wx',0o600)}catch(e){
      if(e.code==='EEXIST')throw new Problem(409,'正在更新任务状态，请稍后重试')
      throw e
    }
    try{
      const next=fn(state())
      if(!next)return null
      next.at=Date.now();writeJson(file,next);return {...next,current}
    }finally{closeSync(fd);unlinkSync(lock)}
  }
  function status(){
    const {phase,at,latest}=state()
    return {phase,at,latest,current,online:age(heartbeat)<45000}
  }
  function enqueue(action,target){
    mutate(prev=>{
      check(!transitions[prev.phase]&&!['checking','queued'].includes(prev.phase),'已有任务正在执行',409)
      check(action==='check'||action==='install')
      const install=action==='install'
      check(!install||(prev.phase==='ready'&&target===prev.latest&&sha.test(target)),'请重新检查版本',409)
      check(status().online,'更新代理离线',503)
      return {job:randomUUID(),phase:install?'queued':'checking',latest:install?target:''}
    })
    return status()
  }
  function claim(){
    writeFileSync(heartbeat,'1',{mode:0o600})
    return mutate(prev=>{
      if(!['checking','queued'].includes(prev.phase))return null
      return {...prev,phase:prev.phase==='checking'?'fetching':'building'}
    })
  }
  function advance(job,phase,latest){
    return mutate(prev=>{
      const allowed=transitions[prev.phase]
      check(prev.job===job&&allowed&&(phase==='failed'||allowed.includes(phase)))
      check(phase==='failed'||(sha.test(latest)&&(prev.phase==='fetching'||latest===prev.latest)))
      check(phase!=='installed'||current===latest)
      return {job,phase,latest:phase==='failed'?'':latest}
    })
  }
  return {status,enqueue,claim,advance}
}
