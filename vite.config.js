import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({mode})=>{
  const root = mode === 'admin' ? 'admin' : 'reader'
  return { root, base:'./', plugins:[vue()], build:{outDir:`../dist/${root}`, emptyOutDir:true} }
})
