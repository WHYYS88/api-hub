#!/usr/bin/env node
/**
 * api-hub 命令行：给人和 agent 用的检索入口。
 *
 *   node bin/apis.mjs search "weather" --category "Weather" --auth no --cors yes --limit 10
 *   node bin/apis.mjs get weather/open-meteo-xxxxxx
 *   node bin/apis.mjs categories
 *   node bin/apis.mjs random --category "Anime"
 *   node bin/apis.mjs stats
 *
 * 所有命令都支持 --json，输出结构化结果（agent 用这个）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const DATA = path.join(ROOT, 'data', 'apis.json')

const argv = process.argv.slice(2)
const cmd = argv[0]

function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA, 'utf8'))
  } catch (e) {
    console.error('读不到 ' + DATA + '：先跑 node scripts/build-index.mjs')
    process.exit(1)
  }
}

function flag(name) {
  const i = argv.indexOf('--' + name)
  return i > -1 ? argv[i + 1] : undefined
}
const has = (name) => argv.includes('--' + name)
const asBool = (v) => (v === undefined ? undefined : /^(yes|true|1)$/i.test(v) ? true : /^(no|false|0)$/i.test(v) ? false : undefined)

function fmt(a) {
  const tags = []
  tags.push(a.auth.length ? a.auth.join('+') : '免鉴权')
  tags.push(a.https === true ? 'HTTPS' : a.https === false ? 'HTTP' : 'HTTPS?')
  tags.push(a.cors === true ? 'CORS' : a.cors === false ? '无CORS' : 'CORS?')
  return [
    '· ' + a.name + '  [' + a.category + ' · ' + tags.join(' · ') + ']',
    '  ' + a.description,
    '  ' + a.url,
    '  id: ' + a.id,
  ].join('\n')
}

function score(api, kw) {
  const k = kw.toLowerCase()
  let s = 0
  if (api.name.toLowerCase().includes(k)) s += 5
  if (api.name.toLowerCase() === k) s += 5
  if (api.category.toLowerCase().includes(k)) s += 3
  if (api.description.toLowerCase().includes(k)) s += 1
  return s
}

const db = load()

if (cmd === 'search') {
  const kw = argv[1] && !argv[1].startsWith('--') ? argv[1] : ''
  if (!kw) {
    console.error('用法：apis.mjs search <关键词> [--category X] [--auth no|apiKey|OAuth] [--https yes] [--cors yes] [--limit 20] [--json]')
    process.exit(2)
  }
  const cat = flag('category')
  const auth = flag('auth')
  const https = asBool(flag('https'))
  const cors = asBool(flag('cors'))
  const limit = Number(flag('limit') || 20)

  let list = db.apis
  if (cat) list = list.filter((a) => a.category.toLowerCase() === cat.toLowerCase())
  if (auth !== undefined) {
    const want = auth.toLowerCase()
    list = list.filter((a) => (want === 'no' ? a.auth.length === 0 : a.auth.some((x) => x.toLowerCase().includes(want))))
  }
  if (https !== undefined) list = list.filter((a) => a.https === https)
  if (cors !== undefined) list = list.filter((a) => a.cors === cors)

  const hits = list
    .map((a) => ({ a, s: score(a, kw) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || x.a.name.length - y.a.name.length)
    .slice(0, limit)
    .map((x) => x.a)

  if (has('json')) {
    console.log(JSON.stringify({ keyword: kw, count: hits.length, results: hits }, null, 2))
  } else {
    console.log('搜索「' + kw + '」：命中 ' + hits.length + ' 条（库内 ' + db.apis.length + '）\n')
    for (const a of hits) console.log(fmt(a) + '\n')
  }
} else if (cmd === 'get') {
  const id = argv[1]
  const a = db.apis.find((x) => x.id === id) || db.apis.find((x) => x.name.toLowerCase() === String(id || '').toLowerCase())
  if (!a) {
    console.error('没找到：' + id)
    process.exit(1)
  }
  console.log(has('json') ? JSON.stringify(a, null, 2) : fmt(a))
} else if (cmd === 'categories') {
  const cats = db.categories.filter((c) => c.count > 0)
  if (has('json')) console.log(JSON.stringify(cats, null, 2))
  else for (const c of cats) console.log(String(c.count).padStart(5) + '  ' + c.name)
} else if (cmd === 'random') {
  const cat = flag('category')
  let list = db.apis.filter((a) => (cat ? a.category.toLowerCase() === cat.toLowerCase() : true))
  if (list.length === 0) {
    console.error('该分类下没有条目')
    process.exit(1)
  }
  const a = list[Math.floor(Math.random() * list.length)]
  console.log(has('json') ? JSON.stringify(a, null, 2) : fmt(a))
} else if (cmd === 'stats') {
  const noAuth = db.apis.filter((a) => a.auth.length === 0).length
  const https = db.apis.filter((a) => a.https === true).length
  const cors = db.apis.filter((a) => a.cors === true).length
  const out = {
    meta: db.meta,
    categories: db.categories.filter((c) => c.count > 0).length,
    total: db.apis.length,
    noAuth,
    https,
    cors,
    noAuthAndCors: db.apis.filter((a) => a.auth.length === 0 && a.cors === true).length,
  }
  console.log(has('json') ? JSON.stringify(out, null, 2) : [
    '来源   ' + db.meta.source,
    '同步   ' + db.meta.fetchedAt + '  sha256 ' + String(db.meta.sha256).slice(0, 12),
    '分类   ' + out.categories,
    '条目   ' + out.total,
    '免鉴权 ' + noAuth,
    '免鉴权且开 CORS ' + out.noAuthAndCors,
    'HTTPS  ' + https,
  ].join('\n'))
} else {
  console.log([
    'api-hub —— 公共 API 目录（数据来自 public-apis）',
    '',
    'node bin/apis.mjs search <关键词> [--category X] [--auth no|apiKey|OAuth] [--https yes] [--cors yes] [--limit 20] [--json]',
    'node bin/apis.mjs get <id|名字> [--json]',
    'node bin/apis.mjs categories [--json]',
    'node bin/apis.mjs random [--category X] [--json]',
    'node bin/apis.mjs stats [--json]',
  ].join('\n'))
}
