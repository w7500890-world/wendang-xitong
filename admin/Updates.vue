<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, UploadFilled } from '@element-plus/icons-vue'
import { api, confirmWrite, failure, when } from './api.js'
const state=ref({}),busy=ref(false),error=ref('')
const labels={idle:'尚未检查',checking:'等待检查',queued:'等待安装',fetching:'获取版本中',building:'构建与测试中',ready:'发现新版本',current:'已是最新版本',changed:'目标版本已变更，请重新检查',backup:'备份中',switching:'切换中，服务重启后需重新登录',installed:'已安装',rolledBack:'健康检查失败，已回滚',recovery:'需要人工恢复',failed:'更新失败，请检查代理日志',expired:'任务已过期，请重新检查'}
const pending=computed(()=>['checking','queued','fetching','building','backup','switching'].includes(state.value.phase))
let timer
async function run(action){
  if(busy.value)return
  busy.value=true
  try{
    const target=state.value.latest
    state.value=action==='install'?await confirmWrite('update',{action,target},'安装版本 '+target.slice(0,12)+' 并重启服务'):await api('update',action?{action}:undefined)
    error.value=''
    if(action)ElMessage.success('任务已提交')
  }catch(e){if(action)failure(e);else error.value='正在重新连接服务…'}finally{busy.value=false}
}
onMounted(()=>{void run();timer=setInterval(()=>{if(!document.hidden)void run()},5000)})
onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <div class="settings update">
    <div class="line"><h2>文档系统</h2><el-tag :type="pending?'primary':state.online?'success':'warning'">{{pending?'任务执行中':state.online?'更新代理在线':'更新代理离线'}}</el-tag></div>
    <el-alert v-if="error" type="warning" :title="error" :closable="false"/>
    <dl><dt>发布分支</dt><dd>main</dd><dt>当前版本</dt><dd>{{state.current||'本地构建'}}</dd><dt>目标版本</dt><dd>{{state.latest||'暂无'}}</dd><dt>任务状态</dt><dd>{{labels[state.phase]}}</dd><dt>上次变更</dt><dd>{{when(state.at)}}</dd></dl>
    <el-button :icon="Refresh" :disabled="!state.online||pending||busy" @click="run('check')">检查更新</el-button>
    <el-button v-if="state.phase==='ready'" type="primary" :icon="UploadFilled" :disabled="!state.online||busy" @click="run('install')">安装更新</el-button>
  </div>
</template>
