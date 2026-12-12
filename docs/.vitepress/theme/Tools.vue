<script setup>
import { computed,ref,onMounted } from 'vue'
import {tools} from './converters'
import {load,save} from './reading'
const active=ref(tools[0]), prefs=ref({star:[],recent:[]}), query=ref('')
const input=ref(active.value[1]), other=ref('Java\nPython'), output=ref(''), file=ref(null), status=ref('')
const name=computed(()=>active.value[0])
const matches=computed(()=>tools.filter(t=>t[0].toLowerCase().includes(query.value.toLowerCase())))
onMounted(()=>{prefs.value=load('toolPrefs',prefs.value)})
let runId=0
function select(n){
  const next=tools.find(t=>t[0]===n)
  if(!next)return
  runId++
  active.value=next
  input.value=next[1]
  file.value=null
  output.value=status.value=''
}
function star(){
  const list=prefs.value.star
  prefs.value.star=list.includes(name.value)?list.filter(n=>n!==name.value):[...list,name.value]
  save('toolPrefs',prefs.value)
}
async function run(){
  const id=++runId
  output.value=status.value=''
  try{
    const result=await active.value[2](input.value,file.value,other.value)
    if(id!==runId)return
    output.value=result
    prefs.value.recent=[name.value,...prefs.value.recent.filter(n=>n!==name.value)].slice(0,4)
    save('toolPrefs',prefs.value)
  } catch(e){if(id===runId) status.value='请检查输入 · '+e.message}
}
async function copy(){
  try{await navigator.clipboard.writeText(output.value);status.value='已复制'}
  catch{status.value='请选中结果手动复制'}
}
</script>
<template>
<div class="studio">
  <input type="search" v-model.trim="query" placeholder="搜索工具，如 JSON、颜色" aria-label="搜索工具"/>
  <div v-if="!query && prefs.star.length" class="row"><small>收藏</small><button v-for="n in prefs.star" :key="n" @click="select(n)">{{n}}</button></div>
  <div v-if="!query && prefs.recent.length" class="row"><small>最近使用</small><button v-for="n in prefs.recent" :key="n" @click="select(n)">{{n}}</button></div>
  <div class="row"><button v-for="[n] in matches" :key="n" :aria-pressed="n===name" @click="select(n)">{{n}}</button><small v-if="!matches.length">无匹配工具</small></div>
  <section>
    <div class="row"><h2>{{name}}</h2><button @click="star">{{prefs.star.includes(name)?'★ 已收藏':'☆ 收藏'}}</button></div>
    <small v-if="name.startsWith('JSON')">使用 JavaScript 数值精度，超长整数请用字符串。生成代码只推断顶层字段。</small>
    <small v-if="name==='进制转换'">十进制直接输入，二、八、十六进制分别使用 0b、0o、0x 前缀。</small>
    <input v-if="name==='颜色转换'" type="color" aria-label="取色" @input="input=$event.target.value"/>
    <label v-if="name==='SHA-256'">选择文件后优先计算文件 <input type="file" @change="file=$event.target.files[0]" /></label>
    <textarea v-if="name!=='UUID'" rows="5" :disabled="!!file" v-model="input" spellcheck="false" aria-label="输入" :placeholder="name==='时间戳'?'10 位秒、13 位毫秒、ISO 日期，留空取当前时间':'输入待处理内容'" />
    <textarea v-if="name==='逐行比较'" rows="5" v-model="other" aria-label="对照文本"/>
    <div class="row"><button @click="run">运行</button><button v-if="output" @click="copy">复制结果</button><button @click="select(name)">重置示例</button></div>
    <small role="status">{{status}}</small>
    <pre v-if="output">{{output}}</pre>
  </section>
</div>
</template>
