<script setup>
import { ref, computed, shallowRef, watch, nextTick, onMounted, onUnmounted, watchEffect } from 'vue'
import { Menu, X, Search, House, ChevronRight, ArrowUp, ArrowLeft, ArrowRight, RotateCw, ListTree } from '@lucide/vue'
import { embedded, lang, t, siteToken } from '../shared/appearance.js'
import { parseDocument, copyCode } from '../shared/render.js'
import { readRoute, routeHash } from '../shared/model.js'

const model=shallowRef(), index=ref(0), query=ref(''), open=ref(false), article=ref(), scroller=ref(), search=ref()
const active=ref(''), error=ref(''), busy=ref(true), top=ref(0), brand=ref('灵VAI'), dashboard=ref('')
const narrow=matchMedia('(max-width:1023px)'), compact=ref(narrow.matches), outline=ref()
const outlineLabel=computed(()=>t('本页目录','On this page'))
function resize(){compact.value=narrow.matches}
const current=computed(()=>model.value?.pages[index.value])
const view=computed(()=>current.value && model.value.render(current.value))
const groups=computed(()=>model.value?.categories.map(group=>({...group,pages:group.pages.filter(p=>p.searchText.includes(query.value.trim().toLocaleLowerCase()))})).filter(group=>group.pages.length))
const adjacent=computed(()=>[model.value?.pages[index.value-1],model.value?.pages[index.value+1]])
let sequence=0, controller, previous, anchorTop
watchEffect(()=>{document.title=`${t('文档','Documentation')} - ${brand.value}`})
watch(open,show=>document.body.classList.toggle('sidebar-open',show))
function track(){
  if(!scroller.value||!article.value)return
  top.value=scroller.value.scrollTop
  if(top.value===anchorTop)return
  anchorTop=undefined
  const threshold=scroller.value.getBoundingClientRect().top+40
  active.value=[...article.value.querySelectorAll('[data-toc]')].findLast(h=>h.getBoundingClientRect().top<=threshold)?.id||view.value.toc[0]?.id
}
function backToTop(){
  if(compact.value)outline.value?.hidePopover()
  if(readRoute().sectionId)history.replaceState(null,'',routeHash(current.value.id))
  anchorTop=undefined
  scroller.value.scrollTo(0,0);track()
}
function selectSection(event){
  if(compact.value)outline.value?.hidePopover()
  if(location.hash===event.currentTarget.hash)void navigate()
}
async function navigate(){
  if(!model.value)return
  open.value=false
  const route=readRoute()
  index.value=Math.max(0,model.value.pages.findIndex(p=>p.id===route.pageId))
  await nextTick()
  const target=route.sectionId && article.value?.querySelector('#'+CSS.escape(route.sectionId))
  anchorTop=undefined
  if(target){
    target.scrollIntoView({block:'start'})
    // Short pages can have several sections at the same scroll position.
    if(target.hasAttribute('data-toc')){active.value=target.id;anchorTop=scroller.value.scrollTop}
  }else scroller.value?.scrollTo(0,0)
  track()
}
async function load(){
  const request=++sequence
  controller?.abort();controller=new AbortController()
  const {signal}=controller
  if(model.value)previous={index:index.value,section:view.value?.toc.findIndex(h=>h.id===readRoute().sectionId)}
  model.value=undefined;error.value='';busy.value=true;open.value=false;query.value=''
  try{
    const config=await fetch('./config.json',{signal,credentials:'omit',redirect:'error'}).then(r=>r.json())
    if(request!==sequence)return
    brand.value=config.name
    const headers={}
    if(config.restricted && siteToken())headers.Authorization='Bearer '+siteToken()
    const response=await fetch(`./${lang.value}.md`,{headers,signal,credentials:'omit',redirect:'error',cache:'no-store'})
    if(!response.ok)throw Error(String(response.status))
    if(!response.headers.get('content-type')?.includes('text/markdown'))throw Error('type')
    const source=await response.text()
    if(request!==sequence)return
    const parsed=parseDocument(source,lang.value)
    if(!parsed.pages.length||!source.trim())throw Error('empty')
    index.value=previous && parsed.pages[previous.index]?previous.index:0
    model.value=parsed
    if(previous)history.replaceState(null,'',routeHash(current.value.id,view.value.toc[previous.section]?.id))
    previous=undefined
    await navigate()
  }catch(e){
    if(request!==sequence)return
    model.value=undefined
    error.value=({401:t('请登录 Sub2API 后重新打开文档。','Sign in to Sub2API and reopen the documentation.'),403:t('当前访问已受限。','Access denied.'),503:t('文档暂时不可用。','Documentation is temporarily unavailable.')})[e.message]||t('文档加载失败，请稍后重试。','Could not load the document. Please try again.')
  }finally{if(request===sequence)busy.value=false}
}
watch(lang,load,{flush:'sync'})
function onKey(e){
  if(e.key==='Escape') open.value=false
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();if(innerWidth<=760)open.value=true
    nextTick(()=>search.value?.focus())
  }
}
function refreshIdentity(e){if(e.key==='auth_token'||e.key===null)location.reload()}
let layout,position
function observeOpenLink(){
  const frame=window.frameElement,link=frame?.parentElement?.querySelector(':scope > .custom-open-fab')
  if(!link)return
  const update=()=>{
    const box=frame.getBoundingClientRect(),button=link.getBoundingClientRect()
    const overlaps=button.width>0&&button.top<box.top+54&&button.bottom>box.top&&button.right>box.left+box.width/2
    const style=document.documentElement.style
    style.setProperty('--docs-host-right',overlaps?`${Math.max(0,Math.ceil(box.right-button.left))}px`:'0px')
    style.setProperty('--docs-host-top',overlaps?`${Math.max(0,Math.ceil(button.bottom-box.top)-16)}px`:'0px')
  }
  layout=new ResizeObserver(update)
  layout.observe(frame);layout.observe(link)
  position=new MutationObserver(update)
  position.observe(link,{attributes:true,attributeFilter:['style','class']})
}
onMounted(()=>{
  if(embedded)observeOpenLink()
  document.documentElement.classList.add('docs-fixed-layout')
  narrow.addEventListener('change',resize)
  window.addEventListener('hashchange',navigate);window.addEventListener('keydown',onKey);window.addEventListener('storage',refreshIdentity)
  void load()
  if(!embedded && siteToken())fetch('/api/v1/auth/me',{headers:{Authorization:'Bearer '+siteToken()},redirect:'error',credentials:'omit'})
    .then(r=>r.ok?r.json():null).then(body=>{
      const user=body?.data
      if(body?.code===0 && Number.isSafeInteger(user?.id) && user.id>0 && user.status==='active'){
        dashboard.value=user.role==='admin'?'/admin/dashboard':'/dashboard'
      }
    }).catch(()=>{})
})
onUnmounted(()=>{
  layout?.disconnect();position?.disconnect()
  narrow.removeEventListener('change',resize)
  controller?.abort();window.removeEventListener('hashchange',navigate);window.removeEventListener('keydown',onKey);window.removeEventListener('storage',refreshIdentity)
})
</script>
<template>
  <header id="main-header" v-if="!embedded"><div>
    <a class="brand" href="./"><img src="./logo.svg" alt="" width="34" height="34">{{brand}}</a>
    <a class="login" :href="dashboard||'/login?redirect=/docs/'">{{dashboard?t('回到后台','Back to Console'):t('登录','Sign In')}}</a>
  </div></header>
  <div id="doc-content" :aria-busy="busy">
    <div v-if="error" class="load-error" role="alert">{{error}}<button @click="load"><RotateCw :size="14"/>{{t('重试','Retry')}}</button></div>
    <div v-else-if="!current" class="loading">
      <div class="spinner" role="status" :aria-label="t('正在加载文档','Loading documentation')"></div>
    </div>
    <div v-else class="docs-shell">
      <aside class="docs-sidebar" :aria-label="t('文档导航','Documentation navigation')">
        <button class="sidebar-close" :aria-label="t('关闭导航','Close menu')" @click="open=false"><X :size="17"/></button>
        <label class="search-box"><Search class="search-mark" :size="16"/><input ref="search" type="search" v-model="query" :placeholder="t('搜索文档','Search docs')" :aria-label="t('搜索文档','Search docs')"/></label>
        <nav class="sidebar-nav"><details v-for="group in groups" :key="group.id" class="nav-group" :class="{'is-current-category':group.id===current.category.id}" :open="!!query||group.id===current.category.id">
          <summary><span class="nav-category-name">{{group.title}}</span></summary>
          <ul class="docs-page-list"><li v-for="p in group.pages" :key="p.id" class="nav-item"><a :href="routeHash(p.id)" @click="open=false" :aria-current="p===current?'page':undefined">{{p.title}}</a></li></ul>
        </details><p v-if="!groups.length" class="nav-empty">{{t('换个关键词试试。','No matching pages.')}}</p></nav>
      </aside>
      <button class="sidebar-backdrop" :aria-label="t('收起导航','Dismiss menu')" @click="open=false"></button>
      <main class="docs-main">
        <div class="mobile-bar"><button class="mobile-menu" :aria-expanded="open" :aria-label="t('打开导航','Open menu')" @click="open=true"><Menu :size="18"/></button><div class="mobile-breadcrumbs"><span>{{t('文档','Docs')}}</span><ChevronRight :size="14"/><span>{{current.title}}</span></div></div>
        <button v-if="compact" class="toc-toggle" popovertarget="page-outline" :title="outlineLabel" :aria-label="outlineLabel"><ListTree :size="18"/></button>
        <button v-if="top>300" class="back-to-top back-to-top-mobile" :aria-label="t('回到顶部','Back to top')" @click="backToTop"><ArrowUp :size="17"/></button>
        <div class="docs-main-grid">
          <div ref="scroller" class="article-column" tabindex="0" @scroll.passive="track">
            <div class="doc-meta"><nav class="breadcrumbs"><a :href="routeHash(model.pages[0].id)" :aria-label="t('首页','Home')"><House :size="14"/></a><ChevronRight :size="12"/><a :href="routeHash(current.category.pages[0].id)">{{current.category.title}}</a><ChevronRight :size="12"/><span>{{current.title}}</span></nav></div>
            <article ref="article" class="md-content" aria-live="polite" @click="copyCode($event,lang)" v-html="view.html"></article>
            <nav class="doc-pagination"><template v-for="(p,i) in adjacent" :key="i"><a v-if="p" :class="['doc-page-link',i?'next':'prev']" :href="routeHash(p.id)"><span class="doc-page-direction"><ArrowLeft v-if="!i" :size="13"/>{{i?t('下一篇','Next'):t('上一篇','Previous')}}<ArrowRight v-if="i" :size="13"/></span><strong class="doc-page-title">{{p.title}}</strong></a></template></nav>
          </div>
          <aside id="page-outline" ref="outline" class="right-toc" :popover="compact?'auto':null" :aria-label="outlineLabel">
            <p class="right-toc-title">{{outlineLabel}}</p>
            <nav><a v-for="s in view.toc" :key="s.id" :href="routeHash(current.id,s.id)" :aria-current="active===s.id?'location':undefined" @click="selectSection">{{s.title}}</a></nav>
            <button class="back-to-top" @click="backToTop"><ArrowUp :size="14"/>{{t('回到顶部','Back to top')}}</button>
          </aside>
        </div>
      </main>
    </div>
  </div>
</template>
