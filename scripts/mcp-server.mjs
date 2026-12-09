#!/usr/bin/env node
/**
 * api-hub 的 MCP server（stdio 传输，零依赖）。
 *
 * 给 MCP 客户端（Claude Desktop / Cursor / DSH）直接挂：
 *
 *   {
 *     "mcpServers": {
 *       "api-hub": { "command": "node", "args": ["D:/AI/Project/api-hub/scripts/mcp-server.mjs"] }
 *     }
 *   }
 *
 * 协议：newline-delimited JSON-RPC 2.0。只实现 initialize / tools.* / ping，
 * 其余方法返回 -32601。日志一律写 stderr —— stdout 只能有 JSON-RPC。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const DATA = path.join(ROOT, 'data', 'apis.json')

function loadDb() {
  const db = JSON.parse(fs.readFileSync(DATA, 'utf8'))
  return db
}

let db = loadDb()

const log = (...a) => process.stderr.write('[api-hub] ' + a.join(' ') + '\n')

function tri(v) {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v === 'boolean') return v
  return /^(yes|true|1)$/i.test(String(v)) ? true : /^(no|false|0)$/i.test(String(v)) ? false : undefined
}

function score(api, kw) {
  const k = kw.toLowerCase()
  let s = 0
  if (api.name.toLowerCase() === k) s += 10
  else if (api.name.toLowerCase().includes(k)) s += 5
  if (api.category.toLowerCase().includes(k)) s += 3
  if (api.description.toLowerCase().includes(k)) s += 1
  return s
}

function search(args) {
  const kw = String(args.keyword || '').trim()
  const cat = args.category ? String(args.category) : ''
  const auth = args.auth ? String(args.auth).toLowerCase() : ''
  const https = tri(args.https)
  const cors = tri(args.cors)
  const limit = Math.min(Math.max(Number(args.limit || 10), 1), 50)

  let list = db.apis
  if (cat) list = list.filter((a) => a.category.toLowerCase() === cat.toLowerCase())
  if (auth) list = list.filter((a) => (auth === 'no' ? a.auth.length === 0 : a.auth.some((x) => x.toLowerCase().includes(auth))))
  if (https !== undefined) list = list.filter((a) => a.https === https)
  if (cors !== undefined) list = list.filter((a) => a.cors === cors)

  let hits = list
  if (kw) {
    hits = list.map((a) => ({ a, s: score(a, kw) })).filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .map((x) => x.a)
  } else {
    hits = list
  }
  return { count: hits.length, total: db.apis.length, results: hits.slice(0, limit) }
}

const TOOLS = [
  {
    name: 'search_apis',
    description: '在 2600+ 公共 API 目录里按关键词/分类/鉴权方式检索，返回名称、描述、文档链接与 id。',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '关键词，匹配名称/分类/描述；留空则按过滤条件列出' },
        category: { type: 'string', description: '分类名，如 Weather / Anime / Finance（区分大小写不敏感）' },
        auth: { type: 'string', description: 'no=免鉴权；apiKey / OAuth 等；留空不限' },
        https: { type: 'string', description: 'yes / no，留空不限' },
        cors: { type: 'string', description: 'yes / no，留空不限' },
        limit: { type: 'number', description: '返回条数，默认 10，最大 50' },
      },
    },
  },
  {
    name: 'get_api',
    description: '按 id（或精确名字）取一条 API 的完整信息。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'search_apis 返回的 id，或 API 名字' } },
      required: ['id'],
    },
  },
  {
    name: 'list_categories',
    description: '列出所有分类及各分类条目数。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'random_api',
    description: '随机挑一条 API，用于探索；可限定分类与是否需要免鉴权。',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        auth: { type: 'string', description: 'no 表示只要免鉴权的' },
      },
    },
  },
  {
    name: 'api_stats',
    description: '目录统计：条目数、分类数、免鉴权数量、数据同步时间。',
    inputSchema: { type: 'object', properties: {} },
  },
]

function callTool(name, args) {
  args = args && typeof args === 'object' ? args : {}
  switch (name) {
    case 'search_apis': {
      const r = search(args)
      return text(JSON.stringify(r, null, 2))
    }
    case 'get_api': {
      const id = String(args.id || '')
      const a = db.apis.find((x) => x.id === id) || db.apis.find((x) => x.name.toLowerCase() === id.toLowerCase())
      if (!a) return text('没找到：' + id)
      return text(JSON.stringify(a, null, 2))
    }
    case 'list_categories':
      return text(JSON.stringify(db.categories.filter((c) => c.count > 0), null, 2))
    case 'random_api': {
      let list = db.apis
      if (args.category) list = list.filter((a) => a.category.toLowerCase() === String(args.category).toLowerCase())
      if (String(args.auth || '').toLowerCase() === 'no') list = list.filter((a) => a.auth.length === 0)
      if (list.length === 0) return text('该条件下没有条目')
      return text(JSON.stringify(list[Math.floor(Math.random() * list.length)], null, 2))
    }
    case 'api_stats': {
      const noAuth = db.apis.filter((a) => a.auth.length === 0).length
      return text(JSON.stringify({
        ...db.meta,
        categoriesNonEmpty: db.categories.filter((c) => c.count > 0).length,
        noAuth,
        noAuthAndCors: db.apis.filter((a) => a.auth.length === 0 && a.cors === true).length,
      }, null, 2))
    }
    default:
      throw new Error('unknown tool: ' + name)
  }
}

function text(s) {
  return { content: [{ type: 'text', text: s }] }
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n')
}

function handle(msg) {
  const id = msg.id
  const method = msg.method
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'api-hub', version: '1.0.0' },
      },
    })
  }
  if (method === 'notifications/initialized' || method === 'initialized') return
  if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} })
  if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
  if (method === 'tools/call') {
    try {
      const result = callTool(msg.params && msg.params.name, msg.params && msg.params.arguments)
      return send({ jsonrpc: '2.0', id, result })
    } catch (e) {
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: '调用失败：' + String((e && e.message) || e) }], isError: true } })
    }
  }
  if (id === undefined) return
  return send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found: ' + method } })
}

// 每次调用前按 mtime 重载，同步完不用重启 MCP server
try {
  const st = fs.statSync(DATA)
  let lastMtime = st.mtimeMs
  setInterval(() => {
    try {
      const m = fs.statSync(DATA).mtimeMs
      if (m !== lastMtime) {
        db = loadDb()
        lastMtime = m
        log('数据已重载')
      }
    } catch { /* ignore */ }
  }, 5000).unref()
} catch { /* ignore */ }

log('started, ' + db.apis.length + ' apis / ' + db.categories.length + ' categories')

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const t = line.trim()
  if (!t) return
  let msg
  try {
    msg = JSON.parse(t)
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })
  }
  try {
    handle(msg)
  } catch (e) {
    if (msg && msg.id !== undefined) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String((e && e.message) || e) } })
    }
  }
})
