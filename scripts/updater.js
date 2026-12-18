// Run from the deployment checkout as a trusted host process, never in the web container.
import { execFileSync } from 'node:child_process'
import { closeSync, fsyncSync, mkdirSync, openSync, renameSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const repo='https://github.com/w7500890-world/wendang-xitong.git'
const once=process.argv.includes('--once')
const sha=/^[a-f0-9]{40}$/
const options={windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:60000,maxBuffer:4*1024*1024,
  env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'}}
const run=(name,args,extra={})=>execFileSync(name,args,{...options,...extra})
const git=(...args)=>run('git',['-c','credential.interactive=false','-c','http.followRedirects=false',...args]).toString().trim()
const docker=(...args)=>run('docker',args).toString().trim()
const compose=['compose','-f','docker-compose.yml']
const inside=[...compose,'exec','-T','docs']
const bridge=[...inside,'node','server/update-bridge.js']
function verify(valid){if(!valid)throw Error('检查未通过')}

// Compose can return dependency images too. Pin the target to the live service, never to output order.
export function runningImage(read=docker){
  const id=read(...compose,'ps','-q','docs')
  if(!/^[a-f0-9]{12,64}$/.test(id))throw Error('Expected one running docs container')
  const format='{{.Config.Image}} {{.Image}} {{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}'
  const [image,previous,project,service]=read('inspect','--type','container','--format',format,id).split(' ')
  if(!/^[a-z0-9][a-z0-9_-]*$/.test(project)||service!=='docs'||image!==`${project}-docs`||!/^sha256:[a-f0-9]{64}$/.test(previous)){
    throw Error('Unexpected docs container labels or image')
  }
  const images=read(...compose,'config','--images','docs').split(/\r?\n/)
  if(images.filter(name=>name===image).length!==1)throw Error('Expected one matching docs image in Compose')
  return {image,previous}
}

function backup(job){
  mkdirSync('.data/backups',{recursive:true,mode:0o700})
  const base=`.data/backups/${job}`
  const pg=[...compose,'exec','-T','docs-postgres']
  function save(ext,create,validate){
    const path=base+ext+'.partial'
    const fd=openSync(path,'wx',0o600)
    try{
      run('docker',create,{stdio:['ignore',fd,'pipe'],timeout:300000})
      fsyncSync(fd)
    }finally{closeSync(fd)}
    const input=openSync(path,'r')
    try{run('docker',validate,{stdio:[input,'ignore','pipe'],timeout:300000})}
    finally{closeSync(input)}
  }
  save('.tgz',[...inside,'tar','--exclude=*.tmp','-czf','-','-C','/','content/zh.md','content/en.md','data/history'],
    [...inside,'tar','-tzf','-'])
  save('.dump',[...pg,'pg_dump','-U','docs_app','-d','docs','-Fc'],[...pg,'pg_restore','--file=/dev/null'])
  for(const ext of ['.dump','.tgz'])renameSync(base+ext+'.partial',base+ext)
}
function build(commit,tag){
  // Changes to the build context, host scripts or deployment policy require manual review.
  git('diff','--quiet','--exit-code','HEAD',commit,'--','Dockerfile','.dockerignore','.gitattributes','docker-compose.yml','scripts/updater.js','deploy/init-postgres.sql')
  const input=run('git',['archive','--format=tar',commit,'Dockerfile','.dockerignore','package.json','package-lock.json','vite.config.js',
    'admin','reader','shared','server','tests'],{maxBuffer:64*1024*1024})
  run('docker',['build','--build-arg','VERIFY_UPDATE=1','--build-arg',`DOCS_REVISION=${commit}`,'-t',tag,'-'],
    {input,stdio:['pipe','ignore','inherit'],timeout:900000})
}
function install({job,current,latest,phase}){
  verify(typeof job==='string'&&/^[a-f0-9-]{36}$/.test(job))
  verify(phase==='fetching'||phase==='building')
  verify(typeof current==='string'&&(!current||sha.test(current)))
  verify(phase==='fetching'||(typeof latest==='string'&&sha.test(latest)))
  const report=(stage,id='')=>{
    console.log(new Date().toISOString(),job,stage,id)
    docker(...bridge,'report',job,stage,id)
  }
  let step='拉取仓库'
  try{
    verify(git('remote','get-url','origin')===repo)
    git('fetch','--quiet','--no-tags','--no-recurse-submodules',repo,'refs/heads/main')
    const target=git('rev-parse','--verify','FETCH_HEAD^{commit}')
    verify(sha.test(target));step='检查提交历史'
    git('merge-base','--is-ancestor',current||'HEAD',target)
    if(phase==='fetching')return report(target===current?'current':'ready',target)
    if(latest!==target||current===target)return report('changed',latest)
    step='检查运行镜像'
    const {image,previous}=runningImage()
    const next=`${image}:commit-${target}`
    step='构建、审计与测试';build(target,next)
    step='备份';report('backup',target)
    docker('tag',previous,`${image}:rollback-${job}`)
    backup(job)
    const switchTo=tag=>{
      docker('tag',tag,image)
      run('docker',[...compose,'up','-d','--no-build','--no-deps','--pull','never','--force-recreate','--wait','--wait-timeout','100','docs'],{timeout:150000})
    }
    step='切换容器';report('switching',target)
    try{
      switchTo(next)
      verify(docker(...inside,'node','-p','process.env.DOCS_REVISION')===target)
    }catch{
      console.error('健康检查失败，尝试恢复旧镜像',job)
      try{switchTo(previous)}catch{process.exitCode=1;return report('recovery',target)}
      return report('rolledBack',target)
    }
    report('installed',target)
  }catch{
    console.error('更新失败：'+step,job)
    if(once)process.exitCode=1
    report('failed')
  }
}
if(import.meta.main){
  if(process.argv.includes('--check-image')){
    try{console.log(runningImage().image)}
    catch{console.error('无法验证文档镜像，请检查 Compose 和容器标签。');process.exitCode=1}
  }else do{
    try{const job=JSON.parse(docker(...bridge,'poll'));if(job)install(job)}
    catch{console.error(new Date().toISOString(),'请检查 Docker、Compose 服务及更新桥。');if(once)process.exitCode=1}
    if(!once)await wait(10000)
  }while(!once)
}
