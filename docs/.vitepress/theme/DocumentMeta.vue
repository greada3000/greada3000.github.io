<script setup>
import { useData, withBase } from 'vitepress'
const { frontmatter } = useData()
</script>

<template>
  <div v-if="frontmatter.sourceFile" class="document-meta">
    <div>
      <a :href="withBase('/roadmap.html')">学习资料</a>
      <span class="document-progress">第 {{ frontmatter.segment }} 段 / 共 {{ frontmatter.segmentCount }} 段</span>
    </div>
    <a class="source-download" :href="withBase('/sources/' + encodeURIComponent(frontmatter.sourceFile))" :download="frontmatter.sourceFile">下载 Markdown 原文</a>
  </div>
</template>
