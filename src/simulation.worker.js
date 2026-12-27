import {simulate} from './research.js'
self.onmessage=({data})=>{
  try { self.postMessage({value:simulate(...data)}) }
  catch(e){ self.postMessage({error:e.message}) }
}
