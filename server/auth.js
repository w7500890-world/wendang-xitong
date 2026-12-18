import { randomBytes, timingSafeEqual, scryptSync } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { check, digest, normalizeIP, Problem } from './files.js'

const deviceSeconds=30*86400
const sessionSeconds=8*3600
const issuer='docs',audience='docs-admin'
const maxSessions=128

export function adminAuth(account,password,proxy,db,slug,clock=Date.now){
  check(/^[a-zA-Z0-9_.@-]{2,64}$/.test(account||'') && password?.trim().length>=16,'请设置有效管理员账号及至少 16 位的随机密码')
  check(!proxy || normalizeIP(proxy),'可信代理必须为单个 IP')
  const expected=Buffer.from(digest(JSON.stringify([account,password])))
  const sessions=new Map(),attempts=new Map()
  const signingKey=scryptSync(password,JSON.stringify(['docs-admin-jwt-v1',account,slug]),32)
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
  function cookie(req){
    return (req.headers.cookie||'').match(/(?:^|;\s*)docs_desk=([\w.-]{1,2048})(?:;|$)/)?.[1] || ''
  }
  async function valid(req){
    const token=cookie(req)
    if(!token)return false
    let claims
    try{
      const {payload}=await jwtVerify(token,signingKey,{
        algorithms:['HS256'],typ:'JWT',issuer,audience,subject:account,currentDate:new Date(clock()),
        maxTokenAge:deviceSeconds,requiredClaims:['exp','iat','jti','kind']
      })
      claims=payload
    }catch{return false}
    if(typeof claims.jti!=='string'||!/^[a-f0-9]{32}$/.test(claims.jti))return false
    const id=digest(token)
    if(claims.kind==='session')return sessions.get(id)>clock()
    if(claims.kind!=='device')return false
    return !!await db.first('SELECT 1 FROM docs_devices WHERE fingerprint=$1 AND expires>$2 AND scope=$3',id,clock(),audience)
  }
  async function issue(req,res,login,remember=false){
    const id=digest(cookie(req)),now=clock()
    sessions.delete(id)
    await db.run('DELETE FROM docs_devices WHERE fingerprint=$1 OR expires<=$2',[id,now])
    const until=now+(remember?deviceSeconds:sessionSeconds)*1000
    const token=login?await new SignJWT({kind:remember?'device':'session'})
      .setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer(issuer).setAudience(audience).setSubject(account)
      .setJti(randomBytes(16).toString('hex')).setIssuedAt(Math.floor(now/1000)).setExpirationTime(Math.ceil(until/1000))
      .sign(signingKey):''
    if(login&&remember){
      await db.run('INSERT INTO docs_devices VALUES($1,$2,$3)',[digest(token),until,audience])
      await db.run('DELETE FROM docs_devices WHERE fingerprint IN (SELECT fingerprint FROM docs_devices ORDER BY expires DESC OFFSET $1)',[maxSessions])
    }else if(login){
      for(const [key,expires] of sessions)if(expires<=now)sessions.delete(key)
      while(sessions.size>=maxSessions)sessions.delete(sessions.keys().next().value)
      sessions.set(digest(token),until)
    }
    const secure=!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host||'')||req.headers['x-forwarded-proto']==='https'
    const lifetime=!login?'; Max-Age=0':remember?`; Max-Age=${deviceSeconds}`:''
    // Omit Path: the browser scopes it to the external admin API directory even behind a prefix-stripping proxy.
    res.setHeader('Set-Cookie',`docs_desk=${token}; HttpOnly; SameSite=Strict${secure?'; Secure':''}${lifetime}`)
  }
  return {account,clientIP,verify,valid,issue}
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
