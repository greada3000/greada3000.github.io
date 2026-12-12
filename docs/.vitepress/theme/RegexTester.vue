<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import RegexWorker from './regex.worker.js?worker&inline'
const emit=defineEmits(['result','used'])
const props=defineProps({source:String,pattern:String,flags:String})
const replacement=ref(props.pattern?'orders/ID-$1':'')
const result=ref(null),message=ref(''),focus=ref(0)
const items=computed(()=>result.value?.matches||[])
const pieces=computed(()=>{
  let last=0
  const out=[]
  items.value.forEach(({index,value},i)=>{
    if(index>last)out.push({text:props.source.slice(last,index)})
    out.push({text:value,i})
    last=index+value.length
  })
  out.push({text:props.source.slice(last)})
  return out
})
const selected=computed(()=>items.value[focus.value])
const location=computed(()=>{
  const prefix=props.source.slice(0,selected.value?.index||0)
  return '第 '+prefix.split('\n').length+' 行 · 第 '+(prefix.length-prefix.lastIndexOf('\n'))+' 列'
})
let timer,worker
function cancel(){
  clearTimeout(timer)
  worker?.terminate()
  worker=null
}
function test(manual=false){
  cancel()
  result.value=null
  focus.value=0
  emit('result','')
  if(!props.pattern){message.value='请输入表达式';return}
  message.value='正在加载匹配器…'
  let task
  try{task=worker=new RegexWorker()}
  catch{message.value='当前浏览器无法启动正则工作线程';return}
  function fail(reason){
    if(worker!==task)return
    cancel()
    message.value=reason
  }
  task.onmessage=({data})=>{
    if(worker!==task)return
    if(data.ready){
      clearTimeout(timer)
      message.value='匹配中…'
      timer=setTimeout(()=>fail('匹配超时，已停止。请减少嵌套量词或缩短文本。'),1600)
      task.postMessage({pattern:props.pattern,flags:props.flags,source:props.source,replacement:replacement.value})
      return
    }
    if(data.error)return fail(data.error)
    cancel()
    result.value=data
    message.value='共 '+items.value.length+' 个匹配'
    emit('result',data.output)
    if(manual)emit('used')
  }
  task.onerror=()=>fail('无法运行，请重新检查表达式')
  timer=setTimeout(()=>fail('匹配器未能启动，请重新加载页面。'),15000)
}
watch(()=>[props.source,props.pattern,props.flags,replacement.value],()=>{
  cancel()
  result.value=null
  message.value='等待输入…'
  emit('result','')
  timer=setTimeout(()=>test(),240)
},{immediate:true})
onBeforeUnmount(cancel)
defineExpose({test,replacement})
</script>
<template>
<div class="regex">
  <div class="row"><strong>实时匹配</strong><small role="status">{{message}}</small></div>
  <pre class="matches"><template v-for="(piece,k) in pieces" :key="k"><span v-if="piece.i===undefined">{{piece.text}}</span><mark v-else :class="{selected:focus===piece.i}" @click="focus=piece.i">{{piece.text||'│'}}</mark></template></pre>
  <template v-if="selected">
    <div class="row">
      <select v-model.number="focus" aria-label="查看匹配项"><option v-for="(m,i) in items" :key="i" :value="i">匹配 {{i+1}} · [{{m.index}}, {{m.index+m.value.length}})</option></select>
      <small>{{location}}</small>
    </div>
    <div class="captures">
      <div>完整匹配　{{JSON.stringify(selected.value)}}</div>
      <div v-for="(v,i) in selected.groups" :key="i">${{i+1}}　{{v===undefined?'未参与':JSON.stringify(v)}}</div>
      <div v-for="(v,k) in selected.named" :key="k">{{k}}　{{v===undefined?'未参与':JSON.stringify(v)}}</div>
    </div>
  </template>
  <label>替换为<input v-model="replacement" type="text" aria-label="替换内容" placeholder="留空删除匹配文本"/></label>
  <small>使用 $&amp; 引用整个匹配，$1 引用第一组，$&lt;name&gt; 引用命名组。位置从 0 开始，按 UTF-16 计数，竖线标记零宽匹配。</small>
</div>
</template>
<style scoped>
.regex{display:grid;gap:9px;min-width:0}
.regex .matches{max-height:200px;margin:0;border:1px solid var(--vp-c-divider)}
mark{background:#c2e9ff;color:#133a55;cursor:pointer;border-radius:3px}
mark.selected{background:#ffcf74;color:#412604}
.captures{font:13px/1.8 var(--vp-font-family-mono);overflow-wrap:anywhere;max-height:155px;overflow:auto}
.regex input{display:block;width:100%;margin-top:5px}
</style>
