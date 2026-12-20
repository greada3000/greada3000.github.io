import { createContentLoader } from 'vitepress'

// Use the rendered heading IDs so custom anchors and duplicate headings work too.
function text(html) {
  return html.replace(/<a class="header-anchor"[^>]*>.*?<\/a>/gs, '')
    .replace(/<\/(?:p|div|li|td|th|tr|pre|h[1-6])>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '').replace(/&(?:amp|quot|lt|gt|#39|nbsp|#x27);/g,
      entity => ({'&amp;':'&', '&quot;':'"', '&lt;':'<', '&gt;':'>', '&#39;':"'", '&nbsp;':' ', '&#x27;':"'"}[entity]))
    .replace(/\s+/g, ' ').trim()
}
function indexSections(html) {
  const parts = html.split(/(?=<h[2-6] id=")/)
  return parts.map(part => {
    const heading = part.match(/^<h[2-6] id="([^"]+)"[^>]*>(.*?)<\/h[2-6]>/s)
    return {
      hash: heading ? '#' + heading[1] : '',
      heading: heading ? text(heading[2]) : '',
      body: text(part.replace(/^<h1\b.*?<\/h1>/s, ''))
    }
  }).filter(section => section.body)
}

export default createContentLoader('notes/**/*.md', {
  render: true,
  transform(pages) {
    const seen = new Set()
    return pages.map(({ url, frontmatter: f, html }) => {
      const parts = url.slice('/notes/'.length).split('/')
      const file = parts.at(-1)
      if (!file || seen.has(file.toLowerCase())) throw new Error('笔记文件名重复或使用了 index.md，请改名：' + url)
      seen.add(file.toLowerCase())
      return {
        url: '/notes/' + file,
        category: parts.length > 1 ? parts[0] : '未分类',
        title: f.title || file.replace(/\.html$/, ''),
        kind: f.kind || '实践经验',
        passages: indexSections(html),
        summary: f.summary || f.description || '',
        tags: f.tags || [],
        date: String(f.date || '').slice(0, 10)
      }
    }).sort((a, b) => b.date.localeCompare(a.date))
  }
})
