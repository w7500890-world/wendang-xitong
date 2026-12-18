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
export async function makeServer({content,data,dist,account,password,proxy,base,revision='',db,slug,clock}){
  check(typeof slug==='string' && /^[a-z][a-z0-9_-]{2,39}$/.test(slug) && !['docs','assets','api','healthz','login','logout'].includes(slug),'DOCS_ADMIN_PATH 配置不合法')
  const prefix='/'+slug
  const verifyUser=upstream(base)
  const files=store(content,data,verifyUser,db)
  const auth=adminAuth(account,password,proxy,db,slug,clock)
  const records=journal(db,files.snapshot)
  const updater=updates(db,revision)
  const health=()=>langs.every(lang=>files.read(lang).size>0)
  check(health(),'请检查 zh.md 和 en.md')
  await db.initialize(data)
  await records.compact()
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
    if(get && (path==='/docs' || path===prefix)){
      if(path===prefix){searchParams.delete('token');searchParams.delete('src_url')}
      const query=searchParams.toString()
      res.writeHead(308,{Location:'./'+path.slice(1)+'/'+(query?'?'+query:'')});return res.end()
    }
    if(get && path==='/healthz'){check(health()&&await db.first('SELECT id FROM docs_settings WHERE id=1'),'检查失败',503);return json({ok:true})}
    if(get && path==='/config.json'){
      const {name,restricted}=await files.snapshot()
      return json({name,restricted})
    }
    if(get && /^\/(zh|en)\.md$/.test(path)){
      const lang=path.slice(1,3)
      let user='',status=200
      try{
        const settings=await files.snapshot()
        check(!await files.denied('ip',ip),'访问受限',403)
        check(settings.online,'文档暂时不可用',503)
        if(settings.restricted){
          check(verifyUser,'身份服务未配置',503)
          user=await verifyUser(req,ip)
          check(!await files.denied('user',user),'访问受限',403)
        }
        const latest=await files.snapshot()
        check(latest.online && (!latest.restricted||user) && !await files.denied('ip',ip),'访问受限',403)
        if(req.method==='GET')await records.record({kind:'access',ip,user,lang,status})
        response(res,200,files.read(lang).text,'text/markdown; charset=utf-8')
      }catch(error){
        status=error instanceof Problem?error.status:500
        throw error
      }finally{
        if(status!==200&&req.method==='GET')await records.record({kind:'access',ip,user,lang,status})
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
      const previous=await auth.session(req)
      check(previous,'请重新登录',401)
      scope=await binding(previous.remember)
      check(await auth.valid(req,scope),'请重新登录',401)
    }
    const match=op.match(/^documents\/(zh|en)$/)
    if(get){
      if(op==='session')return json({account:auth.account})
      if(op==='settings')return json(await files.snapshot())
      if(op==='rules')return json({items:await files.listRules(),restricted:(await files.snapshot()).restricted})
      if(op==='reports')return json(await records.report(searchParams))
      if(op==='records')return json(await records.query(searchParams))
      if(op==='update')return json(await updater.status())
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
    if(login){
      try{auth.verify(ip,input.account,input.password)}
      catch(e){if(e.status!==429)await audit('登录失败',403);throw e}
      const remember=input.remember===true
      const loginScope=await binding(remember)
      await db.write(async()=>{
        await auth.issue(req,res,true,remember,loginScope)
        await audit(remember?'登录 · 保持登录 30 天':'登录')
      })
      return json({account:auth.account})
    }
    return json(await db.write(async()=>{
      check(await auth.valid(req,scope),'请重新登录',401)
      if(op==='logout'){await auth.issue(req,res,false);await audit('退出登录');return {ok:true}}
      check(!['backup','switching'].includes((await updater.status()).phase),'系统正在备份或切换版本，请稍后重试',409)
      if(match)return files.publish(match[1],input,audit)
      if(op==='settings'){
        const result=await files.saveSettings(input);await records.compact()
        await audit('修改系统设置');return result
      }
      if(op==='rules'){
        const rule=await files.changeRule(input)
        await audit(`${input.remove?'解除限制':'新增限制'} · ${rule.target}`);return {ok:true}
      }
      if(op==='update'){
        const state=await updater.enqueue(input.action,input.target)
        await audit(input.action==='check'?'检查更新':'安装更新 · '+input.target.slice(0,12));return state
      }
      throw new Problem(404,'不存在')
    }))
  }
  return createServer({requestTimeout:30000,headersTimeout:10000},(req,res)=>{
    route(req,res).catch(error=>{
      const known=error instanceof Problem
      if(!known)console.error('Document request failed:',error.code||error.name)
      if(!res.headersSent)response(res,known?error.status:500,{error:known?error.message:'操作失败，请检查存储权限或稍后重试'})
    })
  })
}
