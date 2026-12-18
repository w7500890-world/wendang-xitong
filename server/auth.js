import { randomBytes, timingSafeEqual } from 'node:crypto'
import { check, digest, normalizeIP, Problem } from './files.js'

export function adminAuth(account,password,proxy){
  check(/^[a-zA-Z0-9_.@-]{2,64}$/.test(account||'') && password?.trim().length>=16,'请设置有效管理员账号及至少 16 位的随机密码')
  check(!proxy || normalizeIP(proxy),'可信代理必须为单个 IP')
  const expected=Buffer.from(digest(JSON.stringify([account,password])))
  const sessions=new Map(),attempts=new Map()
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
  const sessionId=req=>digest((req.headers.cookie||'').match(/(?:^|;\s*)docs_desk=([a-f0-9]{64})(?:;|$)/)?.[1]||'')
  function valid(req){return sessions.get(sessionId(req))>Date.now()}
  function issue(req,res,login){
    sessions.delete(sessionId(req))
    const token=login?randomBytes(32).toString('hex'):''
    if(login){
      for(const [id,until] of sessions)if(until<=Date.now())sessions.delete(id)
      while(sessions.size>=128)sessions.delete(sessions.keys().next().value)
      sessions.set(digest(token),Date.now()+8*3600000)
    }
    const secure=!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host||'')||req.headers['x-forwarded-proto']==='https'
    // Omit Path: the browser scopes it to the external admin API directory even behind a prefix-stripping proxy.
    res.setHeader('Set-Cookie',`docs_desk=${token}; HttpOnly; SameSite=Strict${secure?'; Secure':''}${login?'':'; Max-Age=0'}`)
  }
  return {account,clientIP,verify,valid,issue,revoke:()=>sessions.clear()}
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
