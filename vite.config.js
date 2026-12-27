import {defineConfig} from 'vite'
const revision=process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())
export default defineConfig({
  define:{__BUILD__:JSON.stringify(revision)},
  plugins:[{name:'swinglens-revision',generateBundle(){
    this.emitFile({type:'asset',fileName:'revision.json',source:JSON.stringify({revision})})
  }}]
})
