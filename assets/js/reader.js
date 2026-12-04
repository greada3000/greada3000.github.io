const title = document.querySelector('#document-title')
const status = document.querySelector('#reader-status')
const download = document.querySelector('#source-download')
const article = document.querySelector('#document-body')
const outline = document.querySelector('#reader-outline')
const outlineLinks = document.querySelector('#outline-links')
const segmentMenu = document.querySelector('#reader-segments')
const segmentLinks = document.querySelector('#segment-links')
const progress = document.querySelector('#segment-progress')
const pagination = document.querySelector('#reader-pagination')
const previous = document.querySelector('#previous-segment')
const next = document.querySelector('#next-segment')

function splitDocument(tokens) {
  const segments = []
  const headingPages = new Map()
  const usedIds = new Set([...document.querySelectorAll('[id]')].map(element => element.id))
  let sectionTitle = '开篇'
  let start = 0
  let firstLine = tokens[0]?.map?.[0] ?? 0
  let segment = { label: sectionTitle, headings: [] }

  for (const [index, token] of tokens.entries()) {
    const heading = token.type === 'heading_open'
    const chapter = heading && /^h[12]$/.test(token.tag)
    const label = heading ? tokens[index + 1].content : ''
    const topLevelBlock = token.level === 0 && token.nesting !== -1 && token.map
    const lines = topLevelBlock ? token.map[0] - firstLine : 0

    // Keep lists, tables, and code blocks intact. Prefer a nearby chapter boundary.
    if (index > start && ((chapter && lines >= 120) || lines >= 240)) {
      segments.push({ ...segment, tokens: tokens.slice(start, index) })
      start = index
      firstLine = token.map[0]
      segment = { label: heading ? label : sectionTitle + '（续）', headings: [] }
    }

    if (!heading) continue
    if (chapter) sectionTitle = label
    if (index === start) segment.label = label
    if (token.tag === 'h1') {
      token.tag = 'h2'
      tokens[index + 2].tag = 'h2'
    }

    const slug = label.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-') || 'section'
    let id = slug
    for (let suffix = 1; usedIds.has(id); suffix++) id = `${slug}-${suffix}`
    usedIds.add(id)
    token.attrSet('id', id)
    headingPages.set(id, segments.length + 1)
    if (/^h[23]$/.test(token.tag)) segment.headings.push({ id, label, nested: token.tag === 'h3' })
  }

  segments.push({ ...segment, tokens: tokens.slice(start) })
  return { segments, headingPages }
}

function segmentUrl(page, heading = '') {
  const url = new URL(location.href)
  url.searchParams.set('segment', page)
  url.hash = heading ? encodeURIComponent(heading) : ''
  return url.href
}

function appendLink(list, label, href) {
  const item = document.createElement('li')
  const link = document.createElement('a')
  link.textContent = label
  link.href = href
  item.append(link)
  list.append(item)
  return { item, link }
}

function showNavigation(segments, page) {
  for (const [index, segment] of segments.entries()) {
    const number = index + 1
    const { link } = appendLink(segmentLinks, segment.label, segmentUrl(number))
    if (number === page) link.setAttribute('aria-current', 'page')
  }
  for (const { id, label, nested } of segments[page - 1].headings) {
    const { item } = appendLink(outlineLinks, label, '#' + encodeURIComponent(id))
    item.classList.toggle('toc-subheading', nested)
  }
  outline.hidden = outlineLinks.childElementCount === 0
  if (matchMedia('(max-width: 900px)').matches) {
    outline.open = false
    segmentMenu.open = false
  }

  if (segments.length === 1) return
  segmentMenu.hidden = false
  progress.textContent = `第 ${page} 段 / 共 ${segments.length} 段 · ${segments[page - 1].label}`
  progress.hidden = false
  previous.hidden = page === 1
  next.hidden = page === segments.length
  if (!previous.hidden) previous.href = segmentUrl(page - 1)
  if (!next.hidden) next.href = segmentUrl(page + 1)
  pagination.hidden = false
}

async function loadDocument() {
  const params = new URLSearchParams(location.search)
  const filename = params.get('doc')
  if (!filename || !/^[^/\\:\u0000-\u001f]+\.md$/i.test(filename)) {
    status.textContent = '请从学习资料列表选择一份文档。'
    return
  }

  const source = new URL('study/' + encodeURIComponent(filename), location.href)
  try {
    const response = await fetch(source)
    if (!response.ok) throw new Error('Markdown document unavailable')
    const markdown = await response.text()
    download.href = source.href
    download.download = filename
    download.hidden = false

    const parser = window.markdownit({
      html: false,
      highlight(code, language) {
        const highlighter = window.hljs
        if (!language || !highlighter?.getLanguage(language)) return ''
        return '<pre><code class="hljs">' +
          highlighter.highlight(code, { language, ignoreIllegals: true }).value +
          '</code></pre>'
      },
    })
    const environment = {}
    const tokens = parser.parse(markdown, environment)
    title.textContent = tokens[0]?.tag === 'h1' ? tokens.splice(0, 3)[1].content : filename.slice(0, -3)
    document.querySelector('#reader-title').textContent = title.textContent
    document.title = title.textContent + ' · Greada'

    const { segments, headingPages } = splitDocument(tokens)
    const hash = new URLSearchParams('id=' + location.hash.slice(1)).get('id')
    const requested = Number(params.get('segment'))
    const page = headingPages.get(hash) ??
      (Number.isInteger(requested) && requested >= 1 && requested <= segments.length ? requested : 1)

    article.innerHTML = parser.renderer.render(segments[page - 1].tokens, parser.options, environment)
    if (hash && headingPages.has(hash) && params.get('segment') !== String(page)) {
      history.replaceState(null, '', segmentUrl(page, hash))
    }

    for (const element of article.querySelectorAll('img[src], a[href]')) {
      const attr = element.matches('img') ? 'src' : 'href'
      const value = element.getAttribute(attr)
      if (!value) continue
      if (!value.startsWith('#')) {
        element.setAttribute(attr, new URL(value, source).href)
        continue
      }
      const id = new URLSearchParams('id=' + value.slice(1)).get('id')
      const target = headingPages.get(id)
      if (target && target !== page) element.setAttribute(attr, segmentUrl(target, id))
    }

    showNavigation(segments, page)
    article.hidden = false
    status.hidden = true
    if (hash) document.getElementById(hash)?.scrollIntoView()
  } catch {
    status.textContent = download.hidden
      ? '无法读取这份文档。请返回学习资料列表后重试。'
      : '正文暂时无法显示。你仍可下载 Markdown 原文。'
  }
}

loadDocument()
