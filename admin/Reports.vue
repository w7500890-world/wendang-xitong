<script setup>
import { ref, watch } from 'vue'
import { ElStatistic, ElTable, ElTableColumn } from 'element-plus'
import { api, failure } from './api.js'
const days=ref(7),report=ref(),loading=ref(false)
const metrics=[['views','文档阅读量'],['unique','独立 IP'],['zh','中文阅读'],['en','英文阅读'],['denied','拒绝与失败']]
let seq=0
watch(days,async value=>{
  const id=++seq;loading.value=true
  try{const result=await api('reports?days='+value);if(id===seq)report.value=result}
  catch(e){failure(e)}finally{if(id===seq)loading.value=false}
},{immediate:true})
</script>
<template>
  <div class="line"><h2>访问概况</h2><el-segmented v-model="days" :options="[{label:'今天',value:1},{label:'近 7 天',value:7},{label:'近 30 天',value:30}]"/></div>
  <section v-loading="loading">
    <div class="metrics"><el-statistic v-for="[key,title] in metrics" :key="key" :title="title" :value="report?.[key]||0"/></div>
    <div class="line"><h2>每日明细</h2><small>北京时间 · {{report?.days.length||0}} 天</small></div>
    <el-table :data="report?.days||[]" stripe><el-table-column label="日期" prop="date" min-width="124" fixed/>
      <el-table-column v-for="[key,title] in metrics" :key="key" :label="title" :prop="key" min-width="110" align="right"/>
    </el-table>
  </section>
</template>
