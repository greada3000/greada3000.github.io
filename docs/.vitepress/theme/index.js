import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import DocumentMeta from './DocumentMeta.vue'
import LegacyReader from './LegacyReader.vue'
import HomeCode from './HomeCode.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, {
    'home-hero-image': () => h(HomeCode),
    'doc-before': () => h(DocumentMeta),
    'doc-top': () => h(LegacyReader),
  }),
}
