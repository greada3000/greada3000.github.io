<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'
import { stagesFor } from '../courseStages'
import { books, load, save, progress } from './reading'

const records = ref([])
const tab = ref('最近阅读')
const tabs = ['最近阅读', '我的收藏', '阅读书签','批注']
const notes = ref([])
const recent = computed(() => records.value.filter(r => r.at).sort((a,b) => b.at - a.at).slice(0, 5))
const items = computed(() => {
  if (tab.value === tabs[0]) return recent.value
  if (tab.value === tabs[3]) return notes.value
  const kind = tab.value === tabs[1] ? 'favorites' : 'marks'
  return records.value.flatMap(r => (r[kind] || []).map(item => ({
    ...item, kind, book: r.book, title: r.title
  }))).sort((a,b) => b.at - a.at)
})
function refresh() {
  notes.value = load('annotations', []).map(n => {
    const book = books.find(b=>n.link.startsWith(b.link))
    return { ...n, book, title:n.quote, label:n.note || book?.title, kind:'annotations', link:n.link+'?note='+n.at }
  }).filter(n=>n.book).reverse()
  records.value = books.map(book => {
    const r = load(book.slug)
    const percent = progress(book, r)
    const link = withBase(book.link)
    const card = document.querySelector('.learning-page .vp-doc a[href="' + CSS.escape(link) + '"]')
    if (card && !card.querySelector('.course-title')) {
      const title = document.createElement('span')
      title.className = 'course-title'
      title.textContent = book.title
      const count = document.createElement('span')
      count.className = 'course-count'
      const stages = stagesFor(book.slug, book.segments.length)
      count.textContent = (stages.length ? stages.length + ' 阶段 · ' : '') + book.segments.length + ' 段'
      card.replaceChildren(title, count)
      card.dataset.category = book.category
    }
    if (card && r.at) {
      card.dataset.progress = percent + '%'
      card.style.setProperty('--progress', percent + '%')
    }
    const segment = book.segments[(r.last || 1) - 1] || book.segments[0]
    return { ...r, book, title: book.title, percent, link: segment.link, label: segment.label }
  })
}
function remove(item) {
  if (item.kind === 'annotations') {
    save('annotations', load('annotations', []).filter(n=>n.at!==item.at))
    refresh()
    return
  }
  const r = load(item.book.slug)
  r[item.kind] = r[item.kind].filter(m => m.at !== item.at)
  save(item.book.slug, r)
  refresh()
}
onMounted(() => {
  refresh()
  window.addEventListener('storage', refresh)
})
onBeforeUnmount(() => window.removeEventListener('storage', refresh))
</script>

<template>
  <section class="shelf" aria-label="个人学习记录">
    <nav class="shelf-tools"><a :href="withBase('/atlas.html')">推荐学习顺序</a></nav>
    <a v-if="recent.length" class="resume" :href="withBase(recent[0].link)">
      <span>继续学习 · 第 {{ recent[0].last }} 段</span>
      <strong>{{ recent[0].title }} →</strong>
      <small>{{ recent[0].label }}</small>
    </a>
    <div class="reader-actions">
      <button v-for="name in tabs" :key="name" :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
    </div>
    <div v-for="item in items" :key="item.book.slug + item.at" class="shelf-row">
      <a :href="withBase(item.link)">
        {{ item.title }}
        <small>{{ item.label }} {{ tab === tabs[0] ? ' · ' + item.percent + '%' : '' }}</small>
      </a>
      <button v-if="item.kind" @click="remove(item)" :aria-label="'移除' + item.label">移除</button>
    </div>
    <small v-if="!items.length">{{ ['阅读后，这里会显示最近的 5 份资料。', '在正文阅读工具中收藏文档或章节。', '阅读时点击「加书签」，即可保存当前位置。','在正文段落中选中文字即可高亮并添加批注。'][tabs.indexOf(tab)] }}</small>
    <small>学习记录仅保存在当前浏览器，进度按各段已读比例平均计算。</small>
  </section>
</template>
