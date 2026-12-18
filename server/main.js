import { makeServer } from './http.js'
import { resolve } from 'node:path'
const env=process.env
const app=makeServer({
  account:env.DOCS_ADMIN, password:env.DOCS_PASSWORD, proxy:env.TRUSTED_PROXY,
  base:env.SUB2API_API_BASE, revision:env.DOCS_REVISION,
  content:resolve(env.CONTENT_DIR||'html'), data:resolve(env.DATA_DIR||'.data/runtime'), dist:resolve('dist')
})
app.listen(Number(env.PORT||8088),env.HOST||'127.0.0.1')
process.on('SIGTERM',()=>app.close())
