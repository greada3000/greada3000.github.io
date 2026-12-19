<script setup>
import { resourceLink } from './movedNotes'
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'
import { books, load, save, progress } from './reading'
import { tracks } from './learningPaths'

const active = ref(tracks[0])
const records = ref({})
const query = ref('')
const lookup = new Map(books.map(b => [b.slug, b]))

function refresh() {
  records.value = Object.fromEntries(books.map(b => [b.slug, load(b.slug)]))
}
onMounted(() => {
  const saved = load('track', '')
  active.value = tracks.find(t => t.id === saved) || tracks[0]
  refresh()
  window.addEventListener('storage', refresh)
  window.addEventListener('pageshow', refresh)
})
onBeforeUnmount(() => {
  window.removeEventListener('storage', refresh)
  window.removeEventListener('pageshow', refresh)
})

function choose(track) {
  active.value = track
  query.value = ''
  save('track', track.id)
}
function lesson(slug) {
  const b = lookup.get(slug)
  const r = records.value[slug] || {}
  const percent = progress(b, r)
  const next = b.segments.findIndex((_, i) => (r.pages?.[i+1]?.best || 0) < 100)
  return { ...b, percent, next: b.segments[next] || b.segments[0] }
}
const stages = computed(() => active.value.stages.map(s => ({...s, lessons: s.slugs.map(lesson)})))
const ordered = computed(() => stages.value.flatMap(s => s.lessons))
const pending = computed(() => ordered.value.find(b => b.percent < 100))
const done = computed(() => ordered.value.filter(b => b.percent === 100).length)
const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) return []
  return books.filter(b => (b.title + ' ' + b.category + ' ' + b.slug).toLowerCase().includes(term))
    .map(b => ({...b, tracks: tracks.filter(t => t.stages.some(s => s.slugs.includes(b.slug)))}))
})
</script>

<template>
  <section class="paths">
    <div class="options">
      <strong>选择学习方向</strong>
      <input v-model="query" type="search" placeholder="查找全部课程" aria-label="查找全部课程" />
    </div>
    <div v-if="query.trim()" class="matches">
      <p role="status">{{ matches.length ? '找到 ' + matches.length + ' 篇教程' : '没有找到课程，试试输入 Java 或网络' }}</p>
      <div v-for="b in matches" :key="b.slug">
        <a :href="withBase(b.link)">{{ b.title }}</a>
        <button v-for="t in b.tracks" :key="t.id" @click="choose(t)">{{ t.name }} 路线</button>
      </div>
      <button @click="query = ''">返回学习顺序</button>
    </div>
    <template v-else>
      <div class="directions" role="group" aria-label="学习方向">
        <button v-for="t in tracks" :key="t.id" :aria-pressed="active.id === t.id" @click="choose(t)">{{ t.name }}</button>
      </div>
      <div class="overview" aria-live="polite">
        <div>
          <strong>{{ active.name }}</strong>
          <span>已读完 {{ done }} / {{ ordered.length }} 篇</span>
          <p>{{ active.aim }}</p>
        </div>
        <a v-if="pending" class="start" :href="withBase(pending.next.link)">
          {{ done || pending.percent ? '继续学习' : '开始学习' }} →
        </a>
        <strong v-else>路线已读完</strong>
      </div>
      <ol class="stages">
        <li v-for="(s, i) in stages" :key="active.id + i">
          <span class="number">{{ i+1 }}</span>
          <h2>{{ s.title }}</h2>
          <p>{{ s.outcome }}</p>
          <ol class="lessons">
            <li v-for="(b, j) in s.lessons" :key="b.slug">
              <a :href="withBase(b.link)">
                <span class="index">{{ i+1 }}.{{ j+1 }}</span>
                <span>{{ b.title }}</span>
                <small :class="{ next: b.slug === pending?.slug }">
                  {{ b.percent === 100 ? '已读完' : b.percent ? b.percent + '%' : b.slug === pending?.slug ? '下一篇' : b.segments.length + ' 节' }}
                </small>
              </a>
            </li>
          </ol>
          <div class="refs" v-if="s.notes.length">
            参考笔记
            <a v-for="note in s.notes" :key="note.slug" :href="withBase(resourceLink(note.slug))">{{ note.name }}</a>
          </div>
        </li>
      </ol>
      <p class="note">按阅读进度推荐下一节。方向和进度保存在本机浏览器，也可以直接选择任意课程。</p>
    </template>
  </section>
</template>

<style scoped>
.refs{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:10px;font-size:14px;color:var(--vp-c-text-2)}
.refs a{color:var(--vp-c-brand-1)}
.paths{--accent:#6544bc;--tint:var(--vp-c-brand-soft);color:var(--vp-c-text-1);margin:14px auto 40px;line-height:1.65}
.dark .paths{--accent:#c5b4ff}
.options,.overview,.directions,.matches>div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.options,.overview{justify-content:space-between}
.options input,.paths button{border-radius:9px;background:var(--vp-c-bg-soft);padding:7px 13px;font-size:14px;border:1px solid var(--vp-c-divider)}
.options input{max-width:100%;width:180px;color:inherit}
.paths button:hover,.paths button[aria-pressed=true],.next,.lessons a:hover{background:var(--tint);color:var(--accent)}
.paths button[aria-pressed=true]{border-color:var(--accent);font-weight:600}
.directions{margin:14px 0 22px;gap:8px}
.overview{background:var(--tint);padding:20px 22px;border-radius:16px}
.overview>div{flex:1 1 300px}
.overview strong{font-size:19px;margin-right:14px}
.overview span,small,.note,.index{font-size:13px;color:var(--vp-c-text-2)}
.paths p{margin:5px 0 0;color:var(--vp-c-text-2);font-size:14px}
.paths .start{padding:10px 16px;background:#6844c4;color:white;border-radius:10px;font-weight:600;white-space:nowrap}
.paths .start:hover{background:#5634af}
.paths a{text-decoration:none}
.paths ol{list-style:none;padding:0}
.stages{margin:30px 0 0}
.stages>li{position:relative;padding:0 0 28px 46px}
.stages>li:not(:last-child)::before{content:"";position:absolute;left:15px;top:34px;bottom:2px;border-left:1px solid var(--vp-c-divider)}
.number{position:absolute;left:0;top:0;display:grid;place-items:center;height:32px;width:32px;border-radius:50%;background:var(--tint);color:var(--accent);font-weight:650}
.paths h2{font-size:19px;font-weight:650;margin:0;padding:0;line-height:32px;border:0}
.lessons{margin:14px 0 0;border-radius:13px;border:1px solid var(--vp-c-divider);overflow:hidden}
.lessons li+li,.matches>div{border-top:1px solid var(--vp-c-divider)}
.lessons a{display:grid;align-items:center;grid-template-columns:2em 1fr auto;gap:10px;padding:12px 15px;font-size:15px;color:inherit}
.index{font-variant-numeric:tabular-nums}
small{white-space:nowrap;padding:2px 7px;border-radius:6px}
.matches>div{margin:10px 0;padding:12px 0}
.matches a{color:var(--accent);margin-right:auto}
@media(max-width:620px){
  .directions{gap:6px}
  .paths button{font-size:13px;padding:6px 9px}
  .options input{width:140px}
  .overview{padding:16px}
  .stages>li{padding-left:0}
  .stages>li::before{display:none}
  .paths h2{padding-left:40px;font-size:17px}
  .lessons a{gap:5px;font-size:14px;padding:12px 8px}
}
</style>
