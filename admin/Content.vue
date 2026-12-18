<script setup>
import { computed, onMounted, ref, watch, onUnmounted } from 'vue'
import { ElTable, ElTableColumn, ElDialog } from 'element-plus'
import { notify } from './feedback.js'
import { Download, Upload, Edit, Check, RefreshLeft } from '@element-plus/icons-vue'
import { api, bytes, confirmAction, confirmWrite, download, failure, when } from './api.js'
import Preview from './Preview.vue'

const {page}=defineProps({page:String})
const emit=defineEmits(['go','dirty'])
const files=ref([]),file=ref(),language=ref('zh'),selected=ref(),history=ref(''),loading=ref(false),input=ref()
const active=computed(()=>files.value.find(f=>f.lang===language.value))
const text=ref(''),changed=computed(()=>!!file.value&&text.value!==file.value.text)
const size=computed(()=>new Blob([text.value]).size)
const mode=ref(innerWidth>1050?'分栏':'编辑')
const error=ref('')
watch(changed,value=>emit('dirty',value),{flush:'sync'})
async function load(){
  loading.value=true;error.value=''
  try{
    if(page==='data')files.value=await api('data')
    else {file.value=await api('documents/'+page);text.value=file.value.text}
  }catch(e){error.value=e.message}finally{loading.value=false}
}
async function save(){
  if(!changed.value||loading.value)return
  loading.value=true
  try{
    file.value=await confirmWrite('documents/'+page,{text:text.value,revision:file.value.revision},'发布文档',`确定发布 ${page}.md 的最新内容？`)
    text.value=file.value.text;notify('已发布 '+page+'.md','success')
  }catch(e){failure(e)}finally{loading.value=false}
}
async function upload(e){
  const chosen=e.target.files[0];e.target.value=''
  if(!chosen)return
  try{
    if(!/\.md$/i.test(chosen.name)||chosen.size>1048576)throw Error('请选择 1 MiB 以内的 Markdown 文件')
    const decoded=new TextDecoder('utf-8',{fatal:true}).decode(await chosen.arrayBuffer())
    if(!decoded.trim()||decoded.includes('\0'))throw Error('文件为空或格式无效')
    if(changed.value)await confirmAction('导入文档','导入将替换尚未保存的内容。',{danger:true,confirmButtonText:'替换'})
    text.value=decoded
  }catch(error){failure(error)}
}
async function getFile(row,preview=false){
  try{
    const doc=await api('documents/'+row.lang+(row.id?'?id='+encodeURIComponent(row.id):''))
    if(preview){history.value=doc.text;selected.value=row}
    else download(row.id||row.lang+'.md',doc.text)
  }catch(e){failure(e)}
}
async function restore(row){
  try{
    const revision=files.value.find(f=>f.lang===row.lang).revision
    await confirmWrite('documents/'+row.lang,{restore:row.id,revision},'恢复历史版本',`确定将 ${row.lang}.md 恢复到 ${when(row.at)}？`,{danger:true})
    selected.value=null;notify('历史版本已恢复','success');await load()
  }catch(e){failure(e)}
}
function shortcut(e){if(page!=='data'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save()}}
onMounted(()=>{load();window.addEventListener('keydown',shortcut)})
onUnmounted(()=>window.removeEventListener('keydown',shortcut))
</script>
<template>
  <div v-loading="loading" class="content-page">
    <el-alert v-if="error" :title="error" type="error" :closable="false"/>
    <template v-else-if="page==='data'">
      <div class="line"><h2>已发布文档</h2></div>
      <el-table :data="files">
        <el-table-column label="文件" fixed width="95"><template #default="{row}">{{row.lang}}.md</template></el-table-column>
        <el-table-column label="大小" width="95"><template #default="{row}">{{bytes(row.size)}}</template></el-table-column>
        <el-table-column label="最后修改" min-width="180"><template #default="{row}">{{when(row.updated)}}</template></el-table-column>
        <el-table-column label="SHA-256" min-width="140"><template #default="{row}"><code :title="row.revision">{{row.revision.slice(0,12)}}</code></template></el-table-column>
        <el-table-column label="操作" width="160" fixed="right"><template #default="{row}"><el-button link type="primary" :icon="Edit" @click="emit('go',row.lang)">编辑</el-button><el-button link :icon="Download" @click="getFile(row)">下载</el-button></template></el-table-column>
      </el-table>
      <div class="line gap-top"><h2>历史版本</h2><el-segmented v-model="language" :options="[{value:'zh',label:'中文'},{value:'en',label:'英文'}]"/></div>
      <el-table :data="active?.versions||[]" empty-text="暂无历史版本">
        <el-table-column label="备份时间" min-width="185"><template #default="{row}">{{when(row.at)}}</template></el-table-column>
        <el-table-column label="大小" min-width="100"><template #default="{row}">{{bytes(row.size)}}</template></el-table-column>
        <el-table-column label="操作" width="165" fixed="right"><template #default="{row}"><el-button link type="primary" @click="getFile(row,true)">预览</el-button><el-button link @click="getFile(row)">下载</el-button><el-button link type="warning" @click="restore(row)">恢复</el-button></template></el-table-column>
      </el-table>
      <el-dialog :model-value="!!selected" @close="selected=null" title="历史版本预览" width="min(95%, 850px)" destroy-on-close>
        <Preview v-if="selected" :text="history" :lang="selected.lang"/>
        <template #footer><el-button @click="selected=null">取消</el-button><el-button type="warning" :icon="RefreshLeft" @click="restore(selected)">恢复此版本</el-button></template>
      </el-dialog>
    </template>
    <template v-else-if="file">
      <div class="line editor-actions">
        <strong>{{page}}.md</strong><el-tag :type="changed?'warning':'success'">{{changed?'未保存':'已发布'}}</el-tag>
        <small :class="{oversize:size>1048576}">{{bytes(size)}}</small>
        <el-segmented v-model="mode" :options="['编辑','分栏','预览']"/>
        <input ref="input" type="file" accept=".md" hidden @change="upload"/>
        <el-tooltip content="导入 Markdown"><el-button aria-label="导入" :icon="Upload" @click="input.click()"/></el-tooltip>
        <el-tooltip content="下载当前文档"><el-button aria-label="下载" :icon="Download" @click="download(page+'.md',text)"/></el-tooltip>
        <el-button type="primary" :icon="Check" :disabled="!changed||!text.trim()||size>1048576" @click="save">保存发布</el-button>
      </div>
      <div class="editor" :class="{split:mode==='分栏'}">
        <el-input v-if="mode!=='预览'" v-model="text" aria-label="Markdown 正文" type="textarea" resize="none" spellcheck="false"/>
        <Preview v-if="mode!=='编辑'" :text="text" :lang="page"/>
      </div>
    </template>
  </div>
</template>
