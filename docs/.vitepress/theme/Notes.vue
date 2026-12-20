<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { withBase } from 'vitepress'
import { contentUpdatedCallbacks } from 'vitepress/dist/client/app/utils.js'
import { data } from './notes.data.js'
const tag=ref('全部'), query=ref('')
const categories=[...new Set(data.map(p=>p.category))]
const category=ref('全部')
const tags=[...new Set(data.flatMap(p=>p.tags))].filter(t=>!categories.includes(t))
const kind = ref('全部')
const kinds = [...new Set(data.map(p => p.kind))].sort()
const picker = ref(null)
const trigger = ref(null)
const open = ref(false)
const keyword = ref('')
const visibleTags = computed(() => tags.filter(t => t.toLowerCase().includes(keyword.value.toLowerCase())))
function closePicker(restoreFocus = false) {
  open.value = false
  keyword.value = ''
  if (restoreFocus) trigger.value?.focus()
}
function clickOutside(event) {
  if (open.value && !picker.value?.contains(event.target)) closePicker()
}
const term = computed(() => query.value.replace(/\s+/g, ' ').toLowerCase())
function excerpt(text, at) {
  const start = Math.max(0, at - 26)
  const end = at + term.value.length
  return {
    before: (start ? '…' : '') + text.slice(start, at),
    match: text.slice(at, end),
    after: text.slice(end, end + 52) + (text.length > end + 52 ? '…' : '')
  }
}
const filtered = computed(() => data.flatMap(p => {
  if ((category.value !== '全部' && category.value !== p.category) ||
      (kind.value !== '全部' && kind.value !== p.kind) ||
      (tag.value !== '全部' && !p.tags.includes(tag.value))) return []
  if (!term.value) return [p]
  const hits = []
  for (const { hash, heading, body } of p.passages) {
    const at = body.toLowerCase().indexOf(term.value)
    if (at >= 0) hits.push({ ...p, url: p.url + hash, heading, ...excerpt(body, at) })
  }
  if (hits.length) return hits
  const meta = [p.title, p.category, p.kind, ...p.tags, p.summary].join(' · ')
  const at = meta.toLowerCase().indexOf(term.value)
  return at < 0 ? [] : [{ ...p, ...excerpt(meta, at) }]
}))
function clearFilters() {
  query.value = ''
  category.value = kind.value = tag.value = '全部'
  closePicker()
}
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
const wide = ref(false)
const expanded = ref(false)
let media
function syncSidebar() {
  wide.value = media.matches && !!document.getElementById('notes-filter-slot')
}
onMounted(() => {
  media = window.matchMedia('(min-width: 1280px)')
  syncSidebar()
  media.addEventListener('change', syncSidebar)
  document.addEventListener('pointerdown', clickOutside)
  refreshOutline()
})
onBeforeUnmount(() => {
  media?.removeEventListener('change', syncSidebar)
  document.removeEventListener('pointerdown', clickOutside)
})
watch(sections, refreshOutline, { flush: 'post' })
</script>
<template>
<div class="studio">
  <div class="search-row">
    <input type="search" v-model.trim="query" placeholder="搜索正文、命令或错误信息" aria-label="查找笔记"/>
    <button v-if="!wide" aria-controls="note-filters" :aria-expanded="expanded" @click="expanded=!expanded">
      {{ expanded ? '收起' : '筛选' }}{{ category!=='全部'||tag!=='全部'||kind!=='全部' ? ' ●' : '' }}
    </button>
  </div>
  <Teleport to="#notes-filter-slot" :disabled="!wide">
    <section v-show="wide || expanded" class="studio filters" id="note-filters" aria-label="笔记筛选">
      <strong>笔记分类</strong>
      <div class="row">
        <button v-for="c in ['全部',...categories]" :key="c" :aria-pressed="category===c" @click="category=c;tag='全部'">{{c}}</button>
      </div>
      <strong>内容类型</strong>
      <div class="row" role="group" aria-label="内容类型">
        <button v-for="k in ['全部', ...kinds]" :key="k" :aria-pressed="kind===k" @click="kind=k">{{ k }}</button>
      </div>
      <div ref="picker" class="picker" @keydown.esc="closePicker(true)"
           @focusout="event => { if (event.relatedTarget && !picker.contains(event.relatedTarget)) closePicker() }">
        <button ref="trigger" class="trigger" :aria-expanded="open" aria-controls="tag-panel"
                @click="open ? closePicker() : open=true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M3 3h9l9 9-9 9-9-9Z" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.3"/>
          </svg>
          {{ tag==='全部' ? '全部标签' : tag }}
          <span aria-hidden="true"></span>
        </button>
        <div v-show="open" id="tag-panel" class="tag-panel">
          <input type="search" v-model.trim="keyword" placeholder="搜索标签" aria-label="搜索标签"/>
          <div class="tag-list" role="group" aria-label="技术标签">
            <button v-for="t in ['全部', ...visibleTags]" :key="t" :aria-pressed="tag===t"
                    @click="tag=t;closePicker(true)">{{ t==='全部' ? '全部标签' : t }}</button>
            <small v-if="!visibleTags.length">没有匹配的标签</small>
          </div>
        </div>
      </div>
    </section>
  </Teleport>
  <div v-if="term || category!=='全部' || kind!=='全部' || tag!=='全部'" class="results">
    <span role="status">{{ filtered.length ? (term ? filtered.length + ' 条匹配结果' : filtered.length + ' 篇笔记') : '没有匹配结果，试试减少筛选条件' }}</span>
    <button @click="clearFilters">清空筛选</button>
  </div>
  <template v-for="group in sections" :key="group.name">
    <h2 :id="group.id" tabindex="-1">{{group.name}}<span class="ignore-header"> · {{group.items.length}}</span></h2>
    <div class="cards">
      <a v-for="p in group.items" :key="p.url" :href="withBase(p.url)" :data-category="p.category" :data-date="p.date">
        <small><b>{{p.kind}}</b> · {{p.tags.join(' · ')}}</small>
        <h3>{{p.title}}</h3>
        <small v-if="term" class="hit"><strong v-if="p.heading">{{p.heading}}</strong>{{p.before}}<mark>{{p.match}}</mark>{{p.after}}</small>
        <small v-else>{{p.summary}}</small>
      </a>
    </div>
  </template>
  <a :href="withBase('/lab.html')">技术原理演示 →</a>
  <a :href="withBase('/roadmap.html')">查看全部学习资料 →</a>
</div>
</template>
<style scoped>
.search-row{display:flex;gap:8px}
.search-row input{flex:1;min-width:0}
.studio.filters{margin:0;gap:12px;font-size:14px}
.filters .row{gap:6px}
.filters button{font-size:13px;padding:5px 10px;border-radius:8px}
.filters button[aria-pressed=true]{color:var(--vp-c-brand-1);font-weight:600}
.filters .trigger{display:flex;align-items:center;gap:9px;width:100%;padding:9px 12px;color:var(--vp-c-text-1)}
.trigger span{width:7px;height:7px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:-3px 3px 0 auto;transition:transform .2s}
.trigger[aria-expanded=true] span{transform:rotate(225deg);margin-top:4px}
.filters .trigger[aria-expanded=true]{background:var(--vp-c-brand-soft);border-color:var(--vp-c-brand-3)}
.tag-panel{margin-top:8px;padding:10px;border:1px solid var(--vp-c-divider);border-radius:12px;background:var(--vp-c-bg-elv);box-shadow:var(--vp-shadow-1)}
.tag-panel input[type=search]{width:100%;padding:7px 10px;font-size:13px;background:var(--vp-c-bg-soft)}
.tag-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;max-height:clamp(120px,100dvh - 540px,300px);overflow:auto;overscroll-behavior:contain}
.tag-list button{border-radius:16px;color:var(--vp-c-text-2);background:var(--vp-c-bg-soft);border-color:transparent}
.tag-list button[aria-pressed=true]{color:white;background:#7054b8;border-color:transparent}
.tag-list button:focus-visible{outline:2px solid var(--vp-c-text-1);outline-offset:-3px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr));gap:12px}
.cards a{display:flex;flex-direction:column;height:164px;padding:16px;background:var(--vp-c-bg-soft);overflow:hidden}
.cards a > *{flex:none;overflow:hidden}
.cards small:first-child{white-space:nowrap;text-overflow:ellipsis}
.cards h3,.cards small:last-child{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.cards h3{font-weight:600;font-size:17px;line-height:24px;margin:6px 0}
.cards small:last-child{margin-top:auto;line-height:20px}
.results{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;margin-top:12px;color:var(--vp-c-text-2)}
.results button,.cards b{color:var(--vp-c-brand-1)}
.cards a:has(.hit){height:auto;min-height:164px}
.cards .hit:last-child{display:block;margin-top:8px;overflow-wrap:anywhere}
.hit strong{display:block;color:var(--vp-c-text-1);margin-bottom:4px}
mark{background:var(--vp-c-yellow-soft);color:var(--vp-c-yellow-1);font-weight:700}
</style>
