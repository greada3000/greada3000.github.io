<script setup>
import { movedNotes, resourceLink } from './movedNotes'
import { agentUnits, agentLink } from './agentMerge'
import { onMounted, ref } from "vue";
import { useData, withBase } from "vitepress";
import catalog from "../generated/catalog.json";
const { frontmatter } = useData();
const message = ref("正在打开文档…");
onMounted(() => {
  if (!frontmatter.value.legacyReader) return;
  const params = new URLSearchParams(location.search);
  const requestedName = params.get("doc");
  const doc = catalog.find((item) => item.filename === requestedName);
  if (!doc) {
    const unit = agentUnits.find(item => item.filename === requestedName)
    if (unit) {
      const segment = Number(params.get('segment'))
      const page = unit.start + (Number.isInteger(segment) && segment >= 1 && segment <= 4 ? segment - 1 : 0)
      const merged = catalog.find(item => item.slug === 'agent-lab')
      let id = ''
      try { id = decodeURIComponent(location.hash.slice(1)) } catch {}
      location.replace(withBase(agentLink(merged.headingPages[id] || page)) + location.hash)
      return
    }
    const note = movedNotes.find(item => item.filename === requestedName)
    if (note) {
      const hash = location.hash || note.anchors[Number(params.get("segment")) - 1] || ""
      location.replace(withBase(resourceLink(note.slug)) + hash)
      return
    }
    message.value = "未找到这份文档，请从学习资料中重新选择。";
    return;
  }
  let id = "";
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    /* Ignore invalid legacy fragments. */
  }
  const requested = Number(params.get("segment"));
  const page =
    doc.headingPages[id] ??
    (Number.isInteger(requested) &&
    requested >= 1 &&
    requested <= doc.segments.length
      ? requested
      : 1);
  location.replace(
    withBase(doc.segments[page - 1].link) +
      (doc.headingPages[id] ? location.hash : ""),
  );
});
</script>

<template>
  <div v-if="frontmatter.legacyReader" role="status" class="legacy-reader">
    <p>{{ message }}</p>
    <a :href="withBase('/roadmap.html')">浏览学习资料</a>
  </div>
</template>
