<script setup>
import { ref, onMounted } from 'vue'
import { withBase } from 'vitepress'
import { stagesFor } from '../courseStages'
import { load, save } from './reading'

const { book, segment } = defineProps({ book: Object, segment: Number })
const stages = stagesFor(book.slug, book.segments.length)
const stage = stages.find(s => s.start <= segment && segment <= s.end)
const next = stage && stages[stage.number]
const key = stage && 'check.' + book.slug + '.' + stage.start
const passed = ref(false)
const failed = ref(false)
onMounted(() => { if (key) passed.value = load(key, false) === true })
function toggle() {
  passed.value = !passed.value
  failed.value = !save(key, passed.value)
}
</script>

<template>
  <section v-if="stage" class="stage-guide" aria-label="阶段学习指南">
    <div class="stage-title">
      <span>阶段 {{ stage.number }} / {{ stages.length }}</span>
      <strong>{{ stage.title }}</strong>
      <small>第 {{ stage.start }}–{{ stage.end }} 段</small>
    </div>
    <p>{{ stage.goal }}</p>
    <details :open="segment === stage.start || segment === stage.end">
      <summary>前置知识、练习与验收<span v-if="passed"> · 已自查</span></summary>
      <dl>
        <dt>前置知识</dt><dd>{{ stage.number === 1 ? stage.prerequisite : '已掌握「' + stages[stage.number - 2].title + '」的内容。' + stages[stage.number - 2].goal }}</dd>
        <dt>动手练习</dt><dd>{{ stage.task }}</dd>
        <dt>验收标准</dt><dd>{{ stage.check }}</dd>
      </dl>
      <div class="actions">
        <label><input type="checkbox" :checked="passed" @change="toggle"> 已通过自查</label>
        <small v-if="failed" role="alert">浏览器未能保存</small>
        <a v-if="segment !== stage.start" :href="withBase(book.segments[stage.start-1].link)">回到本阶段开头</a>
        <a v-if="next" :href="withBase(book.segments[next.start-1].link)">下一阶段 · {{ next.title }} →</a>
      </div>
    </details>
  </section>
</template>

<style scoped>
.stage-guide{margin:16px 0 24px;padding:14px 18px;border:1px solid var(--vp-c-divider);border-radius:12px;background:var(--vp-c-bg-soft);font-size:14px;line-height:1.7}
.stage-title,.actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px}
.stage-title span{color:var(--vp-c-brand-1);font-weight:600}
.stage-title small{margin-left:auto;color:var(--vp-c-text-2);font-size:13px}
.stage-guide p{margin:5px 0 8px}
summary,a{color:var(--vp-c-brand-1);cursor:pointer}
dl{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;margin:12px 0}
dt{font-weight:600}
dd{margin:0;color:var(--vp-c-text-2)}
.actions{border-top:1px solid var(--vp-c-divider);padding-top:10px}
label{cursor:pointer;display:flex;align-items:center;gap:6px}
input{appearance:auto;accent-color:var(--vp-c-brand-1)}
a:hover{text-decoration:underline}
@media(max-width:480px){.stage-guide{padding:12px}.stage-title small{margin-left:0}dl{grid-template-columns:1fr;gap:4px}}
</style>
