import { createContentLoader } from 'vitepress'

export default createContentLoader('notes/*.md', {
  transform(pages) {
    return pages.map(({url,frontmatter:f}) => ({
      url, title:f.title, category:f.category || '建站笔记', summary:f.summary||f.description, tags:f.tags||[], date:String(f.date||'').slice(0,10)
    })).sort((a,b)=>b.date.localeCompare(a.date))
  }
})
