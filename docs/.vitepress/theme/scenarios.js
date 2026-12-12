// One frame is a snapshot. Prefix the cell that changed with *.
export function frame(title, detail, rows, plot) {
  return { title, detail, rows: Object.entries(rows).map(([label, values]) => ({
    label, values: Array.isArray(values) ? [...values] : [values]
  })), plot }
}
export const option = (key,label,min,max,value) => ({key,label,min,max,value})

function lesson(id,name,group,book,tip,choices,run,inputs=[]) {
  return { id,name,group,book,tip,choices,run,inputs }
}

function gc({count}, keep) {
  const frames=[], heap=[], roots=[]
  const add=(title,detail,mark=false)=>frames.push(frame(title,detail,{
    '线程栈':['main()',roots.length?'*局部引用 → A':'局部引用为空'],
    '静态引用':keep && heap.length?'*缓存 → B':'无',
    '堆 · 对象':heap.map(v=>mark?'*'+v:v),'方法区':['Demo 类元数据','方法字节码']
  }))
  add('进入 main 方法','栈帧记录局部变量。图中展示逻辑分区，不表示 HotSpot 的实际地址或各区容量。')
  for(let i=0;i<count;i++)heap.push(String.fromCharCode(65+i))
  roots.push('A')
  add('创建对象链','局部变量指向 A，每个对象都指向右边的下一个对象。'+(keep?'缓存还单独持有 B。':'没有其他根指向这条链。'))
  roots.pop()
  add('清空局部引用','引用被清空时，对象不会立刻消失。先预测哪些对象还能从 GC Roots 到达。')
  add('标记可达对象',keep?'从缓存可以顺着 B 找到后续对象，不能逆向找到 A。':'没有可达对象，整条链都可回收。',false)
  frames.at(-1).rows[2].values=heap.map(v=>keep&&v!=='A'?'*'+v:v)
  heap.splice(0,keep?1:count)
  add('模拟回收',keep?'A 被回收。只要缓存还在，后续对象依旧存活。':'所有对象都变成不可达，示例收集器释放了这批对象。',true)
  const why=[
    '活跃栈帧中的有效引用可以成为根。此时 main 尚未持有任何示例对象。',
    '从根出发沿强引用方向遍历，能从 A 到达链上全部对象。',
    '清除一个根只切断一条路径。还需检查其他根，例如可达类的静态字段。',
    keep?'引用有方向，B 的后继可达，但 B 没有指回 A。':'链内对象互相引用也不能替代从根出发的路径。',
    '本例只考虑强引用。收集器可以释放未标记对象，真实回收时机由 JVM 决定。'
  ]
  return frames.map((f,i)=>({...f,why:why[i]}))
}

function pool({core,max,queue,count}) {
  const workers=[], wait=[], rejected=[], done=[], frames=[]
  const limit=Math.max(core,max)
  const snap=(title,msg)=>frames.push(frame(title,msg,{
    '工作线程':workers.map((v,i)=>'W'+(i+1)+' · '+v),'等待队列':wait,'拒绝':rejected,'已完成':done
  }))
  snap('线程池就绪','本轮最大线程数为 '+limit+'。先连续提交任务，提交期间没有任务完成。')
  for(let i=1;i<=count;i++){
    const job='T'+i
    let msg
    if(workers.length<core){workers.push(job);msg='工作线程数尚未达到核心值，新建线程直接执行。'}
    else if(wait.length<queue){wait.push(job);msg='已达到核心值，任务先进入 FIFO 队列等待。'}
    else if(workers.length<limit){workers.push(job);msg='无法入队且仍可扩容。新线程直接执行这个任务，它可能先于队列里的旧任务开始。'}
    else {rejected.push(job);msg='队列和线程均已满。演示使用 AbortPolicy，调用方捕获拒绝异常后继续提交。'}
    snap('提交 '+job,msg)
  }
  while(workers.some(v=>v!=='空闲')){
    workers.forEach((v,i)=>{if(v!=='空闲')done.push(v);workers[i]=wait.shift()||'空闲'})
    snap('一批任务完成','假设任务耗时相同，按线程编号依次从队首取下一项。空闲线程的超时回收未画出。')
  }
  return frames
}

function hash({capacity},collision) {
  const old=2**capacity, next=old*2
  const keys=collision?[1,1+old,1+next,1+next+old]:[1,2,3,old+2]
  const index=(v,n)=>v&(n-1)
  const moved=[],frames=[]
  const draw=(title,text)=>frames.push(frame(title,text,{
    ['旧表 · '+old]:keys.filter(v=>!moved.includes(v)).map(v=>'h='+v+' → 桶 '+index(v,old)),
    ['新表 · '+next]:moved.map(v=>(v===moved.at(-1)?'*':'')+'h='+v+' → 桶 '+index(v,next))
  }))
  draw('触发一次扩容','以 JDK 8 风格链表桶为例。h 已经过扰动，这里直接触发翻倍，不模拟阈值计数。')
  for(const v of keys){
    moved.push(v)
    draw('迁移 h = '+v,v+' & '+old+' = '+(v&old)+'，'+((v&old)?'新下标为原下标加旧容量。':'仍在原下标。')+' 新下标也等于 h & '+(next-1)+'。')
  }
  return frames
}

function sequence(id,name,group,book,tip,variants) {
  return lesson(id,name,group,book,tip,Object.keys(variants),(_,choice)=>{
    const steps=Object.values(variants)[choice]
    return steps.map(([title,detail,rows,why],i)=>({...frame(title,detail,{
      '执行路径':steps.map(([v],j)=>j===i?'*'+v:j<i?'✓ '+v:v),...rows
    }),why}))
  })
}

const state = s=>({'线程状态':'*'+s})
const create=['构造线程','创建平台线程实例，尚未调用 start。',state('NEW')]
const start=['调用 start','线程进入可运行状态。Java 的 RUNNABLE 同时包含等待 CPU 和正在运行。',state('RUNNABLE')]
const end=['run 返回','线程已经结束，再次调用 start 会抛出 IllegalThreadStateException。',state('TERMINATED')]
const load=['加载','根据二进制名称取得类的表示并创建 Class 对象。',{'类':'Demo','静态字段':'尚未准备'}]
const verify=['验证','检查字节码格式、类型和控制流约束。',{'链接':'验证中'}]
const prepare=['准备','为普通静态 int 字段准备存储并赋默认值，尚未执行 Java 初始化代码。',{'static int n = 7':'*0'}]
const resolve=['解析','把常量池中的符号引用解析到具体类、字段或方法。此处选择提前解析一项引用。',{'常量池':['Demo.f','→ 方法引用']}]
const init=['初始化','首次主动使用触发类初始化，执行相应的静态赋值与静态代码块。',{'static int n = 7':'*7'}]
const bean=[
 ['实例化','根据定义解析构造参数并调用构造器。',{'OrderService':'已创建'}],
 ['填充依赖','为示例 Bean 注入 OrderRepository。',{'OrderService':'*repository 已设置'}],
 ['初始化前','完成相应 Aware 回调。初始化前置处理器可在这里调用 @PostConstruct。',{'回调':'*@PostConstruct'}],
 ['初始化','若分别配置，先执行 afterPropertiesSet，再执行自定义 init 方法。',{'回调':['afterPropertiesSet','init']}],
 ['初始化后','后置处理器有机会包装 Bean。例如自动代理创建器可能返回一个代理。',{'暴露对象':'*可用 Bean'}]
]
const caches=(one,two,three)=>({'一级 · 完整单例':one,'二级 · 早期引用':two,'三级 · 引用工厂':three})
const mapping=['映射','DispatcherServlet 查询 HandlerMapping，取得处理器及拦截器链。',{'请求':'GET /orders/7'}]
const bind=['绑定','HandlerAdapter 协调参数解析、类型转换和校验。',{'参数':'*id = 7'}]
const handler=['执行','调用控制器方法，业务层返回订单数据。',{'处理器':'OrderController.find'}]
const tcp=(label,packet,client,server,dir,detail)=>[label,detail,{'客户端':client,'报文':'*'+(dir?packet+' →':'← '+packet),'服务端':server}]
const syn=tcp('请求连接','SYN · seq 100','SYN-SENT','SYN-RECEIVED',true,'服务端从 LISTEN 收到 SYN，选择自己的初始序列号。SYN 占用一个序列号。')
const synack=tcp('确认请求','SYN + ACK · seq 500 · ack 101','ESTABLISHED','SYN-RECEIVED',false,'客户端收到对自己 SYN 的确认，同时得到服务端初始序列号 500。')
const ack=tcp('确认响应','ACK · seq 101 · ack 501','ESTABLISHED','ESTABLISHED',true,'服务端收到最终 ACK 后也进入已建立状态。纯 ACK 不消耗序列号。')
const fin=tcp('主动关闭','FIN · seq 101 · ack 501','FIN-WAIT-1','CLOSE-WAIT',true,'假设建立连接后还没有传数据。客户端结束发送，服务端读完缓冲数据后得到 EOF。')
const half=tcp('确认 FIN','ACK · seq 501 · ack 102','FIN-WAIT-2','CLOSE-WAIT',false,'连接半关闭。服务端仍可发送剩余响应，此处假设没有剩余数据。')
const final=tcp('最终确认','ACK · seq 102 · ack 502','TIME-WAIT','CLOSED',true,'客户端确认服务端的 FIN。进入 TIME-WAIT 使它在确认丢失时有机会响应重传。')
const close=['等待结束','示例中经过 2MSL 后主动关闭方释放这条连接的状态。',{'客户端':'CLOSED','服务端':'CLOSED'}]
const agentStart=['拆解','把问题“怎样切换项目 JDK”转换成一次站内资料查找。',{'目标':'查找版本切换步骤','工具':'本地索引'}]

export const lessons=[
  lesson('gc','GC Roots 与可达性','JVM','java-jvm','简化的可达性模型。切换缓存场景，观察根引用对存活对象数的影响。',['释放引用','缓存持有 B'],gc,[option('count','对象数',3,8,5)]),
  sequence('class','类加载与初始化','JVM','java-jvm','解析可以按需发生。这里比较两种对 Demo 的使用方式。',{
    '读取普通静态变量':[load,verify,prepare,resolve,init],
    '只取类字面量':[load,['得到 Demo.class','类字面量本身不会触发类初始化。具体链接进度可能依实现而异。',{'初始化':'*未触发'}]]
  }),
  lesson('hash','HashMap 扩容','Java','java-basics','容量取 2 的幂。观察一次翻倍时，旧链表如何分成两组。',['分散哈希','同桶碰撞'],hash,[option('capacity','容量指数 2ⁿ',2,5,3)]),
  sequence('chm','ConcurrentHashMap 写入','Java','java-concurrency','JDK 8 及以后常见实现。仅演示普通链表桶，不含扩容协作和树化。',{
    '竞争同一桶':[
      ['读取空桶','两个线程同时读到桶 3 为空。',{'线程 A':'put(k1)','线程 B':'put(k2)'}],
      ['CAS 抢占','A 成功放入首节点。B 的 CAS 失败，需要重新读取。',{'桶 3':['*k1'],'线程 B':'重试'}],
      ['校验桶头','B 同步于当前桶头，重新确认表中仍指向它。',{'桶 3':'k1','线程 B':'*持有桶头锁'}],
      ['追加节点','键不同，追加到链表尾部，再退出同步块。',{'桶 3':['k1','*k2']}]],
    '不同空桶':[
      ['定位','两个键分别落入不同空桶。',{'线程 A':'桶 3','线程 B':'桶 6'}],
      ['分别 CAS','两个线程可以独立安装首节点。',{'桶 3':'*k1','桶 6':'*k2'}]]
  }),
  sequence('thread','线程生命周期','Java','java-concurrency','比较竞争监视器、主动等待和限时休眠。',{
    '争用锁':[create,start,['竞争锁','另一个线程持有 synchronized 需要的监视器。',state('BLOCKED')],['拿到锁','原持有者退出，当前线程成功取得监视器。',state('RUNNABLE')],end],
    'wait / notify':[create,start,['wait','在持有监视器时调用 wait，释放这个监视器并等待。',state('WAITING')],['被通知','通知方仍持有锁，需要重新竞争。',state('BLOCKED')],['重新检查条件','拿回锁后，从 wait 返回，在循环中重新检查条件。',state('RUNNABLE')],end],
    'sleep':[create,start,['限时休眠','sleep 让当前线程暂停一段时间，不会释放已经持有的监视器。',state('TIMED_WAITING')],['超时','休眠结束后重新参与调度。',state('RUNNABLE')],end]
  }),
  lesson('pool','线程池调度','Java','java-concurrency','模拟 ThreadPoolExecutor。队列容量为 0 表示直接移交，最大线程数至少等于核心数。',[],pool,[
    option('core','核心线程',1,4,2),option('max','最大线程',1,8,4),option('queue','队列容量',0,6,2),option('count','提交任务',1,14,8)]),
  sequence('bean','Bean 生命周期','Spring','java-spring','普通 Bean 的典型创建路径。对比容器关闭时由谁负责清理。',{
    '单例':[...bean,['关闭容器','依次调用不同的销毁回调。',{'销毁':['@PreDestroy','destroy','自定义销毁']}]],
    '原型':[...bean,['交给调用方','容器通常不管理原型对象的完整销毁过程，调用者负责资源释放。',{'清理':'调用者负责'}]]
  }),
  sequence('cycle','三级缓存与循环依赖','Spring','java-spring','以允许循环引用的单例容器为例。生产代码优先拆分职责，避免互相依赖。',{
    '属性注入':[
      ['创建 A','A 已经实例化，先登记早期引用工厂，再开始注入 B。',caches([],[],['*A 工厂']),'三级存放工厂，把是否产生早期代理的决定延迟到首次真正需要引用时。'],
      ['创建 B','B 也登记工厂。填充 B 时发现它依赖正在创建的 A。',caches([],[],['A 工厂','*B 工厂']),'一级只有完整单例，B 无法从一级取得尚在填充属性的 A。'],
      ['回取 A','调用 A 工厂得到早期引用，可能是代理。缓存该引用并移除对应工厂。',caches([],['*A'],['B 工厂']),'二级保存同一个早期引用，避免重复调用工厂生成不同代理。'],
      ['完成 B','B 获得 A 的早期引用并完成初始化。',caches(['*B'],['A'],[]),'B 的依赖已满足，可以进入一级，并清掉 B 对应的下级条目。'],
      ['完成 A','将 B 注入 A。A 完成初始化，正常路径下对外使用一致的引用。',caches(['B','*A'],[],[]),'把 B 注入 A 后，容器复用与早期引用一致的暴露对象，清除临时条目。']],
    '构造器注入':[
      ['解析 A','调用 A 构造器之前必须先得到 B。',caches([],[],[]),'只有实例化之后才能登记早期引用工厂，此时 A 构造尚未开始。'],
      ['解析 B','调用 B 构造器又要 A，此时 A 还没有实例，无法提供早期引用。',caches([],[],[]),'B 的构造参数又依赖 A，两边都没有能提前暴露的实例。'],
      ['创建失败','通常会在异常链中看到 BeanCurrentlyInCreationException。考虑抽取第三个服务。',{'依赖':['A','B','*A 尚未构造']},'三级缓存只能提前暴露已有实例，无法替代构造器执行。']]
  }),
  sequence('mvc','Spring MVC 请求','Spring','java-springmvc','观察分派、参数解析以及不同返回值的处理路径。',{
    'JSON 接口':[mapping,bind,handler,['写入响应','@ResponseBody 的返回值处理器委托消息转换器写出 JSON。',{'响应':'*200 · application/json'}]],
    '视图渲染':[mapping,bind,handler,['解析视图','控制器返回视图名和模型，由视图解析器选择视图。',{'视图':'orders/detail'}],['渲染','视图合并模型和模板，向客户端输出 HTML。',{'响应':'*200 · text/html'}]],
    '路径参数错误':[['匹配模板','路径变量接收字符串，模板匹配成功。',{'请求':'GET /orders/abc'}],['类型转换失败','abc 无法转换为 Long。示例采用默认异常映射，没有进入控制器。',{'响应':'*400 Bad Request'}]]
  }),
  sequence('syn','TCP 三次握手','网络','networking-http','两端状态取本步报文送达后的快照。只画关键标志，不传应用数据。',{
    '正常建立':[syn,synack,ack],
    '最后确认丢失':[syn,synack,['ACK 丢失','客户端以为连接已建立。假设它暂时不发数据，服务端仍在等待确认。',{'客户端':'ESTABLISHED','报文':'*ACK → ×','服务端':'SYN-RECEIVED'}],['服务端重传','计时器超时后重发原 SYN + ACK。客户端再次发送确认。',{'客户端':'ESTABLISHED','报文':'*← SYN + ACK','服务端':'SYN-RECEIVED'}],ack]
  }),
  sequence('fin','TCP 四次挥手','网络','networking-http','双方分开结束发送方向。对端若马上关闭，确认和 FIN 可以合并。',{
    '分开发送':[fin,half,tcp('服务端关闭','FIN + ACK · seq 501 · ack 102','TIME-WAIT','LAST-ACK',false,'服务端应用也关闭发送方向。客户端收到 FIN，准备最终确认。'),final,close],
    '合并发送':[fin,tcp('合并确认与关闭','FIN + ACK · seq 501 · ack 102','TIME-WAIT','LAST-ACK',false,'服务端把 FIN 和对客户端 FIN 的确认放进同一报文。'),final,close]
  }),
  sequence('gmp','Go GMP 调度','运行时','go-guide','G 是 goroutine，M 是系统线程，P 提供执行 Go 代码的资源。只展示一种可能调度。',{
    '阻塞系统调用':[
      ['运行','M1 持有 P1，正在执行 G1。',{'M1':'P1 · G1','P1 队列':['G2','G3']}],
      ['进入系统调用','G1 随 M1 阻塞。P1 可被其他线程接管。',{'M1':'*G1 阻塞','P1 队列':['G2','G3']}],
      ['接管 P','调度器让 M2 获得 P1 并运行 G2。',{'M1':'阻塞','M2':'*P1 · G2','P1 队列':'G3'}],
      ['系统调用返回','假设没有可用 P，G1 重新排队等待调度。',{'M2':'P1 · G2','可运行':['G3','*G1']}]],
    '工作窃取':[
      ['负载不均','P2 本地没有工作，调度器寻找其他可运行 G。',{'P1 队列':['G1','G2','G3','G4'],'P2 队列':[]}],
      ['窃取一批','示意从另一条运行队列取走部分工作，具体次序由运行时决定。',{'P1 队列':['G3','G4'],'P2 获得':['*G1','*G2']}]]
  }),
  sequence('agent','Agent 工作流程','运行时','agent-guide','离线模拟检索、证据核验与停止条件，不调用模型或外部接口。',{
    '命中文档':[agentStart,['检索','在索引中按 JDK 和开发环境筛选。',{'候选':'*JDK 多版本管理与环境排查'}],['核对','检查片段是否同时包含切换方式和验证命令。',{'证据':['JAVA_HOME','PATH','java -version']}],['回答','给出按终端切换的方法，附上来源，达到目标后停止。',{'输出':'*在当前终端设置路径并验证版本'}]],
    '未命中':[agentStart,['检索为空','模拟索引尚未收录该文档。',{'结果':'0 条'}],['改写查询','改用 Java 环境再次检索。假设仍未命中。',{'剩余尝试':'*0 次'}],['停止','达到两次尝试的上限，说明缺少证据，请用户补充操作系统与当前版本。',{'结果':'*需要补充信息'}]]
  })
]
