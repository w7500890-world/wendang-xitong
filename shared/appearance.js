import { ref, watchEffect } from 'vue'

const root = document.documentElement
const params = new URLSearchParams(location.search)
export const embedded = window.parent !== window || params.get('ui_mode') === 'embedded'
let host
try { if (window.parent !== window) host=window.parent.document.documentElement } catch { /* cross-origin */ }
function read(key) { try { return localStorage.getItem(key) } catch { return null } }
const theme = value => ['dark','light','system'].includes(value) ? value : undefined
function locale(value) {
  const code=value?.toLowerCase().split(/[-_]/)[0]
  return ['zh','en'].includes(code)?code:undefined
}
const system=matchMedia('(prefers-color-scheme:dark)')
const preferred=ref(system.matches)
const fromHost=()=>host?(host.classList.contains('dark')?'dark':'light'):undefined
export const mode=ref(theme(params.get('theme')) || fromHost() || theme(read('theme')) || 'system')
const initialLang=locale(params.get('lang')) || locale(host?.lang) || locale(read('sub2api_locale'))
export const lang=ref(initialLang || 'zh')
export const dark=ref(false)
export const t=(zh,en)=>lang.value==='en'?en:zh
export function defaults(value) { if(!initialLang && !host && locale(value) && lang.value==='zh') lang.value=value }
export const suppliedToken=params.has('token')?params.get('token'):undefined
export const siteToken=()=>suppliedToken ?? read('auth_token') ?? ''
if(location.search) history.replaceState(null,'',location.pathname+location.hash)
root.classList.toggle('embedded',embedded)
watchEffect(()=>{
  dark.value=mode.value==='system'?preferred.value:mode.value==='dark'
  root.classList.toggle('dark',dark.value)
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
  const frame=window.frameElement
  const link=frame?.parentElement?.querySelector(':scope > .custom-open-fab')
  if (link) {
    const measure=new ResizeObserver(()=>{
      const rect=frame.getBoundingClientRect(),button=link.getBoundingClientRect()
      const overlaps=button.width && button.left<rect.right && button.bottom>rect.top && button.top<rect.bottom
      root.style.setProperty('--host-right',overlaps?`${Math.ceil(rect.right-button.left)+8}px`:'0px')
    })
    measure.observe(frame); measure.observe(link)
  }
}
window.addEventListener('storage',event=>{
  if(event.key==='theme') mode.value=theme(event.newValue)||fromHost()||'system'
  if(event.key==='sub2api_locale') lang.value=locale(event.newValue)||locale(host?.lang)||'zh'
})
