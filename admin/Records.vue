<script setup>
import { ref, onMounted } from 'vue'
import { ElSelect, ElOption, ElTable, ElTableColumn, ElDatePicker, ElPagination } from 'element-plus'
import { Download, Search } from '@element-plus/icons-vue'
import { api, download, failure, when } from './api.js'
const {page}=defineProps({page:String})
const audit=page==='audit'
const query=ref(''),dates=ref([]),lang=ref(''),status=ref(''),num=ref(1),total=ref(0),list=ref([]),busy=ref(false)
let sequence=0
function path(n,all){
  return 'records?'+new URLSearchParams({kind:page,page:n,q:query.value.trim(),lang:lang.value||'',status:status.value||'',
    from:dates.value?.[0]||'',to:dates.value?.[1]||'',export:all?'1':'0'})
}
async function search(n=1){
  const current=++sequence;busy.value=true
  try{
    const data=await api(path(n,false))
    if(current===sequence){num.value=n;total.value=data.total;list.value=data.items}
  }catch(e){failure(e)}finally{if(current===sequence)busy.value=false}
}
async function exportRows(){
  try{
    const {items}=await api(path(1,true))
    const rows=[audit?['时间','IP','操作','状态']:['时间','IP','用户 ID','语言','状态']]
    for(const r of items)rows.push([when(r.at),r.ip,...(audit?[r.event]:[r.user,r.lang]),r.status])
    const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"'
    download(page+'.csv','\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n'),'text/csv')
  }catch(e){failure(e)}
}
onMounted(()=>search())
</script>
<template>
  <el-form class="filters" @submit.prevent="search()">
    <el-input v-model="query" clearable :placeholder="audit?'IP 或操作':'IP 或用户 ID'" maxlength="64" @clear="search()"/>
    <el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" @change="search()"/>
    <el-select v-if="!audit" v-model="lang" clearable placeholder="语言" @change="search()"><el-option label="中文" value="zh"/><el-option label="英文" value="en"/></el-select>
    <el-select v-model="status" clearable placeholder="状态" @change="search()"><el-option v-for="s in [200,401,403,500,503]" :key="s" :label="String(s)" :value="s"/></el-select>
    <el-button type="primary" :icon="Search" native-type="submit">查询</el-button>
    <el-button :icon="Download" @click="exportRows">导出</el-button>
  </el-form>
  <el-table :data="list" v-loading="busy" stripe>
    <el-table-column label="时间（北京）" min-width="188"><template #default="{row}">{{when(row.at)}}</template></el-table-column>
    <el-table-column prop="ip" label="来源 IP" min-width="160"/>
    <el-table-column v-if="audit" prop="event" label="操作" min-width="220"/>
    <template v-else><el-table-column label="用户 ID" min-width="105"><template #default="{row}">{{row.user||'匿名'}}</template></el-table-column>
      <el-table-column label="文档" width="100"><template #default="{row}">{{row.lang}}.md</template></el-table-column></template>
    <el-table-column label="状态" width="82"><template #default="{row}"><el-tag :type="row.status===200?'success':'danger'">{{row.status}}</el-tag></template></el-table-column>
  </el-table>
  <el-pagination :current-page="num" @current-change="search" :page-size="20" :total="total" :pager-count="5" layout="total,prev,pager,next"/>
</template>
