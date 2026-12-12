import { createContentLoader } from 'vitepress'

export default createContentLoader('notes/*.md', {
  transform(pages) {
    return pages.map(({url,frontmatter:f}) => ({
      url, title:f.title, summary:f.summary||f.description, tags:f.tags||[], date:String(f.date||'').slice(0,10)
    })).sort((a,b)=>b.date.localeCompare(a.date))
  }
})
