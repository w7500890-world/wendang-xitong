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
const browserLanguage=()=>navigator.language.toLowerCase().startsWith('zh')?'zh':'en'
// A copied menu URL can contain an older snapshot than the live Sub2API settings.
const hintTheme=theme(params.get('theme')),hintLanguage=locale(params.get('lang'))
let savedTheme=theme(read('theme')),savedLanguage=locale(read('sub2api_locale'))
const mode=ref((host?hintTheme||fromHost():savedTheme||hintTheme)||'system')
export const lang=ref((host?hintLanguage||locale(host.lang)||savedLanguage:savedLanguage||hintLanguage)||browserLanguage())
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
// Frozen tabs can miss storage events. Read both preferences from the same origin.
function refreshSaved(){
  const nextTheme=theme(read('theme')),nextLanguage=locale(read('sub2api_locale'))
  if(nextTheme!==savedTheme)mode.value=nextTheme||fromHost()||'system'
  if(nextLanguage!==savedLanguage)lang.value=nextLanguage||locale(host?.lang)||browserLanguage()
  savedTheme=nextTheme
  savedLanguage=nextLanguage
  preferred.value=system.matches
}
window.addEventListener('focus',refreshSaved)
window.addEventListener('pageshow',refreshSaved)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshSaved()})
window.addEventListener('languagechange',()=>{
  if(!host&&!savedLanguage&&!hintLanguage)lang.value=browserLanguage()
})
if(host){
  new MutationObserver(changes=>{
    for (const change of changes) {
      if (change.attributeName==='lang') lang.value=locale(host.lang)||lang.value
      if (change.attributeName==='class' && !!change.oldValue?.split(/\s+/).includes('dark')!==host.classList.contains('dark')) mode.value=fromHost()
    }
  }).observe(host,{attributes:true,attributeOldValue:true,attributeFilter:['class','lang']})
}
window.addEventListener('storage',event=>{
  if(event.key===null||event.key==='theme'||event.key==='sub2api_locale')refreshSaved()
})
