<script setup>
import { ref, shallowRef, computed, watch } from 'vue'
import { ElSelect, ElOption } from 'element-plus'
import { parseDocument, copyCode } from '../shared/render.js'
import { readRoute } from '../shared/model.js'
const props=defineProps({text:String,lang:String})
const model=shallowRef(),index=ref(0),error=ref(false),container=ref()
watch(()=>props.text,(source,_,cleanup)=>{
  const timer=setTimeout(()=>{
    try{model.value=parseDocument(source,props.lang);if(!model.value.pages[index.value])index.value=0;error.value=false}
    catch{error.value=true}
  },model.value?180:0)
  cleanup(()=>clearTimeout(timer))
},{immediate:true})
const view=computed(()=>model.value?.render(model.value.pages[index.value]))
watch(index,()=>container.value?.scrollTo(0,0))
function clicked(e){
  const link=e.target.closest('a[href^="#"]')
  if(!link)return copyCode(e,props.lang)
  e.preventDefault()
  const route=readRoute(link.hash),i=model.value.pages.findIndex(p=>p.id===route.pageId)
  if(i>=0)index.value=i
  if(route.sectionId)container.value.querySelector('#'+CSS.escape(route.sectionId))?.scrollIntoView()
}
</script>
<template>
  <div class="preview">
    <el-alert v-if="error" type="error" title="解析失败，请检查文档"/>
    <template v-else-if="model">
      <el-select v-model="index" aria-label="预览章节"><el-option v-for="(p,i) in model.pages" :key="p.id" :label="p.category.title+' / '+p.title" :value="i"/></el-select>
      <article ref="container" class="md-content" @click="clicked" v-html="view?.html"></article>
    </template>
  </div>
</template>
