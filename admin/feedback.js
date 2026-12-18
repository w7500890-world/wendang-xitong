import { ElMessage } from 'element-plus'
import { CircleCheck, CircleClose, InfoFilled, WarnTriangleFilled } from '@element-plus/icons-vue'
import 'element-plus/theme-chalk/el-icon.css'
import 'element-plus/theme-chalk/el-message.css'
import './feedback.css'

const kinds = {
  success: [CircleCheck, 3000], info: [InfoFilled, 3000],
  warning: [WarnTriangleFilled, 4000], error: [CircleClose, 5000],
}

export function notify(message, type = 'error') {
  const [icon, duration] = kinds[type]
  return ElMessage({ message, type, icon, duration, placement:'top-right', showClose:true,
    customClass:'ticket-toast', offset:16, appendTo:document.querySelector('dialog[open]') || document.body })
}
export function clearFeedback() { ElMessage.closeAll() }
