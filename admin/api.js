import { ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { notify, clearFeedback } from './feedback.js'

export const account=ref('')
if(location.search||location.hash)history.replaceState(null,'',location.pathname)
export const canRemember=ref(window.isSecureContext)
const events=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('docs.desk:'+location.pathname):null
let generation=0
export function clearSession(){
  generation++;account.value='';ElMessageBox.close();clearFeedback()
}
export function observeSession(refresh){
  function message(e){
    if(e.data==='logout')clearSession()
    if(e.data==='remember')void refresh()
  }
  function resume(e){if(e.persisted)void refresh()}
  window.addEventListener('pageshow',resume)
  events?.addEventListener('message',message)
  return ()=>{
    window.removeEventListener('pageshow',resume)
    events?.removeEventListener('message',message)
  }
}
export async function api(path,input){
  const start=generation
  const headers={'X-Docs-Request':'1'}
  if(input)headers['Content-Type']='application/json'
  const response=await fetch('./api/'+path,{headers,method:input?'POST':'GET',body:input?JSON.stringify(input):undefined,
    redirect:'error',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)})
  const data=await response.json().catch(()=>null)
  if(start!==generation)throw Error('请重新登录')
  if(response.status===401)clearSession()
  if(!response.ok||!data)throw Error(data?.error||'无法读取数据，请检查服务状态')
  if(path==='logout')events?.postMessage('logout')
  if(path==='login'&&input.remember)events?.postMessage('remember')
  return data
}
export function failure(e){
  if(e!=='cancel'&&e!=='close')notify(e.message||'请求失败，请重试')
}
export async function confirmWrite(path,body,title){
  const update=path==='update'
  const current=generation
  await ElMessageBox.confirm(update?`将安装 ${body.target.slice(0,12)}。服务会短暂重启。`:title,update?'确认更新':'确认操作',{
    confirmButtonText:update?'确认更新':'确认',cancelButtonText:'取消',closeOnClickModal:false,
    confirmButtonType:body.restore||body.remove?'danger':'primary'
  })
  if(current!==generation)throw Error('请重新登录')
  return api(path,body)
}
export function download(name,content,type='text/markdown'){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
export const when=stamp=>stamp?new Date(stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无'
export const bytes=n=>n<1024?`${n} B`:`${(n/1024).toFixed(1)} KB`
