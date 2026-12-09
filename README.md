# api-hub

把 [public-apis](https://github.com/public-apis/public-apis) 的 **52 个分类、2600+ 条公共 API** 转成结构化 JSON，
配一个命令行和一个 MCP server，方便人和 agent 直接查、直接调。

> 数据每天自动同步一次（GitHub Actions），本地也能手动跑。
> 上游是 MIT；这里的代码也是 MIT，见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。

## 里面有什么

```
data/
  README.upstream.md   上游原始 README（同步产物，不用手改）
  apis.json            2614 条 API 的结构化索引
  mcp.json             89 个 MCP server（上游的单列表）
bin/
  apis.mjs             检索命令行（人用 / agent 用 --json）
scripts/
  fetch-upstream.mjs   拉上游 README（多镜像回退）
  build-index.mjs      解析成 JSON
  mcp-server.mjs       MCP server（stdio，零依赖）
.github/workflows/
  sync.yml             每天自动同步
```

`apis.json` 的一条长这样：

```json
{
  "id": "weather/open-meteo-1a2b3c",
  "name": "Open-Meteo",
  "description": "Free weather forecast API for non-commercial use",
  "url": "https://open-meteo.com/",
  "category": "Weather",
  "auth": [],
  "https": true,
  "cors": true
}
```

`auth: []` 就是**免鉴权**，可以直接调。

## 命令行

```bash
# 统计
node bin/apis.mjs stats

# 搜索：找免鉴权 + 开了 CORS 的天气 API
node bin/apis.mjs search weather --auth no --cors yes --limit 10

# 按分类列
node bin/apis.mjs search "" --category Anime --limit 20

# 看一条
node bin/apis.mjs get weather/open-meteo-1a2b3c

# 所有分类与条目数
node bin/apis.mjs categories

# 随机一条，探索用
node bin/apis.mjs random --category Finance
```

任何命令加 `--json` 都输出结构化结果，方便脚本或 agent 解析。

## 接进 MCP 客户端（推荐，agent 直接调用）

```json
{
  "mcpServers": {
    "api-hub": {
      "command": "node",
      "args": ["D:/AI/Project/api-hub/scripts/mcp-server.mjs"]
    }
  }
}
```

提供的工具：

| 工具 | 作用 |
|---|---|
| `search_apis` | 按关键词 / 分类 / 是否需要鉴权 / HTTPS / CORS 检索 |
| `get_api` | 按 id 或精确名字取一条 |
| `list_categories` | 所有分类与条目数 |
| `random_api` | 随机一条（可限定分类、只要免鉴权） |
| `api_stats` | 目录统计与同步时间 |

MCP server 每 5 秒检查一次 `apis.json` 的 mtime，同步后**不需要重启**。

## 手动同步

```bash
node scripts/fetch-upstream.mjs   # 拉上游 README（jsdelivr → ghproxy → raw 回退）
node scripts/build-index.mjs      # 解析成 data/*.json
```

国内网络注意：如果 `HTTP_PROXY` 指向一个没开的代理，先清掉再跑。

```powershell
$env:HTTP_PROXY=''; $env:HTTPS_PROXY=''; $env:NO_PROXY='*'
```

## 自动同步

`.github/workflows/sync.yml` 每天 04:17 UTC 跑一次，也可在 Actions 页面手动触发。
有变化时它会自动 commit：`chore: sync public-apis <日期>`。

## 数据口径

- 条目数以上游 README 实际表格行为准（视频里说的 2271 是更早的快照；现在是 2614）。
- 上游的 sponsor 行（4 列 + Postman 按钮）不算 API，已剔除。
- `APILayer APIs` 这个分类是纯赞助位，条目数为 0。
- `https` / `cors` 的 `Unknown` 统一记为 `null`，不是 `false`。
