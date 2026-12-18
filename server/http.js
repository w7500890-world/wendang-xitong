import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { store, check, digest, limit, langs, Problem } from './files.js'
import { adminAuth, upstream } from './auth.js'
import { journal } from './records.js'
import { updates } from './updates.js'

async function body(req){
  check(req.headers['content-type']?.split(';')[0]==='application/json','请求格式不正确',415)
  const buffers=[]
  let size=0
  for await(const buf of req){
    size+=buf.length;check(size<=2*limit+4096,'请求过大',413);buffers.push(buf)
  }
  let object
  try{object=JSON.parse(Buffer.concat(buffers).toString())}catch{throw new Problem(400,'JSON 格式不正确')}
  check(object && typeof object==='object' && !Array.isArray(object))
  return object
}
function response(res,status,value,type='application/json; charset=utf-8'){
  res.writeHead(status,{'Content-Type':type})
  res.end(type.startsWith('application/json')?JSON.stringify(value):value)
}
function asset(res,dist,side,path){
  const file=path==='/'?'index.html':path.slice(1)
  check(file==='index.html'||/^assets\/[a-zA-Z0-9_-]+\.(css|js|svg)$/.test(file),'不存在',404)
  const full=join(dist,side,file)
  check(existsSync(full),'不存在',404)
  const mime={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}[file.split('.').at(-1)]
  if(file!=='index.html')res.setHeader('Cache-Control','public, max-age=31536000, immutable')
  response(res,200,readFileSync(full),mime)
}
export function makeServer({content,data,dist,account,password,proxy,base,revision=''}){
  const verifyUser=upstream(base)
  const files=store(content,data,verifyUser)
  const {settings}=files
  const auth=adminAuth(account,password,proxy,data,()=>settings.slug)
  const records=journal(data,settings)
  const updater=updates(data,revision)
  const health=()=>langs.every(lang=>files.read(lang).size>0)
  check(health(),'请检查 zh.md 和 en.md')
  async function route(req,res){
    const {pathname,searchParams}=new URL(req.url,'http://localhost')
    const path=pathname.replace(/^\/docs(?=\/)/,'')
    const get=req.method==='GET'||req.method==='HEAD'
    const ip=auth.clientIP(req)
    const json=value=>response(res,200,value)
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; form-action 'self'")
    res.setHeader('X-Frame-Options','SAMEORIGIN')
    const prefix='/'+settings.slug
    if(get && (path==='/docs' || path===prefix)){
      if(path===prefix){searchParams.delete('token');searchParams.delete('src_url')}
      const query=searchParams.toString()
      res.writeHead(308,{Location:'./'+path.slice(1)+'/'+(query?'?'+query:'')});return res.end()
    }
    if(get && path==='/healthz'){check(health(),'检查失败',503);return json({ok:true})}
    if(get && path==='/config.json')return json({name:settings.name,restricted:settings.restricted})
    if(get && /^\/(zh|en)\.md$/.test(path)){
      const lang=path.slice(1,3)
      let user='',status=200
      try{
        check(!files.denied('ip',ip),'访问受限',403)
        check(settings.online,'文档暂时不可用',503)
        if(settings.restricted){
          check(verifyUser,'身份服务未配置',503)
          user=await verifyUser(req,ip)
          check(!files.denied('user',user),'访问受限',403)
        }
        check(settings.online && !files.denied('ip',ip),'访问受限',403)
        response(res,200,files.read(lang).text,'text/markdown; charset=utf-8')
      }catch(error){
        status=error instanceof Problem?error.status:500
        throw error
      }finally{
        if(req.method==='GET') records.record({kind:'access',ip,user,lang,status})
      }
      return
    }
    if(!path.startsWith(prefix+'/api/')){
      check(get,'不存在',404)
      return path.startsWith(prefix+'/')?asset(res,dist,'admin',path.slice(prefix.length)):asset(res,dist,'reader',path)
    }
    const op=path.slice(prefix.length+5)
    const audit=(event,status=200)=>records.record({kind:'audit',ip,event,status})
    check(req.headers['x-docs-request']==='1','不允许该请求',403)
    if(!get){
      const origin=req.headers.origin
      check(req.method==='POST' && (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin') &&
        (origin===`https://${req.headers.host}`||(origin===`http://${req.headers.host}`&&req.headers['x-forwarded-proto']!=='https')),'来源校验失败',403)
    }
    const login=!get && op==='login'
    const embedded=req.headers['x-docs-embedded']==='1'
    async function binding(remember){
      const bearer=req.headers.authorization
      if(!bearer){
        check(!embedded||!remember,'请重新登录 Sub2API 后重试',401)
        return embedded?'frame':''
      }
      // Only the configured upstream can associate different tokens with one user.
      // With no upstream, pin to the current token without storing it or trusting its claims.
      if(remember && verifyUser)return 'user:'+await verifyUser(req,ip)
      return (remember?'device:':embedded?'frame:':'tab:')+digest(bearer)
    }
    let scope=''
    if(!login){
      const previous=auth.session(req)
      check(previous,'请重新登录',401)
      scope=await binding(previous.remember)
      check(auth.valid(req,scope),'请重新登录',401)
    }
    const match=op.match(/^documents\/(zh|en)$/)
    if(get){
      if(op==='session')return json({account:auth.account})
      if(op==='settings')return json(files.snapshot())
      if(op==='rules')return json({items:files.rules,restricted:settings.restricted})
      if(op==='reports')return json(records.report(searchParams))
      if(op==='records')return json(records.query(searchParams))
      if(op==='update')return json(updater.status())
      if(op==='data')return json(langs.map(lang=>{
        const {text,...meta}=files.read(lang)
        return {...meta,versions:files.versions(lang)}
      }))
      if(match){
        const lang=match[1],id=searchParams.get('id')
        return json(id?{text:files.historyText(lang,id)}:files.read(lang))
      }
      throw new Problem(404,'不存在')
    }
    const input=await body(req)
    if(!login)check(auth.valid(req,scope),'请重新登录',401)
    if(op==='logout'){auth.issue(req,res,false);audit('退出登录');return json({ok:true})}
    if(op==='update'&&input.action==='check'){
      const state=updater.enqueue('check');audit('检查更新');return json(state)
    }
    try{auth.verify(ip,login?input.account:auth.account,input.password)}
    catch(e){if(e.status!==429)audit(login?'登录失败':'操作验证失败',403);throw e}
    if(login){
      const remember=input.remember===true
      const loginScope=await binding(remember)
      check(prefix==='/'+settings.slug,'请重新登录',401)
      auth.issue(req,res,true,remember,loginScope)
      audit(remember?'登录 · 保持登录 30 天':'登录');return json({account:auth.account})
    }
    check(!['backup','switching'].includes(updater.status().phase),'系统正在备份或切换版本，请稍后重试',409)
    if(match){
      const doc=files.publish(match[1],input)
      audit(`${input.restore?'恢复':'保存'} ${doc.lang}.md · ${doc.revision.slice(0,12)}`);return json(doc)
    }
    if(op==='settings'){
      const moved=settings.slug!==input.slug
      const result=files.saveSettings(input);records.compact()
      if(moved){auth.revoke();auth.issue(req,res,false)}
      audit(moved?'更改管理入口':'修改系统设置');return json(result)
    }
    if(op==='rules'){
      const rule=files.changeRule(input)
      audit(`${input.remove?'解除限制':'新增限制'} · ${rule.target}`);return json({ok:true})
    }
    if(op==='update'&&input.action==='install'){
      const state=updater.enqueue('install',input.target);audit('安装更新 · '+input.target.slice(0,12));return json(state)
    }
    throw new Problem(404,'不存在')
  }
  return createServer({requestTimeout:30000,headersTimeout:10000},(req,res)=>{
    route(req,res).catch(error=>{
      const known=error instanceof Problem
      if(!known)console.error('Document request failed:',error.code||error.name)
      if(!res.headersSent)response(res,known?error.status:500,{error:known?error.message:'操作失败，请检查存储权限或稍后重试'})
    })
  })
}
