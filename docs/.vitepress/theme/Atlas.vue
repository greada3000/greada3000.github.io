<script setup>
import { computed,onMounted,ref } from 'vue'
import { withBase } from 'vitepress'
import { books,load,progress } from './reading'

const names=['Agent','StudyPilot','Java','工程','JVM','并发','NIO','TaskHub','Spring','Boot','MVC','认证','数据库','MyBatis','Redis','缓存','消息队列','Docker','Go','进阶','网络','Linux','测试','Nginx','监控','架构','Python','Vue','算法']
const slugs='agent-guide studypilot java-basics java-tooling java-jvm java-concurrency java-nio taskhub java-spring java-springboot java-springmvc java-auth java-database java-mybatis redis redis-database message-queue docker go-guide advanced-guide networking-http os-linux testing-cicd nginx-https observability-performance system-design-distributed python-agent frontend-vue algorithms-interview'.split(' ')
const paths=['Java 工程 JVM 并发 NIO 网络 Nginx','Java Spring Boot MVC 认证','Spring MyBatis 数据库 缓存 Redis','Python Agent StudyPilot','Boot TaskHub 测试','Linux Docker 监控','网络 Go 并发','算法 Java','Vue MVC','监控 架构 消息队列 缓存','进阶 Linux','进阶 架构','进阶 算法']
const pairs=paths.flatMap(p=>p.split(' ').slice(1).map((v,i)=>[p.split(' ')[i],v]))
const groups=[...new Set(books.map(b=>b.category))]
const colors=['#8cdaff','#bbabff','#78e6cb','#ffbe84','#8bb2ff','#ffa6c7','#cde887']
const nodes=books.map((b,i)=>{
  const group=groups.indexOf(b.category)
  const center=[[130,118],[400,156],[666,120],[196,369],[72,247],[711,250],[531,385]][group] || [400,270]
  const cluster=books.filter(v=>v.category===b.category)
  const j=cluster.indexOf(b), angle=j*2*Math.PI/cluster.length-.8
  const r=cluster.length===1?0:cluster.length>6?110:cluster.length>3?86:46
  const name=names[slugs.indexOf(b.slug)] || b.title.slice(0,5)
  return {...b,name,i,color:colors[group%colors.length],x:center[0]+Math.cos(angle)*r,y:center[1]+Math.sin(angle)*r*.84}
})
const edges=pairs.map(p=>p.map(n=>nodes.find(b=>b.name===n))).filter(p=>p.every(Boolean))
const current=ref(nodes[0]),query=ref(''),category=ref(''),records=ref({}),zoom=ref(1),x=ref(0),y=ref(0),space=ref(null)
const results=computed(()=>nodes.filter(b=>(!category.value||category.value===b.category)&&(b.name+b.title+b.slug).toLowerCase().includes(query.value.trim().toLowerCase())))
const adjacent=computed(()=>edges.filter(p=>p.some(n=>n.slug===current.value.slug)).flat().filter(n=>n.slug!==current.value.slug))
const score=b=>progress(b,records.value[b.slug]||{})
const root=ref(null),full=ref(false)
function fullscreen(){
  if(full.value) root.value.close()
  else { root.value.showModal();full.value=true }
}
function reset(){x.value=y.value=0;zoom.value=1}
function choose(n){current.value=n}
let drag
function stop(){ drag=null }
function start(e){
  if(e.target.closest('[role="button"]')||!e.isPrimary)return
  const scale=800/space.value.clientWidth
  drag={x:e.clientX,y:e.clientY,a:x.value,b:y.value,scale}
  space.value.setPointerCapture(e.pointerId)
}
function move(e){
  if(!drag)return
  x.value=Math.max(-650,Math.min(650,drag.a+(e.clientX-drag.x)*drag.scale))
  y.value=Math.max(-400,Math.min(400,drag.b+(e.clientY-drag.y)*drag.scale))
}
onMounted(()=>{
  records.value=Object.fromEntries(nodes.map(n=>[n.slug,load(n.slug)]))
  const last=nodes.slice().sort((a,b)=>(records.value[b.slug].at||0)-(records.value[a.slug].at||0))[0]
  choose(last)
})
</script>
<template>
<div class="studio">
  <div class="row"><input type="search" v-model="query" placeholder="搜索技术或文档" aria-label="搜索技术或文档"/>
    <select v-model="category" aria-label="分类"><option value="">全部分类</option><option v-for="c in groups" :key="c">{{ c }}</option></select>
    <small>{{ results.length }} 份资料</small>
  </div>
  <dialog ref="root" @close="full=false"></dialog>
  <Teleport v-if="!full || root" :to="root || 'body'" :disabled="!full">
    <div class="chart">
      <div class="row">
        <button @click="zoom=Math.min(3,zoom+.4)" aria-label="放大">＋</button>
        <button @click="zoom=Math.max(1,zoom-.4)" aria-label="缩小">−</button>
        <button @click="reset">复位</button><button @click="fullscreen">{{ full?'退出全屏':'全屏探索' }}</button>
      </div>
      <svg ref="space" viewBox="0 0 800 520" @pointerdown="start" @pointermove="move" @pointerup="stop" @pointercancel="stop">
        <g :transform="'translate('+(400+x)+' '+(260+y)+') scale('+zoom+') translate(-400 -260)'" style="pointer-events:none">
          <line v-for="[a,b] in edges" :key="a.slug+b.slug" :x1="a.x" :y1="a.y" :x2="b.x" :y2="b.y" :stroke="[a.slug,b.slug].includes(current.slug)?'#9edfff':'#7199cf44'"/>
          <g v-for="n in nodes" :key="n.slug" :transform="'translate('+n.x+' '+n.y+')'" :opacity="results.includes(n)?1:.16" style="pointer-events:auto;cursor:pointer"
            @click="choose(n)" @keydown.enter="choose(n)" :aria-label="n.title" role="button" tabindex="0">
            <title>{{ n.title }} · {{ score(n) }}%</title>
            <circle r="19" :stroke="current.slug===n.slug?'white':'transparent'" fill="#132340"/>
            <circle r="14" :stroke="n.color" stroke-width="3" pathLength="100" :stroke-dasharray="score(n)+' 100'" fill="none" transform="rotate(-90)"/>
            <circle r="7" :fill="n.color" :opacity="records[n.slug]?.at?1:.48"/>
            <text text-anchor="middle" y="35" fill="#edf4ff" font-size="14">{{ n.name }}</text>
          </g>
        </g>
      </svg>
      <div class="row"><a :href="withBase(current.link)">{{ current.title }} · {{ score(current) }}% →</a>
        <button v-for="n in adjacent" :key="n.slug" @click="choose(n)">{{ n.name }}</button>
      </div>
    </div>
  </Teleport>
  <small>拖动空白处平移。圆环表示阅读进度，连线表示建议一起学习的主题。全屏时按 Esc 退出。</small>
  <div class="tiles"><a v-for="n in results" :key="n.slug" :href="withBase(n.link)">{{ n.name }} · {{ score(n) }}%<small>{{ n.category }}</small><div class="meter"><i :style="{width:score(n)+'%'}"/></div></a></div>
</div>
</template>
<style scoped>
.chart,dialog {background:radial-gradient(ellipse at 50% 30%,#142754,#070d1e);border-radius:18px;padding:14px;color:white}
.chart .row :is(button,a){background:#192841;color:#edf4ff;border-color:#688acc66}
.chart .row :is(button,a):hover{border-color:#a2d7ff}
svg{width:100%;display:block;touch-action:none;cursor:grab;background:radial-gradient(circle at 18px 14px,#b1dfff77 .6px,transparent 1.2px) 0 0/63px 83px}
dialog{margin:auto;width:100vw;height:100dvh;max-width:100vw;max-height:100dvh;border:none;padding:0;border-radius:0}
dialog .chart{max-width:1240px;margin:auto}
dialog svg{max-height:72vh}
.meter{margin-top:10px}
</style>
