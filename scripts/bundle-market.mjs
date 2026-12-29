import {build} from 'esbuild'
// Use browser axios for the SDK's symbol lookup, without the Node-only HTTPS agent.
await build({entryPoints:['lib/stream.mjs'],outfile:'public/quotes-worker.js',bundle:true,platform:'browser',target:'es2022',format:'iife',minify:true,drop:['console'],plugins:[{
 name:'market-data-only',setup(b){
 b.onResolve({filter:/apiService\/apiService\.js$/},()=>({path:'browserAxios',namespace:'market'}))
 b.onLoad({filter:/.*/,namespace:'market'},()=>({contents:"import axios from 'axios'; export const axiosInstance=axios.create({timeout:15000})",resolveDir:process.cwd()}))
 }
}]})
