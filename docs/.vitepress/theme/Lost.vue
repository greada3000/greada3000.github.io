<script setup>
import { withBase } from 'vitepress'
</script>
<template>
  <main class="lost">
    <div aria-hidden="true">✦　·　✧　　✦</div>
    <h1>404</h1>
    <p>没有找到这个页面，可以回到学习资料继续阅读。</p>
    <a :href="withBase('/')">返回主页</a>
    <a :href="withBase('/roadmap.html')">学习资料</a>
  </main>
</template>
<style scoped>
.lost {
  text-align: center;
  padding: 17vh 16px;
  min-height: 74vh;
  background: radial-gradient(circle at 21px 43px,#afcfff 1px,transparent 1.5px) 0 0/131px 109px,
    radial-gradient(circle at 60px 10px,#c3beff 1px,transparent 2px) 0 0/209px 157px,
    radial-gradient(ellipse at bottom, #384178, #070f21 65%);
  color: #ebf5ff;
}
h1 { font-size: 112px; line-height: 1.35; text-shadow: 0 0 40px #75cfff88; }
a { display: inline-block; padding: 9px 18px; border: 1px solid #abbafc88; border-radius: 24px; margin: 28px 6px; background: #969bff22; }
a:hover { background: #969bff55; }
</style>
