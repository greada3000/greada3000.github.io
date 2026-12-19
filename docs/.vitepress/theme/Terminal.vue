<script setup>
import { ref,onMounted,onBeforeUnmount } from 'vue'
import { useRouter,withBase } from 'vitepress'
import { books } from './reading'
const router=useRouter(),panel=ref(null),input=ref(null),cmd=ref(''),feedback=ref('')
const routes={home:['主页','/'],study:['学习资料','/roadmap.html'],stars:['推荐学习顺序','/atlas.html'],tools:['工具','/tools.html'],notes:['笔记','/notes.html'],projects:['项目','/projects.html'],about:['关于','/about.html'],random:['随机阅读','']}
function open(){
  if (document.querySelector('dialog[open]')) return
  panel.value.showModal()
  input.value.focus()
}
function key(e){
  if(e.altKey && e.code==='KeyG'){ e.preventDefault();open() }
}
function run(command){
  const k=command.trim().toLowerCase()
  cmd.value=''
  if(k==='help'||k==='clear'){feedback.value=k==='help'?'输入下方命令后按回车，Esc 关闭。':'';return}
  if(!Object.hasOwn(routes,k)){feedback.value='没有找到这个命令。输入 help 查看帮助。';return}
  panel.value.close()
  router.go(withBase(routes[k][1]||books[Math.floor(Math.random()*books.length)].link))
}
onMounted(()=>{window.addEventListener('keydown',key);window.addEventListener('greada-terminal',open)})
onBeforeUnmount(()=>{window.removeEventListener('keydown',key);window.removeEventListener('greada-terminal',open)})
</script>
<template>
<dialog ref="panel" class="console" aria-label="站内终端">
  <header>Greada · 站内终端 <button @click="panel.close()">关闭 ×</button></header>
  <form @submit.prevent="run(cmd)"><label>greada:~$ <input ref="input" v-model="cmd" aria-label="站内命令" placeholder="help" autocomplete="off"/></label></form>
  <small role="status">{{ feedback }}</small>
  <div><button v-for="([label],name) in routes" :key="name" @click="run(name)">{{ name }} · {{ label }}</button></div>
</dialog>
</template>
<style scoped>
.console{margin:auto;padding:22px;border-radius:18px;border:1px solid #4a607a;width:min(92vw,540px);background:#091327;color:#d1e0ff;font:14px/1.7 var(--vp-font-family-mono)}
.console::backdrop{background:#03091dbb;backdrop-filter:blur(6px)}
header,label{display:flex;align-items:center;justify-content:space-between}
form{margin:16px 0;color:#77dfc0}
input{flex:1;min-width:0;padding-left:10px}
div{display:flex;flex-wrap:wrap;gap:8px}
button{background:#172440;padding:6px 10px;border-radius:8px}
button:hover{background:#324370}
</style>
