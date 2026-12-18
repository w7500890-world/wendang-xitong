<script setup>
import { ref, onMounted, watch } from 'vue'
import { ElInputNumber, ElSwitch } from 'element-plus'
import { notify } from './feedback.js'
import { Check } from '@element-plus/icons-vue'
import { api, confirmWrite, failure } from './api.js'
const emit=defineEmits(['dirty'])
const settings=ref(),initial=ref(''),saving=ref(false)
function bind(data){
  settings.value=data;initial.value=JSON.stringify(data);emit('dirty',false)
}
watch(settings,()=>emit('dirty',initial.value!==JSON.stringify(settings.value)),{deep:true})
onMounted(async()=>{try{bind(await api('settings'))}catch(e){failure(e)}})
async function save(){
  saving.value=true
  try{
    bind(await confirmWrite('settings',settings.value,'保存系统设置','确定保存当前系统设置？'))
    notify('设置已保存','success')
  }catch(e){failure(e)}finally{saving.value=false}
}
</script>
<template>
  <el-form v-if="settings" :model="settings" class="settings" label-position="top" @submit.prevent="save">
    <el-form-item label="独立文档页名称（页头与标签页）"><el-input v-model="settings.name" maxlength="50"/></el-form-item>
    <el-form-item label="访问与操作日志保留天数"><el-input-number v-model="settings.retention" :min="1" :max="90" :precision="0"/></el-form-item>
    <el-form-item label="开放文档访问"><el-switch v-model="settings.online"/></el-form-item>
    <el-form-item label="仅限 Sub2API 登录用户"><el-switch v-model="settings.restricted" :disabled="!settings.configured&&!settings.restricted"/><small v-if="!settings.configured">未配置身份验证服务</small></el-form-item>
    <el-button native-type="submit" :loading="saving" :disabled="initial===JSON.stringify(settings)" :icon="Check" type="primary">保存设置</el-button>
  </el-form>
</template>
