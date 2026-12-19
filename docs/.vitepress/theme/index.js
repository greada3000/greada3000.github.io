import DefaultTheme from 'vitepress/theme'
import { h, provide, defineAsyncComponent } from 'vue'
import { useData } from 'vitepress'
import DocumentMeta from './DocumentMeta.vue'
import LegacyReader from './LegacyReader.vue'
import HomeCode from './HomeCode.vue'
import HomeGalaxy from './HomeGalaxy.vue'
import NavPlanets from './NavPlanets.vue'
import './custom.css'
import Reader from './Reader.vue'
import Library from './Library.vue'
import CardPreview from './CardPreview.vue'
import Orbit from './Orbit.vue'
import Extras from './Extras.vue'
import Lost from './Lost.vue'
import './reader.css'
import './workspace.css'
import Terminal from './Terminal.vue'

const panels = {
  'lab.md': defineAsyncComponent(() => import('./Lab.vue')),
  'about.md': Orbit,
  'atlas.md': defineAsyncComponent(() => import('./Atlas.vue')),
  'tools.md': defineAsyncComponent(() => import('./Tools.vue')),
  'notes.md': defineAsyncComponent(() => import('./Notes.vue')),
}

export default {
  extends: DefaultTheme,
  Layout: {
    setup() {
      const { isDark, frontmatter, page } = useData()
      provide('toggle-appearance', event => {
        const toggle = () => { isDark.value = !isDark.value }
        if (!document.startViewTransition ||
            matchMedia('(prefers-reduced-motion: reduce)').matches) {
          toggle()
          return
        }
        const rect = event.currentTarget.getBoundingClientRect()
        const x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        const root = document.documentElement
        root.style.setProperty('--reveal-origin', x + 'px ' + y + 'px')
        document.startViewTransition(toggle)
      })
      return () => h(DefaultTheme.Layout, null, {
        'nav-bar-content-before': () => h(NavPlanets),
        'home-hero-image': () => h(HomeCode),
        'home-hero-after': () => h(HomeGalaxy),
        'doc-before': () => frontmatter.value.sourceFile
          ? [h(DocumentMeta), frontmatter.value.segment && h(Reader, { key: page.value.relativePath })]
          : page.value.relativePath === 'roadmap.md' ? h(Library) : null,
        'doc-after': () => {
          const panel = Object.hasOwn(panels, page.value.relativePath) && panels[page.value.relativePath]
          return panel ? h(panel) : null
        },
        'layout-bottom': () => [h(Extras), h(Terminal),
          ['roadmap.md', 'notes.md'].includes(page.value.relativePath) && h(CardPreview, { key: page.value.relativePath })],
        'not-found': () => h(Lost),
        'doc-top': () => page.value.relativePath === 'notes.md'
          ? h('div', { id: 'notes-filter-slot' }) : h(LegacyReader),
      })
    }
  },
}
