<script setup>
import { onMounted, ref } from 'vue'
import { useData, withBase } from 'vitepress'
import catalog from '../generated/catalog.json'
import merges from '../../../scripts/document-merges.json'
const { frontmatter } = useData()
const message = ref('正在打开文档…')
onMounted(() => {
  const mergedTarget = frontmatter.value.mergedDocument
  if (!frontmatter.value.legacyReader && !mergedTarget) return
  const params = new URLSearchParams(location.search)
  const requestedName = params.get('doc')
  const alias = merges.find(item => item.filename === requestedName)
  const doc = catalog.find(item => item.filename === (mergedTarget || alias?.target || requestedName))
  if (!doc) { message.value = '未找到这份文档，请从学习资料中重新选择。'; return }
  let id = ''
  try { id = decodeURIComponent(location.hash.slice(1)) } catch { /* Ignore invalid legacy fragments. */ }
  const requested = Number(params.get('segment'))
  // After a merge, old segment numbers do not describe the new document's sections.
  const page = doc.headingPages[id] ?? (!mergedTarget && !alias && Number.isInteger(requested) && requested >= 1 && requested <= doc.segments.length ? requested : 1)
  location.replace(withBase(doc.segments[page - 1].link) + (doc.headingPages[id] ? location.hash : ''))
})
</script>

<template>
  <div v-if="frontmatter.legacyReader" role="status" class="legacy-reader">
    <p>{{ message }}</p>
    <a :href="withBase('/roadmap.html')">浏览学习资料</a>
  </div>
</template>
