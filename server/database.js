import pg from 'pg'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, check, day, parseTarget } from './files.js'

pg.types.setTypeParser(20,Number)
export function postgres(options={}){
  if(!options.connectionString && (!process.env.PGHOST || !process.env.PGPASSWORD || process.env.PGDATABASE!=='docs'))throw Error('Missing docs PostgreSQL configuration')
  const pool=new pg.Pool({max:10,connectionTimeoutMillis:5000,statement_timeout:30000,idle_in_transaction_session_timeout:30000,...options})
  pool.on('error',()=>console.error('PostgreSQL connection lost'))
  return {
    query:(sql,args)=>pool.query(sql,args),
    transaction:async fn=>{
      const client=await pool.connect()
      let discard=false
      try {
        await client.query('BEGIN')
        const result=await fn((sql,args)=>client.query(sql,args))
        await client.query('COMMIT')
        return result
      }catch(e){
        try{await client.query('ROLLBACK')}catch{discard=true}
        throw e
      }finally{client.release(discard)}
    },
    close:()=>pool.end()
  }
}

export function database(driver){
  const scope=new AsyncLocalStorage()
  const run=(sql,args=[]) => (scope.getStore()||driver.query)(sql,args)
  const rows=async (sql,...args)=>(await run(sql,args)).rows
  const first=async (sql,...args)=>(await rows(sql,...args))[0]
  const write=fn=>scope.getStore()?fn():driver.transaction(async query=>{
    await query('SELECT pg_advisory_xact_lock(718092)',[])
    return scope.run(query,fn)
  })
  async function initialize(dir){
    await write(async()=>{
      for(const sql of [
        'CREATE TABLE IF NOT EXISTS docs_settings(id integer PRIMARY KEY CHECK(id=1), config jsonb NOT NULL)',
        'CREATE TABLE IF NOT EXISTS docs_rules(id uuid PRIMARY KEY, body jsonb NOT NULL)',
        'CREATE TABLE IF NOT EXISTS docs_devices(fingerprint text PRIMARY KEY, expires bigint NOT NULL, scope text NOT NULL)',
        'CREATE TABLE IF NOT EXISTS docs_records(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL, date_key text NOT NULL, body jsonb NOT NULL)',
        'CREATE INDEX IF NOT EXISTS docs_records_date ON docs_records(kind,date_key,id DESC)',
        'CREATE TABLE IF NOT EXISTS docs_update(id integer PRIMARY KEY CHECK(id=1), task jsonb NOT NULL, heartbeat bigint NOT NULL DEFAULT 0)'
      ])await run(sql)
      if(await first('SELECT id FROM docs_settings WHERE id=1'))return
      const {name,retention,online,restricted}=readJson(join(dir,'settings.json'),{name:'灵VAI',online:true,restricted:false,retention:30})
      check(typeof name==='string' && typeof online==='boolean' && typeof restricted==='boolean' && Number.isInteger(retention) && retention>=1 && retention<=90,'旧设置无效')
      await run('INSERT INTO docs_settings VALUES(1,$1)',[{name,online,restricted,retention}])
      const rules=readJson(join(dir,'rules.json'),[])
      for(const rule of rules){
        if(rule.type==='ip')parseTarget(rule.target)
        await run('INSERT INTO docs_rules VALUES($1,$2)',[rule.id,rule])
      }
      const file=join(dir,'records.ndjson')
      const lines=existsSync(file)?readFileSync(file,'utf8').split('\n'):[]
      let imported=0
      for(let i=0;i<lines.length;i+=500){
        const batch=[]
        for(const [index,line] of lines.slice(i,i+500).entries()){
          if(!line.trim())continue
          try{
            const body=JSON.parse(line)
            check(['access','audit'].includes(body.kind)&&Number.isSafeInteger(body.at))
            batch.push({date:day(body.at),body})
          }catch{throw Error(`records.ndjson 第 ${i+index+1} 行无效，迁移已中止，请从备份核对原记录`)}
        }
        await run(`INSERT INTO docs_records(kind,date_key,body) SELECT item->'body'->>'kind',item->>'date',item->'body' FROM jsonb_array_elements($1::jsonb) item`,[JSON.stringify(batch)])
        imported+=batch.length
      }
      // Login fingerprints are bound to the old URL. Do not restore device grants or replay old update jobs.
      await run('INSERT INTO docs_update(id,task) VALUES(1,$1)',[{phase:'idle',at:0,latest:''}])
      const counts=await first('SELECT (SELECT count(*) FROM docs_rules) rules,(SELECT count(*) FROM docs_records) records')
      check(Number(counts.rules)===rules.length&&Number(counts.records)===imported,'迁移记录数不一致')
    })
  }
  return {rows,first,run,write,initialize,close:driver.close}
}
