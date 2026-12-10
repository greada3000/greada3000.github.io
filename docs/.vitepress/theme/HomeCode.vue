<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const tokens = [
  { text: 'class', type: 'keyword' },
  { text: ' ' },
  { text: 'Greada', type: 'type' },
  { text: ' {\n    ' },
  { text: '// 不愿群星与风远去\n', type: 'comment' },
  { text: '    ' },
  { text: 'void', type: 'keyword' },
  { text: ' ' },
  { text: 'helloWorld', type: 'method' },
  { text: '() {\n        ' },
  { text: 'System', type: 'type' },
  { text: '.out.' },
  { text: 'println', type: 'method' },
  { text: '(' },
  { text: '"Hello, World!"', type: 'string' },
  { text: ');\n    }\n}\n\n' },
  { text: 'new', type: 'keyword' },
  { text: ' ' },
  { text: 'Greada', type: 'type' },
  { text: '().' },
  { text: 'helloWorld', type: 'method' },
  { text: '();' }
].map(token => ({ ...token, characters: Array.from(token.text) }))
const characters = tokens.flatMap(token => token.characters)
const visibleCharacters = ref(0)
const isTyping = ref(false)
let timer
let motionPreference

const visibleTokens = computed(() => {
  let remaining = visibleCharacters.value
  return tokens.map(token => {
    const text = token.characters.slice(0, Math.max(0, remaining)).join('')
    remaining -= token.characters.length
    return { text, type: token.type }
  })
})

function finishTyping() {
  clearTimeout(timer)
  visibleCharacters.value = characters.length
  isTyping.value = false
}

function typeNextCharacter() {
  visibleCharacters.value++
  if (visibleCharacters.value >= characters.length) {
    finishTyping()
    return
  }
  const delay = characters[visibleCharacters.value - 1] === '\n' ? 160 : 35
  timer = setTimeout(typeNextCharacter, delay)
}

function onMotionChange(event) {
  if (event.matches) finishTyping()
}

onMounted(() => {
  motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (motionPreference.matches) return
  motionPreference.addEventListener('change', onMotionChange)
  isTyping.value = true
  timer = setTimeout(typeNextCharacter, 200)
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  motionPreference?.removeEventListener('change', onMotionChange)
})
</script>

<template>
  <figure class="home-code" aria-label="Java 代码片段：在类外调用 helloWorld 函数">
    <figcaption class="home-code-header">
      <span class="home-code-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>Greada.java</span>
      <span class="home-code-language">Java 片段</span>
    </figcaption>
    <pre class="home-code-body"><code class="home-code-stage" :class="{ 'is-typing': isTyping }"><span class="home-code-source"><span v-for="(token, index) in tokens" :key="index" :class="token.type">{{ token.text }}</span></span><span v-if="isTyping" class="home-code-typed" aria-hidden="true"><span v-for="(token, index) in visibleTokens" :key="index" :class="token.type">{{ token.text }}</span><span class="home-code-cursor"></span></span></code></pre>
  </figure>
</template>

<style scoped>
.home-code {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 440px;
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  background: var(--vp-c-bg-elv);
  box-shadow: 0 16px 48px rgba(24, 24, 40, .1);
}

.home-code-header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
  line-height: 20px;
}

.home-code-dots { display: flex; gap: 6px; }
.home-code-dots i { width: 8px; height: 8px; border-radius: 50%; background: #f58c86; }
.home-code-dots i:nth-child(2) { background: #e9bf6a; }
.home-code-dots i:nth-child(3) { background: #80c7a4; }
.home-code-language { margin-left: auto; }

.home-code-body {
  margin: 0;
  padding: 26px 24px;
  overflow-x: auto;
  text-align: left;
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 14px;
  line-height: 2;
  tab-size: 4;
}

/* The complete source reserves its height and remains available to assistive tools. */
.home-code-stage { position: relative; display: block; width: max-content; min-width: 100%; }
.home-code-source { display: block; }
.is-typing .home-code-source { opacity: 0; }
.home-code-typed { position: absolute; top: 0; left: 0; }
.home-code-cursor {
  display: inline-block;
  width: 2px;
  height: 1.1em;
  margin-left: 2px;
  vertical-align: -.15em;
  background: var(--vp-c-brand-1);
  animation: home-code-blink .8s step-end infinite;
}
@keyframes home-code-blink { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .home-code-cursor { animation: none; }
}

.keyword { color: #7951b0; }
.type { color: #2f6aab; }
.method { color: #29775c; }
.string { color: #925a21; }
.comment { color: var(--vp-c-text-2); }
.dark .keyword { color: #c5b4ff; }
.dark .type { color: #8fbcdf; }
.dark .method { color: #8fd3bb; }
.dark .string { color: #e5c18a; }

@media (max-width: 639px) {
  .home-code-header { padding: 12px 16px; }
  .home-code-body { padding: 22px 16px; font-size: 13px; }
}
</style>
