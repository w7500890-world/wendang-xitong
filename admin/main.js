import { createApp } from 'vue'
import { ElButton,ElIcon,ElInput,ElForm,ElFormItem,ElTag,ElAlert,ElLoading,ElSegmented,ElTooltip } from 'element-plus'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '../shared/markdown.css'
import './style.css'
import App from './App.vue'

const app=createApp(App)
for(const component of [ElButton,ElIcon,ElInput,ElForm,ElFormItem,ElTag,ElAlert,ElLoading,ElSegmented,ElTooltip])app.use(component)
app.mount('#app')
