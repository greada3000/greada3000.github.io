function field(text,min,max){
  const result=new Set()
  for(const item of text.split(',')){
    const m=item.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/)
    if(!m||m[1]==='*'&&m[2])throw Error('不支持的字段 '+item)
    const a=m[1]==='*'?min:+m[1],b=m[2]?+m[2]:m[1]==='*'||m[3]?max:a,step=+(m[3]||1)
    if(a<min||b>max||a>b||step<1)throw Error('超出范围 '+min+'–'+max+' 或步长无效')
    for(let n=a;n<=b;n+=step)result.add(n)
  }
  return [...result].sort((a,b)=>a-b)
}
export function cron(s,{period,hour,minute,day},now=new Date()){
  if(period!=='解析表达式'){
    const suffix=period==='工作日'?'1-5':period==='每周'?day:'*'
    s=[minute,period==='每小时'?'*':hour,'*','*',suffix].join(' ')
  }
  const parts=s.trim().split(/\s+/)
  if(parts.length!==5)throw Error('需要五段 Linux Cron，例如 30 9 * * 1-5')
  const [m,h,d,mo,w]=parts
  const mins=field(m,0,59),hours=field(h,0,23),days=field(d,1,31),months=field(mo,1,12),week=field(w,0,7).map(x=>x%7)
  const date=new Date(now),times=[]
  date.setSeconds(0,0)
  const either=!d.startsWith('*')&&!w.startsWith('*')
  outer:for(let j=0;j<366*9;j++,date.setDate(date.getDate()+1)){
    if(!months.includes(date.getMonth()+1))continue
    const dom=days.includes(date.getDate()),dow=week.includes(date.getDay())
    if(!(either?dom||dow:dom&&dow))continue
    for(const hour of hours)for(const minute of mins){
      const next=new Date(date)
      next.setHours(hour,minute,0,0)
      if(next<=now||next.getHours()!==hour)continue
      times.push(next.toLocaleString('zh-CN',{hour12:false}))
      if(times.length===5)break outer
    }
  }
  const desc=(label,t,list)=>label+' '+(t==='*'?'不限':list.join('、'))
  return [parts.join(' '),'',desc('月份',mo,months),desc('日期',d,days)+(either?' 或 ':' 且 ')+desc('星期',w,week.map(v=>'周'+'日一二三四五六'[v])),desc('小时',h,hours),desc('分钟',m,mins),'','接下来 5 次 · '+Intl.DateTimeFormat().resolvedOptions().timeZone,...times,...(times.length<5?['九年内未找到更多匹配时间']:[])].join('\n')
}
export function permissions(s,{owner,group,other,mode}){
  const str=mode==='手动输入'?s.trim():[owner,group,other].join('')
  if(!/^[0-7]{3}$|^[r-][w-][x-][r-][w-][x-][r-][w-][x-]$/.test(str))throw Error('请输入 755 或 rwxr-xr-x')
  const n=str.length===3?str:str.match(/.../g).map(t=>4*(t[0]==='r')+2*(t[1]==='w')+(t[2]==='x')).join('')
  const bits=[...n].map(v=>[4,2,1].map((bit,i)=>v&bit?'rwx'[i]:'-').join(''))
  return n+'  '+bits.join('')+'\n\n'+bits.map((v,i)=>['所有者','用户组','其他用户'][i]+'  '+v).join('\n')+'\n\nchmod '+n+' ./example'
}

function shellWords(s){
  const words=[]
  let q='',word='',started=false
  for(const c of s.trim().replace(/\\\r?\n/g,' ')){
    if(q&&c===q){q='';continue}
    if(!q&&(c==="'"||c==='"')){q=c;started=true;continue}
    if(!q&&/\s/.test(c)){if(started)words.push(word);word='';started=false;continue}
    if(/[`$\\]/.test(c)||(!q&&/[|;&<>]/.test(c)))throw Error('只支持单条命令与字面量参数，不解析变量或 Shell 操作符')
    started=true;word+=c
  }
  if(q)throw Error('引号没有闭合')
  if(started)words.push(word)
  return words
}
export function compose(s){
  const args=shellWords(s)
  if(args.shift()!=='docker'||args.shift()!=='run')throw Error('请以 docker run 开头')
  const config={},map={'-p':'ports','--publish':'ports','-v':'volumes','--volume':'volumes','-e':'environment','--env':'environment','--name':'container_name','--restart':'restart','-w':'working_dir','--workdir':'working_dir','-u':'user','--user':'user','--entrypoint':'entrypoint'}
  while(args[0]?.startsWith('-')){
    const arg=args.shift()
    if(arg==='-d'||arg==='--detach')continue
    if(arg==='-it'||arg==='-t'||arg==='-i'){
      if(arg.includes('t'))config.tty=true
      if(arg.includes('i'))config.stdin_open=true
      continue
    }
    const [flag,inline]=arg.split(/=(.*)/s),key=map[flag]
    if(!key)throw Error('暂不支持 '+flag)
    const value=inline??args.shift()
    if(!value)throw Error(flag+' 缺少参数')
    if(['ports','volumes','environment'].includes(key))(config[key]??=[]).push(value)
    else config[key]=value
  }
  const image=args.shift()
  if(!image)throw Error('缺少镜像名称')
  if(args.length)config.command=args
  const volumes=(config.volumes||[]).filter(v=>/^[\w.-]+:/.test(v)).map(v=>v.split(':')[0])
  const lines=['services:','  app:','    image: '+JSON.stringify(image)]
  for(const [k,v] of Object.entries(config)){
    if(Array.isArray(v))lines.push('    '+k+':',...v.map(x=>'      - '+JSON.stringify(x)))
    else lines.push('    '+k+': '+JSON.stringify(v))
  }
  if(volumes.length)lines.push('volumes:',...[...new Set(volumes)].map(v=>'  '+JSON.stringify(v)+': {}'))
  return lines.join('\n')
}
export function nginx(s,{mode,port,domain}){
  if(!/^[\w.-]+$/.test(domain))throw Error('请输入纯域名或 localhost')
  const target=s.trim(),staticMode=mode==='静态站点'
  if(staticMode?!/^\/[\w./-]+$/.test(target):!/^https?:\/\/[\w.-]+(:\d{1,5})?$/.test(target))throw Error(staticMode?'输入绝对目录，例如 /var/www/docs':'请输入服务地址，例如 http://127.0.0.1:8080')
  const body=staticMode?['root '+target+';','index index.html;','try_files $uri $uri/ $uri.html =404;']:['proxy_pass '+target+';','proxy_set_header Host $host;','proxy_set_header X-Real-IP $remote_addr;','proxy_set_header X-Forwarded-Proto $scheme;']
  return ['server {','    listen '+port+';','    server_name '+domain+';','','    location / {',...body.map(v=>'        '+v),'    }','}'].join('\n')
}
