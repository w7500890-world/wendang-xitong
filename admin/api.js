import { ref } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'

export const account=ref('')
export async function api(path,input){
  const headers={'X-Docs-Request':'1'}
  if(input)headers['Content-Type']='application/json'
  const response=await fetch('./api/'+path,{headers,method:input?'POST':'GET',body:input?JSON.stringify(input):undefined,
    redirect:'error',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)})
  if(response.status===401){account.value='';ElMessageBox.close()}
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data)throw Error(data?.error||'无法读取数据，请检查服务状态')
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
