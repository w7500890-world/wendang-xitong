import { updates } from './updates.js'
import { database,postgres } from './database.js'

const db=database(postgres())
const worker=updates(db,process.env.DOCS_REVISION)
const [op,job,phase,sha]=process.argv.slice(2)
try{
  if(op==='poll')console.log(JSON.stringify(await worker.claim()))
  else if(op==='report')await worker.advance(job,phase,sha)
  else throw Error('Unknown operation')
}finally{await db.close()}
