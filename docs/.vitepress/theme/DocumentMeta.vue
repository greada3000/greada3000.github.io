<script setup>
import { useData, withBase } from 'vitepress'
const { frontmatter } = useData()
</script>

<template>
  <div v-if="frontmatter.sourceFile" class="document-meta">
    <div v-if="frontmatter.segment" class="document-meta-main">
      <a
        v-if="frontmatter.prev?.link"
        class="document-prev"
        :href="withBase(frontmatter.prev.link)"
        :aria-label="frontmatter.prev.text"
        :title="frontmatter.prev.text"
        rel="prev"
      ><span aria-hidden="true">← </span>上一段</a>
      <span class="document-progress">第 {{ frontmatter.segment }} 段 / 共 {{ frontmatter.segmentCount }} 段</span>
    </div>
    <a class="source-download" :href="withBase('/sources/' + encodeURIComponent(frontmatter.sourceFile).replaceAll('%2B', '+'))" :download="frontmatter.sourceFile">下载 Markdown 原文</a>
  </div>
</template>
