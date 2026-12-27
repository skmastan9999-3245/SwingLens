import {clean,createSimulation} from './research.js'
let portfolio
self.onmessage=({data})=>{
  try {
    if(data.start)portfolio=createSimulation(...data.start)
    if(data.batch){
      const {batch,from,to}=data
      for(const symbol in batch)batch[symbol]=clean(batch[symbol],from,to)
      portfolio.add(batch)
    }
    if(data.series)portfolio.add(data.series)
    self.postMessage({value:data.finish?portfolio.finish():true})
  }catch(e){self.postMessage({error:e.message})}
}
