import { once } from 'node:events'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { makeServer } from '../server/http.js'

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
  const server=makeServer({content,data,account,password,dist:resolve('dist'),...options})
  const url=await listen(t,server)
  let cookie=''
  async function api(op,body,extra={}){
    const headers={'X-Docs-Request':'1','Content-Type':'application/json',origin:url,cookie,...extra}
    const response=await fetch(url+'/docs/admin/api/'+op,{method:body?'POST':'GET',headers,body:JSON.stringify(body)})
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0]
    return {status:response.status,body:await response.json(),headers:response.headers}
  }
  const login=()=>api('login',{account,password})
  const settings=async changes=>api('settings',{...(await api('settings')).body,...changes,password})
  return {url,api,login,account,password,content,data,settings,cookie:()=>cookie}
}
