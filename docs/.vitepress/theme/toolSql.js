// Only transform unquoted SQL. Keep literals, identifiers and comments intact.
function tokens(sql){
  const re=/'(?:''|\\.|[^'\\])*'|"(?:""|\\.|[^"\\])*"|`(?:``|[^`])*`|--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|[\p{L}\p{N}_$]+|\s+|./gu
  const parts=sql.match(re)||[]
  if(parts.some(p=>p==="'"||p==='"'||p==='`'))throw Error('引号没有闭合')
  return parts
}
export function formatSQL(s){
  const parts=tokens(s)
  let result='',depth=0,space=false,prev='',between=false
  for(const t of parts){
    if(/^\s+$/.test(t)){space=true;continue}
    const k=t.toUpperCase()
    const start=/^(SELECT|FROM|WHERE|HAVING|LIMIT|OFFSET|UNION|INSERT|UPDATE|SET|VALUES|DELETE|GROUP|ORDER|LEFT|RIGHT|INNER|FULL|CROSS|ON|AND|OR|JOIN)$/.test(k)
    const pair=k==='JOIN'&&/^(LEFT|RIGHT|INNER|FULL|CROSS|OUTER)$/.test(prev)||k==='AND'&&between
    if(t===')'&&--depth<0)throw Error('括号不匹配')
    if(start&&!pair&&result&&!result.endsWith('\n'))result+='\n'
    if(result.endsWith('\n'))result+='  '.repeat(Math.min(depth,12))
    else if(space&&result&&!/^[,;)]$/.test(t)&&prev!=='(')result+=' '
    result+=start||/^(BY|AS|OUTER|ASC|DESC|IN|IS|NULL|NOT|LIKE|DISTINCT|BETWEEN|INTO|ALL|CASE|WHEN|THEN|ELSE|END)$/.test(k)?k:t
    if(t==='(')depth++
    if(k==='BETWEEN')between=true
    if(k==='AND')between=false
    if(t===';'||/^(--|#)/.test(t))result+='\n'
    prev=k
    space=t===','
  }
  if(depth)throw Error('括号不匹配')
  return result.trim()
}

const quote=v=>"'"+v.replaceAll("'","''")+"'"
export function sqlIn(s,{column,kind,limit}){
  if(!/^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*$/.test(column))throw Error('字段名可包含表名前缀，例如 t.id')
  const items=[...new Set(s.split(/[,\n，]/).map(t=>t.trim()).filter(Boolean))]
  if(!items.length)throw Error('没有有效值')
  if(kind==='整数'&&items.some(v=>! /^-?\d+$/.test(v)))throw Error('整数模式只接受整数')
  const groups=[]
  for(let i=0;i<items.length;i+=limit)groups.push(column+' IN ('+items.slice(i,i+limit).map(v=>kind==='整数'?v:quote(v)).join(', ')+')')
  return 'WHERE '+(groups.length>1?'('+groups.join('\n  OR ')+')':groups[0])
}
export function mybatis(text){
  const sql=text.match(/Preparing:\s*([^\n]+)/)?.[1]
  const params=text.match(/Parameters:[ \t]*(.*)/)?.[1]
  if(!sql||params===undefined)throw Error('粘贴同一次调用的 Preparing 和 Parameters 两行日志')
  const values=params.trim()?params.trim().split(/(?<=\)|\bnull),\s+/).map(v=>{
    if(v==='null')return 'NULL'
    const m=v.match(/^(.*)\(([\w.]+)\)$/)
    if(!m)throw Error('无法识别参数 '+v)
    return /^(Long|Short|Byte|Integer|Float|Double|BigDecimal|BigInteger|Boolean)$/.test(m[2])?m[1]:quote(m[1])
  }):[]
  let i=0
  const result=tokens(sql).map(t=>t==='?'?values[i++]:t).join('')
  if(i!==values.length)throw Error('占位符与参数数量不一致')
  return result
}
