export function evaluateRegex({pattern,flags,source,replacement}){
  if(!pattern)throw Error('请输入表达式')
  if(source.length>100000||pattern.length>3000||replacement.length>2000)throw Error('最多测试 10 万字符，表达式限 3000 字符，替换限 2000 字符')
  if(!/^[gimsuy]*$/.test(flags))throw Error('支持 g、i、m、s、u、y')
  const re=new RegExp(pattern,flags)
  const found=re.global?source.matchAll(re):[re.exec(source)].filter(Boolean)
  const matches=[]
  let size=0
  for(const m of found){
    if(matches.length===500)throw Error('超过 500 个匹配，请缩小范围或关闭全局匹配')
    size+=m.length*8+m.reduce((n,v)=>n+(v?.length||0),0)
    if(size>500000)throw Error('捕获内容过多，请缩短测试文本')
    matches.push({index:m.index,value:m[0],groups:m.slice(1),named:m.groups})
  }
  // Bound the expansion of substitutions like $` and $' before posting the preview.
  const copies=replacement.match(/\$(?:[$&`']|\d{1,2}|<[^>]+>)/g)||[]
  if(matches.length*(copies.length*source.length+replacement.length)>4000000)throw Error('替换结果可能过长，请缩短替换内容')
  re.lastIndex=0
  return {matches,output:source.replace(re,replacement)}
}
