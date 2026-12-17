<script setup>
import { computed,onMounted,onBeforeUnmount,ref,watch,nextTick } from 'vue'
import { paintSky } from './atlasSky'
import { withBase } from 'vitepress'
import { books,load,progress } from './reading'

const names=['Agent','原理','RAG','框架','协作','工程化','实战','StudyPilot','Java','工程','JVM','并发','NIO','TaskHub','Spring','Boot','MVC','认证','数据库','MyBatis','Redis','缓存','消息队列','Docker','Go','进阶','网络','Linux','测试','Nginx','监控','架构','Python','Vue','算法','Bash','Rust','C++','Java测试','Py测试','AI评测']
const slugs='agent-guide agent-foundations rag-guide agent-frameworks agent-core agent-engineering agent-practice studypilot java-basics java-tooling java-jvm java-concurrency java-nio taskhub java-spring java-springboot java-springmvc java-auth java-database java-mybatis redis redis-database message-queue docker go-guide advanced-guide networking-http os-linux testing-cicd nginx-https observability-performance system-design-distributed python-agent frontend-vue algorithms-interview bash rust-guide cpp-guide java-testing python-testing agent-evaluation'.split(' ')
const paths=['Linux Bash','Go Rust C++ 并发','Java 工程 JVM 并发 NIO 网络 Nginx','Java Spring Boot MVC 认证','Spring MyBatis 数据库 缓存 Redis','Python Agent 实战 StudyPilot','Python 协作 Agent','Agent 原理 RAG 框架 Java','Agent 工程化 StudyPilot','Boot TaskHub 测试','Java Java测试 测试 Py测试 AI评测 RAG','Linux Docker 监控','网络 Go 并发','算法 Java','Vue MVC','监控 架构 消息队列 缓存','进阶 Linux','进阶 架构','进阶 算法','Agent 进阶','TaskHub Java']
const pairs=paths.flatMap(p=>p.split(' ').slice(1).map((v,i)=>[p.split(' ')[i],v]))
const groups=[...new Set(books.map(b=>b.category))]

const colors=['#8cdfff','#beadff','#70f4d3','#ffba79','#86acff','#ff9dc1','#c6e998']
// x,y in landscape followed by x,y in portrait. Keep related paths together.
const positions={
  Python:[57,106,45,48],Agent:[154,65,132,70],原理:[122,128,100,115],RAG:[208,224,91,210],框架:[161,282,157,315],协作:[77,38,35,104],工程化:[289,34,282,106],实战:[199,136,212,62],StudyPilot:[250,94,324,38],
  进阶:[146,198,55,156],算法:[268,181,145,174],Java:[386,229,218,239],
  工程:[372,113,233,146],JVM:[468,53,329,109],并发:[554,127,318,213],
  NIO:[648,67,250,322],网络:[733,163,335,387],Go:[641,192,335,295],Rust:[651,266,235,410],'C++':[555,224,271,358],Nginx:[744,270,321,477],
  Bash:[55,177,31,212],Linux:[61,273,43,271],Docker:[64,388,32,376],监控:[159,357,88,329],
  架构:[224,277,124,400],消息队列:[268,384,52,455],缓存:[354,459,99,543],
  Redis:[233,466,39,633],数据库:[465,425,180,616],MyBatis:[493,326,184,511],
  Spring:[575,259,223,414],Boot:[478,197,164,328],MVC:[605,363,258,559],
  认证:[561,463,249,670],Vue:[710,435,333,615],TaskHub:[319,304,131,245],测试:[418,365,225,58],Java测试:[422,296,295,268],Py测试:[363,410,330,552],AI评测:[254,334,147,475]
}
const compact=ref(false),sky=ref(null),hover=ref(''),motion=ref(true)
const width=computed(()=>compact.value?380:800)
const height=computed(()=>compact.value?720:520)
const nodes=computed(()=>books.map((b,i)=>{
  const name=names[slugs.indexOf(b.slug)]||b.title.slice(0,5)
  const fallback=[40+i%8*97,46+Math.floor(i/8)*78,45+i%4*94,45+Math.floor(i/4)*82]
  const p=positions[name]||fallback
  const k=compact.value?2:0
  return {...b,name,i,color:colors[groups.indexOf(b.category)%colors.length],x:p[k],y:p[k+1]}
}))
const edges=computed(()=>pairs.map(pair=>pair.map(name=>nodes.value.find(n=>n.name===name))).filter(pair=>pair.every(Boolean)))
const selected=ref('java-basics'),query=ref(''),category=ref(''),records=ref({}),zoom=ref(1),x=ref(0),y=ref(0),space=ref(null)
const current=computed(()=>nodes.value.find(n=>n.slug===selected.value))
const results=computed(()=>nodes.value.filter(b=>(!category.value||category.value===b.category)&&(b.name+b.title+b.slug).toLowerCase().includes(query.value.trim().toLowerCase())))
const active=computed(()=>hover.value||selected.value)
const connected=(a,b)=>a.slug===active.value||b.slug===active.value
const adjacent=computed(()=>edges.value.filter(p=>p.some(n=>n.slug===selected.value)).flat().filter(n=>n.slug!==selected.value))
const score=b=>progress(b,records.value[b.slug]||{})
const root=ref(null),full=ref(false)
const curve=(a,b)=>'M'+a.x+' '+a.y+' Q'+((a.x+b.x)/2+(a.y-b.y)*.1)+' '+((a.y+b.y)/2+(b.x-a.x)*.1)+' '+b.x+' '+b.y
function fullscreen(){
  if(full.value)root.value.close()
  else {root.value.showModal();full.value=true}
}
function reset(){x.value=y.value=0;zoom.value=1}
function focusNode(){
  x.value=zoom.value===1?0:(width.value/2-current.value.x)*zoom.value
  y.value=zoom.value===1?0:(height.value/2-current.value.y)*zoom.value
}
function scaleBy(delta){
  zoom.value=Math.min(3,Math.max(1,+(zoom.value+delta).toFixed(1)))
  focusNode()
}
function choose(n){
  hover.value=""
  selected.value=n.slug
  if(zoom.value>1)focusNode()
}
watch([query,category],()=>{
  hover.value=''
  reset()
  if(results.value.length&&!results.value.includes(current.value))choose(results.value[0])
})
let drag,observer
function stop(){drag=null}
function start(e){
  if(e.target.closest('[role="button"]')||!e.isPrimary||compact.value&&zoom.value===1&&!full.value)return
  const scale=1/space.value.getScreenCTM().a
  drag={x:e.clientX,y:e.clientY,a:x.value,b:y.value,scale}
  space.value.setPointerCapture(e.pointerId)
}
function move(e){
  if(!drag)return
  const clamp=(v,size)=>Math.max(-size*zoom.value*.48,Math.min(size*zoom.value*.48,v))
  x.value=clamp(drag.a+(e.clientX-drag.x)*drag.scale,width.value)
  y.value=clamp(drag.b+(e.clientY-drag.y)*drag.scale,height.value)
}
onMounted(()=>{
  records.value=Object.fromEntries(nodes.value.map(n=>[n.slug,load(n.slug)]))
  const last=nodes.value.slice().sort((a,b)=>(records.value[b.slug].at||0)-(records.value[a.slug].at||0))[0]
  if(records.value[last.slug].at)choose(last)
  observer=new ResizeObserver(()=>{
    const narrow=space.value.clientWidth<570
    if(narrow!==compact.value){compact.value=narrow;reset()}
    nextTick(()=>{if(sky.value)paintSky(sky.value)})
  })
  observer.observe(space.value)
})
onBeforeUnmount(()=>observer?.disconnect())
</script>
<template>
<div class="studio">
  <dialog ref="root" @close="full=false"></dialog>
  <Teleport v-if="!full || root" :to="root || 'body'" :disabled="!full">
    <div :class="['chart',{still:!motion}]">
      <div class="row toolbar">
        <input type="search" v-model="query" placeholder="搜索星图" aria-label="搜索技术或文档"/>
        <select v-model="category" aria-label="分类"><option value="">全部分类</option><option v-for="c in groups" :key="c">{{c}}</option></select>
        <small>{{results.length}} / {{nodes.length}} 份资料</small>
        <div class="row actions">
          <button @click="scaleBy(-.4)" :disabled="zoom<=1" aria-label="缩小">−</button>
          <button @click="reset" title="复位" aria-label="复位">{{Math.round(zoom*100)}}%</button>
          <button @click="scaleBy(.4)" :disabled="zoom>=3" aria-label="放大">＋</button>
          <button @click="motion=!motion">{{motion?'暂停动效':'开启动效'}}</button>
          <button @click="fullscreen">{{full?'退出全屏':'全屏探索'}}</button>
        </div>
      </div>
      <div class="sky">
        <canvas ref="sky" aria-hidden="true"></canvas>
        <svg ref="space" :viewBox="'0 0 '+width+' '+height" :style="{touchAction:compact&&zoom===1&&!full?'pan-y':'none'}" aria-label="学习星图"
          @pointerdown="start" @pointermove="move" @pointerup="stop" @pointercancel="stop" @lostpointercapture="stop">
          <defs>
            <radialGradient id="atlas-haze"><stop stop-color="#9ccaff" stop-opacity=".18"/><stop offset="1" stop-color="#5589ff" stop-opacity="0"/></radialGradient>
            <radialGradient v-for="(color,i) in colors" :key="color" :id="'planet-'+i" cx="30%" cy="23%" r="78%">
              <stop stop-color="#fff"/><stop offset=".34" :stop-color="color"/><stop offset=".75" :stop-color="color" stop-opacity=".74"/><stop offset="1" stop-color="#263458"/>
            </radialGradient>
          </defs>
          <g :transform="'translate('+(width/2+x)+' '+(height/2+y)+') scale('+zoom+') translate('+(-width/2)+' '+(-height/2)+')'" style="pointer-events:none">
            <g :transform="'translate('+current.x+' '+current.y+')'" v-if="results.length">
              <circle r="160" fill="url(#atlas-haze)"/>
              <circle v-for="r in [52,108,164]" :key="r" :r="r" fill="none" stroke="#8ec5ff" stroke-opacity=".13" stroke-dasharray="2 5"/>
            </g>
            <g v-for="[a,b] in edges" :key="a.slug+b.slug" :opacity="results.includes(a)&&results.includes(b)?1:.18">
              <path :d="curve(a,b)" fill="none" :stroke="connected(a,b)?'#a0d7ff':'#8caadc'" :stroke-opacity="connected(a,b) ? .85 : .42" :stroke-width="connected(a,b)?1.6:1"/>
              <path v-if="connected(a,b)" :d="curve(a,b)" :class="['flow',{back:active===b.slug}]" pathLength="100" fill="none"/>
            </g>
            <g v-for="n in nodes" :key="n.slug" :transform="'translate('+n.x+' '+n.y+')'" :opacity="results.includes(n)?1:.13"
              :style="{pointerEvents:results.includes(n)?'auto':'none','--tint':n.color}" :class="['node',{chosen:selected===n.slug}]"
              @click="choose(n)" @pointerenter="hover=n.slug" @pointerleave="hover=''" @keydown.enter="choose(n)" @keydown.space.prevent="choose(n)"
              :aria-label="n.title+' '+score(n)+'%'" :aria-pressed="selected===n.slug" role="button" :tabindex="results.includes(n)?0:-1">
              <title>{{n.title}} · {{score(n)}}%</title>
              <circle r="24" fill="transparent"/>
              <circle v-if="selected===n.slug" class="orbit" r="23" stroke="white" stroke-dasharray="22 6 2 6" fill="none"/>
              <circle r="15" fill="#0d1832" :stroke="n.color" stroke-opacity=".4"/>
              <circle r="15" :stroke="n.color" stroke-width="3" pathLength="100" :stroke-dasharray="score(n)+' 100'" fill="none" transform="rotate(-90)"/>
              <circle class="planet" :r="selected===n.slug?11:records[n.slug]?.at?9:7.5" :fill="'url(#planet-'+colors.indexOf(n.color)+')'"/>
              <text text-anchor="middle" y="35" :fill="selected===n.slug?n.color:'#edf4ff'" font-size="14">{{n.name}}</text>
            </g>
          </g>
        </svg>
        <div v-if="!results.length" class="empty"><button @click="query='';category=''">没有匹配的资料 · 清空筛选</button></div>
      </div>
      <div v-if="results.length" class="row detail">
        <a :href="withBase(current.link)" :style="{'--tint':current.color}">{{ current.title }} · {{ score(current) }}% ↗</a>
        <small v-if="adjacent.length">关联主题</small>
        <button v-for="n in adjacent" :key="n.slug" @click="query='';category='';choose(n)">{{n.name}}</button>
      </div>
    </div>
  </Teleport>
  <small>颜色区分资料分类，外环显示阅读进度。选择星球查看关联主题，点击百分比复位。放大后可拖动星图，全屏时按 Esc 退出。</small>
  <div class="tiles"><a v-for="n in results" :key="n.slug" :href="withBase(n.link)"><i class="dot" :style="{background:n.color}"></i>{{ n.name }} · {{ score(n) }}%<small>{{ n.category }}</small><div class="meter"><i :style="{width:score(n)+'%',background:n.color}"/></div></a></div>
</div>
</template>
<style scoped>
.chart,dialog{background:#070e21;color:white;color-scheme:dark}
.chart{border-radius:20px;border:1px solid #384766;overflow:hidden;box-shadow:0 16px 38px #03091a20}
.sky{position:relative;background:radial-gradient(ellipse at 20% 65%,#15365d88,transparent 46%),radial-gradient(ellipse at 82% 35%,#3b296777,transparent 46%),#060c1d}
canvas,.empty{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.empty{display:grid;place-items:center}
.empty button{pointer-events:auto}
svg{position:relative;width:100%;display:block;cursor:grab;user-select:none}
svg:active{cursor:grabbing}
.node{cursor:pointer;outline:none;transition:opacity .3s}
.node text{stroke:#080f20;stroke-width:4;paint-order:stroke;letter-spacing:.3px}
.planet{filter:drop-shadow(0 0 4px var(--tint));transition:transform .25s}
.chosen .planet,.node:hover .planet,.node:focus-visible .planet{filter:drop-shadow(0 0 7px var(--tint));transform:scale(1.18)}
.node:focus-visible circle:first-of-type{stroke:white}
.chosen text{font-weight:700}
.flow{stroke:#fff;stroke-width:2.6;stroke-linecap:round;stroke-dasharray:6 94;filter:drop-shadow(0 0 4px #86ecff)}
@media(prefers-reduced-motion:no-preference){
  .chart:not(.still) .orbit{animation:turn 18s linear infinite}
  .chart:not(.still) .flow{animation:trace 3s linear infinite}
  .chart:not(.still) .back{animation-direction:reverse}
  .chart:not(.still) canvas{animation:shimmer 7s ease-in-out infinite alternate}
  @keyframes trace{to{stroke-dashoffset:-100}}
  @keyframes turn{to{transform:rotate(360deg)}}
  @keyframes shimmer{from{opacity:.68}to{opacity:1}}
}
.chart .row{display:flex;flex-wrap:wrap;align-items:center;gap:7px}
.chart .toolbar,.chart .detail{padding:13px 16px;background:#101b30;border-bottom:1px solid #283b56}
.chart .detail{border-top:1px solid #283b56;border-bottom:none}
.chart .actions{margin-left:auto}
.chart .row small{color:#aabaD3;font-size:13px}
.chart .row :is(button,a,select,input[type=search]),.chart .empty button{background:#192841;color:#edf4ff;border:1px solid #688acc66;padding:6px 10px;border-radius:9px;font-size:14px;cursor:pointer;line-height:1.6}
.chart .row input[type=search]{width:155px;cursor:text}
.chart input::placeholder{color:#b6c5de}
.chart .row :is(button,a,select,input):is(:hover,:focus-visible){border-color:#a2d7ff;background:#263e60}
.chart .row a{border-color:var(--tint);text-decoration:none;margin-right:auto}
.chart button:disabled{opacity:.45}
dialog{margin:auto;width:100vw;height:100dvh;max-width:100vw;max-height:100dvh;border:none;padding:0}
dialog .chart{max-width:1360px;margin:auto}
dialog svg{max-height:calc(100dvh - 165px)}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}
.meter{margin-top:10px}
@media(max-width:700px){
  .chart .toolbar,.chart .detail{padding:10px}
  .chart .actions{margin-left:0}
  .chart .row :is(button,a,select,input[type=search]){font-size:13px;padding:6px 7px}
  .chart .row input[type=search],.chart .row select{width:42%;flex:1;min-width:85px}
  .chart .toolbar small{display:none}
  .chart .detail a{width:100%}
  dialog svg{max-height:calc(100dvh - 230px)}
}
</style>
