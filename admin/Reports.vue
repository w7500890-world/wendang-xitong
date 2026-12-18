<script setup>
import { computed, ref, watch } from 'vue'
import { ElDatePicker, ElSkeleton, ElStatistic, ElTable, ElTableColumn } from 'element-plus'
import { api } from './api.js'
const props=defineProps({refreshId:Number})
const beijingDate=(ms=Date.now())=>new Date(ms+8*3600000).toISOString().slice(0,10)
const days=ref(7),report=ref(),error=ref('')
const start=ref(beijingDate(Date.now()-6*86400000)),end=ref(beijingDate())
const ranges=[{label:'自定义',value:0},{label:'今天',value:1},{label:'近 7 天',value:7},{label:'近 30 天',value:30}]
const query=computed(()=>days.value?`days=${days.value}`:new URLSearchParams({from:start.value,to:end.value}).toString())
const future=date=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())>Date.parse(beijingDate())
const metrics=[['views','文档阅读量'],['unique','独立 IP'],['zh','中文阅读'],['en','英文阅读'],['denied','拒绝与失败']]
let seq=0
watch([query,()=>props.refreshId],async ([value])=>{
  const id=++seq
  report.value=undefined;error.value=''
  if(!days.value&&start.value>end.value){error.value='开始日期不能晚于结束日期';return}
  try{const result=await api('reports?'+value);if(id===seq)report.value=result}
  catch(e){if(id===seq)error.value=e.message||'报表加载失败，请重试'}
},{immediate:true})
</script>
<template>
  <section class="reports">
    <div class="line report-heading"><h2>访问概况</h2><el-segmented v-model="days" :options="ranges" aria-label="报表时间范围"/></div>
    <div v-if="!days" class="report-dates">
      <el-date-picker v-model="start" type="date" aria-label="开始日期" placeholder="开始日期" value-format="YYYY-MM-DD" :clearable="false" :disabled-date="future"/>
      <small>至</small>
      <el-date-picker v-model="end" type="date" aria-label="结束日期" placeholder="结束日期" value-format="YYYY-MM-DD" :clearable="false" :disabled-date="future"/>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon/>
    <el-skeleton v-else-if="!report" :rows="7" animated/>
    <template v-else>
      <small v-if="report.days.at(-1).date<report.retainedFrom" class="retention">{{report.retainedFrom}} 之前的日志已超出保留期，不计入统计。</small>
      <div class="metrics"><el-statistic v-for="[key,title] in metrics" :key="key" :title="title" :value="report[key]??0" :formatter="report[key]===null?()=>'—':undefined"/></div>
      <div class="line"><h2>每日明细</h2><small>北京时间 · {{report.days.length}} 天</small></div>
      <el-table :data="report.days" stripe max-height="490"><el-table-column label="日期" prop="date" min-width="124" fixed/>
        <el-table-column v-for="[key,title] in metrics" :key="key" :label="title" :prop="key" min-width="110" align="right">
          <template #default="{row}">{{row[key]??'—'}}</template>
        </el-table-column>
      </el-table>
    </template>
  </section>
</template>
<style scoped>
.report-dates{display:grid;grid-template-columns:minmax(0,166px) auto minmax(0,166px);justify-content:end;align-items:center;gap:10px;margin-bottom:16px}
.report-dates :deep(.el-date-editor){width:100%}
.retention{display:block;margin-bottom:12px}
@media(max-width:450px){
  .report-heading .el-segmented{width:100%}
  .report-dates{gap:4px}
  .report-dates :deep(.el-input__wrapper){padding-inline:5px}
}
</style>
