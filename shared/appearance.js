import { ref, watchEffect } from 'vue'

const root = document.documentElement
const params = new URLSearchParams(location.search)
// Sub2API also sends ui_mode=embedded to the new-window link.
export const embedded = window.parent !== window
let host
try { if (embedded) host=window.parent.document.documentElement } catch { /* cross-origin */ }
function read(key) { try { return localStorage.getItem(key) } catch { return null } }
const theme = value => ['dark','light','system'].includes(value) ? value : undefined
function locale(value) {
  const code=value?.toLowerCase().split(/[-_]/)[0]
  return ['zh','en'].includes(code)?code:undefined
}
const system=matchMedia('(prefers-color-scheme:dark)')
const preferred=ref(system.matches)
const fromHost=()=>host?(host.classList.contains('dark')?'dark':'light'):undefined
const mode=ref(theme(params.get('theme')) || fromHost() || theme(read('theme')) || 'system')
export const lang=ref(locale(params.get('lang')) || locale(host?.lang) || locale(read('sub2api_locale')) || 'zh')
export const t=(zh,en)=>lang.value==='en'?en:zh
const suppliedToken=params.has('token')?params.get('token'):undefined
export const siteToken=()=>suppliedToken ?? read('auth_token') ?? ''
if(location.search) history.replaceState(null,'',location.pathname+location.hash)
root.classList.toggle('embedded',embedded)
watchEffect(()=>{
  root.classList.toggle('dark',mode.value==='system'?preferred.value:mode.value==='dark')
  root.lang=t('zh-CN','en')
},{flush:'sync'})
system.addEventListener('change',e=>preferred.value=e.matches)
if(host){
  new MutationObserver(changes=>{
    for (const change of changes) {
      if (change.attributeName==='lang') lang.value=locale(host.lang)||lang.value
      if (change.attributeName==='class' && !!change.oldValue?.split(/\s+/).includes('dark')!==host.classList.contains('dark')) mode.value=fromHost()
    }
  }).observe(host,{attributes:true,attributeOldValue:true,attributeFilter:['class','lang']})
}
window.addEventListener('storage',event=>{
  if(event.key==='theme') mode.value=theme(event.newValue)||fromHost()||'system'
  if(event.key==='sub2api_locale') lang.value=locale(event.newValue)||locale(host?.lang)||'zh'
})
