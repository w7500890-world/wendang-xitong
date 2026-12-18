<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { ElDescriptions,ElDescriptionsItem } from 'element-plus'
import { Refresh, Download } from '@element-plus/icons-vue'
import { notify } from './feedback.js'
import { api, confirmWrite, failure, when } from './api.js'
const state=ref({}),busy=ref(false),error=ref('')
const labels={idle:'尚未检查',checking:'等待检查',queued:'等待安装',fetching:'获取版本中',building:'构建与测试中',ready:'发现新版本',current:'已是最新版本',changed:'目标版本已变更，请重新检查',backup:'备份中',switching:'切换中，服务重启后需重新登录',installed:'已安装',rolledBack:'健康检查失败，已回滚',recovery:'需要人工恢复',failed:'更新失败，请检查代理日志',expired:'任务已过期，请重新检查'}
const pending=computed(()=>['checking','queued','fetching','building','backup','switching'].includes(state.value.phase))
const failed=computed(()=>['failed','expired','rolledBack','recovery','changed'].includes(state.value.phase))
let timer,disposed=false
async function run(action){
  if(busy.value)return
  busy.value=true
  try{
    const target=state.value.latest
    const wasPending=pending.value
    const next=action==='install'?await confirmWrite('update',{action,target},'确认更新',`将安装 ${target.slice(0,12)}。服务会短暂重启。`,{confirmButtonText:'确认更新'}):await api('update',action?{action}:undefined)
    if(disposed)return
    state.value=next
    error.value=''
    if(action)notify(action==='install'?'更新任务已提交':'正在检查更新','info')
    else if(wasPending&&!pending.value)notify(labels[next.phase],failed.value?'error':next.phase==='ready'?'info':'success')
  }catch(e){if(action)failure(e);else error.value='正在重新连接服务…'}finally{busy.value=false}
}
onMounted(()=>{void run();timer=setInterval(()=>{if(!document.hidden)void run()},5000)})
onUnmounted(()=>{disposed=true;clearInterval(timer)})
</script>
<template>
  <div class="updates">
    <el-alert v-if="error" type="warning" show-icon :title="error" :closable="false"/>
    <template v-if="state.phase">
      <ElDescriptions :column="1" border label-width="100px">
        <ElDescriptionsItem label="更新来源">w7500890-world/wendang-xitong · main</ElDescriptionsItem>
        <ElDescriptionsItem label="当前版本">{{state.version}}</ElDescriptionsItem>
        <ElDescriptionsItem label="当前提交"><code :title="state.current">{{state.current?.slice(0,12)||'未标记'}}</code></ElDescriptionsItem>
        <ElDescriptionsItem label="目标提交"><code :title="state.latest">{{state.latest?.slice(0,12)||'未获取'}}</code></ElDescriptionsItem>
        <ElDescriptionsItem label="任务状态"><el-tag :type="failed?'danger':pending?'warning':'info'">{{labels[state.phase]}}</el-tag> {{state.at?when(state.at):''}}</ElDescriptionsItem>
      </ElDescriptions>
      <el-alert v-if="!state.online&&!pending" title="宿主机更新服务未连接" show-icon type="warning" :closable="false"/>
      <div>
        <el-button :icon="Refresh" :loading="['checking','fetching'].includes(state.phase)" :disabled="!state.online||pending||busy" @click="run('check')">检查更新</el-button>
        <el-button type="primary" :icon="Download" :disabled="!state.online||busy||state.phase!=='ready'" @click="run('install')">立即更新</el-button>
      </div>
    </template>
  </div>
</template>
