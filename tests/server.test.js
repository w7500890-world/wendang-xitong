import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { fixture, identities, listen } from './fixture.js'
import { adminAuth } from '../server/auth.js'
import { normalizeIP, parseTarget, store } from '../server/files.js'
import { updates } from '../server/updates.js'

test('admin APIs require a valid session, same-origin requests and password for changes',async t=>{
  const {api,login,password,account,url}=await fixture(t)
  for(const path of ['data','settings','reports','records','documents/en','rules','session','update'])assert.equal((await api(path)).status,401)
  assert.equal((await api('login',{account,password},{origin:'https://other.invalid'})).status,403)
  assert.equal((await api('login',{account,password},{'X-Docs-Request':''})).status,403)
  const signed=await login();assert.equal(signed.status,200)
  assert.match(signed.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/)
  assert.doesNotMatch(signed.headers.get('set-cookie'),/Max-Age|Expires/i)
  for(const path of ['documents/zh','settings','rules','update'])assert.equal((await api(path,{password:'incorrect',action:'install'})).status,403)
  assert.equal((await api('logout',{})).status,200)
  assert.equal((await api('session')).status,401)
  for(const path of ['/.env','/docs/md.md','/docs/.data/runtime/settings.json','/docs/records.ndjson','/docs/admin/api/../history/old.md'])assert.equal((await fetch(url+path)).status,404)
})
test('remembered login survives a restart, is bound to credentials and entry, and is revocable',async t=>{
  const {api,account,password,cookie,data,url}=await fixture(t)
  const saved=await api('login',{account,password,remember:true},{origin:url.replace('http:','https:'),'x-forwarded-proto':'https'})
  assert.equal(saved.status,200)
  assert.match(saved.headers.get('set-cookie'),/HttpOnly; SameSite=Strict; Secure; Max-Age=2592000/)
  const original=cookie(),req={headers:{cookie:original}}
  const restored=(secret=password,slug='admin')=>adminAuth(account,secret,'',data,()=>slug).valid(req)
  assert.ok(restored())
  assert.ok(!restored(password+'x'))
  assert.ok(!restored(password,'other'))
  for(const path of ['devices.json','records.ndjson']){
    const text=readFileSync(join(data,path),'utf8')
    for(const secret of [original.split('=')[1],password])assert.ok(!text.includes(secret))
  }
  assert.equal((await api('documents/zh',{password:'incorrect'})).status,403)
  const logout=await api('logout',{})
  assert.equal(logout.status,200)
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/)
  assert.ok(!restored())
  assert.equal((await api('session',undefined,{cookie:original})).status,401)
})
test('menu and direct login share a verified device, not the URL identity or a different host account',async t=>{
  const {api,account,password,cookie,data,url}=await fixture(t,{base:await identities(t)})
  const direct={authorization:'Bearer alice'},menu={...direct,'x-docs-embedded':'1'}
  const redir=await fetch(url+'/docs/admin?token=secret&src_url=private&lang=en',{redirect:'manual'})
  assert.equal(redir.headers.get('location'),'./admin/?lang=en')
  for(const [from,to] of [[direct,menu],[menu,direct]]){
    const res=await api('login',{account,password,remember:true},from)
    assert.equal(res.status,200)
    const saved=cookie()
    assert.equal((await api('session',undefined,to)).status,200)
    assert.equal((await api('session',undefined,{...to,authorization:'Bearer alice-renewed'})).status,200)
    for(const authorization of ['','Bearer bob','Bearer invalid']){
      const wrong={...to,authorization}
      assert.equal((await api('session?user_id=1',undefined,wrong)).status,401)
      assert.equal((await api('rules',{password},wrong)).status,401)
    }
    assert.equal((await api('logout',{},to)).status,200)
    assert.equal((await api('session',undefined,{...from,cookie:saved})).status,401)
    for(const file of ['devices.json','records.ndjson'])assert.doesNotMatch(readFileSync(join(data,file),'utf8'),/alice|Bearer|invalid/)
  }
})
test('only explicit opt-in lasts 30 days and a new login replaces the prior device',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {api,account,password,cookie,settings,data}=await fixture(t)
  const signIn=remember=>api('login',{account,password,remember})
  const check=async value=>(await api('session',undefined,{cookie:value})).status
  const short=await signIn('true')
  assert.doesNotMatch(short.headers.get('set-cookie'),/Max-Age/)
  t.mock.timers.tick(8*3600000)
  assert.equal(await check(cookie()),401)
  await signIn(true)
  const original=cookie()
  await signIn(false)
  assert.equal(await check(original),401)
  await signIn(true)
  const device=cookie()
  t.mock.timers.tick(30*86400000-1)
  assert.equal(await check(device),200)
  t.mock.timers.tick(1)
  assert.equal(await check(device),401)
  await signIn(true)
  assert.equal((await settings({slug:'new-admin'})).status,200)
  assert.deepEqual(JSON.parse(readFileSync(join(data,'devices.json'),'utf8')),[])
})
test('login throttling ignores forged forwarding headers',async t=>{
  const {api,login}=await fixture(t)
  for(let i=0;i<10;i++)assert.equal((await api('login',{account:'nobody',password:'wrong'},{'x-docs-client-ip':'192.0.2.'+i})).status,403)
  assert.equal((await login()).status,429)
})
test('Markdown changes are atomic, isolated, conflict-aware and restorable',async t=>{
  const {api,login,password,content,url}=await fixture(t);await login()
  const {text,revision}=(await api('documents/zh')).body
  const next={password,revision,text:'## 新文档\n\n2026'}
  const saved=await api('documents/zh',next);assert.equal(saved.status,200)
  assert.equal(readFileSync(join(content,'zh.md'),'utf8'),next.text)
  assert.equal(await (await fetch(url+'/docs/zh.md')).text(),next.text)
  assert.match(await (await fetch(url+'/en.md')).text(),/^# en/)
  assert.equal((await api('documents/zh',next)).status,409)
  const [{versions}]=(await api('data')).body
  const id=versions[0].id
  assert.equal((await api('documents/en?id='+id)).status,404)
  assert.equal((await api('documents/zh?id=../en.md')).status,404)
  assert.equal((await api('documents/zh?id='+id)).body.text,text)
  const restored=await api('documents/zh',{restore:id,revision:saved.body.revision,password})
  assert.equal(restored.body.text,text)
  writeFileSync(join(content,'zh.md'),'external')
  assert.equal((await api('documents/zh',next)).status,409)
  assert.equal((await api('documents/zh',{...next,text:'  '})).status,400)
  assert.equal((await api('documents/zh',{...next,text:'x'.repeat(1048577)})).status,400)
  assert.deepEqual(readdirSync(content).sort(),['en.md','zh.md'])
})
test('IPv4, mapped addresses, IPv6 and invalid masks',()=>{
  assert.equal(normalizeIP('::ffff:c000:201'),'192.0.2.1')
  assert.equal(normalizeIP('::ffff:192.0.2.1'),'192.0.2.1')
  assert.ok(parseTarget('2001:db8::/32').matches('2001:db8:3::1'))
  assert.ok(!parseTarget('192.0.2.0/24').matches('192.0.3.1'))
  for(const bad of ['bad','1.2.3.4/33','::/129','::/','1.2.3.4/3/2'])assert.throws(()=>parseTarget(bad))
})
test('IP restrictions apply to direct reads; reports retain actual rejection status',async t=>{
  const {api,login,url,password,settings}=await fixture(t,{proxy:'127.0.0.1'});await login()
  const rule={type:'ip',target:'192.0.2.0/24',reason:'test',until:0,password}
  assert.equal((await api('rules',rule)).status,200)
  assert.equal((await api('rules',rule)).status,409)
  const opt={headers:{'X-Docs-Client-IP':'192.0.2.7'}}
  assert.equal((await fetch(url+'/docs/zh.md',opt)).status,403)
  assert.equal((await fetch(url+'/en.md',{...opt,method:'HEAD'})).status,403)
  assert.equal((await fetch(url+'/en.md')).status,200)
  const id=(await api('rules')).body.items[0].id
  await api('rules',{remove:id,password})
  assert.equal((await fetch(url+'/zh.md',opt)).status,200)
  assert.equal((await settings({online:false})).status,200)
  assert.equal((await fetch(url+'/zh.md')).status,503)
  const report=(await api('reports?days=1')).body
  assert.deepEqual([report.zh,report.en,report.views,report.denied,report.unique],[1,1,2,2,2])
  assert.equal((await api('records?status=403&q=192.0.2&lang=zh')).body.total,1)
  assert.equal((await api('records?status=503')).body.total,1)
})
test('user rules require an active profile from the configured upstream, never URL claims',async t=>{
  const base=await listen(t,createServer((req,res)=>{
    if(req.url!=='/api/v1/auth/me'||req.headers.authorization!=='Bearer valid-test')res.writeHead(401)
    res.end(JSON.stringify({code:0,data:{id:7,status:'active'}}))
  }))
  const {url,api,password,login,settings,data}=await fixture(t,{base:base+'/api/v1'});await login()
  const rule={type:'user',target:'7',reason:'test',until:0,password}
  assert.equal((await api('rules',rule)).status,400)
  assert.equal((await settings({restricted:true})).status,200)
  const read=token=>fetch(url+'/docs/en.md?user_id=5&token=ignore-this',{headers:{authorization:'Bearer '+token}})
  assert.equal((await read('bad-test')).status,401)
  assert.equal((await read('valid-test')).status,200)
  await api('rules',rule)
  assert.equal((await read('valid-test')).status,403)
  assert.equal((await settings({restricted:false})).status,400)
  assert.equal((await api('records?status=401')).body.total,1)
  const log=readFileSync(join(data,'records.ndjson'),'utf8')
  for(const secret of [password,'valid-test','ignore-this'])assert.ok(!log.includes(secret))
})
test('reader language is not a setting; legacy files keep other fields until the next save',async t=>{
  const {url,api,login,settings,data,content}=await fixture(t);await login()
  assert.equal('language' in (await api('settings')).body,false)
  const result=await settings({name:'Help',language:'en',retention:17})
  assert.equal(result.status,200)
  assert.equal('language' in result.body,false)
  assert.deepEqual(await (await fetch(url+'/docs/config.json')).json(),{name:'Help',restricted:false})
  const path=join(data,'settings.json')
  const saved=JSON.parse(readFileSync(path,'utf8'))
  assert.equal('language' in saved,false)
  const legacy=JSON.stringify({...saved,language:'en'})
  writeFileSync(path,legacy)
  const reopened=store(content,data,null)
  assert.deepEqual(reopened.snapshot(),result.body)
  assert.equal(readFileSync(path,'utf8'),legacy)
  reopened.saveSettings({...reopened.snapshot(),online:false})
  assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),{...saved,online:false})
})
test('entry changes revoke all sessions; reserved routes and stale settings are rejected',async t=>{
  const {url,api,password,login,settings,cookie}=await fixture(t);await login()
  const old=cookie(),config=(await api('settings')).body
  assert.equal((await settings({slug:'assets'})).status,400)
  assert.equal((await settings({restricted:true})).status,400)
  assert.equal((await settings({name:'Documentation'})).status,200)
  assert.equal((await api('settings',{...config,password})).status,409)
  assert.equal((await settings({slug:'new-admin'})).status,200)
  assert.equal((await api('session')).status,404)
  assert.equal((await fetch(url+'/docs/new-admin/api/session',{headers:{cookie:old,'X-Docs-Request':'1'}})).status,401)
  const redirect=await fetch(url+'/docs/new-admin',{redirect:'manual'})
  assert.equal(new URL(redirect.headers.get('location'),redirect.url).pathname,'/docs/new-admin/')
})
test('updates require agent, exclusive claim, exact confirmed revision and a valid transition',async t=>{
  const revision='a'.repeat(40),latest='b'.repeat(40)
  const {api,login,password,data}=await fixture(t,{revision});await login()
  const proxy=updates(data,revision)
  assert.equal((await api('update',{action:'check'})).status,503)
  assert.equal(proxy.claim(),null)
  assert.equal((await api('update',{action:'check'})).status,200)
  const task=proxy.claim();assert.equal(proxy.claim(),null)
  assert.equal((await api('update',{action:'check'})).status,409)
  assert.throws(()=>proxy.advance(task.job,'installed',latest))
  proxy.advance(task.job,'ready',latest)
  assert.equal((await api('update',{action:'install',target:revision,password})).status,409)
  assert.equal((await api('update',{action:'install',target:latest,password})).status,200)
  const next=proxy.claim();assert.equal(next.phase,'building')
  for(const phase of ['backup','switching'])proxy.advance(next.job,phase,latest)
  assert.throws(()=>proxy.advance(next.job,'installed',latest))
  updates(data,latest).advance(next.job,'installed',latest)
  assert.equal(proxy.status().phase,'installed')
})
