import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { check, digest, normalizeIP, Problem, readJson, writeJson } from './files.js'

const deviceSeconds=30*86400
const maxSessions=128

export function adminAuth(account,password,proxy,data,getSlug){
  check(/^[a-zA-Z0-9_.@-]{2,64}$/.test(account||'') && password?.trim().length>=16,'请设置有效管理员账号及至少 16 位的随机密码')
  check(!proxy || normalizeIP(proxy),'可信代理必须为单个 IP')
  const expected=Buffer.from(digest(JSON.stringify([account,password])))
  const sessions=new Map(),attempts=new Map()
  const file=join(data,'devices.json')
  const usable=entry=>Array.isArray(entry) && /^[a-f0-9]{64}$/.test(entry[0]) &&
    Number.isSafeInteger(entry[1]?.until) && entry[1].until>Date.now() && typeof entry[1].scope==='string'
  const devices=new Map(readJson(file,[]).filter(usable).slice(-maxSessions))
  // Only store a keyed fingerprint. Old cookies cannot authenticate with new credentials or a new entry.
  const fingerprint=token=>createHmac('sha256',expected).update(`docs:${getSlug()}:${token}`).digest('hex')
  function persist(){writeJson(file,Array.from(devices))}
  function revoke(){
    sessions.clear()
    if(devices.size){devices.clear();persist()}
  }
  function clientIP(req){
    const peer=normalizeIP(req.socket.remoteAddress)
    if(!proxy || peer!==normalizeIP(proxy))return peer
    return normalizeIP(req.headers['x-docs-client-ip'])||peer
  }
  function verify(ip,name,secret){
    const now=Date.now()
    const hits=(attempts.get(ip)||[]).filter(at=>now-at<300000)
    check(hits.length<10,'尝试过多，请 5 分钟后重试',429)
    const actual=Buffer.from(digest(JSON.stringify([name,secret])))
    if(typeof secret!=='string'||typeof name!=='string'||!timingSafeEqual(expected,actual)){
      if(attempts.size>=5000)attempts.delete(attempts.keys().next().value)
      attempts.set(ip,[...hits,now]);throw new Problem(403,'账号或密码错误')
    }
    attempts.delete(ip)
  }
  function sessionId(req){
    const token=(req.headers.cookie||'').match(/(?:^|;\s*)docs_desk=([a-f0-9]{64})(?:;|$)/)?.[1]
    return token && fingerprint(token)
  }
  function session(req){
    const id=sessionId(req)
    const entry=sessions.get(id)??devices.get(id)
    if(entry?.until>Date.now())return {scope:entry.scope,remember:devices.has(id)}
  }
  function valid(req,scope=''){return session(req)?.scope===scope}
  function issue(req,res,login,remember=false,scope=''){
    const id=sessionId(req)
    sessions.delete(id)
    const removed=devices.delete(id)
    const token=login?randomBytes(32).toString('hex'):''
    if(login){
      const pool=remember?devices:sessions,now=Date.now()
      for(const [key,entry] of pool)if(entry.until<=now)pool.delete(key)
      while(pool.size>=maxSessions)pool.delete(pool.keys().next().value)
      pool.set(fingerprint(token),{until:now+(remember?deviceSeconds*1000:8*3600000),scope})
    }
    if(removed||remember)persist()
    const secure=!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host||'')||req.headers['x-forwarded-proto']==='https'
    const lifetime=!login?'; Max-Age=0':remember?`; Max-Age=${deviceSeconds}`:''
    // Omit Path: the browser scopes it to the external admin API directory even behind a prefix-stripping proxy.
    res.setHeader('Set-Cookie',`docs_desk=${token}; HttpOnly; SameSite=Strict${secure?'; Secure':''}${lifetime}`)
  }
  return {account,clientIP,verify,session,valid,issue,revoke}
}

export function upstream(base){
  if(!base)return null
  const url=new URL(base.replace(/\/+$/,'')+'/auth/me')
  check(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&!url.search&&!url.hash,'SUB2API_API_BASE 无效')
  return async (req,ip)=>{
    const authorization=req.headers.authorization||''
    check(/^Bearer [^\s,]{1,8192}$/.test(authorization),'请登录',401)
    try{
      const headers={authorization,'user-agent':req.headers['user-agent']||'Docs','x-real-ip':ip,'x-forwarded-for':ip}
      const res=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
      check(![401,403].includes(res.status),'登录已失效',401)
      check(res.ok,'上游不可用',503)
      const {code,data}=await res.json()
      check(code===0 && Number.isSafeInteger(data?.id) && data.id>0 && data.status==='active','身份无效',401)
      return String(data.id)
    }catch(error){if(error instanceof Problem)throw error;throw new Problem(503,'身份验证服务暂时不可用')}
  }
}
