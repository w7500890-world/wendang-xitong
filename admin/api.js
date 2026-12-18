import { ref } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'

export const account=ref('')
const embedded=window.parent!==window
function storedToken(){try{return localStorage.getItem('auth_token')||''}catch{return ''}}
function menuCredential(){
  const values=new URLSearchParams(location.search).getAll('token')
  return embedded && !storedToken() && values.length===1?values[0]:''
}
let menuToken=menuCredential()
if(location.search||location.hash)history.replaceState(null,'',location.pathname)
const credential=()=>storedToken()||menuToken
export const canRemember=ref(window.isSecureContext&&(!embedded||!!credential()))
const events=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('docs.desk:'+location.pathname):null
let generation=0
export function clearSession(){
  generation++;account.value='';ElMessageBox.close()
}
export function observeSession(refresh){
  function storage(e){
    if(e.storageArea!==localStorage || (e.key!==null && e.key!=='auth_token'))return
    menuToken=''
    canRemember.value=window.isSecureContext&&(!embedded||!!credential())
    if(!e.newValue)clearSession()
    else void refresh()
  }
  function message(e){
    if(e.data==='logout')clearSession()
    if(e.data==='remember')void refresh()
  }
  function resume(e){if(e.persisted)void refresh()}
  window.addEventListener('storage',storage)
  window.addEventListener('pageshow',resume)
  events?.addEventListener('message',message)
  return ()=>{
    window.removeEventListener('storage',storage)
    window.removeEventListener('pageshow',resume)
    events?.removeEventListener('message',message)
  }
}
export async function api(path,input){
  const start=generation,token=credential()
  const headers={'X-Docs-Request':'1'}
  if(embedded)headers['X-Docs-Embedded']='1'
  if(token)headers.Authorization='Bearer '+token
  if(input)headers['Content-Type']='application/json'
  const response=await fetch('./api/'+path,{headers,method:input?'POST':'GET',body:input?JSON.stringify(input):undefined,
    redirect:'error',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)})
  const data=await response.json().catch(()=>null)
  if(start!==generation || token!==credential())throw Error('请重新登录')
  if(response.status===401)clearSession()
  if(!response.ok||!data)throw Error(data?.error||'无法读取数据，请检查服务状态')
  if(path==='logout')events?.postMessage('logout')
  if(path==='login'&&input.remember)events?.postMessage('remember')
  return data
}
export function failure(e){
  if(e!=='cancel'&&e!=='close')ElMessage.error(e.message||'请求失败，请重试')
}
export async function confirmWrite(path,body,title){
  const {value:password}=await ElMessageBox.prompt('请再次输入管理员密码',title,{
    inputType:'password',inputPlaceholder:'管理员密码',confirmButtonText:'确认',cancelButtonText:'取消',
    closeOnClickModal:false,inputValidator:v=>!!v||'请输入密码'
  })
  return api(path,{...body,password})
}
export function download(name,content,type='text/markdown'){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}))
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
export const when=stamp=>stamp?new Date(stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'暂无'
export const bytes=n=>n<1024?`${n} B`:`${(n/1024).toFixed(1)} KB`
