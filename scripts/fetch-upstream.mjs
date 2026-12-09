/**
 * 拉取上游 public-apis 的 README（含多镜像回退）。
 *
 * 为什么不用 github API：raw.githubusercontent 在本机常被重置；
 * jsdelivr / ghproxy 是同一份文本的镜像，校验「长度 + 分类数」即可确认不是错误页。
 *
 * 用法：node scripts/fetch-upstream.mjs [--out data/README.upstream.md]
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

const MIRRORS = [
  'https://cdn.jsdelivr.net/gh/public-apis/public-apis@master/README.md',
  'https://ghproxy.net/https://raw.githubusercontent.com/public-apis/public-apis/master/README.md',
  'https://raw.githubusercontent.com/public-apis/public-apis/master/README.md',
]

const outArg = process.argv.indexOf('--out')
const outFile = path.resolve(ROOT, outArg > -1 ? process.argv[outArg + 1] : 'data/README.upstream.md')

function stats(text) {
  const categories = [...text.matchAll(/^### (.+)$/gm)].map((m) => m[1].trim())
  const rows = (text.match(/^\| \[/gm) || []).length
  return { bytes: text.length, categories: categories.length, rows }
}

let saved = null
for (const url of MIRRORS) {
  const label = url.replace(/^https:\/\//, '').slice(0, 46)
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'api-hub/1.0' }, redirect: 'follow' })
    if (!res.ok) {
      console.log('skip  HTTP ' + res.status + '  ' + label)
      continue
    }
    const text = await res.text()
    const s = stats(text)
    // 上游正常在 300 KB 上下、52 个分类；明显偏小说明拿到的是错误页
    if (s.bytes < 100_000 || s.categories < 40) {
      console.log('skip  形状不对（' + s.bytes + ' B / ' + s.categories + ' 类）  ' + label)
      continue
    }
    await fs.mkdir(path.dirname(outFile), { recursive: true })
    await fs.writeFile(outFile, text, 'utf8')
    console.log('ok    ' + label)
    console.log('      → ' + outFile)
    console.log('      bytes=' + s.bytes + '  categories=' + s.categories + '  rows=' + s.rows)
    saved = s
    break
  } catch (e) {
    console.log('fail  ' + label + '  ' + String((e && e.cause && e.cause.code) || (e && e.message) || e))
  }
}

if (saved === null) {
  console.error('全部镜像失败：请检查网络，或手动把 README 放到 ' + outFile)
  process.exit(1)
}
