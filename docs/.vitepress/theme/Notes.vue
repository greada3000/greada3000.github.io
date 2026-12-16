<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { withBase } from 'vitepress'
import { contentUpdatedCallbacks } from 'vitepress/dist/client/app/utils.js'
import { data } from './notes.data.js'
const tag=ref('全部'), query=ref('')
const categories=[...new Set(data.map(p=>p.category))]
const category=ref('全部')
const tags=[...new Set(data.flatMap(p=>p.tags))].filter(t=>!categories.includes(t))
const filtered=computed(()=>data.filter(p=>(category.value==='全部'||category.value===p.category) &&
  (tag.value==='全部'||p.tags.includes(tag.value)) &&
  [p.title,p.category,p.summary,...p.tags].join(' ').toLowerCase().includes(query.value.toLowerCase())))
const sections=computed(()=>categories.map(name=>({
  name,
  id: 'category-' + name.replace(/[^\p{L}\p{N}-]/gu, c => '_' + c.codePointAt(0).toString(16) + '_'),
  items:filtered.value.filter(p=>p.category===name)
})).filter(group=>group.items.length))

// The filtered headings live in doc-after, outside the Markdown Content component.
// Notify the same listeners that refresh the desktop and mobile VitePress outlines.
function refreshOutline() {
  contentUpdatedCallbacks.forEach(update => update())
}
onMounted(refreshOutline)
watch(sections, refreshOutline, { flush: 'post' })
</script>
<template>
<div class="studio">
  <input type="search" v-model.trim="query" placeholder="查找笔记" aria-label="查找笔记"/>
  <div class="row">
    <button v-for="c in ['全部',...categories]" :key="c" :aria-pressed="category===c" @click="category=c;tag='全部'">{{c}}</button>
    <select v-model="tag" aria-label="技术标签"><option value="全部">全部标签</option><option v-for="t in tags" :key="t">{{t}}</option></select>
  </div>
  <small v-if="!filtered.length">没有匹配的笔记，试试其他关键词或标签。</small>
  <template v-for="group in sections" :key="group.name">
    <h2 :id="group.id" tabindex="-1">{{group.name}}<span class="ignore-header"> · {{group.items.length}}</span></h2>
    <div class="cards">
      <a v-for="p in group.items" :key="p.url" :href="withBase(p.url)">
        <small>{{p.tags.join(' · ')}}</small>
        <h3>{{p.title}}</h3>
        <small>{{p.summary}}</small>
      </a>
    </div>
  </template>
  <a :href="withBase('/lab.html')">技术原理演示 →</a>
  <a :href="withBase('/roadmap.html')">查看全部学习资料 →</a>
</div>
</template>
<style scoped>
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr));gap:12px}
.cards a{padding:18px;background:var(--vp-c-bg-soft)}
h3{font-weight:600;font-size:17px;margin:6px 0}
</style>
