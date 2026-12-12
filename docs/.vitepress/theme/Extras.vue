<script setup>
import { onMounted, onBeforeUnmount, ref } from 'vue'
const preview = ref(null)
const image = ref({})
function show(event) {
  const target = event.target
  if (!target.matches('.vp-doc img') || target.closest('a')) return
  image.value = { src: target.currentSrc, alt: target.alt }
  preview.value.showModal()
}
onMounted(() => document.addEventListener('click', show))
onBeforeUnmount(() => document.removeEventListener('click', show))
</script>

<template>
  <dialog ref="preview" aria-label="图片预览" class="image-preview" @click="preview.close()">
    <img v-if="image.src" v-bind="image" />
    <button>关闭 ×</button>
  </dialog>
</template>
