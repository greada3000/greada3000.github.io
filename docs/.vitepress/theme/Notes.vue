<script setup>
import { ref,computed } from 'vue'
import { withBase } from 'vitepress'
import { data } from './notes.data.js'
const tag=ref('全部'), query=ref('')
const tags=['全部',...new Set(data.flatMap(p=>p.tags))]
const filtered=computed(()=>data.filter(p=>(tag.value==='全部'||p.tags.includes(tag.value)) &&
  [p.title,p.summary,...p.tags].join(' ').toLowerCase().includes(query.value.toLowerCase())))
</script>
<template>
<div class="studio">
  <input type="search" v-model.trim="query" placeholder="查找笔记" aria-label="查找笔记"/>
  <div class="row"><button v-for="t in tags" :key="t" :aria-pressed="tag===t" @click="tag=t">{{t}}</button></div>
  <small v-if="!filtered.length">没有匹配的笔记，试试其他关键词或标签。</small>
  <a v-for="p in filtered" :key="p.url" :href="withBase(p.url)" style="padding:20px">
    <small>{{p.date}}　{{p.tags.join(' · ')}}</small>
    <h2 style="margin:6px 0">{{p.title}}</h2>
    <small>{{p.summary}}</small>
  </a>
  <a :href="withBase('/roadmap.html')">查看全部学习资料 →</a>
</div>
</template>
