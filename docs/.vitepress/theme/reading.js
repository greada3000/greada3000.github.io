import catalog from '../generated/catalog.json'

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
