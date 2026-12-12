import { frame } from './scenarios.js'

// Each step updates only the affected lanes. Preserve prior snapshots for scrubbing.
export function topic(id,name,group,book,tip,choices,simulate,inputs=[]){
  return {id,name,group,book,tip,choices,inputs,run(params,choice){
    const frames=[],state={}
    function step(title,detail,why,changes,plot){
      Object.assign(state,changes)
      const f=frame(title,detail,state,plot)
      for(const row of f.rows){
        const old=frames.at(-1)?.rows.find(r=>r.label===row.label)
        row.values=row.values.map((v,i)=>old && String(old.values[i]).replace(/^\*/,'')===String(v)?v:'*'+v)
      }
      frames.push({...f,why})
    }
    simulate(step,choice,params)
    return frames
  }}
}
