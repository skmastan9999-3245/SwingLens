// Imported directly into the app bundle. Yield between blocks so a separate
// worker URL, cross-origin imports and an extra copy of the data are unnecessary.
import {clean,createSimulation} from './research.js'

export function startStudy(settings,start,end,signal){
  const portfolio=createSimulation(settings,start,end)
  const pause=async()=>{
    await new Promise(resolve=>setTimeout(resolve,0))
    signal.throwIfAborted()
  }
  async function add(series,from,to){
    let batch={}
    for(const [symbol,bars] of Object.entries(series)){
      signal.throwIfAborted()
      batch[symbol]=from?clean(bars,from,to):bars
      if(Object.keys(batch).length===10){
        portfolio.add(batch)
        batch={}
        await pause()
      }
    }
    portfolio.add(batch)
  }
  return {add,async finish(){
    await pause()
    return portfolio.finish()
  }}
}
