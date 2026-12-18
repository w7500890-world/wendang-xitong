import { once } from 'node:events'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { makeServer } from '../server/http.js'
import { PGlite } from '@electric-sql/pglite'
import { database,postgres } from '../server/database.js'

let memory
async function isolated(t){
  const schema='test_'+randomUUID().replaceAll('-','')
  const connectionString=process.env.TEST_POSTGRES_URL
  if(connectionString){
    const db=database(postgres({connectionString,options:`-c search_path=${schema}`}))
    await db.run('CREATE SCHEMA '+schema)
    t.after(async()=>{try{await db.run('DROP SCHEMA '+schema+' CASCADE')}finally{await db.close()}})
    return db
  }
  memory??=new PGlite()
  await memory.exec('CREATE SCHEMA '+schema+'; SET search_path TO '+schema)
  t.after(()=>memory.exec('DROP SCHEMA '+schema+' CASCADE'))
  return database({query:(sql,args)=>memory.query(sql,args),transaction:fn=>memory.transaction(tx=>fn((sql,args)=>tx.query(sql,args)))})
}

export async function listen(t,server){
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections()}))
  return `http://127.0.0.1:${server.address().port}`
}
export async function identities(t){
  const url=await listen(t,createServer((req,res)=>{
    const token=req.headers.authorization?.split(' ')[1]
    if(req.url!=='/api/v1/auth/me'||!['alice','alice-renewed','bob'].includes(token))return res.writeHead(401).end()
    res.end(JSON.stringify({code:0,data:{id:token==='bob'?2:1,status:'active'}}))
  }))
  return url+'/api/v1'
}
export async function fixture(t,options={}){
  const root=mkdtempSync(join(tmpdir(),'docs-test-'))
  t.after(()=>{
    if(dirname(resolve(root))===resolve(tmpdir())&&/^docs-test-[\w-]+$/.test(basename(root)))rmSync(root,{recursive:true,force:true})
  })
  const content=join(root,'content'),data=join(root,'data'),account='qa_user',password=randomUUID()
  mkdirSync(content)
  for(const lang of ['zh','en'])writeFileSync(join(content,lang+'.md'),'# '+lang+'\n\n## Test\n\nSample')
  const db=await isolated(t)
  const slug=options.slug||'admin'
  if(options.seed){mkdirSync(data);options.seed(data)}
  const server=await makeServer({db,slug,content,data,account,password,dist:resolve('dist'),...options})
  const url=await listen(t,server)
  let cookie=''
  async function api(op,body,extra={}){
    const headers={'X-Docs-Request':'1','Content-Type':'application/json',origin:url,cookie,...extra}
    const response=await fetch(url+'/docs/'+slug+'/api/'+op,{method:body?'POST':'GET',headers,body:JSON.stringify(body)})
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0]
    return {status:response.status,body:await response.json(),headers:response.headers}
  }
  const login=()=>api('login',{account,password})
  const settings=async changes=>api('settings',{...(await api('settings')).body,...changes})
  return {url,api,login,account,password,content,data,db,settings,cookie:()=>cookie}
}
