<script setup>
import { resourceLink } from './movedNotes'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useData, withBase } from 'vitepress'
import { createPlanet } from './planet'

const tech = [
  ['Vue', 'vuejs', 'frontend-vue'], ['Redis', 'redis', 'redis-database'],
  ['Git', 'git', 'java-tooling'], ['Spring', 'spring', 'java-spring'],
  ['MySQL', 'mysql', 'java-database'], ['Docker', 'docker', 'docker'],
  ['Linux', 'linux', 'os-linux'], ['Java', 'java', 'java-basics'],
  ['HTTP', null, 'networking-http'], ['Agent', null, 'agent-guide'],
  ['Python', 'python', 'python-agent'], ['Go', 'go', 'go-guide'],
  ['JVM', null, 'java-jvm'], ['MyBatis', 'mybatis', 'java-mybatis'],
  ['Nginx', 'nginx', 'nginx-https'], ['VitePress', 'vitepress', null],
]
const { isDark } = useData()
const stage = ref(null)
const canvas = ref(null)
const paused = ref(false)
const list = ref(true)
const available = ref(false)
const dragging = ref(false)
let planet, cleanup, frame, last, visible = false
let yaw = .42, pitch = -.25, time = 0
let pointer, moved = false, hover = false, focused = false

function render() {
  if (!list.value) planet?.draw(yaw, pitch, time, isDark.value)
}
function tick(now) {
  frame = requestAnimationFrame(tick)
  if (now - last < 32) return
  const dt = Math.min((now - last) / 1000, .08)
  last = now
  time += dt
  if (!hover && !focused && !pointer) yaw += dt * .15
  render()
}
function update() {
  cancelAnimationFrame(frame)
  if (!planet || list.value || !visible || document.hidden) return
  planet.resize()
  render()
  last = performance.now()
  if (!paused.value) frame = requestAnimationFrame(tick)
}
function start(e) {
  if (list.value || !e.isPrimary || e.button !== 0) return
  moved = false
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, pitch }
}
function move(e) {
  if (!pointer || pointer.id !== e.pointerId) return
  const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y
  if (!moved && Math.hypot(dx, dy) < 6) return
  if (!moved) stage.value.setPointerCapture(e.pointerId)
  dragging.value = moved = true
  yaw = pointer.yaw + dx * .012
  pitch = pointer.pitch - dy * .012
  render()
}
function end() {
  pointer = null
  dragging.value = false
}
function guard(e) {
  if (moved && e.detail) {
    e.preventDefault()
    e.stopPropagation()
  }
  moved = false
}
watch([paused, list], update, { flush: 'post' })
watch(isDark, render)
onMounted(() => {
  planet = createPlanet(canvas.value, [...stage.value.querySelectorAll('a')])
  if (!planet) return
  available.value = true
  list.value = false
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  function preference() { paused.value = motion.matches }
  preference()
  const size = new ResizeObserver(update)
  size.observe(stage.value)
  const view = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    update()
  })
  view.observe(stage.value)
  document.addEventListener('visibilitychange', update)
  motion.addEventListener('change', preference)
  cleanup = () => {
    cancelAnimationFrame(frame)
    size.disconnect()
    view.disconnect()
    document.removeEventListener('visibilitychange', update)
    motion.removeEventListener('change', preference)
  }
})
onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <section class="universe" aria-label="技术栈">
    <header>
      <h2>技术栈</h2>
      <button v-if="!list" @click="paused = !paused">{{ paused ? '播放' : '暂停' }}</button>
      <button v-if="available" @click="list = !list">{{ list ? '星球视图' : '列表视图' }}</button>
    </header>
    <div ref="stage" :class="['space', { list, dragging }]"
      @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end"
      @pointerleave="end" @click.capture="guard" @dragstart.prevent>
      <canvas ref="canvas" aria-hidden="true" />
      <a v-for="[name, icon, slug] in tech" :key="name" :aria-label="name"
        :href="withBase(slug ? resourceLink(slug) : '/notes/github-pages.html')"
        @pointerenter="hover = $event.pointerType === 'mouse'" @pointerleave="hover = false"
        @focus="focused = true" @blur="focused = false">
        <span>
          <img v-if="icon" :src="withBase('/tech/' + icon + (icon === 'mybatis' ? '.png' : '.svg'))" alt="" draggable="false" />
          <svg v-else viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <g v-if="name === 'HTTP'" color="#1476cc">
              <circle cx="16" cy="16" r="13"/><ellipse cx="16" cy="16" rx="6" ry="13"/><path d="M4 12h24M4 20h24"/>
            </g>
            <g v-else-if="name === 'Agent'" color="#7754d6">
              <rect x="3" y="9" width="26" height="19" rx="6"/><path d="M16 9V4M10 15v5M22 15v5M12 23h8"/><circle cx="16" cy="3" r="1.5"/>
            </g>
            <g v-else color="#da632b">
              <rect x="6" y="6" width="20" height="20" rx="3"/><path d="M11 2v4m5-4v4m5-4v4M11 26v4m5-4v4m5-4v4M2 11h4m-4 5h4m-4 5h4m20-10h4m-4 5h4m-4 5h4M11 11l5 10 5-10"/>
            </g>
          </svg>
        </span>
        <strong>{{ name }}</strong>
      </a>
      <small v-if="!list">拖动旋转 · 点击图标查看资料</small>
    </div>
  </section>
</template>

<style scoped>
.universe { margin: 40px 0 16px; }
header { display: flex; gap: 8px; align-items: center; margin-bottom: 16px; }
h2 { font-size: 22px; font-weight: 600; margin-right: auto; }
button, .list a { border-radius: 10px; border: 1px solid var(--vp-c-divider); padding: 5px 12px; font-size: 13px; background: var(--vp-c-bg-soft); }
button:hover, .list a:hover { border-color: var(--vp-c-brand-1); }
.space {
  position: relative; isolation: isolate; overflow: hidden;
  border-radius: 20px; border: 1px solid var(--vp-c-divider);
  background: radial-gradient(ellipse at 50% 44%, #c6e1ff, #f4faff 75%);
  height: clamp(322px, 63vw, 498px);
  user-select: none; cursor: grab; touch-action: pan-y pinch-zoom;
}
.dark .space { background: radial-gradient(ellipse at 48% 45%, #132b61, #070f26 64%, #040918); }
canvas { position: absolute; inset: 0; width: 100%; height: calc(100% - 30px); }
.space:not(.list) a { position: absolute; left: 50%; top: calc(50% - 15px); translate: -50% -50%; }
.dragging, .dragging a { cursor: grabbing; }
span {
  width: clamp(37px, 7vw, 52px); aspect-ratio: 1; display: grid; place-items: center;
  background: radial-gradient(circle at top, white, #dcefff); border-radius: 50%;
  box-shadow: 0 0 0 2px #91dcff94, 0 0 15px #3295f992, inset 0 0 6px white;
  transition: scale .22s, box-shadow .22s;
}
img, svg { width: 68%; height: 68%; object-fit: contain; }
.space:not(.list) strong {
  position: absolute; left: 50%; top: calc(100% + 9px); translate: -50% 0;
  color: white; font: 600 14px/1.7 var(--vp-font-family-mono);
  padding: 1px 10px; border-radius: 8px; background: #101f41;
  opacity: 0; pointer-events: none;
}
.space:not(.list):not(.dragging) a:is(:hover,:focus-visible) { z-index: 220 !important; opacity: 1 !important; }
.space:not(.list):not(.dragging) a:is(:hover,:focus-visible) span { scale: 1.22; box-shadow: 0 0 26px #5bdcff; }
.space:not(.list):not(.dragging) a:is(:hover,:focus-visible) strong { opacity: 1; }
small { position: absolute; bottom: 11px; width: 100%; text-align: center; color: var(--vp-c-text-2); }
.space.list { display: grid; grid-template-columns: repeat(auto-fit,minmax(122px,1fr)); padding: 12px; gap: 8px; height: auto; background: none; cursor: auto; touch-action: auto; }
.list canvas { display: none; }
.list a { display: flex; align-items: center; gap: 8px; transform: none !important; opacity: 1 !important; padding: 9px; }
.list span { width: 30px; box-shadow: none; }
@media (prefers-reduced-motion: reduce) { span { transition: none; } }
</style>
