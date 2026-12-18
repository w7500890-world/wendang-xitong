import test from 'node:test'
import pkg from '../package.json' with {type:'json'}
import assert from 'node:assert/strict'
import { decodeJwt } from 'jose'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { fixture, listen } from './fixture.js'
import { adminAuth } from '../server/auth.js'
import { day, normalizeIP, parseTarget } from '../server/files.js'
import { updates } from '../server/updates.js'

test('admin APIs require a valid session, same-origin requests and no password after login',async t=>{
  const {api,login,password,account,url}=await fixture(t)
  for(const path of ['data','settings','reports','records','documents/en','rules','session','update'])assert.equal((await api(path)).status,401)
  assert.equal((await api('login',{account,password},{origin:'https://other.invalid'})).status,403)
  assert.equal((await api('login',{account,password},{'X-Docs-Request':''})).status,403)
  const signed=await login();assert.equal(signed.status,200)
  assert.match(signed.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/)
  assert.doesNotMatch(signed.headers.get('set-cookie'),/Max-Age|Expires/i)
  for(const path of ['documents/zh','settings','rules','update'])assert.equal((await api(path,{action:'install'},{origin:'https://other.invalid'})).status,403)
  assert.equal((await api('logout',{})).status,200)
  assert.equal((await api('session')).status,401)
  for(const path of ['/.env','/docs/md.md','/docs/.data/runtime/settings.json','/docs/records.ndjson','/docs/admin/api/../history/old.md'])assert.equal((await fetch(url+path)).status,404)
})
test('remembered login survives a restart, is bound to credentials and entry, and is revocable',async t=>{
  const {api,account,password,cookie,db,url}=await fixture(t)
  const saved=await api('login',{account,password,remember:true},{origin:url.replace('http:','https:'),'x-forwarded-proto':'https'})
  assert.equal(saved.status,200)
  assert.match(saved.headers.get('set-cookie'),/HttpOnly; SameSite=Strict; Secure; Max-Age=2592000/)
  const original=cookie(),req={headers:{cookie:original}}
  const claims=decodeJwt(original.split('=')[1])
  assert.equal(claims.iss,'docs')
  assert.equal(claims.aud,'docs-admin')
  assert.equal(claims.sub,account)
  assert.equal(claims.kind,'device')
  assert.equal((await api('session',undefined,{cookie:original.slice(0,-8)+'abcdefgh'})).status,401)
  assert.equal((await api('session',undefined,{cookie:'docs_desk='+'0'.repeat(64)})).status,401)
  const restored=(secret=password,slug='admin')=>adminAuth(account,secret,'',db,slug).valid(req)
  assert.ok(await restored())
  assert.ok(!await restored(password+'x'))
  assert.ok(!await restored(password,'other'))
  for(const table of ['docs_devices','docs_records']){
    const text=JSON.stringify(await db.rows('SELECT * FROM '+table))
    for(const secret of [original.split('=')[1],password])assert.ok(!text.includes(secret))
  }
  assert.equal((await api('documents/zh',{})).status,400)
  const logout=await api('logout',{})
  assert.equal(logout.status,200)
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/)
  assert.ok(!await restored())
  assert.equal((await api('session',undefined,{cookie:original})).status,401)
})
test('admin login and edits work in either entry point with no host calls or host credentials',async t=>{
  let calls=0
  const base=await listen(t,createServer((_req,res)=>{calls++;res.writeHead(503).end()}))
  const {api,account,password,cookie,db,url,settings}=await fixture(t,{base})
  const direct={},menu={'x-docs-embedded':'1'}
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
      assert.equal((await api('session?user_id=1',undefined,wrong)).status,200)
      assert.equal((await api('session',undefined,{...wrong,cookie:''})).status,401)
      const config=(await api('settings')).body
      assert.equal((await api('settings',config,wrong)).status,200)
    }
    assert.equal((await api('logout',{},to)).status,200)
    assert.equal((await api('session',undefined,{...from,cookie:saved})).status,401)
    for(const table of ['docs_devices','docs_records'])assert.doesNotMatch(JSON.stringify(await db.rows('SELECT * FROM '+table)),/alice|Bearer|invalid/)
  }
  assert.equal(calls,0)
  await api('login',{account,password})
  assert.equal((await settings({restricted:true})).status,200)
  assert.equal((await fetch(url+'/docs/zh.md',{headers:{authorization:'Bearer alice'}})).status,503)
  assert.equal(calls,1)
})
test('only explicit opt-in lasts 30 days and a new login replaces the prior device',async t=>{
  let now=Date.now()
  const {api,account,password,cookie,settings,db}=await fixture(t,{clock:()=>now})
  const signIn=remember=>api('login',{account,password,remember})
  const check=async value=>(await api('session',undefined,{cookie:value})).status
  const short=await signIn('true')
  assert.doesNotMatch(short.headers.get('set-cookie'),/Max-Age/)
  now+=9*3600000
  assert.equal(await check(cookie()),401)
  await signIn(true)
  const original=cookie()
  await signIn(false)
  assert.equal(await check(original),401)
  await signIn(true)
  const device=cookie()
  now+=30*86400000-1
  assert.equal(await check(device),200)
  now++
  assert.equal(await check(device),401)
  await signIn(true)
  assert.equal((await settings({slug:'new-admin'})).status,400)
  assert.equal((await db.rows('SELECT * FROM docs_devices')).length,1)
})
test('login throttling ignores forged forwarding headers',async t=>{
  const {api,login}=await fixture(t)
  for(let i=0;i<10;i++)assert.equal((await api('login',{account:'nobody',password:'wrong'},{'x-docs-client-ip':'192.0.2.'+i})).status,403)
  assert.equal((await login()).status,429)
})
test('Markdown changes are atomic, isolated, conflict-aware and restorable',async t=>{
  const {api,login,password,content,url}=await fixture(t);await login()
  const {text,revision}=(await api('documents/zh')).body
  const next={revision,text:'## 新文档\n\n2026'}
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
  const restored=await api('documents/zh',{restore:id,revision:saved.body.revision})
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
  const rule={type:'ip',target:'192.0.2.0/24',reason:'test',until:0}
  assert.equal((await api('rules',rule)).status,200)
  assert.equal((await api('rules',rule)).status,409)
  const opt={headers:{'X-Docs-Client-IP':'192.0.2.7'}}
  assert.equal((await fetch(url+'/docs/zh.md',opt)).status,403)
  assert.equal((await fetch(url+'/en.md',{...opt,method:'HEAD'})).status,403)
  assert.equal((await fetch(url+'/en.md')).status,200)
  const id=(await api('rules')).body.items[0].id
  await api('rules',{remove:id})
  assert.equal((await fetch(url+'/zh.md',opt)).status,200)
  assert.equal((await settings({online:false})).status,200)
  assert.equal((await fetch(url+'/zh.md')).status,503)
  const report=(await api('reports?days=1')).body
  assert.deepEqual([report.zh,report.en,report.views,report.denied,report.unique],[1,1,2,2,2])
  assert.equal((await api('records?status=403&q=192.0.2&lang=zh')).body.total,1)
  assert.equal((await api('records?status=503')).body.total,1)
})
test('custom reports include both Beijing dates, count each IP once and distinguish expired logs from zero',async t=>{
  const {api,login,db,settings}=await fixture(t)
  const today=Date.parse(day()+'T00:00:00+08:00')
  const ago=n=>day(today-n*86400000)
  const range=(from,to)=>api(`reports?from=${from}&to=${to}`)
  assert.equal((await range(ago(3),ago(1))).status,401)
  await login()
  const first=today-3*86400000
  for(const [at,ip,lang,status] of [[first-1,'a','zh',200],[first,'a','zh',200],[first,'b','en',403],
    [today-1,'a','en',200],[today-1,'c','en',200],[today,'d','zh',200]]){
    await db.run('INSERT INTO docs_records(kind,date_key,body) VALUES($1,$2,$3)',['access',day(at),{ip,lang,status,at}])
  }
  const {body:r}=await range(ago(3),ago(1))
  assert.deepEqual([r.views,r.unique,r.zh,r.en,r.denied],[3,2,1,2,1])
  assert.deepEqual(r.days.map(row=>[row.date,row.views]),[[ago(1),2],[ago(2),0],[ago(3),1]])
  assert.deepEqual((await range(ago(0),ago(0))).body,(await api('reports?days=1')).body)
  assert.equal((await settings({retention:2})).status,200)
  const partial=(await range(ago(2),ago(1))).body
  assert.equal(partial.retainedFrom,ago(1))
  assert.deepEqual([partial.views,partial.days[1].views],[2,null])
  assert.equal((await range(ago(3),ago(2))).body.views,null)
  assert.equal((await api('reports?days=30')).body.days.length,2)
})
test('report ranges validate real dates, the 366-day boundary, future and ambiguous requests',async t=>{
  const {api,login}=await fixture(t);await login()
  const leap=(await api('reports?from=2024-02-28&to=2024-03-01')).body
  assert.deepEqual(leap.days.map(row=>row.date),['2024-03-01','2024-02-29','2024-02-28'])
  assert.equal((await api('reports?from=2024-01-01&to=2024-12-31')).body.days.length,366)
  for(const q of ['days=7abc','days=7&days=1','from=2024-03-01','to=2024-03-01','from=2023-02-29&to=2023-03-01',
    'from=2024-2-29&to=2024-03-01','from=2024-03-01&to=2024-02-29','from=2024-01-01&to=2025-01-01',
    'from=2999-01-01&to=2999-01-02','days=1&from=2024-02-29&to=2024-03-01','from=2024-02-29&from=2024-02-28&to=2024-03-01']){
    assert.equal((await api('reports?'+q)).status,400,q)
  }
})
test('user rules require an active profile from the configured upstream, never URL claims',async t=>{
  const base=await listen(t,createServer((req,res)=>{
    if(req.url!=='/api/v1/auth/me'||req.headers.authorization!=='Bearer valid-test')res.writeHead(401)
    res.end(JSON.stringify({code:0,data:{id:7,status:'active'}}))
  }))
  const {url,api,password,login,settings,db}=await fixture(t,{base:base+'/api/v1'});await login()
  const rule={type:'user',target:'7',reason:'test',until:0}
  assert.equal((await api('rules',rule)).status,400)
  assert.equal((await settings({restricted:true})).status,200)
  const read=token=>fetch(url+'/docs/en.md?user_id=5&token=ignore-this',{headers:{authorization:'Bearer '+token}})
  assert.equal((await read('bad-test')).status,401)
  assert.equal((await read('valid-test')).status,200)
  await api('rules',rule)
  assert.equal((await read('valid-test')).status,403)
  assert.equal((await settings({restricted:false})).status,400)
  assert.equal((await api('records?status=401')).body.total,1)
  const log=JSON.stringify(await db.rows('SELECT * FROM docs_records'))
  for(const secret of [password,'valid-test','ignore-this'])assert.ok(!log.includes(secret))
})
test('a truncated legacy log fails closed without printing the bad record',async t=>{
  await assert.rejects(fixture(t,{seed(dir){
    writeFileSync(join(dir,'records.ndjson'),'{"kind":"access","at":1}\n{"kind":"audit","event":"private')
  }}),error=>error.message.includes('第 2 行')&&!error.message.includes('private'))
})
test('legacy settings, rules and records migrate once; paths and languages never migrate',async t=>{
  const {api,login,settings,data,db,url}=await fixture(t,{slug:'admin-private',seed(dir){
    writeFileSync(join(dir,'settings.json'),JSON.stringify({name:'Help',retention:17,online:true,restricted:false,slug:'old',language:'en'}))
    writeFileSync(join(dir,'rules.json'),JSON.stringify([{id:'00000000-0000-0000-0000-000000000123',target:'192.0.2.1',type:'ip',until:0,at:1}]))
    writeFileSync(join(dir,'records.ndjson'),JSON.stringify({at:Date.now(),kind:'access',ip:'192.0.2.2',status:200,lang:'zh'}))
  }})
  await login()
  const config=(await api('settings')).body
  assert.equal(config.name,'Help');assert.equal('language' in config||'slug' in config,false)
  assert.equal((await api('rules')).body.items.length,1)
  assert.equal((await api('records')).body.total,1)
  assert.equal((await settings({slug:'new-admin'})).status,400)
  assert.equal((await settings({restricted:true})).status,400)
  assert.equal((await settings({name:'Documentation'})).status,200)
  assert.equal((await api('settings',config)).status,409)
  await db.initialize(data)
  assert.equal((await api('records')).body.total,1)
  assert.deepEqual(await (await fetch(url+'/docs/config.json')).json(),{name:'Documentation',restricted:false})
  for(const slug of ['admin','old','new-admin'])assert.equal((await fetch(url+'/docs/'+slug+'/api/session')).status,404)
  const redirect=await fetch(url+'/docs/admin-private',{redirect:'manual'})
  assert.equal(new URL(redirect.headers.get('location'),redirect.url).pathname,'/docs/admin-private/')
})
test('updates require agent, exclusive claim, exact confirmed revision and a valid transition',async t=>{
  const revision='a'.repeat(40),latest='b'.repeat(40)
  const {api,login,db}=await fixture(t,{revision});await login()
  const proxy=updates(db,revision)
  assert.equal((await api('update',{action:'check'})).status,503)
  assert.equal((await proxy.status()).version,pkg.version.replace(/\.0$/, ''))
  assert.equal(await proxy.claim(),null)
  assert.equal((await api('update',{action:'check'})).status,200)
  const task=await proxy.claim();assert.equal(await proxy.claim(),null)
  assert.equal((await api('update',{action:'check'})).status,409)
  await assert.rejects(()=>proxy.advance(task.job,'installed',latest))
  await proxy.advance(task.job,'ready',latest)
  assert.equal((await api('update',{action:'install',target:revision})).status,409)
  assert.equal((await api('update',{action:'install',target:latest})).status,200)
  const next=await proxy.claim();assert.equal(next.phase,'building')
  for(const phase of ['backup','switching'])await proxy.advance(next.job,phase,latest)
  await assert.rejects(()=>proxy.advance(next.job,'installed',latest))
  await updates(db,latest).advance(next.job,'installed',latest)
  assert.equal((await proxy.status()).phase,'installed')
})
