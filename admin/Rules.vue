<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElSelect, ElOption, ElTable, ElTableColumn, ElDatePicker, ElPagination, ElDialog } from 'element-plus'
import { notify } from './feedback.js'
import { Plus } from '@element-plus/icons-vue'
import { api, failure, confirmWrite, when } from './api.js'
const list=ref([]),restricted=ref(false),query=ref(''),draft=ref(),num=ref(1)
const results=computed(()=>list.value.filter(row=>[row.target,row.reason].some(s=>s.toLowerCase().includes(query.value.trim().toLowerCase()))))
async function load(){
  try{const data=await api('rules');list.value=data.items;restricted.value=data.restricted;num.value=1}catch(e){failure(e)}
}
async function change(rule){
  try{
    const remove=!!rule.id
    const payload=remove?{remove:rule.id}:{...rule,until:rule.until?.getTime()||0}
    const action=remove?'解除限制':'限制访问'
    await confirmWrite('rules',payload,action,remove?`确定解除对 ${rule.target} 的访问限制？`:`确定限制 ${rule.target} 访问文档？`,{danger:remove})
    draft.value=null;notify('黑名单已更新','success');await load()
  }catch(e){failure(e)}
}
onMounted(load)
</script>
<template>
  <div class="line"><el-input v-model="query" style="max-width:250px;flex:1" placeholder="对象或原因" clearable @input="num=1"/>
    <el-button :icon="Plus" type="primary" @click="draft={type:'ip',target:'',reason:'',until:null}">新增限制</el-button></div>
  <el-table :data="results.slice((num-1)*20,num*20)" empty-text="暂无匹配的限制">
    <el-table-column label="限制对象" min-width="175"><template #default="{row}">{{row.type==='ip'?'IP':'用户'}} · {{row.target}}</template></el-table-column>
    <el-table-column label="内部原因" prop="reason" min-width="180"/>
    <el-table-column label="截止时间（北京）" min-width="182"><template #default="{row}">{{row.until?when(row.until):'永久'}}<el-tag v-if="row.until&&row.until<=Date.now()" type="info">已过期</el-tag></template></el-table-column>
    <el-table-column label="操作" width="85" fixed="right"><template #default="{row}"><el-button type="danger" link @click="change(row)">解除</el-button></template></el-table-column>
  </el-table>
  <el-pagination v-model:current-page="num" :page-size="20" :total="results.length" hide-on-single-page :pager-count="5" layout="prev,pager,next"/>
  <el-dialog :model-value="!!draft" @close="draft=null" title="新增限制" width="min(94%,450px)" destroy-on-close>
    <el-form v-if="draft" label-position="top" @submit.prevent="change(draft)">
      <el-form-item label="对象类型"><el-select v-model="draft.type"><el-option label="IP 或 CIDR 网段" value="ip"/><el-option :label="restricted?'Sub2API 用户 ID':'用户 ID（需启用登录验证）'" value="user" :disabled="!restricted"/></el-select></el-form-item>
      <el-form-item label="限制对象"><el-input v-model.trim="draft.target" :placeholder="draft.type==='ip'?'IPv4、IPv6 或 CIDR':'用户 ID'" maxlength="64"/></el-form-item>
      <el-form-item label="内部原因"><el-input v-model.trim="draft.reason" type="textarea" maxlength="160" show-word-limit/></el-form-item>
      <el-form-item label="截止时间（本地时区）"><el-date-picker v-model="draft.until" type="datetime" placeholder="永久"/></el-form-item>
      <div class="actions"><el-button @click="draft=null">取消</el-button><el-button native-type="submit" type="primary" :disabled="!draft.target||!draft.reason">确认添加</el-button></div>
    </el-form>
  </el-dialog>
</template>
