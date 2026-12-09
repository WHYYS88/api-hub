/**
 * 把上游 README 解析成结构化 JSON。
 *
 * 上游格式（public-apis/public-apis）有几个坑，都在下面处理：
 *   1. 分类标题是 `### 名字`，但 `## Index` 段落里也有一份同名锚点；
 *   2. 正文表格的表头行**没有前导竖线**（`API | Description | Auth | HTTPS | CORS`）；
 *   3. 每个分类开头有几条 sponsor 行，只有 4 列，且最后一列是 Postman 按钮图片；
 *   4. `## MCP Servers` 是另一张 5 列的表（Name/Description/Auth/Transport/Install），
 *      和普通 API 不是一回事，单独输出。
 *
 * 输出：
 *   data/apis.json   { meta, categories[], apis[] }
 *   data/mcp.json    { meta, servers[] }
 *
 * 用法：node scripts/build-index.mjs
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const SRC = path.join(ROOT, 'data', 'README.upstream.md')

const raw = await fs.readFile(SRC, 'utf8')
const lines = raw.split(/\r?\n/)

const sha256 = crypto.createHash('sha256').update(raw, 'utf8').digest('hex')

/** 去掉单元格两端的空白与反引号；把 `\|` 还原成 `|`。 */
function cell(s) {
  return String(s == null ? '' : s)
    .replace(/\\\|/g, '|')
    .trim()
    .replace(/^`+|`+$/g, '')
    .trim()
}

/** `[名字](url)` → { name, url }；没有链接就整格当名字。 */
function linkOf(s) {
  const m = String(s).match(/\[([^\]]*)\]\(([^)\s]+)[^)]*\)/)
  if (m) return { name: m[1].trim(), url: m[2].trim() }
  return { name: cell(s), url: '' }
}

/** `Yes` / `No` / `Unknown` → true / false / null */
function tri(s) {
  const t = cell(s).toLowerCase()
  if (t === 'yes' || t === 'true') return true
  if (t === 'no' || t === 'false') return false
  return null
}

/** `No` / `apiKey` / `OAuth` / `X-Mashape-Key` → 字符串数组（保留原大小写）。 */
function authOf(s) {
  const t = cell(s)
  if (t === '' || /^no$/i.test(t) || t === '–' || t === '-') return []
  return t
    .split(/\s*,\s*|\s*\/\s*/)
    .map((x) => x.replace(/^`|`$/g, '').trim())
    .filter(Boolean)
}

function slug(s) {
  return String(s)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** 一行表格 → 单元格数组；首尾的竖线去掉，列数原样保留。 */
function splitRow(line) {
  let t = line.trim()
  if (t.startsWith('|')) t = t.slice(1)
  if (t.endsWith('|')) t = t.slice(0, -1)
  return t.split('|').map(cell)
}

const isSeparator = (line) => /^\|?\s*:?-{2,}/.test(line.trim()) && line.includes('---')
const isDataRow = (line) => /^\|?\s*\[/.test(line.trim())

const categories = []
const apis = []
const mcps = []
let section = null // 'api' | 'mcp' | 'other'
let current = null

for (let i = 0; i < lines.length; i++) {
  const line = lines[i]
  const h2 = line.match(/^##\s+(.+?)\s*$/)
  if (h2) {
    const name = h2[1].trim()
    if (name === 'MCP Servers') {
      section = 'mcp'
      current = 'MCP Servers'
    } else {
      // Index / License / Learn more 都不参与解析
      section = 'other'
      current = null
    }
    continue
  }

  const h3 = line.match(/^###\s+(.+?)\s*$/)
  if (h3) {
    if (section === 'mcp') {
      section = 'other'
      current = null
      continue
    }
    if (section !== 'api') {
      // 第一次进入正文分类；Index 之后仍会回到 'api'（见下面的判断）
      section = 'api'
    }
    // `## Index` 之后出现的分类仍属于正文，但 Index 本身已经切到 other，
    // 这里用「Index 区已经结束」来恢复：Index 段内只有列表行，没有 ### 标题，
    // 所以能走到这里就说明是正文分类。
    current = h3[1].trim()
    if (!categories.some((c) => c.name === current)) {
      categories.push({ name: current, count: 0 })
    }
    continue
  }

  if (isSeparator(line)) continue
  if (!isDataRow(line)) continue
  const cols = splitRow(line)

  if (section === 'mcp') {
    // Name | Description | Auth | Transport | Install
    if (cols.length < 5) continue
    const l = linkOf(cols[0])
    mcps.push({
      name: l.name,
      description: cols[1],
      auth: authOf(cols[2]),
      transport: cols[3].split(/\s*,\s*/).map(cell).filter(Boolean),
      install: cols[4],
      url: l.url,
    })
    continue
  }

  if (current === null) continue

  // 普通分类：Name | Description | Auth | HTTPS | CORS
  // sponsor 行只有 4 列，最后一列是 Postman 按钮，直接丢掉。
  if (cols.length < 5) continue
  if (cols.some((c) => c.includes('run.pstmn.io'))) continue

  const l = linkOf(cols[0])
  const auth = authOf(cols[2])
  const api = {
    id: slug(current) + '/' + slug(l.name) + '-' + crypto.createHash('sha1').update(l.url || l.name).digest('hex').slice(0, 6),
    name: l.name,
    description: cols[1],
    url: l.url,
    category: current,
    auth,
    https: tri(cols[3]),
    cors: tri(cols[4]),
  }
  apis.push(api)
  const cat = categories.find((c) => c.name === current)
  if (cat) cat.count++
}

const meta = {
  source: 'https://github.com/public-apis/public-apis',
  sourceFile: 'README.md',
  fetchedAt: new Date().toISOString(),
  sha256,
  categories: categories.length,
  total: apis.length,
  mcpServers: mcps.length,
}

categories.sort((a, b) => a.name.localeCompare(b.name))
apis.sort((a, b) => (a.category === b.category ? a.name.localeCompare(b.name) : a.category.localeCompare(b.category)))

await fs.writeFile(path.join(ROOT, 'data', 'apis.json'), JSON.stringify({ meta, categories, apis }, null, 0) + '\n', 'utf8')
await fs.writeFile(path.join(ROOT, 'data', 'mcp.json'), JSON.stringify({ meta, servers: mcps }, null, 0) + '\n', 'utf8')

console.log('categories = ' + categories.length)
console.log('apis       = ' + apis.length)
console.log('mcp        = ' + mcps.length)
console.log('未归类的数据行（应接近 0） = ' + (lines.filter(isDataRow).length - apis.length - mcps.length))
