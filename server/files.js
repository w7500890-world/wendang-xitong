import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, openSync, writeFileSync, readFileSync, closeSync, renameSync, unlinkSync, readdirSync, statSync, fsyncSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { isIP, BlockList } from 'node:net'

export class Problem extends Error {
  constructor(status, message) { super(message); this.status=status }
}
export function check(ok, message='参数不正确', status=400) { if(!ok) throw new Problem(status,message) }
export const digest = text=>createHash('sha256').update(text).digest('hex')
export const limit=1024*1024
export const stamp=()=>`${Date.now()}-${randomUUID()}`
export const langs=['zh','en']
export const day=(ms=Date.now())=>new Date(ms+28800000).toISOString().slice(0,10)

export function atomic(file,text) {
  const tmp=file+'.'+randomUUID()+'.tmp'
  const fd=openSync(tmp,'wx',0o600)
  try {
    try { writeFileSync(fd,text,'utf8'); fsyncSync(fd) } finally { closeSync(fd) }
    renameSync(tmp,file)
  } catch(e){ try{unlinkSync(tmp)}catch{} throw e }
}
export function readJson(path,fallback){
  try{return JSON.parse(readFileSync(path,'utf8'))}catch(e){if(e.code==='ENOENT')return fallback;throw e}
}

export function normalizeIP(value){
  if(typeof value!=='string'||value.includes('%'))return ''
  const raw=value.trim().toLowerCase()
  if(raw.startsWith('::ffff:') && isIP(raw.slice(7))===4)return raw.slice(7)
  if(isIP(raw)===6){
    const canonical=new URL(`http://[${raw}]/`).hostname.slice(1,-1)
    if(canonical.startsWith('::ffff:')){
      const parts=canonical.slice(7).split(':')
      if(parts.length===2)return parts.flatMap(x=>[parseInt(x,16)>>8,parseInt(x,16)&255]).join('.')
    }
    return canonical
  }
  return isIP(raw)===4?raw:''
}
export function parseTarget(input){
  check(typeof input==='string' && input.length<=64)
  const [addr,prefix,...rest]=input.trim().split('/')
  const ip=normalizeIP(addr)
  check(ip && !rest.length,'请填写有效的 IPv4、IPv6 或 CIDR')
  const family=isIP(ip)===6?'ipv6':'ipv4'
  const mask=prefix===undefined?(family==='ipv6'?128:32):Number(prefix)
  check(prefix===undefined || (/^\d{1,3}$/.test(prefix)&&mask<=(family==='ipv6'?128:32)),'网段掩码不正确')
  const list=new BlockList()
  list.addSubnet(ip,mask,family)
  return {target:ip+(prefix===undefined?'':'/'+mask), matches:value=>list.check(value,isIP(value)===6?'ipv6':'ipv4')}
}

export function store(content,data,upstream,db){
  const history=join(data,'history')
  mkdirSync(history,{recursive:true,mode:0o700})
  async function snapshot(){
    const {config}=await db.first('SELECT config FROM docs_settings WHERE id=1')
    return {...config,configured:!!upstream,revision:digest(JSON.stringify(config))}
  }
  async function listRules(){return (await db.rows(`SELECT body FROM docs_rules ORDER BY (body->>'at')::bigint DESC`)).map(r=>r.body)}
  const alive=r=>!r.until||r.until>Date.now()
  async function denied(type,value){
    const expr=type==='ip'?`$2::inet <<= (body->>'target')::inet`:`body->>'target'=$2`
    return !!await db.first(`SELECT 1 FROM docs_rules WHERE CASE WHEN body->>'type'=$1 THEN ${expr} ELSE false END
      AND ((body->>'until')::bigint=0 OR (body->>'until')::bigint>$3) LIMIT 1`,type,value,Date.now())
  }
  async function saveSettings(input){
    const {name,online,restricted,retention,revision}=input
    check(!Object.hasOwn(input,'slug'),'管理入口仅可由部署环境配置')
    check((await snapshot()).revision===revision,'设置已被其他管理员更改，请刷新后再试',409)
    check(typeof name==='string' && name.trim() && name.length<=50,'请填写独立文档页名称')
    check(Number.isInteger(retention) && retention>=1 && retention<=90,'日志保留期为 1 至 90 天')
    check(typeof online==='boolean' && typeof restricted==='boolean')
    check(!restricted||upstream,'请先配置 SUB2API_API_BASE')
    check(restricted||!(await listRules()).some(r=>r.type==='user'&&alive(r)),'请先移除生效中的用户黑名单，防止匿名绕过')
    await db.run('UPDATE docs_settings SET config=$1 WHERE id=1',[{name:name.trim(),online,restricted,retention}])
    return snapshot()
  }
  async function changeRule(input){
    const rules=await listRules(),settings=await snapshot()
    if(input.remove){
      const i=rules.findIndex(r=>r.id===input.remove)
      check(i>=0,'该规则已不存在',404)
      const [entry]=rules.slice(i,i+1)
      await db.run('DELETE FROM docs_rules WHERE id=$1',[entry.id])
      return entry
    }
    const {type,reason,until}=input
    check(['ip','user'].includes(type) && typeof input.target==='string' && typeof reason==='string' && reason.trim() && reason.length<=160,'请填写限制对象及内部原因')
    check(Number.isSafeInteger(until) && (until===0 || (until>Date.now()&&until<8640000000000000)),'截止时间必须晚于当前时间')
    if(type==='user') check(settings.restricted && /^[1-9]\d{0,15}$/.test(input.target),'请启用登录验证并填写用户 ID')
    const matcher=type==='ip'?parseTarget(input.target):null
    const target=matcher?.target||input.target
    check(!rules.some(r=>alive(r)&&r.type===type&&r.target===target),'该对象已有限制',409)
    check(rules.length<2000,'规则已满，请先清理过期项')
    const entry={type,target,reason:reason.trim(),until,id:randomUUID(),at:Date.now()}
    await db.run('INSERT INTO docs_rules VALUES($1,$2)',[entry.id,entry])
    return entry
  }
  function path(lang){ check(langs.includes(lang),'文档不存在',404);return join(content,lang+'.md') }
  const cache=new Map()
  function read(lang){
    const file=path(lang), info=lstatSync(file)
    check(info.isFile() && info.size<=limit,'文档无法读取或超过 1 MiB',503)
    const key=[info.ino,info.size,info.mtimeMs,info.ctimeMs].join(':')
    if(cache.get(lang)?.key!==key){
      const text=readFileSync(file,'utf8')
      cache.set(lang,{key,value:{lang,text,updated:info.mtimeMs,size:info.size,revision:digest(text)}})
    }
    return cache.get(lang).value
  }
  function versions(lang){
    path(lang)
    return readdirSync(history).filter(file=>file.startsWith(lang+'-')&&/^(zh|en)-\d{13}-[0-9a-f-]{36}\.md$/.test(file)&&lstatSync(join(history,file)).isFile()).sort().reverse()
      .map(id=>({id,lang,at:Number(id.slice(3,16)),size:statSync(join(history,id)).size}))
  }
  function historyText(lang,id){
    check(versions(lang).some(v=>v.id===id),'历史版本不存在',404)
    return readFileSync(join(history,id),'utf8')
  }
  async function publish(lang,{text,revision,restore},audit){
    if(restore)text=historyText(lang,restore)
    check(typeof text==='string' && text.trim() && !text.includes('\0') && Buffer.byteLength(text)<=limit,'文档不能为空，且不超过 1 MiB')
    // Re-read the current file on writes, even when an external editor preserved timestamps.
    cache.delete(lang)
    const old=read(lang)
    check(revision===old.revision,'文件已变更，已保留当前编辑内容。请先下载草稿，再刷新核对。',409)
    await audit(`${restore?'恢复':'保存'} ${lang}.md · ${digest(text).slice(0,12)}`)
    if(old.text===text)return old
    cache.delete(lang)
    check(read(lang).revision===revision,'文件已变更，请先下载草稿，再刷新核对。',409)
    atomic(join(history,`${lang}-${stamp()}.md`),old.text)
    atomic(path(lang),text);cache.delete(lang)
    try{for(const item of versions(lang).slice(30))unlinkSync(join(history,item.id))}
    catch{console.error('Failed to prune document history')}
    return read(lang)
  }
  return {snapshot,saveSettings,listRules,changeRule,denied,read,publish,versions,historyText}
}
