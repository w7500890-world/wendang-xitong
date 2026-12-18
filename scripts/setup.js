import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'

for(const lang of ['zh','en'])if(!statSync(`html/${lang}.md`).size)throw Error(`缺少 html/${lang}.md`)
mkdirSync('.data/runtime',{recursive:true,mode:0o700})
if(existsSync('.env'))console.log('已保留现有 .env。')
else{
  let revision=''
  try{revision=execFileSync('git',['rev-parse','--verify','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{}
  const account='docs_'+randomBytes(6).toString('hex')
  const password=randomBytes(30).toString('base64url')
  const key=()=>randomBytes(32).toString('hex')
  const settings={DOCS_ADMIN:account,DOCS_PASSWORD:password,DOCS_ADMIN_PATH:'admin-'+key().slice(0,24),
    DOCS_PG_ROOT_PASSWORD:key(),DOCS_PG_PASSWORD:key(),DOCS_REVISION:revision,DOCS_PORT:8088,SUB2API_API_BASE:'',TRUSTED_PROXY:''}
  writeFileSync('.env',Object.entries(settings).map(([k,v])=>`${k}=${v}\n`).join(''),{mode:0o600,flag:'wx'})
  console.log('已在本机 .env 中生成随机管理凭据，请妥善保管。')
}
