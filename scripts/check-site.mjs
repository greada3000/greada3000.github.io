import { movedNotes } from '../docs/.vitepress/theme/movedNotes.js'
import { agentUnits, agentLink } from '../docs/.vitepress/theme/agentMerge.js'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { listContent } from './content-folders.mjs'
import { stagesFor } from '../docs/.vitepress/courseStages.js'
import { tracks } from '../docs/.vitepress/theme/learningPaths.js'
import MarkdownIt from 'markdown-it'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = path.join(root, 'docs/.vitepress/dist')
const catalog = JSON.parse(await readFile(path.join(root, 'docs/.vitepress/generated/catalog.json'), 'utf8'))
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
const studyFiles = listContent(path.join(root, 'study'))
const available = new Set(catalog.map(course => course.slug))
assert.equal(new Set(tracks.map(track => track.id)).size, tracks.length, '学习方向标识重复')
for (const track of tracks) {
  const selected = new Set()
  for (const stage of track.stages) {
    assert.ok(stage.slugs.length && stage.outcome, '学习阶段缺少课程或目标')
    for (const slug of stage.slugs) {
      assert.ok(available.has(slug), `学习方向「${track.name}」引用了不存在的资料：${slug}`)
      assert.ok(!selected.has(slug), `学习方向「${track.name}」重复引用：${slug}`)
      selected.add(slug)
    }
  }
}
assert.deepEqual(catalog.map(d => d.sourcePath).sort(), studyFiles.map(f => f.sourcePath).sort())
const noteIndex = await readHtml(path.join(dist, 'notes.html'))
const noteGroups = [...noteIndex.matchAll(/<h2\b[^>]*>(.*?)<\/h2>/gs)]
  .map(([, html]) => html.replace(/<[^>]+>/g, '').replace(/ · \d+$/, '').trim())
const noteFiles = listContent(path.join(root, 'docs/notes'))
for (const { slug, anchors, filename } of movedNotes) {
  const note = noteFiles.find(f => f.filename === slug + '.md')
  assert.ok(note, '迁移后的笔记缺失：' + slug)
  const original = await readFile(path.join(root, 'docs/notes', note.sourcePath), 'utf8')
  assert.equal(await readFile(path.join(dist, 'sources', filename), 'utf8'), original, '笔记下载内容不符：' + slug)
  for (const [i, hash] of anchors.entries()) {
    const file = path.join(dist, 'study', slug, i ? (i + 1) + '.html' : 'index.html')
    assert.ok((await readHtml(file)).includes('href="../../notes/' + slug + '.html' + hash + '"'), '旧分段跳转错误：' + file)
  }
}
for (const { filename, category } of noteFiles) {
  const page = filename.slice(0, -3) + '.html'
  await stat(path.join(dist, 'notes', page))
  assert.ok([page, encodeURI(page)].some(p => noteIndex.includes('notes/' + p)), '笔记未收录：' + filename)
  assert.ok(noteGroups.includes(category.replaceAll('&', '&amp;')), '笔记缺少分类：' + category)
}
for (const doc of catalog) {
  const stages = stagesFor(doc.slug, doc.segments.length)
  for (const stage of stages) {
    assert.ok([stage.prerequisite, stage.title, stage.goal, stage.task, stage.check].every(s => s?.trim()),
      '阶段说明不完整 ' + doc.slug)
  }
  assert.equal(doc.category, studyFiles.find(f => f.sourcePath === doc.sourcePath).category)
  const original = await readFile(path.join(root, 'study', doc.sourcePath), 'utf8')
  assert.equal(await readFile(path.join(dist, 'sources', doc.filename), 'utf8'), original, `原文下载不完整：${doc.filename}`)
  const generatedCode = []
  for (const [index] of doc.segments.entries()) {
    const relative = `study/${doc.slug}/${index === 0 ? 'index' : index + 1}`
    const markdown = await readFile(path.join(root, 'docs', relative + '.md'), 'utf8')
    const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '')
    generatedCode.push(...codeBlocks(body))
    assert.equal(parser.parse(body, {}).filter(token => token.type === 'heading_open' && token.tag === 'h1').length, 1, `一级标题重复：${relative}`)
    const html = await readFile(path.join(dist, relative + '.html'), 'utf8')
    if (stages.length) {
      const stage = stages.find(s => index + 1 >= s.start && index + 1 <= s.end)
      assert.ok(stage && html.includes('class="stage-guide"') && html.includes(stage.title),
        '阶段指南缺失 ' + relative)
    }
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
  catalog.concat(movedNotes).map(doc => doc.filename).sort(),
  '下载目录残留已删除的原文，或缺少当前原文',
)
const merged = catalog.find(doc => doc.slug === 'agent-lab')
assert.equal(merged.segments.length, agentUnits.length * 4)
for (const { slug, start, filename } of agentUnits) {
  assert.ok(!available.has(slug) && !studyFiles.some(f => f.filename === filename))
  for (let i = 0; i < 4; i++) {
    const file = path.join(dist, 'study', slug, i ? (i + 1) + '.html' : 'index.html')
    const url = agentLink(start + i)
    assert.equal(merged.segments[start + i - 1].link, url)
    assert.ok((await readHtml(file)).includes('location.replace("../..' + url + '" + location.search + location.hash)'), file)
  }
}
for (const directory of [path.join(root, 'docs/study'), path.join(dist, 'study')]) {
  assert.deepEqual(
    (await readdir(directory)).sort(),
    catalog.concat(directory === path.join(dist, 'study') ? [...movedNotes, ...agentUnits] : []).map(doc => doc.slug).sort(),
    `学习目录残留非当前文档：${directory}`,
  )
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
