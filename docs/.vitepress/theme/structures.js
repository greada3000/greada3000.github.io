import { frame, option } from './scenarios.js'

function sorting({size}, method){
  const arr=[7,3,9,2,6,1,8,4,5].slice(0,size)
  const steps=[]
  function snap(title,detail,highlight=[]){
    steps.push(frame(title,detail,{}, {type:'bars',arr:[...arr],highlight}))
  }
  snap('初始序列','柱高代表数值，目标是按升序排列。')
  if(method===0){
    for(let end=arr.length-1;end>0;end--){
      let changed=false
      for(let j=0;j<end;j++){
        const pair=[j,j+1]
        const bigger=arr[j]>arr[j+1]
        snap('比较相邻元素',arr[j]+(bigger?' > ':' ≤ ')+arr[j+1]+(bigger?'，需要交换。':'，保持原位。'),pair)
        if(bigger){
          ;[arr[j],arr[j+1]]=[arr[j+1],arr[j]]
          changed=true
          snap('交换','较大的值向右移动一格。',pair)
        }
      }
      if(!changed)break
    }
  } else {
    for(let i=1;i<arr.length;i++){
      let j=i
      snap('取出下一个值','左侧前缀已经有序，将 '+arr[i]+' 向左插入。',[i])
      while(j>0 && arr[j]<arr[j-1]){
        ;[arr[j],arr[j-1]]=[arr[j-1],arr[j]]
        j--
        snap('向左移动','移动到首位或前一个值不大于当前值时停止。',[j])
      }
      snap('前缀有序','前 '+(i+1)+' 项已排好。',Array.from({length:i+1},(_,k)=>k))
    }
  }
  snap('排序完成','两种方法在最坏情况下都需要平方级比较。这里对相等值不做跨越交换，保持稳定性。')
  return steps
}

function bst({key},method){
  const steps=[]
  const nodes=[]
  const path=[]
  const snap=(title,detail,hot)=>steps.push(frame(title,detail,{'访问顺序':path},{type:'tree',nodes:nodes.map(n=>({...n})),hot}))
  function insert(value){
    let parent=null, slot='root',depth=0,x=300
    let current=nodes[0]
    while(current){
      parent=current
      slot=value<current.value?'left':'right'
      x+=(slot==='left'?-1:1)*140/2**depth
      depth++
      current=nodes.find(n=>n.parent===parent.value && n.slot===slot)
    }
    nodes.push({value,parent:parent?.value,slot,x,y:36+depth*75})
  }
  for(const v of method===2?[40,30,20]:[40,20,60,10,30,50,70])insert(v)
  if(method===2){
    snap('左侧失衡','40 的左子树比右子树高两层。用一次右旋修复这个 LL 形状。',40)
    nodes.length=0
    for(const n of [30,20,40])insert(n)
    snap('以 30 为新根','30 接替原根，40 成为它的右孩子，中序顺序仍为 20、30、40。',30)
  }else if(method===0){
    snap('从根节点开始','准备插入 '+key+'。左子树中的键更小，右子树中的键更大。',nodes[0].value)
    let cur=nodes[0]
    while(cur){
      path.push(cur.value)
      if(cur.value===key){snap('键已存在','本例采用不重复插入策略。',key);return steps}
      const left=key<cur.value
      snap('比较 '+cur.value,key+(left?' 更小，转向左子树。':' 更大，转向右子树。'),cur.value)
      cur=nodes.find(n=>n.parent===cur.value && n.slot===(left?'left':'right'))
    }
    insert(key)
    path.push(key)
    snap('插入 '+key,'在访问路径的第一个空位建立新节点。',key)
  }else{
    function visit(node){
      if(!node)return
      visit(nodes.find(n=>n.parent===node.value && n.slot==='left'))
      path.push(node.value)
      snap('访问 '+node.value,'先遍历左子树，再访问当前节点，最后遍历右子树。',node.value)
      visit(nodes.find(n=>n.parent===node.value && n.slot==='right'))
    }
    visit(nodes[0])
  }
  return steps
}
function bplus({key},lookup){
  const steps=[], leaves=[[10,20,30],[40,50,60],[70,80,90]]
  const draw=(title,detail,hot=-1)=>steps.push(frame(title,detail,{
    '根 · 分隔键':leaves.slice(1).map(l=>l[0]),
    '叶链 →':leaves.map((l,i)=>(hot===i?'*':'')+'[ '+l.join(' · ')+' ]')
  }))
  draw('定位键 '+key,'内部页只存分隔键和指针。每个分隔键是其右侧子页的最小键。')
  const index=leaves.filter(l=>key>=l[0]).length-1
  const i=Math.max(0,index),page=leaves[i]
  draw('访问叶页 '+(i+1),'相等时走右边。叶页按键排序，检查目标是否存在。',i)
  if(lookup){
    for(let j=i;j<leaves.length && (j===i || leaves[j][0]<=key+25);j++){
      const found=leaves[j].filter(v=>v>=key&&v<=key+25)
      draw('扫描区间 ['+key+', '+(key+25)+']','本页命中 '+(found.join('、')||'空')+'。叶页可以顺序访问，遇到超过上界的键就结束。',j)
    }
  }else if(page.includes(key)) draw('键已存在','示例按唯一键处理，拒绝重复插入。',i)
  else{
    page.push(key)
    page.sort((a,b)=>a-b)
    draw('插入后溢出','每个叶页最多容纳 3 个键。当前页暂时出现 4 个键。',i)
    const right=page.splice(2)
    leaves.splice(i+1,0,right)
    draw('分裂并更新父页','把 '+right[0]+' 复制到根作为新分隔键。原值仍留在叶页。根最多有 4 个孩子，本次无需继续分裂。',i+1)
  }
  return steps
}
function ring({keys},remove){
  const before=remove?[0,30,55,78]:[0,30,78]
  const after=remove?[0,30,78]:[0,30,55,78]
  const points=Array.from({length:keys},(_,i)=>Math.floor(100*(i+.5)/keys))
  const owner=(list,p)=>list.find(n=>n>=p)??list[0]
  const moved=points.filter(p=>owner(before,p)!==owner(after,p))
  const draw=(nodes,phase,title,detail)=>frame(title,detail,{
    ...Object.fromEntries(nodes.map(n=>['节点 '+n,points.filter(p=>owner(nodes,p)===n).map(p=>(phase&&moved.includes(p)?'*':'')+p)]))
  },{type:'ring',nodes,points,moved:phase?moved:[]})
  return [draw(before,false,'初始分配','顺时针寻找第一个位置大于或等于键哈希的节点，超过末尾则回到 0。'),
    draw(before,true,'定位受影响的键','节点 55 的前驱是 30。只需要关注 (30, 55] 区间内的键。'),
    draw(after,true,remove?'移除节点 55':'加入节点 55',moved.length+' 个键从 '+(remove?'55 转交给 78':'78 转交给 55')+'。其他键的归属不变。')]
}
function redis({key},hash){
  if(hash){
    const i=key%4
    const table=[[],[],[],[]]
    const rows=()=>Object.fromEntries(table.map((v,n)=>['桶 '+n,v]))
    const steps=[frame('创建 4 个桶','为了便于手算，这里采用键对 4 取模。',rows())]
    for(const v of [1,5,2,key]){
      const bucket=table[v%4]
      const exists=bucket.includes(v)
      if(!exists)bucket.push(v)
      steps.push(frame('写入键 '+v,exists?'键相同，更新已有值，不增加节点。':'桶下标为 '+v%4+'。不同键可以落入同一条链。',rows()))
    }
    steps.push(frame('查找 '+key,'只在桶 '+i+' 中逐键比较。图中省略值与渐进式扩容。',rows()))
    return steps
  }
  const levels=[[2,5,8,11,14,17,20],[5,11,17],[11]]
  const steps=[]
  let at=-1
  function draw(level,msg){
    const rows={}
    for(let i=2;i>=0;i--)rows['第 '+(i+1)+' 层']=[-1,...levels[i]].map(k=>(level===i && k===at?'*':'')+(k<0?'头':k))
    steps.push(frame('查找分值 '+key,msg,rows))
  }
  for(let i=2;i>=0;i--){
    draw(i,'从当前节点出发。如果下一个分值超过目标，就向下一层继续。')
    for(const v of levels[i])if(v>at && v<=key){at=v;draw(i,'向右跳到 '+v+'。')}
    if(at===key)break
  }
  draw(0,at===key?'找到对应分值的成员。':'底层没有目标分值，前驱是 '+(at<0?'头节点':at)+'。')
  return steps
}
export const structures=[
  {id:'bplus',name:'B+ 树',group:'数据结构',book:'java-database',tip:'用三键叶页模拟唯一索引。切换为范围扫描时，在原始树上查询。',choices:['插入与分裂','范围扫描'],inputs:[option('key','目标键',1,99,25)],run:bplus},
  {id:'redis',name:'Redis 数据结构',group:'数据结构',book:'redis',tip:'模拟跳表和链式哈希。真实 Redis 会按对象类型、数据量和版本选择不同编码。',choices:['跳表查找','哈希冲突'],inputs:[option('key','目标数值',1,21,14)],run:redis},
  {id:'ring',name:'一致性哈希',group:'数据结构',book:'system-design-distributed',tip:'用 0 到 99 表示哈希环。大点是节点，小点是键。忽略副本和虚拟节点。',choices:['加入节点','移除节点'],inputs:[option('keys','键数量',5,16,10)],run:ring},
  {id:'sort',name:'排序算法',group:'算法',book:'algorithms-interview',tip:'同一组数字，比较两种算法的中间状态。高亮柱为本步处理对象。',choices:['冒泡排序','插入排序'],inputs:[option('size','元素个数',3,9,6)],run:sorting},
  {id:'tree',name:'二叉搜索树',group:'算法',book:'algorithms-interview',tip:'比较插入、中序访问和单次右旋。旋转示例单独使用一棵左侧失衡的树。',choices:['插入节点','中序遍历','右旋平衡'],inputs:[{...option('key','插入值',1,79,25),only:0}],run:bst}
]
