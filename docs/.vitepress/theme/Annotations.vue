<script setup>
import { ref,onMounted,onBeforeUnmount } from 'vue'
import { load,save } from './reading'
const props=defineProps({link:String})
const choice=ref(null), dialog=ref(null), text=ref(''), error=ref('')
let blocks=[], selected, frame
function select(){
  if(dialog.value.open)return
  const s=window.getSelection()
  choice.value=null
  if(!s?.rangeCount || s.isCollapsed)return
  const r=s.getRangeAt(0)
  const index=blocks.findIndex(b=>b.contains(r.startContainer)&&b.contains(r.endContainer))
  if(index<0 || !s.toString().trim() || s.toString().length>500)return
  const head=r.cloneRange()
  head.selectNodeContents(blocks[index])
  head.setEnd(r.startContainer,r.startOffset)
  choice.value={index,start:head.toString().length,quote:s.toString(),link:props.link}
}
function range(n) {
  const b=blocks[n.index]
  if(!b || b.textContent.slice(n.start,n.start+n.quote.length)!==n.quote)return
  const walk=document.createTreeWalker(b,NodeFilter.SHOW_TEXT)
  const r=document.createRange()
  let offset=0
  while(walk.nextNode()){
    const node=walk.currentNode, end=offset+node.length
    if(n.start>=offset && n.start<end) r.setStart(node,n.start-offset)
    if(n.start+n.quote.length<=end){
      r.setEnd(node,n.start+n.quote.length-offset)
      return r
    }
    offset=end
  }
}
function paint(navigate=false){
  const notes=load('annotations',[]).filter(n=>n.link===props.link)
  const ranges=notes.map(range).filter(Boolean)
  if(window.CSS?.highlights) CSS.highlights.set('greada',new Highlight(...ranges))
  const target=notes.find(n=>String(n.at)===new URLSearchParams(location.search).get('note'))
  if(navigate && target) frame=requestAnimationFrame(()=>{
    frame=requestAnimationFrame(()=>blocks[target.index]?.scrollIntoView({block:'center'}))
  })
}
function open(){
  selected=choice.value
  text.value=error.value=''
  dialog.value.showModal()
}
function submit(){
  const notes=load('annotations',[])
  notes.push({...selected,note:text.value,at:Date.now()})
  if(!save('annotations',notes)){error.value='无法保存，请检查浏览器存储空间';return}
  dialog.value.close()
  choice.value=null
  window.getSelection()?.removeAllRanges()
  paint(false)
}
onMounted(()=>{
  blocks=[...document.querySelectorAll('.VPDoc main .vp-doc :is(p,li,td)')]
  paint(true)
  document.addEventListener('selectionchange',select)
})
onBeforeUnmount(()=>{
  cancelAnimationFrame(frame)
  document.removeEventListener('selectionchange',select)
  window.CSS?.highlights?.delete('greada')
})
</script>
<template>
<button v-if="choice" class="reader-toast" @pointerdown.prevent @click="open">高亮 / 批注</button>
<dialog ref="dialog" class="reader-dialog">
  <div><header>添加高亮<button @click="dialog.close()">关闭</button></header>
    <small style="max-height:130px;overflow:auto">{{ choice?.quote }}</small>
    <textarea rows="4" maxlength="2000" v-model="text" placeholder="写下理解，留空则只高亮" />
    <button @click="submit">保存到学习页</button>{{ error }}
  </div>
</dialog>
</template>
<style>
::highlight(greada){background:#e9af3566}
.reader-dialog textarea{background:var(--vp-c-bg-soft);border-radius:10px;padding:12px;color:inherit}
</style>
