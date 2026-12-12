<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'

const sky = ref(null)
const ship = ref(null)
let motion, timer, flight
function fly() {
  const distance = sky.value.clientWidth + 48
  if (distance > 135) {
    const left = Math.random() < .5
    const path = [[0, 0], [.32, -7], [.68, 3], [1, -4]]
    flight = ship.value.animate(path.map(([x, y]) => ({
      transform: `translate(${distance * (left ? 1 - x : x)}px,${y}px) scaleX(${left ? -1 : 1})`
    })), { duration: 4200 + Math.random() * 1800 })
  }
  timer = setTimeout(fly, 30000 + Math.random() * 30000)
}
function schedule() {
  clearTimeout(timer)
  flight?.cancel()
  if (!motion.matches && !document.hidden && ship.value.animate) {
    timer = setTimeout(fly, 30000 + Math.random() * 30000)
  }
}
let frame = 0
let offset = 0
function move(event) {
  if (event.pointerType !== 'mouse') return
  offset = 1 - 2 * event.clientX / window.innerWidth
  if (!frame) frame = requestAnimationFrame(() => {
    sky.value.style.setProperty('--shift', offset)
    frame = 0
  })
}
function reset() {
  offset = 0
  sky.value.style.removeProperty('--shift')
}
onMounted(() => {
  motion = matchMedia('(prefers-reduced-motion: reduce)')
  motion.addEventListener('change', schedule)
  document.addEventListener('visibilitychange', schedule)
  schedule()
  window.addEventListener('pointermove', move)
  document.addEventListener('pointerleave', reset)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  flight?.cancel()
  motion.removeEventListener('change', schedule)
  document.removeEventListener('visibilitychange', schedule)
  cancelAnimationFrame(frame)
  window.removeEventListener('pointermove', move)
  document.removeEventListener('pointerleave', reset)
})
</script>

<template>
  <div ref="sky" class="nav-planets" aria-hidden="true">
    <div>
      <i class="ocean">
        <svg class="satellite" viewBox="0 0 24 14">
          <path stroke="#9badc5" stroke-width="2" d="M3 7h18M12 7V1"/>
          <path fill="#5487d1" stroke="#a9d6ff" d="M1 4h6v6H1zM17 4h6v6h-6z"/>
          <path fill="#f7ce84" d="M9 3h6v8H9z"/>
          <path fill="#d6e6fa" d="M9 1h6a3 3 0 0 1-6 0"/>
        </svg>
      </i>
      <i class="ringed" /><i class="moon" />
      <svg class="explorer" viewBox="0 0 40 48" fill="#edf3fc" stroke="#60769a" stroke-width="1.3" stroke-linejoin="round">
        <rect x="8" y="18" width="22" height="19" rx="4" fill="#8299bf"/>
        <path d="M13 30 6 38q-3 4 3 6l11-8 4 9q6 2 7-3l-4-13Z"/>
        <path d="M12 21 5 16q-4-1-4 4l10 10m16-9 7-5q6 1 3 6l-9 8"/>
        <rect x="11" y="18" width="18" height="17" rx="5"/>
        <rect x="15" y="24" width="10" height="6" rx="1" fill="#7993bd"/>
        <path stroke="#ffab64" stroke-width="2" d="M17 27h3M6 20l-2 3m29-3 2 3M10 37l4 4m10-1 6-2"/>
        <rect x="8" y="1" width="24" height="21" rx="10"/>
        <rect x="11" y="5" width="18" height="13" rx="6" fill="#172b51"/>
        <path d="M14 11q0-4 6-4" stroke="#8cdfff" stroke-width="2" fill="none" stroke-linecap="round"/>
      </svg>
    </div>
    <svg ref="ship" class="ship" viewBox="0 0 42 20">
      <path fill="#ffb65e" d="m14 7-13 3 13 3z"/>
      <path fill="#788ace" d="M12 7 8 1h9l10 6v6l-10 6H8l4-6Z"/>
      <path fill="#e4edff" stroke="#627baf" d="M13 6q19-3 27 4-8 7-27 4Z"/>
      <path fill="#3475a5" d="M25 7q7 0 10 3h-9Z"/>
    </svg>
  </div>
</template>

<style scoped>
.nav-planets {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  height: 100%;
  container-type: inline-size;
  overflow: hidden;
}
.nav-planets, .nav-planets * { pointer-events: none !important; }
.nav-planets div { position: relative; height: 100%; max-width: 350px; }
@media (min-width: 768px) {
  :global(.VPNavBar .VPNavBarSearch) { order: -1; flex-grow: 0; }
}
i {
  position: absolute;
  border-radius: 50%;
  aspect-ratio: 1;
  translate: -50% -50%;
  box-shadow: inset -3px -3px 5px #14133880;
}
.ocean {
  left: 18%; top: 36%; width: 16px;
  --speed: 6;
}
.ocean::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 22%, #baf5ff, #5299e6 50%, #394799);
}
.satellite {
  position: absolute;
  width: 14px;
  offset-path: ellipse(22px 9px at 50% 50%);
  offset-rotate: -23deg;
  offset-distance: 8%;
}
.explorer {
  position: absolute;
  width: 27px;
  left: 74%;
  top: 63%;
  translate: -50% -50%;
  --speed: 13;
}
.ship { position: absolute; top: 13px; left: -40px; width: 34px; }
.ringed {
  left: 51%; top: 57%; width: 23px;
  rotate: -22deg;
  background: linear-gradient(#ffe8b8, #f0b18d 36%, #ffddaa 42%, #cd847d 58%, #e9a080 74%, #985d88);
  --speed: 10;
}
.ringed::before, .ringed::after {
  content: '';
  position: absolute;
  inset: 26% -44%;
  border: 2px solid #dfaa86;
  border-radius: 50%;
}
.ringed::before { clip-path: polygon(0 0, 24% 0, 24% 100%, 76% 100%, 76% 0, 100% 0, 100% 100%, 0 100%); }
.ringed::after { clip-path: inset(50% 0 0); border-color: #f9d2a5; }
.moon {
  left: 89%; top: 25%; width: 11px;
  background: radial-gradient(circle at 30% 25%, #eedfff, #af95f1 56%, #574599);
  --speed: 3;
}
@media (prefers-reduced-motion: no-preference) {
  i, .explorer {
    translate: calc(-50% + var(--shift, 0) * var(--speed) * min(2cqw, 5px)) -50%;
    transition: translate .65s ease-out;
  }
  .satellite { animation: nav-orbit 13s linear infinite; }
  .explorer { animation: nav-float 5s ease-in-out infinite alternate; }
}
@keyframes nav-orbit {
  0% { offset-distance: 0%; z-index: 1; }
  50% { offset-distance: 50%; z-index: 1; }
  50.1% { z-index: -1; }
  100% { offset-distance: 100%; z-index: -1; }
}
@keyframes nav-float {
  from { transform: translateY(-5px) rotate(-17deg); }
  to { transform: translateY(4px) rotate(13deg); }
}
@container (max-width: 219px) {
  .satellite { width: 10px; offset-path: ellipse(15px 8px at 50% 50%); }
  .explorer { width: 20px; left: 80%; --speed: 8; }
  .moon { display: none; }
}
@container (max-width: 175px) {
  .satellite { display: none; }
  .ringed { width: 18px; --speed: 6; }
}
@container (max-width: 134px) {
  .explorer { display: none; }
  .ocean { left: 23%; width: 12px; }
  .ringed { left: 66%; width: 17px; }
}
@container (max-width: 85px) {
  .ocean { display: none; }
  .ringed { left: 50%; --speed: 5; }
}
@container (max-width: 48px) {
  .ringed { display: none; }
}
</style>
