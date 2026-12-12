import { evaluateRegex } from './regexEngine.js'
self.postMessage({ready:true})
self.onmessage=({data})=>{
  try{self.postMessage(evaluateRegex(data))}
  catch(e){self.postMessage({error:e.message})}
}
