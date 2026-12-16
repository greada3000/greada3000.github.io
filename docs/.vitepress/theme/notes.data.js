import { createContentLoader } from 'vitepress'

export default createContentLoader('notes/**/*.md', {
  includeSrc: true,
  transform(pages) {
    const seen = new Set()
    return pages.map(({ url, frontmatter: f, src }) => {
      const parts = url.slice('/notes/'.length).split('/')
      const file = parts.at(-1)
      if (!file || seen.has(file.toLowerCase())) throw new Error('笔记文件名重复或使用了 index.md，请改名：' + url)
      seen.add(file.toLowerCase())
      return {
        url: '/notes/' + file,
        category: parts.length > 1 ? parts[0] : '未分类',
        title: f.title || src.match(/^# +(.+)$/m)?.[1] || file.replace(/\.html$/, ''),
        summary: f.summary || f.description || '',
        tags: f.tags || [],
        date: String(f.date || '').slice(0, 10)
      }
    }).sort((a, b) => b.date.localeCompare(a.date))
  }
})
