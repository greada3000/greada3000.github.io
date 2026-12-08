import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = path.join(root, 'docs/.vitepress/dist')
const catalog = JSON.parse(await readFile(path.join(root, 'docs/.vitepress/generated/catalog.json'), 'utf8'))
const merges = JSON.parse(await readFile(path.join(root, 'scripts/document-merges.json'), 'utf8'))
const parser = new MarkdownIt({ html: false })
const codeBlocks = text => parser.parse(text, {}).filter(token => ['fence', 'code_block'].includes(token.type)).map(token => token.content)
const base = process.env.SITE_BASE || '/'
const errors = []
const htmlCache = new Map()
const readHtml = async file => {
  if (!htmlCache.has(file)) htmlCache.set(file, await readFile(file, 'utf8'))
  return htmlCache.get(file)
}
let checked = 0
async function walk(dir) {
  const result = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) result.push(...await walk(file))
    else result.push(file)
  }
  return result
}
for (const doc of catalog) {
  const original = await readFile(path.join(root, 'study', doc.filename), 'utf8')
  assert.equal(await readFile(path.join(dist, 'sources', doc.filename), 'utf8'), original, `原文下载不完整：${doc.filename}`)
  const generatedCode = []
  for (const [index] of doc.segments.entries()) {
    const relative = `study/${doc.slug}/${index === 0 ? 'index' : index + 1}`
    const markdown = await readFile(path.join(root, 'docs', relative + '.md'), 'utf8')
    const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '')
    generatedCode.push(...codeBlocks(body))
    assert.equal(parser.parse(body, {}).filter(token => token.type === 'heading_open' && token.tag === 'h1').length, 1, `一级标题重复：${relative}`)
    const html = await readFile(path.join(dist, relative + '.html'), 'utf8')
    assert.ok(html.includes('document-meta'), `缺少文档导航：${relative}`)
    for (const [id, page] of Object.entries(doc.headingPages)) {
      if (page === index + 1) assert.ok(html.includes(`id="${id}"`), `旧标题锚点丢失：${relative}#${id}`)
    }
    if (codeBlocks(markdown).length) assert.ok(html.includes('class="copy"'), `缺少代码复制：${relative}`)
  }
  assert.deepEqual(generatedCode, codeBlocks(original.replace(/\r\n/g, '\n')), `分段损坏代码块：${doc.filename}`)
}
assert.deepEqual(
  (await readdir(path.join(dist, 'sources'))).filter(name => name.endsWith('.md')).sort(),
  catalog.map(doc => doc.filename).sort(),
  '下载目录残留已删除的原文，或缺少当前原文',
)
for (const merge of merges) {
  assert.ok(!catalog.some(doc => doc.filename === merge.filename), `重复目录项：${merge.filename}`)
  const target = catalog.find(doc => doc.filename === merge.target)
  assert.ok(target, `缺少合并目标：${merge.target}`)
  for (let page = 1; page <= merge.segmentCount; page++) {
    const html = await readHtml(path.join(dist, 'study', merge.slug, page === 1 ? 'index.html' : `${page}.html`))
    assert.ok(html.includes('文档已合并') && html.includes(target.link), `旧分段入口失效：${merge.slug}/${page}`)
  }
}
for (const file of await walk(dist)) {
  if (!file.endsWith('.html')) continue
  checked++
  const html = await readHtml(file)
  for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const raw = match[1].replace(/&amp;/g, '&')
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)) continue
    const href = raw.split(/[?#]/)[0]
    const fragment = raw.includes('#') ? raw.slice(raw.indexOf('#') + 1) : ''
    let target
    try {
      const decoded = decodeURIComponent(href)
      if (decoded.startsWith('/') && !decoded.startsWith(base)) { errors.push(`${path.relative(dist, file)}: 错误部署路径 ${href}`); continue }
      target = !decoded ? file : decoded.startsWith('/') ? path.join(dist, decoded.slice(base.length)) : path.resolve(path.dirname(file), decoded)
      if (!path.extname(target)) target = path.join(target, 'index.html')
      await stat(target)
      if (fragment && target.endsWith('.html')) {
        const id = decodeURIComponent(fragment)
        assert.ok((await readHtml(target)).includes(`id="${id}"`), `标题锚点不存在：${raw}`)
      }
    } catch { errors.push(`${path.relative(dist, file)}: 链接不存在 ${href}`) }
  }
}
assert.deepEqual(errors, [], `静态资源或页面链接无效（${errors.length}）`)
console.log(`验证通过：${catalog.length} 份原文、全部分段代码块完整，${checked} 个静态页面的链接与资源有效。`)
