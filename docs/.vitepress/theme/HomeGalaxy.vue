<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'

const sky = ref(null)
const stream = ref(null)
const meteor = ref(null)
const lines = ref('')
const revealed = ref(false)
let hideTimer
let dispose
function terminal() {
  window.dispatchEvent(new Event('greada-terminal'))
}

function reveal() {
  clearTimeout(hideTimer)
  revealed.value = !revealed.value
  if (revealed.value) hideTimer = setTimeout(() => { revealed.value = false }, 4500)
}

onMounted(() => {
  const canvas = sky.value
  const ctx = canvas.getContext('2d')
  const flow = stream.value.getContext('2d')
  if (!ctx || !flow) return

  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const orbit = canvas.parentElement
  const stars = [...orbit.querySelectorAll('i')]
  const home = orbit.closest('.VPHome')
  function ripple(event) {
    if (motion.matches || event.target.closest('a,button,pre,code')) return
    const rect = home.getBoundingClientRect()
    for (let i = 0; i < 16; i++) {
      const dot = document.createElement('span')
      dot.style.cssText = 'position:absolute;pointer-events:none;width:3px;height:3px;background:#8bbaff;border-radius:50%;left:' +
        (event.clientX - rect.left) + 'px;top:' + (event.clientY - rect.top) + 'px'
      home.append(dot)
      const angle = i * Math.PI / 8
      const radius = 28 + Math.random() * 47
      const flight = dot.animate([{opacity:1,transform:'translate(0,0)'},{opacity:0,transform:
        'translate(' + Math.cos(angle)*radius + 'px,' + Math.sin(angle)*radius + 'px) scale(.2)'}],
        {duration:850,easing:'ease-out'})
      flight.onfinish = () => dot.remove()
    }
  }
  home.addEventListener('click', ripple)
  let meteorTimer
  let flight
  function scheduleMeteor() {
    meteorTimer = setTimeout(() => {
      const start = 38 + Math.random() * 58
      meteor.value.style.left = start + '%'
      meteor.value.style.top = -(30 + Math.random() * 80) + 'px'
      const angle = -Math.atan2(180, innerWidth * .34)
      flight = meteor.value.animate([
        { opacity: 0, transform: 'rotate(' + angle + 'rad)' },
        { opacity: 1, offset: .32 },
        { opacity: 0, transform: 'translate(-34vw, 180px) rotate(' + angle + 'rad)' },
      ], { duration: 1500, easing: 'ease-in' })
      scheduleMeteor()
    }, 8000 + Math.random() * 12000)
  }
  let visible = true
  let frame = 0
  let last = 0
  const flowSpeed = 0.25
  let time = 0
  let particles = []

  function drawFlow() {
    const { width, height } = flow.canvas
    flow.clearRect(0, 0, width, height)
    flow.fillStyle = '#e1f6ff'
    for (const p of particles) {
      // Wrap where the arc fades out, keeping the central star stationary.
      const u = (p.start + time * p.speed) % 2 - 1
      const x = (u + 1) * width / 2
      const wave = Math.sin(u * 10 - time * .9 + p.phase)
      const y = height * (.27 + .32 * u * u + p.offset + .022 * wave)
      flow.globalAlpha = (1 - u ** 4) * (.72 + .26 * wave)
      flow.fillRect(x, y, p.size, p.size)
    }
  }

  function animate(now) {
    if (last && now-last < 30) {
      frame = requestAnimationFrame(animate)
      return
    }
    if (last) time += Math.min(now - last, 64) / 1000 * flowSpeed
    last = now
    drawFlow()
    frame = requestAnimationFrame(animate)
  }

  function paint() {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const scale = Math.min(devicePixelRatio, 2)
    canvas.width = w * scale
    canvas.height = h * scale
    flow.canvas.width = canvas.width
    flow.canvas.height = canvas.height
    ctx.scale(scale, scale)
    let seed = 413
    function random() {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }

    function glow(x, y, radius, color) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
      g.addColorStop(0, color)
      g.addColorStop(1, color.slice(0, 7) + '00')
      ctx.fillStyle = g
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }

    const apex = h * .27
    const colors = ['#a2d8ff', '#ffffff', '#629dfb', '#eefaff', '#ffdbb9']
    // A thin luminous rim with a broader, increasingly diffuse foreground.
    for (let i = 0; i < Math.min(22000, w * 13); i++) {
      const u = random() * 2 - 1
      const depth = random()
      const x = (u + 1) * w / 2
      const y = apex + h * (.32 * u * u + .56 * depth ** 2.6
        + (random() + random() - 1) * .09 + .012 * Math.sin(u * 33))
      ctx.globalAlpha = (.58 + random() * .42) * (1 - depth * .72) * (1 - u ** 4)
      const r = .45 + random() ** 6 * 1.7
      if (i % 93 === 0) glow(x, y, 16 + random() * 32, '#418cfb42')
      if (i % 52 === 0) glow(x, y, 5, '#69caff')
      ctx.fillStyle = colors[Math.floor(random() * colors.length)]
      ctx.fillRect(x, y, r, r)
    }
    particles = Array.from({ length: Math.min(3600, Math.floor(w * 2.5)) }, () => {
      const depth = random()
      return {
        start: random() * 2,
        speed: (.037 + depth * .11) * Math.min(1.4, 1200 / w),
        offset: .32 * depth ** 2 + (random() + random() - 1) * .085,
        phase: depth * 7,
        size: scale * (.55 + depth * .5 + random() ** 5 * 1.35),
      }
    })
    drawFlow()
  }

  function follow(event) {
    if (event.pointerType === 'mouse' && !motion.matches) {
      const card = event.target.closest('.VPFeature, .home-code')
      if (card) {
        const rect = card.getBoundingClientRect()
        card.style.setProperty('--spot-x', event.clientX - rect.left + 'px')
        card.style.setProperty('--spot-y', event.clientY - rect.top + 'px')
      }
      const rect = orbit.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      if (y >= 0 && y <= rect.height && !card && !revealed.value) {
        const nearby = stars.map(star => {
          const sx = parseFloat(star.style.left) * rect.width / 100
          const sy = parseFloat(star.style.top) * rect.height / 100
          return { sx, sy, distance: Math.hypot(sx - x, sy - y) }
        }).filter(p => p.distance < 125).sort((a, b) => a.distance - b.distance)
        lines.value = nearby.slice(0, 6).sort((a, b) => a.sx - b.sx)
          .map(p => p.sx + ',' + p.sy).join(' ')
      } else clearLines()
      const target = (event.clientX / innerWidth - .5) * 24
      canvas.style.translate = target + 'px 0'
      flow.canvas.style.translate = target * 1.5 + 'px 0'
    }
  }

  function clearLines() {
    lines.value = ''
  }

  function update() {
    const paused = !visible || document.hidden || motion.matches
    canvas.parentElement.classList.toggle('paused', paused)
    if (motion.matches) canvas.style.translate = flow.canvas.style.translate = 'none'
    if (paused) {
      clearLines()
      clearTimeout(meteorTimer)
      flight?.cancel()
      cancelAnimationFrame(frame)
      frame = last = 0
    } else if (!frame) {
      scheduleMeteor()
      frame = requestAnimationFrame(animate)
    }
  }

  const resize = new ResizeObserver(paint)
  resize.observe(canvas)
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    update()
  })
  observer.observe(canvas)
  window.addEventListener('pointermove', follow)
  document.addEventListener('pointerleave', clearLines)
  window.addEventListener('scroll', clearLines)
  motion.addEventListener('change', update)
  document.addEventListener('visibilitychange', update)
  update()
  dispose = () => {
    home.removeEventListener('click', ripple)
    clearTimeout(meteorTimer)
    flight?.cancel()
    cancelAnimationFrame(frame)
    resize.disconnect()
    observer.disconnect()
    window.removeEventListener('pointermove', follow)
    document.removeEventListener('pointerleave', clearLines)
    window.removeEventListener('scroll', clearLines)
    motion.removeEventListener('change', update)
    document.removeEventListener('visibilitychange', update)
  }
})
onBeforeUnmount(() => {
  clearTimeout(hideTimer)
  dispose?.()
})

function star(i) {
  const u = ((i * .618034) % 1) * 2 - 1
  const depth = (i * .41421) % 1
  const size = 1 + (i % 5) * .64
  return {
    left: (50 + u * 49) + '%',
    top: (27 + 32 * u * u + depth * 48 - 12) + '%',
    width: size + 'px',
    color: i % 6 ? '#94ceff' : '#ffd3aa',
    animationDelay: -depth * 6 + 's',
    animationDuration: (2.5 + i % 4) + 's'
  }
}
</script>

<template>
  <div class="galaxy" :class="{ revealed }">
    <div class="orbit" aria-hidden="true">
      <span ref="meteor" class="meteor" />
      <canvas ref="sky" />
      <canvas ref="stream" />
      <svg width="100%" height="100%"><polyline :points="lines" /></svg>
      <i v-for="i in 88" :key="i" :style="star(i)" />
    </div>
    <button type="button" aria-label="点亮主星" :aria-expanded="revealed" @click="reveal"><b /></button>
    <div class="motto" role="status">{{ revealed ? '不愿群星与风远去' : '' }}</div>
    <nav v-if="!revealed" class="shortcuts" aria-label="星空探索">
      <a :href="withBase('/atlas.html')">✦ 学习星图</a>
      <a :href="withBase('/tools.html')">开发工具箱</a>
      <button title="Alt + G" @click="terminal">〉_ 终端</button>
    </nav>
  </div>
</template>

<style scoped>
:global(.home-page .VPHome) {
  position: relative;
  isolation: isolate;
  overflow: clip;
  margin-bottom: 0;
  padding-bottom: 96px;
  background: linear-gradient(#fff, #edf4ff 33%, #acc6ed 64%, #f7faff 90%, white);
}
:global(.dark .home-page .VPHome) {
  background: linear-gradient(#141824, #060f21 32%, #030916 68%, #141824);
}
:global(.home-page .VPHome::before) {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  background: radial-gradient(circle at 32px 47px, #91caffaa .8px, transparent 1.5px) 0 0 / 197px 169px,
    radial-gradient(circle at 112px 16px, #a1c6ff88 .6px, transparent 1px) 0 0 / 131px 119px,
    radial-gradient(circle at 67px 92px, #fff9 .7px, transparent 1.4px) 0 0 / 253px 191px;
  opacity: .65;
}
.galaxy {
  position: relative;
  --apex: -43.2px;
  height: clamp(96px, 9vw, 148px);
  pointer-events: none;
}
.meteor {
  position: absolute;
  width: clamp(88px, 13vw, 230px);
  height: 2px;
  opacity: 0;
  background: linear-gradient(90deg, white, #8dcaff99 23%, transparent);
  filter: drop-shadow(0 0 4px #87ccff);
  transform-origin: left;
}
.meteor::before {
  content: '';
  position: absolute;
  top: -1px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 0 9px 2px #bfeaff;
}
svg { position: absolute; fill: none; stroke: #b4deffb3; }
.orbit { transition: opacity .65s; }
.revealed .orbit { opacity: .22; }
.shortcuts {
  display:flex;gap:8px;position:absolute;bottom:20px;left:50%;translate:-50% 0;
  pointer-events:auto;white-space:nowrap;
}
.shortcuts :is(a,button) {
  font-size:13px;line-height:22px;padding:6px 14px;border-radius:18px;
  background:color-mix(in srgb,var(--vp-c-bg) 83%,transparent);border:1px solid #8cabdf70;
  backdrop-filter:blur(6px);color:var(--vp-c-brand-1);
}
.shortcuts :is(a,button):hover { border-color:var(--vp-c-brand-1);translate:0 -2px; }
@media(max-width:640px){.shortcuts :is(a,button){padding:5px 9px}}
.galaxy > button, .motto {
  position: absolute;
  left: 50%;
  top: var(--apex);
  translate: -50% -50%;
}
.galaxy > button {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  pointer-events: auto;
  cursor: pointer;
  transition: scale .3s;
}
.galaxy > button:hover, .galaxy > button:focus-visible, .revealed button { scale: 1.25; }
.motto {
  margin-top: 69px;
  letter-spacing: .32em;
  font-size: clamp(18px, 2vw, 26px);
  font-family: 'Songti SC', SimSun, serif;
  white-space: nowrap;
  opacity: 0;
  text-shadow: 0 0 16px #68baff;
}
.revealed .motto { opacity: 1; transition: opacity .7s; }
.orbit {
  position: relative;
  z-index: -1;
  height: 440px;
  top: -162px;
  background: radial-gradient(ellipse 52% 45% at 50% 44%, #2964b968, transparent);
}
canvas {
  position: absolute;
  width: 110%;
  left: -5%;
  height: 100%;
  transition: translate 1.4s ease-out;
}
i, b {
  position: absolute;
  aspect-ratio: 1;
  border-radius: 50%;
  background: white;
  box-shadow: 0 0 4px 1px currentColor, 0 0 12px 3px currentColor;
  animation: pulse ease-in-out infinite alternate;
}
b {
  top: 50%;
  left: 50%;
  width: 10px;
  translate: -50% -50%;
  color: #93deff;
  animation: shine 3s ease-in-out infinite alternate;
  box-shadow: 0 0 10px 4px white, 0 0 26px 10px #71d5ff, 0 0 65px 30px #319fff99;
}
b::before, b::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  translate: -50% -50%;
  width: 148px;
  height: 3px;
  background: linear-gradient(90deg, transparent, white, transparent);
  clip-path: polygon(0 50%, 50% 0, 100% 50%, 50% 100%);
}
b::after { rotate: 90deg; width: 112px; }
.paused > * { animation-play-state: paused; }
@keyframes shine {
  from { opacity: .82; }
  to { opacity: 1; transform: scale(1.14); }
}
@keyframes pulse {
  from { opacity: .42; transform: scale(.72); }
  to { opacity: 1; transform: scale(1.08); }
}
@media (max-width: 639px) {
  .galaxy { --apex: -5.6px; }
  .orbit { height: 320px; top: -92px; }
  i:nth-of-type(even) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .orbit, .orbit > *, b, button, .revealed .motto { animation: none; transition: none; }
}
</style>
