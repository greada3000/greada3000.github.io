<script setup>
import { resourceLink } from './movedNotes'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { withBase } from 'vitepress'
import { all, groups, search, references } from './catalog'

const query=ref('')
const results=computed(()=>search(query.value))
const group = ref('Java')
const demos = computed(()=>all.filter(item=>item.group===group.value))
const demo = ref(all.find(item=>item.id==='mvcc'))
const values = ref({})
const choice = ref(0)
const index = ref(0)
const playing = ref(false)
const speed = ref(4200)
const frames = computed(()=>demo.value.run(values.value,choice.value))
const last = computed(()=>frames.value.length-1)
const current = computed(()=>frames.value[index.value])
let timer
function stop(){
  clearTimeout(timer)
  playing.value=false
}
function jump(n){
  stop()
  index.value=Math.max(0,Math.min(last.value,n))
}
function play(){
  if(playing.value){stop();return}
  if(index.value===last.value)index.value=0
  playing.value=true
  function advance(){
    index.value++
    if(index.value>=last.value)stop()
    else timer=setTimeout(advance,speed.value)
  }
  timer=setTimeout(advance,speed.value)
}
function syncUrl(){
  const url=new URL(location.href)
  url.searchParams.set('demo',demo.value.id)
  if(choice.value)url.searchParams.set('case',choice.value)
  else url.searchParams.delete('case')
  history.replaceState(history.state,'',url)
}
function select(item,updateUrl=true,variant=0){
  query.value=''
  stop()
  index.value=choice.value=0
  values.value=Object.fromEntries(item.inputs.map(i=>[i.key,i.value]))
  group.value=item.group
  demo.value=item
  if(item.choices[variant])choice.value=variant
  if(updateUrl)syncUrl()
}
function setValue(key,value){
  stop()
  index.value=0
  values.value[key]=Number(value)
  if(demo.value.id==='pool' && values.value.max<values.value.core){
    if(key==='max') values.value.core=values.value.max
    else values.value.max=values.value.core
  }
}
function scenario(i){
  stop()
  index.value=0
  choice.value=i
  syncUrl()
}
function visibility(){ if(document.hidden)stop() }
select(demo.value,false)
onMounted(()=>{
  const id=new URLSearchParams(location.search).get('demo')
  const requested=all.find(item=>item.id===id)
  if(requested)select(requested,false,Number(new URLSearchParams(location.search).get("case"))||0)
  document.addEventListener('visibilitychange',visibility)
})
onBeforeUnmount(()=>{
  stop()
  document.removeEventListener('visibilitychange',visibility)
})

const plot=computed(()=>current.value.plot)
const point=(v,r=93)=>[150+Math.sin(v*Math.PI/50)*r,130-Math.cos(v*Math.PI/50)*r]
const parent=n=>plot.value.nodes.find(p=>p.value===n.parent)
</script>
<template>
<div class="studio lab">
  <nav aria-label="演示目录" class="directory">
    <div class="row">
      <strong>演示目录</strong><small>{{groups.length}} 类 · {{all.length}} 个主题</small>
      <input v-model.trim="query" type="search" aria-label="搜索演示" placeholder="查找主题或场景，如 epoll" />
    </div>
    <template v-if="!query">
      <div class="row" role="group" aria-label="主目录">
        <small>主目录</small>
        <button v-for="g in groups" :key="g" :aria-pressed="group===g" @click="group!==g && select(all.find(d=>d.group===g))">{{g}}</button>
      </div>
      <div class="row sub" role="group" aria-label="子目录">
        <small>子目录</small>
        <button v-for="d in demos" :key="d.id" :aria-pressed="demo.id===d.id" @click="select(d)">{{d.name}}</button>
      </div>
    </template>
    <div class="row sub" v-else>
      <small role="status">{{results.length ? results.length+' 个匹配主题' : '没有匹配的主题，试试其他关键词'}}</small>
      <button @click="query=''">返回目录</button>
      <button v-for="{d,i,label} in results" :key="d.id" @click="select(d,true,i)">{{d.group}} / {{label}}</button>
    </div>
  </nav>
  <section>
    <div class="row"><h2>{{demo.name}}</h2><a class="source" :href="withBase(resourceLink(demo.book))">阅读相关教程 ↗</a><a v-if="references[demo.id]" :href="references[demo.id]" target="_blank" rel="noopener">参考原文 ↗</a></div>
    <small>{{demo.tip}}</small>
    <div v-if="demo.choices.length" class="row">
      <button v-for="(label,i) in demo.choices" :key="label" :aria-pressed="choice===i" @click="scenario(i)">{{label}}</button>
    </div>
    <div v-if="demo.inputs.length" class="parameters">
      <label v-for="p in demo.inputs.filter(p=>p.only===undefined||p.only===choice)" :key="p.key">
        {{p.label}} <strong>{{values[p.key]}}</strong>
        <input type="range" :aria-label="p.label" :min="p.min" :max="p.max" :value="values[p.key]" @input="setValue(p.key,$event.target.value)"/>
      </label>
    </div>
    <div class="row controls">
      <button class="play" @click="play">{{ playing?'暂停':index===last?'重放':'自动播放' }}</button>
      <button :disabled="!index" @click="jump(index-1)">上一步</button>
      <button :disabled="index===last" @click="jump(index+1)">下一步</button>
      <button @click="jump(0)">回到开头</button>
      <select v-model.number="speed" aria-label="播放速度" @change="stop"><option  :value="7000">慢速</option><option :value="4200">常速</option><option :value="1500">快速</option></select>
    </div>
    <div class="timeline">
      <small>{{index+1}} / {{frames.length}}</small>
      <input type="range" aria-label="步骤" min="0" :max="last" :value="index" @input="jump(+$event.target.value)"/>
    </div>
    <div aria-live="polite" class="explain">
      <h3>{{current.title}}</h3>
      <p><strong v-if="current.why">发生了什么</strong>{{current.detail}}</p>
      <p v-if="current.why"><strong>为什么</strong>{{current.why}}</p>
    </div>
    <div class="stage">
      <div v-if="plot?.type==='stack'" class="stack" aria-label="当前调用栈">
        <span v-for="(f,i) in plot.frames" :key="f" :class="{hot:i===plot.frames.length-1}">{{f}}{{i===plot.frames.length-1?' ← 栈顶':''}}</span>
      </div>
      <div v-if="plot?.type==='regions'" class="regions" aria-label="G1 堆分区">
        <span v-for="(r,i) in plot.regions" :key="i" :data-region="r">{{i+1}} · {{r}}</span>
      </div>
      <div v-if="plot?.type==='traffic'" class="traffic" aria-label="请求分布">
        <i v-for="v in plot.count" :key="v" :class="{origin:v<=plot.n}"></i>
      </div>
      <div v-if="plot?.type==='bars'" class="bars" aria-label="排序柱状图">
        <div v-for="(v,i) in plot.arr" :key="v" :class="{hot:plot.highlight.includes(i)}" :style="{height:v*10+'%',left:(50+(i-plot.arr.length/2)*10.5)+'%'}">{{v}}</div>
      </div>
      <svg v-if="plot?.type==='tree'" viewBox="0 0 600 300" aria-label="二叉树节点">
        <line v-for="n in plot.nodes.filter(n=>n.parent)" :key="'line'+n.value" :x1="parent(n).x" :y1="parent(n).y" :x2="n.x" :y2="n.y" stroke="#6984aa" stroke-width="2"/>
        <g v-for="n in plot.nodes" :key="n.value" :style="{transform:'translate('+n.x+'px,'+n.y+'px)'}">
          <circle r="22" :fill="n.value===plot.hot?'#67dec4':'#334773'"/>
          <text text-anchor="middle" y="6" :fill="n.value===plot.hot?'#102037':'white'">{{n.value}}</text>
        </g>
      </svg>
      <svg v-if="plot?.type==='ring'" viewBox="0 0 300 260" aria-label="哈希环">
        <circle cx="150" cy="130" r="93" stroke="#718bcb" fill="none"/>
        <circle v-for="n in plot.points" :key="n" :cx="point(n,79)[0]" :cy="point(n,79)[1]" r="4" :fill="plot.moved.includes(n)?'#ffbc76':'#91acdc'"/>
        <g v-for="n in plot.nodes" :key="n"><circle :cx="point(n)[0]" :cy="point(n)[1]" r="8" fill="#67dec4"/>
          <text text-anchor="middle" :x="point(n,114)[0]" :y="point(n,114)[1]+5" fill="white">{{n}}</text></g>
        <text x="150" y="136" text-anchor="middle" fill="#a9ccff">顺时针 ↻</text>
      </svg>
      <div v-for="r in current.rows" :key="r.label" class="lane">
        <span>{{r.label}}</span>
        <div>
          <em v-if="!r.values.length">空</em>
          <span v-for="(v,i) in r.values" :key="i+'-'+v" :class="{hot:String(v).startsWith('*')}">{{String(v).replace(/^\*/,'')}}</span>
        </div>
      </div>
    </div>
  </section>
</div>
</template>
<style scoped>
.directory{display:grid;gap:12px;border:1px solid var(--vp-c-divider);border-radius:16px;padding:16px}
.directory .row{gap:6px}
.directory small{margin-right:5px}
.directory button{padding:5px 10px}
.directory .row input{width:min(100%,285px);margin:0 0 0 auto;cursor:text;color:var(--vp-c-text-1)}
.sub{padding-top:12px;border-top:1px solid var(--vp-c-divider)}
.explain strong{display:inline-block;min-width:6em;color:var(--vp-c-brand-1)}
.stack,.traffic{display:flex;justify-content:center;gap:5px;align-items:center;flex-wrap:wrap}
.stack{flex-direction:column-reverse}
.stack span,.regions span{background:#253d61;padding:5px;border-radius:7px;text-align:center}
.stack span{width:min(100%,260px)}
.regions{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;font-size:14px}
.regions [data-region=E]{background:#196557}
.regions [data-region=S]{background:#235aa0}
.regions [data-region=O]{background:#885026}
.traffic{padding:12px 0}
.traffic i{width:10px;height:10px;border-radius:50%;background:#67dec4}
.traffic .origin{background:#ffb363}
.lab section{grid-template-columns:minmax(0,1fr)}
.lab .source{margin-left:auto;font-size:13px}
.parameters{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:14px;font-size:14px}
.parameters strong{float:right;color:var(--vp-c-brand-1)}
.lab input{display:block;width:100%;cursor:pointer;margin-top:6px}
.timeline{display:flex;align-items:center;gap:16px;white-space:nowrap}
.timeline input{margin:0;min-width:0}
.controls .play{background:#6452b6;color:white;min-width:92px}
.controls select{margin-left:auto}
.explain{padding:10px 14px;background:var(--vp-c-brand-soft);border-left:3px solid #8c79d9;border-radius:6px;min-height:96px}
.explain h3{font-weight:650}
.explain p{font-size:14px;margin:4px 0}
.stage{background:radial-gradient(ellipse at top,#192c50,#0a1429);padding:16px;border-radius:14px;color:#dcf0ff}
.lane{display:grid;align-items:center;grid-template-columns:minmax(100px,19%) 1fr;gap:10px;font-size:14px;padding:10px 0}
.lane + .lane{border-top:1px solid #ffffff16}
.lane>span{color:#a8c6f3}
.lane div{display:flex;flex-wrap:wrap;gap:6px}
.lane div span,.lane em{font-style:normal;border-radius:8px;background:#2a4065;padding:6px 11px;overflow-wrap:anywhere}
.lane em{background:none;border:1px dashed #647899;color:#aec0da}
.stage .hot{background:#67dec4;color:#102037}
svg{display:block;width:100%;max-height:295px;font-size:18px}
svg[aria-label="哈希环"]{font-size:14px}
.bars{height:195px;position:relative}
.bars div{position:absolute;bottom:0;width:9%;text-align:center;background:#526cae;border-radius:6px 6px 0 0;line-height:19px}
@media(prefers-reduced-motion:no-preference){
  .regions span,.traffic i{transition:background .4s}
  .traffic .origin{animation:pop .4s ease-out}
  .stack span,.lane div span{animation:pop .24s ease-out}
  svg g{transition:transform .34s}
  .bars div{transition:left .36s ease-in-out}
  @keyframes pop{from{opacity:.35;translate:0 -5px}}
}
@media(max-width:560px){
  .regions{grid-template-columns:repeat(4,1fr)}
  .directory .row input{width:100%;margin:0}
  .lane{grid-template-columns:1fr;gap:4px}
  .lab button,.lab select{padding:6px 9px}
  .controls select{margin-left:0}
  .stage{padding:10px}
  .parameters{grid-template-columns:1fr 1fr}
  .parameters label:only-child{grid-column:1/-1}
}
</style>
