import { updates } from './updates.js'
import { resolve } from 'node:path'

// Invoked via docker compose exec only. No HTTP endpoint can claim/finish jobs.
const worker=updates(resolve(process.env.DATA_DIR||'.data/runtime'),process.env.DOCS_REVISION)
const [op,job,phase,sha]=process.argv.slice(2)
if(op==='poll')console.log(JSON.stringify(worker.claim()))
else if(op==='report')worker.advance(job,phase,sha)
else throw Error('Unknown operation')
