import catalog from '../generated/catalog.json'
import { agentUnits, agentLink } from './agentMerge.js'

export const books = catalog
export const prefix = 'greada.reader.v1.'
export function load(key, fallback = {}) {
  try { return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback }
  catch { return fallback }
}
export function save(key, value) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value))
    return true
  } catch { return false }
}

export function progress(book, record) {
  const total = book.segments.reduce((n, _, i) => n + (record.pages?.[i + 1]?.best || 0), 0)
  return total === book.segments.length * 100 ? 100 : Math.min(99, Math.round(total / book.segments.length))
}

// Keep the originals intact. Only seed the merged record once, so removed
// bookmarks are not restored on the next visit.
function migrateAgentReading() {
  const links = new Map()
  const record = { pages: {}, favorites: [], marks: [] }
  const existing = load('agent-lab', null)
  let found = false
  for (const { slug, start } of agentUnits) {
    for (let i = 0; i < 4; i++) {
      links.set('/study/' + slug + '/' + (i ? (i + 1) + '.html' : ''), start + i)
    }
    if (existing) continue
    const old = load(slug, null)
    if (!old) continue
    found = true
    for (let i = 0; i < 4; i++) {
      if (old.pages?.[i + 1]) record.pages[start + i] = old.pages[i + 1]
    }
    if (old.at && (!record.at || old.at > record.at)) {
      record.at = old.at
      record.last = start + (old.last || 1) - 1
    }
    for (const key of ['favorites', 'marks']) {
      for (const item of old[key] || []) {
        const path = item.link.split(/[?#]/)[0]
        const page = links.get(path)
        if (!page) continue
        const link = agentLink(page) + item.link.slice(path.length)
        const label = item.label === '整份文档' ? books.find(b => b.slug === 'agent-lab').segments[start - 1].label
          : item.label.replace(/第 \d+ 段/, '第 ' + page + ' 段')
        record[key].push({ ...item, link, label })
      }
    }
  }
  if (found) save('agent-lab', record)
  const notes = load('annotations', [])
  if (notes.some(n => links.has(n.link))) {
    save('annotations', notes.map(n => {
      const page = links.get(n.link)
      // One introductory paragraph was added to each unit's opening page.
      return page ? { ...n, link: agentLink(page), index: n.index + (page % 4 === 1 ? 1 : 0) } : n
    }))
  }
}
if (typeof window !== 'undefined') migrateAgentReading()
