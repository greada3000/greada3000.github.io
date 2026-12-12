function encode(text) {
  const data=new TextEncoder().encode(text)
  let result=''
  for(let i=0;i<data.length;i+=8192) result+=String.fromCharCode(...data.subarray(i,i+8192))
  return btoa(result)
}
function decode(s) {
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))
}
function timestamp(s) {
  const t=s.trim()
  const date=/^-?\d{10}$/.test(t)?new Date(+t*1000):/^-?\d{13}$/.test(t)?new Date(+t):t?new Date(t):new Date()
  if(!Number.isFinite(date.getTime()))throw Error('请输入 10 位秒、13 位毫秒或 ISO 日期。')
  return ['本地时间  '+date.toLocaleString(),'UTC  '+date.toISOString(),'秒  '+Math.floor(date/1000),'毫秒  '+date.getTime()].join('\n')
}
function bases(s) {
  const n=BigInt(s.trim())
  return [2,8,10,16].map(b=>b+' 进制  '+n.toString(b)).join('\n')
}
function color(s){
  const text=s.trim().replace(/^#/,'')
  let rgb
  if(/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(text)){
    const hex=text.length===3?[...text].map(c=>c+c).join(''):text
    rgb=hex.match(/../g).map(c=>parseInt(c,16))
  }else{
    const m=text.match(/^(?:rgb\()?\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)?$/i)
    if(!m || m.slice(1).some(c=>+c>255))throw Error('请输入 #RRGGBB 或 rgb(0, 128, 255)')
    rgb=m.slice(1).map(Number)
  }
  return '#'+rgb.map(c=>c.toString(16).padStart(2,'0')).join('')+'\nrgb('+rgb.join(', ')+')'
}
function schema(s,go) {
  const obj=JSON.parse(s)
  if(!obj || Array.isArray(obj) || typeof obj!=='object') throw Error('请传入单个 JSON 对象。')
  const names=new Set()
  const fields=Object.entries(obj).map(([key,v])=>{
    if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key))throw Error('字段名需由英文字母开头，只含字母、下划线、数字。')
    const name=go?key[0].toUpperCase()+key.slice(1):key
    if(names.has(name)||(!go && /^(abstract|assert|boolean|break|byte|case|catch|char|class|const|continue|default|do|double|else|enum|extends|final|finally|float|for|goto|if|implements|import|instanceof|int|interface|long|native|new|package|private|protected|public|return|short|static|strictfp|super|switch|synchronized|this|throw|throws|transient|try|void|volatile|while|true|false|null)$/.test(name)))throw Error('字段名冲突或为保留字：'+name)
    names.add(name)
    const types=typeof v==='boolean'?['Boolean','bool']:typeof v==='string'?['String','string']:
      Number.isSafeInteger(v)?['Long','int64']:typeof v==='number'?['Double','float64']:
      Array.isArray(v)?['java.util.List<Object>','[]any']:['Object','any']
    return go?'    '+name+' '+types[1]+' '+String.fromCharCode(96)+'json:"'+key+'"'+String.fromCharCode(96):'    private '+types[0]+' '+name+';'
  })
  return (go?'type Data struct {':'public class Data {')+'\n'+fields.join('\n')+'\n}'
}
const sample='{"id":1,"title":"星河","done":false}'
export const tools=[
  ['JSON 格式化',sample,s=>JSON.stringify(JSON.parse(s),null,2)],
  ['JSON 压缩',sample,s=>JSON.stringify(JSON.parse(s))],
  ['JSON → Java',sample,s=>schema(s,false)],
  ['JSON → Go',sample,s=>schema(s,true)],
  ['Base64 编码','你好，Greada',encode],
  ['Base64 解码','SGVsbG8=',decode],
  ['URL 组件编码','Go 与 Java',encodeURIComponent],
  ['URL 组件解码','Go%20%26%20Java',decodeURIComponent],
  ['Unicode 转义','不愿群星与风远去',s=>s.split('').map(c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')).join('')],
  ['Unicode 还原','\\u661f\\u6cb3',s=>s.replace(/\\u([a-f0-9]{4})/gi,(_,v)=>String.fromCharCode(parseInt(v,16)))],
  ['时间戳','',timestamp],
  ['进制转换','0xff',bases],
  ['颜色转换','#a78bfa',color],
  ['UUID','',()=>crypto.randomUUID()],
  ['SHA-256','Greada',async(s,file)=>{
    const data=file?await file.arrayBuffer():new TextEncoder().encode(s)
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
  }],
  ['逐行比较','Java\nGo',(s,_,b)=>{
    const a=s.split('\n'), lines=b.split('\n')
    const diff=[]
    for(let i=0;i<Math.max(a.length,lines.length);i++){
      if(a[i]===lines[i])continue
      if(i<a.length)diff.push('- '+(i+1)+'  '+a[i])
      if(i<lines.length)diff.push('+ '+(i+1)+'  '+lines[i])
    }
    return diff.join('\n')||'文本相同'
  }]
]
