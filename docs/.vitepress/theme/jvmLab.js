import { topic } from './walkthrough.js'
import { option } from './scenarios.js'

function memory(s){
  s('加载 Demo','方法区记录 Demo 的方法、字段信息和运行时常量池。','每个线程执行相同的类定义，类型元数据在逻辑上共享。这里不映射具体虚拟机地址。',{方法区:['Demo','main 字节码'],堆:[],线程栈:[]})
  s('进入 main','主线程创建栈帧，程序计数器指向当前指令。','每个线程有自己的执行位置和方法调用历史，切换线程后才能继续执行。',{线程栈:'main · 局部变量',程序计数器:'new Demo'})
  s('保存对象引用','堆中创建对象 D，main 的局部变量 d 指向 D。','对象与引用分开存放，复制引用无需复制整个对象。',{堆:'D · value=0',线程栈:'main · d → D',程序计数器:'调用 setValue'})
  s('通过引用修改','setValue 的 this 也指向 D，并把 value 改为 7。','方法调用产生新栈帧，两个帧中引用指向同一个堆对象。',{线程栈:['main · d → D','setValue · this → D'],堆:'D · value=7',程序计数器:'return'})
  s('返回 main','setValue 栈帧消失，main 仍能读取 7。','返回只结束本次方法调用，D 仍被使用。若调用本地方法，虚拟机还可使用本地方法栈。',{线程栈:'main · d → D',程序计数器:'读取 d.value'})
}
function stack(s,_,{depth}){
  const frames=['main'],plot=()=>({type:'stack',frames:[...frames]})
  s('准备调用','main 将参数 '+depth+' 压入操作数栈。','计算 sum(n) = n + sum(n−1)，令 sum(0) = 0。每次调用都有独立的局部变量表和操作数栈。',{当前方法:'main',操作数:depth},plot())
  for(let n=depth;n>=0;n--){
    frames.push('sum('+n+')')
    s('进入 sum('+n+')',n?'保存 '+n+'，继续调用 sum('+(n-1)+')。':'命中递归出口，准备返回 0。',n?'调用者暂停在加法之前。子调用使用新栈帧，不能覆盖调用者保存的 n。':'基础条件终止递归，从最上方的帧开始逐个返回。',{当前方法:frames.at(-1),局部变量:'n = '+n,操作数:n?[n,n-1]:0},plot())
  }
  let value=0
  for(let n=0;n<=depth;n++){
    value+=n
    frames.pop()
    s('返回 '+value,'sum('+n+') 出栈，'+frames.at(-1)+' 收到 '+value+'。',n<depth?'返回值被压入调用者的操作数栈，接下来与保存的 '+(n+1)+' 相加。':'最后一个递归帧已经退出，main 得到最终结果。',{当前方法:frames.at(-1),局部变量:n<depth?'n = '+(n+1):'main',操作数:n<depth?[n+1,value]:value},plot())
  }
}
function create(s,i){
  s('解析 new','执行 new User(7) 对应的 new 指令。','先确认类型可用，首次主动使用时需完成必要的类初始化，才能分配实例。',{类:'User 已初始化',引用:'尚未赋值'})
  s('分配空间',i?'本次改走共享堆分配路径。':'在当前线程的 TLAB 内移动分配指针。',i?'本例对象放不进剩余 TLAB 且选择不补充，需协调共享空间分配。':'线程独占这段堆内缓冲区，可减少分配时的竞争。',{分配:i?'共享分配':'TLAB',对象:'已预留'})
  s('建立初始状态','逻辑上字段 id 为 0，设置对象头和类型信息。','实例字段有默认值，虚拟机还需要识别对象的类型和管理信息。实际清零可预先完成。',{对象:['对象头','id = 0']})
  s('调用构造器','invokespecial 调用 User.<init>，完成父类构造后写入 id。','new 指令负责分配，Java 构造器负责执行实例初始化逻辑。',{对象:['对象头','id = 7']})
  s('保存引用','astore 将构造完成的对象引用存入局部变量 u。','只有构造正常返回，这条赋值语句才会完成。',{引用:'u → User #7'})
}
function aging(s,i,{limit}){
  s('进入 Eden','对象 A 刚分配，年龄为 0。','这里使用固定晋升阈值的简化复制模型，真实阈值可动态调整。',{Eden:'A · 0',S0:[],S1:[],老年代:[]})
  for(let n=1;n<=limit;n++){
    const promote=n===limit||i&&n===2
    s('第 '+n+' 次年轻代回收',promote?'A 移入老年代。':'A 被复制到 S'+((n-1)%2)+'，年龄增至 '+n+'。',promote?(n===limit?'本模型在存活次数达到设定阈值时晋升。':'本轮目标 Survivor 区放不下 A，假设老年代有空间，提前晋升。'):'A 仍可达，目标 Survivor 区有空间且尚未达到模型阈值。复制后源区可以释放。',{Eden:[],S0:!promote&&n%2?['A · '+n]:[],S1:!promote&&!(n%2)?['A · '+n]:[],老年代:promote?'A':[]})
    if(promote)break
  }
}
function g1(s,_,{live}){
  const regions=['E','E','S','O','O','O','E','O','空','空','空','空']
  const plot=()=>({type:'regions',regions:[...regions]})
  s('划分 Region','堆分成等大的区域，编号按从左到右排列。','E 是 Eden，S 是 Survivor，O 是老年代。区域角色可以改变，同一代不必物理连续。',{回收集:[],空闲区:4},plot())
  regions[0]=regions[1]=regions[2]=regions[6]='空'
  regions[8]='S'
  s('年轻代疏散','暂停应用，把年轻代存活对象复制到 9 号区，开始并发标记周期。','本例已触发 Concurrent Start，假设年轻代存活对象可装入一个新区域。复制后整块释放源区。',{回收集:[1,2,3,7],空闲区:7},plot())
  s('并发标记','随应用运行追踪存活对象，再经重新标记和清理确定候选区。','存活比例越低，通常需要复制的数据越少。实际选择还考虑跨区引用和暂停预算。',{老区存活率:['4 · '+live+'%','5 · 40%','6 · 85%','8 · 90%'],回收集:[]},plot())
  const chosen=live<=40?4:5
  regions[0]='E'
  s('选择混合回收集','新分配占用 1 号区。本轮加入 '+chosen+' 号老区。','假定经过过渡暂停，预算只允许附加一个老区。这里简化为选择存活率最低者，同分选编号小的区。',{回收集:[1,9,chosen],空闲区:6},plot())
  regions[0]=regions[8]=regions[chosen-1]='空'
  regions[1]='S';regions[2]='O'
  s('完成 Mixed GC','年轻存活对象搬到 2 号区，老区存活对象搬到 3 号区。','疏散期间更新引用。释放三个源区并消耗两个空区，本轮净增加一个空区。',{回收集:[],空闲区:7,老区存活率:'下一轮重新评估'},plot())
}
function delegation(s,i){
  const name=i?'app.Order':'java.lang.String'
  s('应用加载器收到请求','请求 '+name+'，本层未记录加载结果。','标准父优先策略先检查已加载类，避免重复定义。',{应用:'查询本地记录',平台:'等待',启动:'等待'})
  s('向父级委派','应用层委派平台层，平台层再交给启动加载器。','优先复用上层定义，避免核心类型在各层出现不兼容副本。',{应用:'等待父级',平台:'向上委派',启动:'查找 '+name})
  s('启动加载器查找',i?'核心库没有 app.Order。':'找到核心类型 String。',i?'应用类只存在于示例应用类路径中，启动加载器无法提供它。':'java.base 中的 String 由启动加载器定义，直接返回已有类型。',{启动:i?'未找到':'String ✓'})
  if(i)s('平台层尝试查找','平台加载器也未找到 Order。','父级未提供类型，本层才尝试自己可见的模块。',{平台:'未找到'})
  s('返回 Class',i?'应用加载器从应用类路径定义 Order。':'应用层取得同一个 String 类型。',i?'只有父级链都无法提供时，才调用本层的 findClass。':'委派成功后不会再自行定义同名类。',{应用:i?'定义 Order':'复用 String',平台:i?'未找到':'透传 String'})
}
const jvm=(id,name,tip,choices,run,inputs)=>topic(id,name,'JVM','java-jvm',tip,choices,run,inputs)
export const jvmLab=[
  jvm('memory','JVM 内存结构','观察线程私有区域与共享区域怎样配合。',[],memory),
  jvm('stack','方法调用与栈帧','递归求和，栈顶是当前方法。',[],stack,[option('depth','递归参数 n',1,6,3)]),
  jvm('new','对象创建过程','HotSpot 常见路径，假定对象未被优化消除。',['TLAB 快速分配','共享分配'],create),
  jvm('age','对象年龄与晋升','以存活次数表示年龄，比较两种晋升原因。',['正常存活','第二轮空间不足'],aging,[option('limit','模拟晋升阈值',3,8,4)]),
  jvm('g1','G1 垃圾收集器','用 12 个 Region 演示一次混合回收，省略中间的常规暂停。',[],g1,[option('live','4 号区存活率 %',5,95,20)]),
  jvm('delegation','双亲委派机制','JDK 9+ 常见加载路径，省略模块间的特殊委派。',['核心类','应用类'],delegation)
]
