<script setup>
import { computed, defineAsyncComponent, ref, onMounted, onUnmounted, watchEffect } from 'vue'
import { ElConfigProvider,ElMenu,ElMenuItem,ElMessageBox,ElMenuItemGroup,ElSkeleton } from 'element-plus'
import zh from 'element-plus/es/locale/lang/zh-cn'
import { Reading, Document, Files, User, Lock, Histogram, Setting, List, View, SwitchButton, Sunny, Moon, Fold, Expand, UploadFilled, Refresh, Link } from '@element-plus/icons-vue'
import { account, api, failure } from './api.js'
const Reports=defineAsyncComponent(()=>import('./Reports.vue'))

const Content=defineAsyncComponent(()=>import('./Content.vue'))
const Records=defineAsyncComponent(()=>import('./Records.vue'))
const Rules=defineAsyncComponent(()=>import('./Rules.vue'))
const Settings=defineAsyncComponent(()=>import('./Settings.vue'))
const Updates=defineAsyncComponent(()=>import('./Updates.vue'))
const sections=[
  {title:'内容管理',items:[['report','数据报表',Histogram,Reports],['data','数据管理',Files,Content],['zh','中文文档',Document,Content],['en','英文文档',Document,Content]]},
  {title:'访问与安全',items:[['access','访问记录',View,Records],['rules','黑名单',Lock,Rules],['audit','操作日志',List,Records]]},
  {title:'系统',items:[['settings','系统设置',Setting,Settings],['update','系统更新',UploadFilled,Updates]]}
]
const narrow=matchMedia('(max-width:900px)')
const menu=ref()
const mobile=ref(narrow.matches),hidden=ref(mobile.value),refresh=ref(0),dirty=ref(false),page=ref('report')
const active=computed(()=>sections.flatMap(x=>x.items).find(x=>x[0]===page.value))
const ready=ref(false),username=ref(''),password=ref(''),busy=ref(false),loginError=ref('')
const dark=ref((localStorage.getItem('docs_console_theme')||localStorage.getItem('theme'))==='dark')
watchEffect(()=>{
  document.documentElement.classList.toggle('dark',dark.value)
  document.title=(account.value?active.value[1]:'管理登录')+' · 文档系统'
})
function toggle(){dark.value=!dark.value;localStorage.setItem('docs_console_theme',dark.value?'dark':'light')}
async function discard(){
  if(!dirty.value)return true
  try{await ElMessageBox.confirm('当前修改尚未保存，离开后将丢失。','放弃修改？',{type:'warning',confirmButtonText:'放弃修改',cancelButtonText:'继续编辑'});return true}catch{return false}
}
async function go(id,force=false){
  if(mobile.value)hidden.value=true
  if(!force&&id===page.value)return
  if(!await discard())return
  dirty.value=false;page.value=id;refresh.value++
}
async function login(){
  if(busy.value)return
  busy.value=true;loginError.value=''
  try{
    const data=await api('login',{account:username.value.trim(),password:password.value})
    account.value=data.account;username.value='';page.value='report';dirty.value=false
  }catch(e){loginError.value=e.message}finally{busy.value=false;password.value=''}
}
async function logout(){
  if(!await discard())return
  try{await api('logout',{});account.value='';dirty.value=false;hidden.value=mobile.value}catch(e){failure(e)}
}
function resize(){mobile.value=hidden.value=narrow.matches}
function beforeLeave(event){if(dirty.value){event.preventDefault();event.returnValue=''}}
onMounted(async()=>{
  narrow.addEventListener('change',resize);window.addEventListener('beforeunload',beforeLeave)
  try{account.value=(await api('session')).account}catch(e){if(e.message!=='请重新登录')loginError.value=e.message}finally{ready.value=true}
})
onUnmounted(()=>{narrow.removeEventListener('change',resize);window.removeEventListener('beforeunload',beforeLeave)})
</script>
<template>
  <el-config-provider :locale="zh">
    <el-skeleton v-if="!ready" animated class="waiting"/>
    <main v-else-if="!account" class="login">
      <el-form label-position="top" size="large" @submit.prevent="login">
        <div class="brand"><el-icon><Reading/></el-icon>文档系统</div>
        <h1>管理员登录</h1>
        <el-form-item label="管理账号"><el-input v-model="username" :prefix-icon="User" autocomplete="username" placeholder="请输入账号" maxlength="64"/></el-form-item>
        <el-form-item label="管理密码"><el-input v-model="password" :prefix-icon="Lock" type="password" autocomplete="current-password" placeholder="请输入密码" show-password/></el-form-item>
        <el-alert v-if="loginError" type="error" :title="loginError" :closable="false"/>
        <el-button native-type="submit" type="primary" :loading="busy" :disabled="!username.trim()||!password">登录</el-button>
      </el-form>
    </main>
    <div v-else class="console" @keydown.esc="mobile&&(hidden=true)">
      <div v-if="!hidden&&mobile" class="veil" @click="hidden=true"></div>
      <aside v-if="!hidden" class="rail">
        <div class="brand"><el-icon><Reading/></el-icon>文档系统</div>
        <el-menu :default-active="page" :key="refresh" @select="id=>go(id).finally(()=>{if(id!==page)menu?.updateActiveIndex(page)})" ref="menu">
          <el-menu-item-group v-for="s in sections" :key="s.title" :title="s.title">
            <el-menu-item v-for="[id,label,icon] in s.items" :key="id" :index="id"><el-icon><component :is="icon"/></el-icon>{{label}}</el-menu-item>
          </el-menu-item-group>
        </el-menu>
        <a class="reader-link" href="../" target="_blank" rel="noopener"><el-icon><Link/></el-icon>查看文档</a>
      </aside>
      <section class="workspace">
        <header class="toolbar">
          <el-button text :aria-label="hidden?'打开菜单':'收起菜单'" :icon="hidden?Expand:Fold" @click="hidden=!hidden"/>
          <h1>{{active[1]}}</h1>
          <el-tooltip content="刷新"><el-button text aria-label="刷新" :icon="Refresh" @click="go(page,true)"/></el-tooltip>
          <el-tooltip content="切换主题"><el-button text aria-label="切换主题" :icon="dark?Sunny:Moon" @click="toggle"/></el-tooltip>
          <span v-if="!mobile" class="username">{{account}}</span>
          <el-tooltip content="退出登录"><el-button text aria-label="退出登录" :icon="SwitchButton" @click="logout"/></el-tooltip>
        </header>
        <main class="panel" :key="refresh"><component :is="active[3]" :page="page" @go="go" @dirty="dirty=$event"/></main>
      </section>
    </div>
  </el-config-provider>
</template>
