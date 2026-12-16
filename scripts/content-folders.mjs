import { readdirSync } from 'node:fs'
import path from 'node:path'

// The first folder determines the category. Basenames remain stable across moves.
export function listContent(root) {
  const seen = new Map()
  const files = []
  function scan(dir, category) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue
      const file = path.join(dir, item.name)
      if (item.isDirectory()) {
        scan(file, category ?? item.name)
      } else if (item.isFile() && item.name.endsWith('.md')) {
        const key = item.name.toLowerCase()
        if (seen.has(key)) throw new Error('文档文件名重复，请改名：' + seen.get(key) + ' 与 ' + file)
        seen.set(key, file)
        files.push({
          filename: item.name,
          sourcePath: path.relative(root, file).split(path.sep).join('/'),
          category: category ?? '未分类'
        })
      }
    }
  }
  scan(root)
  return files
}
