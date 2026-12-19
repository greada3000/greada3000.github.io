<script setup>
import { resourceLink } from './movedNotes'
import {computed,ref,onMounted,onBeforeUnmount,watch,nextTick} from 'vue'
import {withBase} from 'vitepress'
import {catalog,groups,books,defaults,visible} from './toolCatalog.js'
import {load,save} from './reading'
import RegexTester from './RegexTester.vue'

const active=ref(catalog[0]),id=computed(()=>active.value.id)
const prefs=ref({star:[],recent:[]}),query=ref(''),group=ref(groups[0])
const input=ref(active.value.sample),other=ref('Java\nPython'),opts=ref(defaults(active.value))
const status=ref(''),output=ref(''),file=ref(null),image=ref(''),busy=ref(false),complete=ref(false)
const regex=ref(null),root=ref(null),studio=ref(null),full=ref(false),generation=ref(0)
const stars='我的收藏',recent='最近使用'
const categories=[stars,recent,...groups]
const entries=g=>g===stars||g===recent?prefs.value[g===stars?'star':'recent'].map(n=>catalog.find(t=>t.name===n)).filter(Boolean):catalog.filter(t=>t.group===g)
const normalize=s=>s.toLowerCase().replace(/[\s→\-_]/g,'')
const matches=computed(()=>query.value?catalog.filter(t=>normalize([t.name,t.id,t.group,t.hint].join(' ')).includes(normalize(query.value))):entries(group.value))
const favorite=computed(()=>prefs.value.star.includes(active.value.name))
const hiddenInput=computed(()=>['uuid','image'].includes(id.value)||id.value==='cron'&&opts.value.period!=='解析表达式'||id.value==='chmod'&&opts.value.mode==='勾选权限')
const presets=[
  ['订单编号','orders/(\\d+)','g','GET /orders/123\nGET /orders/456','orders/ID-$1'],
  ['日期分组','(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})','g','发布于 2026-12-12，更新于 2026-12-19','$<year>年$<month>月$<day>日'],
  ['邮箱提取','([\\w.+-]+)@([\\w.-]+\\.[a-z]{2,})','gi','联系 dev@example.org 或 hello@example.com','***@$2'],
  ['日志筛选','^.*\\b(ERROR|WARN)\\b.*$','gm','09:00 INFO ready\n09:01 ERROR timeout\n09:02 WARN retry','[$1]'],
  ['连续空白','\\s+','g','Java    Spring    Boot',' ']
]
function preset(p){
  opts.value.pattern=p[1];opts.value.flags=p[2];input.value=p[3];regex.value.replacement=p[4]
}
const flags={g:'全局',i:'忽略大小写',m:'多行锚点',s:'点匹配换行',u:'Unicode',y:'粘连'}
function toggleFlag(flag){
  const f=opts.value.flags
  opts.value.flags=f.includes(flag)?f.replaceAll(flag,''):f+flag
}
let version=0
function clearResult(){
  version++
  status.value=output.value=''
  complete.value=busy.value=false
  if(image.value)URL.revokeObjectURL(image.value)
  image.value=''
}
watch([input,other,opts,file],clearResult,{deep:true,flush:'sync'})
watch(()=>opts.value.mode,(mode)=>{
  if(id.value==='nginx'&&['/var/www/docs','http://127.0.0.1:8080'].includes(input.value))input.value=mode==='静态站点'?'/var/www/docs':'http://127.0.0.1:8080'
})
function reset(clear=false){
  clearResult()
  generation.value++
  input.value=clear?'':active.value.sample
  other.value=clear?'':'Java\nPython'
  opts.value=defaults(active.value)
  if(clear&&id.value==='regex')opts.value.pattern=''
  file.value=null
}
function choose(t,update=true){
  if(!t)return
  if(query.value||![stars,recent].includes(group.value))group.value=t.group
  query.value=''
  active.value=t
  reset()
  if(update){
    const url=new URL(location.href)
    url.searchParams.set('tool',t.id)
    history.replaceState(history.state,'',url)
  }
}
function browse(g){
  group.value=g;query.value=''
  if(!entries(g).some(t=>t.id===id.value))choose(entries(g)[0])
}
function toggleStar(){
  const list=prefs.value.star
  prefs.value.star=favorite.value?list.filter(n=>n!==active.value.name):[...list,active.value.name]
  save('toolPrefs',prefs.value)
}
function used(){
  prefs.value.recent=[active.value.name,...prefs.value.recent.filter(n=>n!==active.value.name)].slice(0,8)
  save('toolPrefs',prefs.value)
}
function regexResult(v){output.value=v;complete.value=!!v}
async function readFile(f){
  if(!f)return
  clearResult()
  const token=version
  try{
    if(id.value==='image'||id.value==='sha'){
      if(f.size>64*1024*1024)throw Error('请选择 64 MB 以内的文件')
      if(id.value==='image'&&!/^image\/(png|jpeg|webp)$/.test(f.type))throw Error('仅支持 PNG、JPEG、WebP')
      file.value=f
    }else{
      if(f.size>1024*1024)throw Error('请选择 1 MB 以内的文本')
      const value=await f.text()
      if(token===version)input.value=value
    }
  }catch(e){file.value=null;status.value=e.message}
}
async function convert(f,{width,quality,format}){
  if(!f)throw Error('请先选择图片')
  const bitmap=await createImageBitmap(f)
  const canvas=document.createElement('canvas')
  try{
    canvas.width=Math.min(width,bitmap.width)
    canvas.height=Math.max(1,Math.round(bitmap.height*canvas.width/bitmap.width))
    if(canvas.height>16384||canvas.width*canvas.height>24000000)throw Error('图片尺寸过大，请降低宽度')
    const ctx=canvas.getContext('2d')
    if(format==='jpeg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)}
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
  }finally{bitmap.close()}
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/'+format,quality/100))
  if(blob?.type!=='image/'+format)throw Error('当前浏览器无法输出该格式')
  return {blob,label:canvas.width+' × '+canvas.height+' px · '+(f.size/1024).toFixed(1)+' → '+(blob.size/1024).toFixed(1)+' KB'}
}
async function run(){
  if(id.value==='regex'){regex.value.test(true);return}
  clearResult()
  const token=version
  busy.value=true
  try{
    for(const f of active.value.fields.filter(f=>visible(f,opts.value))){
      const v=opts.value[f.key]
      if(f.type==='number'&&(!Number.isInteger(v)||v<f.min||v>f.max))throw Error(f.label+' 请填写 '+f.min+'–'+f.max+' 的整数')
    }
    if(id.value==='image'){
      const {blob,label}=await convert(file.value,opts.value)
      if(token!==version)return
      image.value=URL.createObjectURL(blob)
      output.value=label
    }else{
      const value=await active.value.run(input.value,opts.value,other.value,file.value)
      if(token!==version)return
      output.value=value
    }
    complete.value=true
    used()
  }catch(e){if(token===version)status.value='请检查输入 · '+e.message}
  finally{if(token===version)busy.value=false}
}
async function copy(){
  try{await navigator.clipboard.writeText(output.value);status.value='已复制'}
  catch{status.value='请选中结果手动复制'}
}
function swap(){
  if(id.value==='diff'){[input.value,other.value]=[other.value,input.value];return}
  const inverse={json:'compact',compact:'json',base64:'unbase64',unbase64:'base64',url:'unurl',unurl:'url',unicode:'unescape',unescape:'unicode'}
  const result=output.value
  if(inverse[id.value])choose(catalog.find(t=>t.id===inverse[id.value]))
  input.value=result
}
function fullscreen(){
  if(full.value)root.value.close()
  else {root.value.showModal();full.value=true;nextTick(()=>studio.value.focus())}
}
function keyboard(e){
  if(!e.ctrlKey&&!e.metaKey)return
  if(e.key==='Enter'){e.preventDefault();run()}
  if(e.shiftKey&&e.key.toLowerCase()==='c'&&complete.value){e.preventDefault();copy()}
}
onMounted(()=>{
  prefs.value=load('toolPrefs',prefs.value)
  choose(catalog.find(t=>t.id===new URLSearchParams(location.search).get('tool')),false)
})
onBeforeUnmount(clearResult)
</script>
<template>
<dialog ref="root" @close="full=false" aria-label="工具箱全屏编辑"></dialog>
<Teleport v-if="!full||root" :to="root||'body'" :disabled="!full">
<div ref="studio" class="studio toolbox" tabindex="-1" @keydown="keyboard">
  <nav aria-label="工具分类">
    <div class="heading">工具目录 <small>{{catalog.length}} 项</small></div>
    <input v-model.trim="query" type="search" placeholder="搜索工具或关键词" aria-label="搜索工具" @keydown.enter="choose(matches[0])"/>
    <div class="categories">
      <button v-for="g in categories" :key="g" :aria-pressed="!query&&group===g" @click="browse(g)">{{g}}<span>{{entries(g).length}}</span></button>
    </div>
  </nav>
  <div class="main">
    <div class="row sub" role="group" aria-label="工具子目录">
      <small>{{query?'搜索结果':group}}</small>
      <button v-for="t in matches" :key="t.id" :aria-pressed="id===t.id" @click="choose(t)">{{t.name}}</button>
      <small v-if="!matches.length">{{query?'没有匹配项，试试其他关键词':group===stars?'点击工具旁的星号即可收藏':'运行后会在这里显示'}}</small>
    </div>
    <section>
      <div class="row">
        <h2>{{active.name}}</h2>
        <button :aria-pressed="favorite" @click="toggleStar">{{favorite?'★ 已收藏':'☆ 收藏'}}</button>
        <button class="expand" @click="fullscreen">{{full?'退出全屏':'全屏编辑'}}</button>
      </div>
      <small>{{active.hint}}</small>
      <div v-if="id==='regex'" class="row"><a :href="withBase('/notes/regex.html')" target="_blank" rel="noopener">常用正则语法速查 ↗</a></div>
      <div v-if="id==='regex'" class="row"><small>常用示例</small><button v-for="p in presets" :key="p[0]" @click="preset(p)">{{p[0]}}</button></div>
      <div v-if="active.fields.length" class="row options">
        <label v-for="f in active.fields.filter(f=>visible(f,opts))" :key="f.key">{{f.label}}
          <select v-if="f.options" v-model="opts[f.key]"><option v-for="v in f.options" :key="v">{{v}}</option></select>
          <input v-else-if="f.type==='number'" v-model.number="opts[f.key]" type="number" :min="f.min" :max="f.max"/>
          <input v-else v-model="opts[f.key]" type="text" :spellcheck="false"/>
        </label>
      </div>
      <div v-if="id==='regex'" class="row">
        <button v-for="(label,k) in flags" :key="k" :aria-pressed="opts.flags.includes(k)" @click="toggleFlag(k)">{{k}} {{label}}</button>
      </div>
      <div v-if="id==='chmod'&&hiddenInput">
        <div v-for="(key,i) in ['owner','group','other']" :key="key" class="row">
          <span>{{['所有者','用户组','其他用户'][i]}}</span>
          <label v-for="(bit,j) in [4,2,1]" :key="bit"><input type="checkbox" :checked="!!(opts[key]&bit)" @change="opts[key]^=bit"/> {{['读','写','执行'][j]}}</label>
        </div>
      </div>
      <div v-if="!hiddenInput||id==='image'" class="row upload" @dragover.prevent @drop.prevent="readFile($event.dataTransfer.files[0])">
        <input v-if="id==='color'" type="color" aria-label="取色" @input="input=$event.target.value"/>
        <label class="uploadBtn">{{file?.name||'选择文件'}}<input :key="generation" type="file" :accept="id==='image'?'image/png,image/jpeg,image/webp':undefined" @change="readFile($event.target.files[0]);$event.target.value=''"/></label>
        <small>或拖入{{id==='image'?'图片':id==='sha'?'文件':'文本'}}，仅本地处理</small>
      </div>
      <div class="editors" :class="{single:hiddenInput}" @dragover.prevent @drop.prevent="readFile($event.dataTransfer.files[0])">
        <div v-if="!hiddenInput" class="editor">
          <label for="source">{{id==='regex'?'测试文本':id==='diff'?'原文':'输入'}}</label>
          <textarea id="source" :rows="id==='diff'?5:10" v-model="input" :disabled="!!file" spellcheck="false"/>
          <template v-if="id==='diff'"><label for="other">修改稿</label><textarea id="other" rows="5" v-model="other" spellcheck="false"/></template>
        </div>
        <div class="editor">
          <RegexTester v-if="id==='regex'" :key="generation" ref="regex" :source="input" :pattern="opts.pattern" :flags="opts.flags" @result="regexResult" @used="used"/>
          <template v-else>
            <span>输出</span>
            <img v-if="image" :src="image" alt="转换结果预览"/>
            <pre v-if="id==='diff'&&complete"><span v-for="(l,i) in output.split('\n')" :key="i" :class="l.startsWith('+')?'added':l.startsWith('-')?'removed':''">{{l+'\n'}}</span></pre>
            <pre v-else aria-label="处理结果" :class="{placeholder:!complete}">{{complete?output||'（空结果）':'运行后在这里查看结果'}}</pre>
          </template>
        </div>
      </div>
      <template v-if="id==='regex'"><small>替换预览</small><pre class="preview">{{output}}</pre></template>
      <div class="row">
        <button class="run" @click="run" :disabled="busy">{{busy?'处理中…':id==='regex'?'测试匹配':'运行'}}</button>
        <a v-if="image" :href="image" :download="'result.'+opts.format">下载图片</a>
        <button v-else @click="copy" :disabled="!complete">复制结果</button>
        <button v-if="!hiddenInput&&id!=='regex'&&!file" :disabled="!complete&&id!=='diff'" @click="swap">{{id==='diff'?'交换文本':'结果转输入'}}</button>
        <button @click="reset(true)">清空</button><button @click="reset()">重置示例</button>
      </div>
      <small role="status" v-if="status" class="status">{{status}}</small>
      <div class="row foot"><small>Ctrl / ⌘ + Enter 运行 · Ctrl / ⌘ + Shift + C 复制</small><a :href="withBase(resourceLink(books[groups.indexOf(active.group)]))">相关教程 ↗</a></div>
    </section>
  </div>
</div>
</Teleport>
</template>
<style scoped>
.toolbox{grid-template-columns:195px minmax(0,1fr);align-items:start;outline:none}
.main,.editor,.toolbox section,nav{display:grid;min-width:0;gap:12px;grid-template-columns:minmax(0,1fr)}
.toolbox section{padding:18px}
nav,.sub{padding:14px;border:1px solid var(--vp-c-divider);border-radius:15px}
nav{position:sticky;top:calc(var(--vp-nav-height) + 18px)}
.heading,.categories button{display:flex;align-items:center;justify-content:space-between}
.heading{font-weight:650}
.categories{display:grid;gap:4px}
.toolbox button,.toolbox a{padding:6px 10px;font-size:13px}
.toolbox .categories button{background:none;border-color:transparent;color:var(--vp-c-text-1);font-size:14px}
.toolbox .categories button:is(:hover,[aria-pressed=true]){color:var(--vp-c-brand-1);background:var(--vp-c-brand-soft)}
.categories span{font:12px var(--vp-font-family-mono);opacity:.75;margin-left:7px}
.toolbox .expand,.foot a{margin-left:auto}
.toolbox .run{background:var(--vp-c-brand-3);color:var(--vp-c-white);padding-inline:22px}
.editors{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.editor{align-content:start;gap:6px}
.toolbox :is(pre,textarea){margin:0;padding:12px;font-size:13px;border:1px solid var(--vp-c-divider);min-height:148px;resize:vertical}
.editor>pre,.editor>textarea:only-of-type{min-height:245px}
.toolbox .preview{min-height:56px;max-height:160px}
.toolbox .placeholder,.toolbox label,.editor>span{color:var(--vp-c-text-2);font-size:13px}
.options label{display:grid;gap:4px;flex:1 1 110px;min-width:0}
.options label:first-child{flex-grow:3}
.options :is(input,select){width:100%}
.toolbox input[type=text],.toolbox input[type=number],.toolbox input[type=search]{color:var(--vp-c-text-1);padding:7px 10px}
.toolbox input[type=checkbox]{appearance:auto;vertical-align:middle}
.toolbox input[type=color]{padding:0;height:30px}
.uploadBtn{position:relative;cursor:pointer;border:1px dashed var(--vp-c-divider);border-radius:8px;padding:5px 10px;max-width:100%;overflow-wrap:anywhere}
.toolbox .uploadBtn input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}
.uploadBtn:focus-within{outline:2px solid var(--vp-c-brand-1)}
.toolbox .added{background:#39ba7626;color:var(--vp-c-green-1)}
.toolbox .removed{background:#ed55552b;color:var(--vp-c-red-1)}
.toolbox .status{color:var(--vp-c-brand-1);overflow-wrap:anywhere}
.editor img{max-height:300px;object-fit:contain}
.toolbox .single{grid-template-columns:minmax(0,1fr)}
.single .editor pre{min-height:74px}
dialog{margin:auto;width:100vw;height:100dvh;max-width:none;max-height:none;background:var(--vp-c-bg);color:var(--vp-c-text-1);padding:0;border:none}
dialog .toolbox{max-width:1550px;margin:0 auto;padding:20px}
dialog .editor textarea:only-of-type,dialog .editor>pre{min-height:45vh}
@media(max-width:900px){
  .toolbox{grid-template-columns:minmax(0,1fr)}
  nav{position:static}
  .categories{display:flex;flex-wrap:wrap}
  .categories button{padding:5px 8px}
}
@media(max-width:650px){
  .editors{grid-template-columns:minmax(0,1fr)}
  .toolbox section,nav,.sub{padding:12px}
  .editor>pre,.editor>textarea:only-of-type{min-height:140px}
  .toolbox .row{gap:6px}
  .toolbox .categories button{font-size:13px}
  .toolbox .expand{margin-left:0}
}
</style>
