<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const preview = ref(null)
const panel = ref(null)
let timer
const selector = '.learning-page .vp-doc li > a, .knowledge-page .cards a'

function hide() {
  clearTimeout(timer)
  preview.value = null
}

async function show(card) {
  if (!card.isConnected) return
  const { category, date, progress } = card.dataset
  const text = selector => card.querySelector(selector)?.textContent
  preview.value = {
    title: text('h3, .course-title') || card.textContent,
    meta: [category, date, text('.course-count'), progress && '已读 ' + progress].filter(Boolean).join(' · '),
    tags: text('small:first-child'),
    summary: text('small:last-child')
  }
  await nextTick()
  const box = panel.value
  if (!box) return
  const rect = card.getBoundingClientRect()
  const left = Math.min(rect.left, innerWidth - box.offsetWidth - 16)
  const top = rect.bottom + 10 + box.offsetHeight <= innerHeight - 12
    ? rect.bottom + 10 : rect.top - box.offsetHeight - 10
  box.style.left = Math.max(12, left) + 'px'
  box.style.top = Math.max(12, top) + 'px'
}

function enter(event) {
  if (event.pointerType === 'touch') return
  const card = event.target.closest(selector)
  if (!card || card.contains(event.relatedTarget)) return
  hide()
  timer = setTimeout(() => show(card), event.type === 'focusin' ? 0 : 220)
}
function leave(event) {
  const card = event.target.closest(selector)
  if (card && !card.contains(event.relatedTarget)) hide()
}
const events = {
  pointerover: enter, pointerout: leave, focusin: enter, focusout: leave,
  keydown: event => { if (event.key === 'Escape') hide() },
  scroll: hide, resize: hide, pointerdown: hide
}
onMounted(() => {
  for (const [name, handler] of Object.entries(events)) window.addEventListener(name, handler, true)
})
onBeforeUnmount(() => {
  hide()
  for (const [name, handler] of Object.entries(events)) window.removeEventListener(name, handler, true)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="preview" ref="panel" class="card-preview" aria-hidden="true">
      <small>{{ preview.meta }}</small>
      <strong>{{ preview.title }}</strong>
      <p v-if="preview.summary">{{ preview.summary }}</p>
      <small v-if="preview.tags">{{ preview.tags }}</small>
    </div>
  </Teleport>
</template>

<style scoped>
.card-preview {
  position: fixed;
  z-index: 100;
  pointer-events: none;
  display: grid;
  gap: 8px;
  width: min(380px, calc(100vw - 32px));
  padding: 16px 18px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 14px;
  background: var(--vp-c-bg-elv);
  box-shadow: var(--vp-shadow-3);
  color: var(--vp-c-text-1);
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
strong { font-size: 16px; }
small { font-size: 13px; color: var(--vp-c-text-2); }
small:last-child { color: var(--vp-c-brand-1); }
</style>
