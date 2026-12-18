<script setup>
import { ref, computed, shallowRef, watch, nextTick, onMounted, onUnmounted, watchEffect } from 'vue'
import { Menu, X, Search, House, ChevronRight, ArrowUp, Sun, Moon, Languages, ArrowLeft, ArrowRight, RotateCw } from '@lucide/vue'
import { dark, mode, embedded, lang, t, siteToken, defaults } from '../shared/appearance.js'
import { parseDocument, copyCode } from '../shared/render.js'
import { readRoute, routeHash } from '../shared/model.js'

const model=shallowRef(), index=ref(0), query=ref(''), open=ref(false), article=ref(), scroller=ref(), search=ref()
const active=ref(''), error=ref(''), busy=ref(true), top=ref(0), brand=ref('灵VAI'), signedIn=ref(false)
const current=computed(()=>model.value?.pages[index.value])
const view=computed(()=>current.value && model.value.render(current.value))
const groups=computed(()=>model.value?.categories.map(group=>({...group,pages:group.pages.filter(p=>p.searchText.includes(query.value.trim().toLocaleLowerCase()))})).filter(group=>group.pages.length))
const adjacent=computed(()=>[model.value?.pages[index.value-1],model.value?.pages[index.value+1]])
let sequence=0, ready=false, controller, previous
watchEffect(()=>{document.title=`${current.value?.title||t('文档','Documentation')} · ${brand.value}`})
watch(open,show=>document.body.classList.toggle('sidebar-open',show))
function track(){
  if(!scroller.value||!article.value)return
  top.value=scroller.value.scrollTop
  const threshold=scroller.value.getBoundingClientRect().top+40
  active.value=[...article.value.querySelectorAll('h3')].findLast(h=>h.getBoundingClientRect().top<=threshold)?.id||''
}
async function navigate(){
  if(!model.value)return
  open.value=false
  const route=readRoute()
  index.value=Math.max(0,model.value.pages.findIndex(p=>p.id===route.pageId))
  await nextTick()
  const target=route.sectionId && document.getElementById(route.sectionId)
  if(target && article.value?.contains(target))target.scrollIntoView({block:'start'})
  else scroller.value?.scrollTo(0,0)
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
    if(!ready){defaults(config.language);ready=true}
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
  }finally{if(request===sequence){busy.value=false;ready=true}}
}
watch(lang,()=>{if(ready)void load()},{flush:'sync'})
function onKey(e){
  if(e.key==='Escape') open.value=false
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();if(innerWidth<=760)open.value=true
    nextTick(()=>search.value?.focus())
  }
}
function refreshIdentity(e){if(e.key==='auth_token'||e.key===null)location.reload()}
onMounted(()=>{
  document.documentElement.classList.add('docs-fixed-layout')
  window.addEventListener('hashchange',navigate);window.addEventListener('keydown',onKey);window.addEventListener('storage',refreshIdentity)
  void load()
  if(!embedded && siteToken())fetch('/api/v1/auth/me',{headers:{Authorization:'Bearer '+siteToken()},redirect:'error',credentials:'omit'})
    .then(r=>r.ok?r.json():null).then(body=>signedIn.value=!!body?.data?.id).catch(()=>{})
})
onUnmounted(()=>{
  controller?.abort();window.removeEventListener('hashchange',navigate);window.removeEventListener('keydown',onKey);window.removeEventListener('storage',refreshIdentity)
})
</script>
<template>
  <header id="main-header" v-if="!embedded"><div>
    <a class="brand" href="./"><img src="./logo.svg" alt="" width="34" height="34">{{brand}}</a>
    <button :title="t('切换至英文','Switch to Chinese')" @click="lang=lang==='zh'?'en':'zh'"><Languages :size="17"/>{{t('EN','中文')}}</button>
    <button :title="t('切换主题','Change theme')" @click="mode=dark?'light':'dark'"><Sun v-if="dark" :size="18"/><Moon v-else :size="18"/></button>
    <a class="login" target="_top" :href="signedIn?'/dashboard':'/login?redirect='+encodeURIComponent('/docs/')">{{signedIn?t('回到控制台','Dashboard'):t('登录','Sign in')}}</a>
  </div></header>
  <div id="doc-content" :aria-busy="busy">
    <div v-if="error" class="load-error" role="alert">{{error}}<button @click="load"><RotateCw :size="14"/>{{t('重试','Retry')}}</button></div>
    <div v-else-if="!current" class="loading" role="status">{{t('正在加载文档…','Loading documentation…')}}</div>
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
        <button v-if="top>300" class="back-to-top back-to-top-mobile" :aria-label="t('回到顶部','Back to top')" @click="scroller.scrollTo(0,0)"><ArrowUp :size="17"/></button>
        <div class="docs-main-grid" :class="{'no-toc':!view.toc.length}">
          <div ref="scroller" class="article-column" tabindex="0" @scroll.passive="track">
            <div class="doc-meta"><nav class="breadcrumbs"><a :href="routeHash(model.pages[0].id)" :aria-label="t('首页','Home')"><House :size="14"/></a><ChevronRight :size="12"/><a :href="routeHash(current.category.pages[0].id)">{{current.category.title}}</a><ChevronRight :size="12"/><span>{{current.title}}</span></nav></div>
            <article ref="article" class="md-content" aria-live="polite" @click="copyCode($event,lang)" v-html="view.html"></article>
            <nav class="doc-pagination"><template v-for="(p,i) in adjacent" :key="i"><a v-if="p" :class="['doc-page-link',i?'next':'prev']" :href="routeHash(p.id)"><span class="doc-page-direction"><ArrowLeft v-if="!i" :size="13"/>{{i?t('下一篇','Next'):t('上一篇','Previous')}}<ArrowRight v-if="i" :size="13"/></span><strong class="doc-page-title">{{p.title}}</strong></a></template></nav>
          </div>
          <aside v-if="view.toc.length" class="right-toc"><p class="right-toc-title">{{t('本页目录','On this page')}}</p><nav><a v-for="s in view.toc" :key="s.id" class="level-3" :href="routeHash(current.id,s.id)" :aria-current="active===s.id?'location':undefined">{{s.title}}</a></nav><button class="back-to-top" @click="scroller.scrollTo(0,0)"><ArrowUp :size="14"/>{{t('回到顶部','Back to top')}}</button></aside>
        </div>
      </main>
    </div>
  </div>
</template>
