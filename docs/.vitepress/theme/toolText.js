export function model(text,ts,lombok){
  const data=JSON.parse(text)
  if(!data||Array.isArray(data)||typeof data!=='object')throw Error('请提供一个 JSON 对象')
  const used=new Set(['Data']), declarations=[]
  function infer(value,key,level){
    if(level>24)throw Error('嵌套层数超过 24')
    if(value===null)return ts?'null':'Object'
    if(Array.isArray(value)){
      const type=value.length?infer(value[0],key+'Item',level+1):ts?'unknown':'Object'
      return ts?type+'[]':'java.util.List<'+type+'>'
    }
    if(typeof value==='object'){
      const base=key.replace(/[^a-zA-Z0-9_]/g,'_').replace(/^./,c=>c.toUpperCase())
      const stem=/^[A-Z]/.test(base)?base:'Field'+base
      let name=stem,n=1
      while(used.has(name)||['Long','Boolean','Double','String','Object','Data'].includes(name))name=stem+(++n)
      used.add(name)
      declare(value,name,level+1)
      return name
    }
    if(ts)return typeof value
    return typeof value==='string'?'String':typeof value==='boolean'?'Boolean':Number.isSafeInteger(value)?'Long':'Double'
  }
  function declare(obj,name,level){
    const fields=Object.entries(obj).map(([key,v])=>{
      if(!ts&&(!/^[a-zA-Z]\w*$/.test(key)||/^(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|void|volatile|while|true|false|null)$/.test(key)))throw Error('请调整 Java 字段名：'+key)
      const type=infer(v,key,level)
      return ts?'  '+JSON.stringify(key)+': '+type+';':'    private '+type+' '+key+';'
    })
    declarations.unshift((ts?'export interface ':(lombok?'@lombok.Data\n':'')+'public '+(name==='Data'?'':'static ')+'class ')+name+' {\n'+fields.join('\n')+'\n}')
  }
  declare(data,'Data',0)
  if(ts)return declarations.join('\n\n')
  const [root,...nested]=declarations
  return nested.length?root.slice(0,-1)+'\n'+nested.join('\n\n').replace(/^./gm,c=>'    '+c)+'\n}':root
}

export function diff(a,b){
  if(a===b)return '文本相同'
  const left=a.split('\n'),right=b.split('\n')
  if(left.length*right.length>4000000)throw Error('比较规模过大，请分段比较')
  const matrix=Array.from({length:left.length+1},()=>new Uint32Array(right.length+1))
  for(let i=left.length-1;i>=0;i--)for(let j=right.length-1;j>=0;j--)
    matrix[i][j]=left[i]===right[j]?matrix[i+1][j+1]+1:Math.max(matrix[i+1][j],matrix[i][j+1])
  const rows=[]
  let i=0,j=0
  while(i<left.length||j<right.length){
    if(i<left.length&&left[i]===right[j]){i++;j++}
    else if(j===right.length||i<left.length&&matrix[i+1][j]>=matrix[i][j+1])rows.push('- '+(i+1)+'  '+left[i++])
    else rows.push('+ '+(j+1)+'  '+right[j++])
  }
  return rows.join('\n')
}

export function markdown(text){
  const rows=text.trimEnd().split(/\r?\n/).map(r=>r.split('\t').map(c=>c.trim().replaceAll('\\','\\\\').replaceAll('|','\\|')))
  const cols=Math.max(...rows.map(r=>r.length))
  if(!text.trim()||cols*rows.length>50000)throw Error('请输入非空表格，最多 5 万个单元格')
  rows.splice(1,0,Array(cols).fill('---'))
  return rows.map(r=>'| '+Array.from({length:cols},(_,i)=>r[i]||'').join(' | ')+' |').join('\n')
}

export function naming(s){
  const words=s.trim().replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if(!words.length)throw Error('请输入名称')
  const caps=words.map(w=>w[0].toUpperCase()+w.slice(1))
  return [words[0]+caps.slice(1).join(''),caps.join(''),words.join('_'),words.join('_').toUpperCase(),words.join('-')].join('\n')
}

export function batch(s,{mode,prefix,suffix}){
  const rows=s.split(/\r?\n/)
  if(mode==='去重')return [...new Set(rows)].join('\n')
  if(mode==='排序')return rows.sort(new Intl.Collator('zh',{numeric:true}).compare).join('\n')
  if(mode==='清理空白')return rows.map(r=>r.trim()).filter(Boolean).join('\n')
  if(mode==='统计')return '字符 '+Array.from(s).length+' · 行 '+rows.length+' · UTF-8 字节 '+new TextEncoder().encode(s).length
  return rows.map(r=>prefix+r+suffix).join('\n')
}

export function chunks(s,{size,overlap}){
  if(overlap>=size)throw Error('重叠长度必须小于分段长度')
  const a=Array.from(s),out=[]
  if(Math.ceil(Math.max(0,a.length-size)/(size-overlap))>999||a.length*size/(size-overlap)>2000000)throw Error('输出过长，请减少重叠')
  for(let i=0;i<a.length;i+=size-overlap){
    out.push('第 '+(out.length+1)+' 段 · '+(i+1)+'–'+Math.min(a.length,i+size)+'\n'+a.slice(i,i+size).join(''))
    if(i+size>=a.length)break
  }
  return out.join('\n\n')
}

export function decodeJWT(s){
  const parts=s.trim().split('.')
  if(parts.length!==3)throw Error('需要三段式 JWT')
  const parse=t=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(t.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))))
  const header=parse(parts[0]),payload=parse(parts[1])
  return '未验签 · 仅查看内容\nHeader\n'+JSON.stringify(header,null,2)+'\n\nPayload\n'+JSON.stringify(payload,null,2)+(typeof payload.exp==='number'?'\n\n到期时间 '+new Date(payload.exp*1000).toISOString()+(payload.exp*1000<Date.now()?'（已过期）':''):'')
}
