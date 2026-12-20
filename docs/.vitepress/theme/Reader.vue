<script setup>
import { ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useData } from 'vitepress'
import { books, load, save } from './reading'
import StageGuide from './StageGuide.vue'
import Annotations from './Annotations.vue'

const { frontmatter } = useData()
const { segment, sourceFile } = frontmatter.value
const book = books.find(b => b.filename === sourceFile)
const part = book.segments[segment - 1]
const percent = ref(0)
const font = ref(16)
const spacing = ref(1.8)
const focus = ref(false)
const panel = ref(null)
const saved = ref([])
const status = ref('')
const section = ref({})
let article, frame, timer, notice, ready = false
let previous = {}
let expanded = []
const cleanups = []
function message(text) {
  status.value = text
  clearTimeout(notice)
  notice = setTimeout(() => { status.value = '' }, 2400)
}
function write(record) {
  if (save(book.slug, record)) return true
  message('浏览器无法保存学习记录')
  return false
}
function anchor() {
  const headings = [...article.querySelectorAll('h1,h2,h3,h4')]
  const el = headings.filter(h => h.getBoundingClientRect().top <= 145).pop() || headings[0]
  return { label: el?.textContent.replace(/\u200b/g, '').trim() || part.label, link: part.link + (el?.id ? '#' + encodeURIComponent(el.id) : '') }
}
function favorite(item) {
  const record = load(book.slug)
  const list = record.favorites || []
  const favorites = list.some(m => m.link === item.link)
    ? list.filter(m => m.link !== item.link) : [...list, { ...item, at: Date.now() }]
  if (write({ ...record, favorites })) saved.value = favorites
}
const documentItem = { link: book.link, label: '整份文档' }
const has = item => saved.value.some(m => m.link === item.link)
function bookmark() {
  measure()
  const record = load(book.slug)
  const marks = record.marks || []
  const at = Date.now()
  marks.push({ at, ...previous, label: anchor().label + ' · 第 ' + segment + ' 段 ' + percent.value + '%',
    link: part.link + '?bookmark=' + at })
  if (write({ ...record, marks })) message('已添加到学习页书签')
}
function flush() {
  if (!ready) return
  const r = load(book.slug)
  const pages = r.pages || {}
  pages[segment] = { ...previous, best: Math.max(pages[segment]?.best || 0, percent.value) }
  write({ ...r, at: Date.now(), last: segment, pages })
}
function measure() {
  const range = Math.max(0, article.getBoundingClientRect().bottom + scrollY - innerHeight + 40)
  percent.value = range ? Math.min(100, Math.max(0, Math.round(scrollY / range * 100))) : 100
  previous = { y: scrollY, range, expanded: [...expanded] }
  clearTimeout(timer)
  timer = setTimeout(flush, 300)
}
function scroll() {
  if (!ready) return
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(measure)
}
function settings() {
  article.style.setProperty('--reader-font', font.value + 'px')
  article.style.setProperty('--reader-leading', spacing.value)
  document.documentElement.classList.toggle('immersive', focus.value)
  save('settings', { font: font.value, spacing: spacing.value, focus: focus.value })
  scroll()
}
function openPanel() {
  section.value = anchor()
  panel.value.showModal()
}
function foldCode() {
  article.querySelectorAll('div[class*="language-"] > pre').forEach((pre, i) => {
    const count = pre.querySelectorAll('.line').length
    if (count <= 24) return
    const block = pre.parentElement
    const button = document.createElement('button')
    button.className = 'unfold'
    function render() {
      const open = expanded.includes(i)
      block.classList.toggle('folded', !open)
      button.textContent = open ? '收起代码 ↑' : '展开全部 ' + count + ' 行 ↓'
      button.setAttribute('aria-expanded', String(open))
    }
    button.onclick = () => {
      expanded = expanded.includes(i) ? expanded.filter(n => n !== i) : [...expanded, i]
      render()
      if (!expanded.includes(i) && block.getBoundingClientRect().top < 0) block.scrollIntoView({ block: 'center' })
      scroll()
    }
    block.append(button)
    render()
    cleanups.push(() => { button.remove(); block.classList.remove('folded') })
  })
}
function top() {
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}
onMounted(async () => {
  article = document.querySelector('.VPDoc main .vp-doc')
  const record = load(book.slug)
  saved.value = record.favorites || []
  const id = new URLSearchParams(location.search).get('bookmark')
  const position = record.marks?.find(m => String(m.at) === id) || record.pages?.[segment]
  expanded = position?.expanded || []
  const prefs = load('settings')
  font.value = prefs.font || 16
  spacing.value = prefs.spacing || 1.8
  focus.value = !!prefs.focus
  settings()
  foldCode()
  await nextTick()
  frame = requestAnimationFrame(() => {
    if (!location.hash && position?.y && position.range && history.state?.scrollPosition == null) {
      const range = Math.max(1, article.getBoundingClientRect().bottom + scrollY - innerHeight + 40)
      window.scrollTo(0, position.y * range / position.range)
    }
    ready = true
    measure()
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('resize', scroll)
    window.addEventListener('pagehide', flush)
  })
})
onBeforeUnmount(() => {
  flush()
  ready = false
  cancelAnimationFrame(frame)
  clearTimeout(timer)
  clearTimeout(notice)
  window.removeEventListener('scroll', scroll)
  window.removeEventListener('resize', scroll)
  window.removeEventListener('pagehide', flush)
  document.documentElement.classList.remove('immersive')
  cleanups.forEach(fn => fn())
})
</script>

<template>
  <StageGuide :book="book" :segment="segment" />
  <Annotations :link="part.link" />
  <div class="reader-bar" :style="{ width: percent + '%' }" />
  <div class="reader-dock">
    <button @click="openPanel" aria-label="阅读设置与收藏">Aa</button>
    <button @click="bookmark">加书签</button>
    <button class="ring" :style="{ '--read': percent + '%' }" @click="top" aria-label="返回顶部"><span>↑<small>{{ percent }}%</small></span></button>
  </div>
  <div v-if="status" role="status" class="reader-toast">{{ status }}</div>
  <dialog ref="panel" class="reader-dialog" aria-label="阅读设置" @click.self="panel.close()">
    <div>
      <header>阅读设置<button @click="panel.close()">关闭</button></header>
      <label>字号 {{ font }} px <input type="range" v-model.number="font" min="14" max="24" @input="nextTick(settings)" /></label>
      <label>行距 {{ spacing }} <input type="range" v-model.number="spacing" min="1.5" max="2.3" step=".1" @input="nextTick(settings)" /></label>
      <button :aria-pressed="focus" @click="focus = !focus; settings()">{{ focus ? '退出' : '开启' }}沉浸阅读</button>
      <button :aria-pressed="has(documentItem)" @click="favorite(documentItem)">{{ has(documentItem) ? '取消收藏文档' : '收藏文档' }}</button>
      <button :aria-pressed="has(section)" @click="favorite(section)">{{ has(section) ? '取消收藏本节' : '收藏本节' }} · {{ section.label }}</button>
    </div>
  </dialog>
</template>
