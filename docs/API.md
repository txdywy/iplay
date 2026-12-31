<!-- GSD-DOCS: API | mode=create | generated=2026-04-24 -->

# iPlay API 文档

iPlay 后端是一个部署在 Cloudflare Worker 上的 API 代理服务，负责聚合 TMDB、豆瓣、夸克网盘和中文 Wikipedia 等多个数据源，为前端提供统一的接口。

---

## Base URL

```
https://iplayw.hackx64.eu.org
```

所有 API 路径均以 `/api` 为前缀。

---

## Authentication

前端调用本 API **无需认证**。Worker 会自动处理与上游数据源的认证：

| 数据源 | 认证方式 | 配置来源 |
|--------|----------|----------|
| TMDB | Bearer Token 或 API Key | `env.TMDB_ACCESS_TOKEN` / `env.TMDB_API_KEY` |
| 豆瓣 / 夸克 / Wikipedia | 无需认证 | — |

> 如果你自行部署 Worker，请在 Cloudflare Dashboard 的 Worker Environment Variables 中配置上述密钥。

---

## 通用规范

- **请求方法**：所有端点仅支持 `GET` 和 `OPTIONS`（CORS 预检）。
- **响应格式**：统一返回 `application/json; charset=UTF-8`。
- **发布标识**：响应头 `X-iPlay-Version` 标识 Worker 发布版本，与前端版本一起用于部署验证。
- **CORS**：线上 Worker 默认只允许 `https://iplay.hackx64.eu.org`；在本机运行的 Worker（`wrangler dev`）另外允许 `http://localhost:8080` 等本地地址；其他 Origin 通过 `CORS_ALLOWED_ORIGINS` 配置。
- **超时**：前端普通请求默认超时为 **12000ms**，资源搜索和海报聚合为 **18000ms**，支持通过 `AbortController` 取消；Worker 对可回退的多上游接口设置约 **11000ms** 总预算，对资源和海报聚合设置约 **15000ms** 总预算。
- **参数限制**：TMDB 与人物搜索词去除首尾空白后最长 100 个 Unicode 字符；作为已确认作品名称使用的豆瓣、Wiki、资源和海报参数最长 300 个 Unicode 字符；ID、媒体类型、年份和 IMDb ID 会做格式校验。

TMDB 上游错误按 HTTP 状态处理，即使正文是 HTML 或为空，也不会将认证失败、限流或服务不可用误判为 JSON 解析失败。TMDB 重定向不会被跟随，避免运行时向其他地址转发凭据；没有其他可用结果时按上游不可用返回 `502`，聚合接口仍可保留成功的其他来源。

### 通用错误响应格式

```json
{
  "error": "错误描述信息"
}
```

常见 HTTP 状态码：

| 状态码 | 含义 |
|--------|------|
| 400 | 缺少必要参数 |
| 404 | 资源未找到 |
| 405 | 请求方法不支持 |
| 429 | 本服务或上游限流。本服务普通接口每分钟 60 次、资源搜索每分钟 10 次；响应包含 `Retry-After` |
| 502 | 上游服务或所有资源提供方不可用；上游拒绝 Worker 凭据（`401`/`403`）也返回 `502` |
| 503 | 上游暂时不可用（如豆瓣拦截或限流、限流服务故障），响应包含 `Retry-After` |
| 504 | 直连上游请求超时；聚合接口会按可用来源返回部分结果或 `502` |
| 500 | 上游服务异常或内部错误 |

---

## Endpoint Reference

### 0. Telegram Bot

`POST /telegram/webhook` 接收 Telegram 更新（需 `X-Telegram-Bot-Api-Secret-Token`），`POST /telegram/setup` 使用独立管理密钥注册 webhook。两个路由仅在配置 `TELEGRAM_BOT_TOKEN` 后启用，不返回 CORS 头。详见 [TELEGRAM.md](TELEGRAM.md)。

### 1. TMDB 搜索

搜索电影和电视剧，返回 TMDB 多类型搜索结果。

```
GET /api/tmdb/search?q={query}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `q` | string | 是 | 搜索关键词 |

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/tmdb/search?q=流浪地球"
```

**Example Response：**

```json
{
  "page": 1,
  "totalResults": 2,
  "results": [
    {
      "id": 550988,
      "mediaType": "movie",
      "title": "流浪地球",
      "originalTitle": "The Wandering Earth",
      "year": "2019",
      "poster": "https://image.tmdb.org/t/p/w500/xxx.jpg",
      "backdrop": "https://image.tmdb.org/t/p/w780/yyy.jpg",
      "summary": "太阳即将毁灭，人类在地球表面建造出巨大的推进器...",
      "tmdbRating": 6.4,
      "tmdbVotes": 1205,
      "popularity": 45.2,
      "imdbId": null,
      "matchScore": 1,
      "matchConfidence": "high",
      "matchMethod": "title-exact"
    }
  ],
  "searchMeta": {
    "originalQuery": "流浪地球",
    "normalizedQuery": "流浪地球",
    "year": null,
    "season": null,
    "mediaType": null,
    "strategy": "direct",
    "confidence": "high",
    "matchScore": 1,
    "matchedBy": "title-exact",
    "attempts": 1
  }
}
```

**实现说明：** Worker 会先以 `zh-CN` 进行多类型搜索，并对输入做 Unicode 规范化、季数/年份/发行组噪声拆解、媒体类型识别和标题变体生成。结果按匹配分数优先、评价数和热度次之排序；低置信度时会在总预算约 11 秒、最多 6 次 TMDB 请求内依次尝试 `en-US`、电影/电视剧定向搜索和年份过滤。输入为 IMDb `tt...` 时直接调用 TMDB `/find`；中文查询仍无可靠匹配时，最多从豆瓣建议接口提取 2 个别名再回查 TMDB。低于自动匹配阈值的候选不会返回给前端，避免把热门但不相关的条目误当成结果。

「大电影」「剧场版」「电影版」「电影」「映画」「the movie」等词表示要找电影，查询时会去掉。形如「chiikawa 大电影 海岛篇」的查询，如果整句和去掉类型词后都没有可靠匹配，会只用作品名（`chiikawa`）再查一次，返回的候选 `matchMethod` 为 `series-name`、匹配分不超过 `0.85`（`medium`），由用户确认；片名或简介提到篇名的候选加 `0.05`。作品名恰好是演员姓名时不走这条路径。

已确认的完整片名优先于其中的类型词：`The Truman Show 1998`、`The TV Set 2006`、`电影少女2018` 不会因片名中的 Show、TV 或“电影”被错误限定媒体类型。片名之外的年份和类型指令仍生效，例如 `The Truman Show 1998 movie` 只搜索对应电影；错误年份降低匹配置信度。多个可解释片名同时出现时优先最长名称，去掉类型词得到的短名称不自动视为另一作品的精确别名。

片名后的「动画片」和「动画版」会按 TMDB 动画类型筛选电影及剧集。完整片名的精确匹配仍优先于后缀解析。

`matchScore` 范围为 `0-1`，综合标题精确/包含/编辑距离、年份和媒体类型；`matchConfidence` 为 `high`、`medium` 或 `low`。`searchMeta.strategy` 可为 `direct`、`normalized`、`typed`、`external-id` 、`douban-alias`、`series-name` 或 `season-alias`，便于诊断本次命中的路径。

经核实的季度别名结果可附带自己的 `season`（季号）和 `seasonYear`（该季首播年，字符串）。选中后应优先使用候选的季号；同名电影没有这些字段。原有 `year` 仍表示剧集首播年。

多类型搜索结果中若有演员（`known_for_department: Acting`）的中文名或原名与整个查询完全相同（忽略标点和空白），`searchMeta` 会附带 `exactPerson: { id, name }`。含中文的查询在首轮没有精确片名时随即停止标题回退，例如“张译”只请求一次 TMDB，不再请求 en-US 或豆瓣别名；拉丁字母姓名仍执行 en-US 回查，因为它可能找到外语作品的精确英文片名（如 `Ran`）。导演等非演员人物不产生该提示。

完整成功的搜索响应对浏览器返回 `Cache-Control: public, max-age=300`；任一次 TMDB 尝试或豆瓣别名失败、因截止时间跳过回退，或接口出错时仍为 `no-store`。

**预取的后续响应：** Worker 按前端的路由规则预测页面的下一个 TMDB 请求，并把该请求的完整响应附在顶层 `prefetched` 中，省去一次浏览器往返：

- 前端会直接打开的标题（最佳结果 `matchConfidence: "high"`，且与第二名分差不小于 `0.08`）附带 `prefetched.detail: { id, type, data }`。`data` 与 `GET /api/tmdb/detail?id={id}&type={type}` 的响应相同。剧集的分季搜索（`searchMeta.season` 为 N）在 TMDB 列出该季时另带 `season: N`，`data` 即 `&season=N` 详情请求的响应；该季不存在时不附带详情，页面自行请求详情（见下文 `season` 参数：Worker 会先向 TMDB 复核新季，仍不存在时返回 `season_not_found`）。
- 没有可靠标题（无结果、`matchScore < 0.72`，或存在 `exactPerson` 而片名不是精确匹配）时附带 `prefetched.person: { query, data }`。`data` 与 `GET /api/tmdb/person?q={query}`（默认分页）的响应相同，包括同名人物的 `personCandidates`。
- 需要用户确认候选时不预取。Worker 在搜索截止时间内最多额外等待 1.5 秒；更慢的查找在响应后继续执行以写入边缘缓存。失败、降级或上游要求停止（401/403/429/503/504）时不附带该字段。

`js/api.js` 使用前会核对预取详情的 ID、媒体类型和标题，以及人物身份、作品数组和同名候选；异常预取会回到常规请求。有效数据在 5 分钟内可回答完全相同的详情或默认人物请求，每次读取返回独立副本；其他媒体类型、人物 ID、分页或筛选仍正常请求。调用者显式传入 `cache: 'no-store'`、`'reload'` 或 `'no-cache'` 时，绕过并清除对应内存项，后续读取也不会恢复该旧值；这不等同于绕过 Worker 内部缓存。

---

### 1.1 本周热门

`GET /api/tmdb/trending` 返回 `{ results }`：TMDB 本周热门的影视作品，最多 20 部，字段与详情里的 `recommendations` 相同。Worker 缓存 24 小时，浏览器缓存 1 小时。首页据此按推荐偏好排序，最多显示 6 部。

### 2. TMDB 演员作品搜索

按演员姓名匹配 TMDB 人物，并返回该人物的电影 / 电视剧出演作品。前端点击作品后会继续调用 TMDB 详情接口，因此作品详情与直接搜索片名的结果一致。

```
GET /api/tmdb/person?q={actorName}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `q` | string | 首次按姓名搜索时必填 | 演员姓名；选择人物后仍可保留原查询用于展示匹配信息 |
| `id` | number | 否 | 已确认的 TMDB 人物 ID；传入后跳过人物姓名搜索，适合加载候选人物或下一页 |
| `offset` | number | 否 | 从第几条作品开始，默认 `0` |
| `limit` | number | 否 | 本次返回数量，默认 `36`，最大 `60` |
| `mediaType` | `movie` / `tv` | 否 | 只返回电影或电视剧；不传则返回两类作品 |
| `sort` | `year` \| `rating` | 否 | 默认按年份从新到旧；`rating` 按 TMDB 评分从高到低，评分人数不足 20 的作品排在其后 |

**Example Response：**

```json
{
  "person": {
    "id": 31,
    "name": "汤姆·汉克斯",
    "originalName": "Tom Hanks",
    "profile": "https://image.tmdb.org/t/p/w185/xxx.jpg",
    "knownForDepartment": "Acting",
    "matchScore": 1,
    "matchConfidence": "high",
    "matchMethod": "name-exact"
  },
  "credits": [
    {
      "id": 13,
      "mediaType": "movie",
      "title": "阿甘正传",
      "originalTitle": "Forrest Gump",
      "year": "1994",
      "poster": "https://image.tmdb.org/t/p/w500/xxx.jpg",
      "character": "Forrest Gump"
    }
  ],
  "totalResults": 1,
  "offset": 0,
  "limit": 36,
  "hasMore": false,
  "counts": { "tv": 0, "movie": 1 }
}
```

`totalResults` 是当前筛选条件下的总作品数，`counts` 是未筛选时的电视剧 / 电影总数。作品按年份、热度和标题排序，并通过 `offset` / `limit` 分页，避免一次渲染过多卡片。

成功响应对浏览器返回 `Cache-Control: public, max-age=300`；中文或英文人物搜索任一次失败或因截止时间跳过时为 `no-store`。同名人物无法安全区分时返回 `person: null`、`personCandidates[]` 和 `searchMeta.ambiguous: true`；前端会要求用户选择人物，再使用 `id` 参数加载对应作品。无可靠人物匹配时返回 `person: null` 与空的 `credits`；前端会继续按影视标题搜索。

人物详情必须包含请求的 `combined_credits.cast` 数组；缺失或类型错误返回 `502`，不写入缓存。已有不完整人物缓存会被删除并从上游重取。合法的空数组仍表示该人物暂无出演作品。

---

### 3. TMDB 详情

获取指定电影或电视剧的详细信息，包含演职员表。

上游响应必须包含请求的 `external_ids` 对象以及 `credits.cast`、`credits.crew` 数组。缺失或类型错误返回 `502`，不缓存；已有残缺缓存会被删除并重新请求。合法空数组和没有 IMDb ID 的对象仍受支持。

```
GET /api/tmdb/detail?id={id}&type={type}&season={season}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | number | 是 | TMDB 媒体 ID |
| `type` | string | 否 | 指定类型：`movie` 或 `tv`；指定后不会跨类型回退（两种 ID 属于不同命名空间）；未指定时才尝试两种类型 |
| `season` | number | 否 | 请求指定的电视剧季号（1–99）；只适用于 `type=tv`。作品存在但季号不存在时返回 `404` 和 `code: "season_not_found"`，参数无效或用于电影时返回 `400`。Worker 缓存的季列表最多保留一天；季号比其中最新一季大 1–2 时，先绕过缓存向 TMDB 重新确认一次；复核后仍不存在的季号在一小时内不再重复复核，更大的季号直接返回 `404` |

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/tmdb/detail?id=550988&type=movie"
```

**Example Response：**

```json
{
  "id": 550988,
  "mediaType": "movie",
  "title": "流浪地球",
  "originalTitle": "The Wandering Earth",
  "year": "2019",
  "poster": "https://image.tmdb.org/t/p/w500/xxx.jpg",
  "backdrop": "https://image.tmdb.org/t/p/w780/yyy.jpg",
  "summary": "太阳即将毁灭，人类在地球表面建造出巨大的推进器...",
  "genres": ["科幻", "冒险", "灾难"],
  "runtime": 125,
  "status": "Released",
  "originalLanguage": "zh",
  "productionCompanies": ["中国电影股份有限公司", "北京文化"],
  "productionCountries": ["China"],
  "cast": ["吴京", "屈楚萧", "李光洁", "吴孟达"],
  "castDetails": [
    { "id": 208, "name": "吴京", "character": "刘培强", "profile": "https://image.tmdb.org/t/p/w185/xxx.jpg" }
  ],
  "director": ["郭帆"],
  "writer": ["龚格尔", "严东旭"],
  "recommendations": [
    { "id": 842675, "mediaType": "movie", "title": "流浪地球2", "originalTitle": "流浪地球2", "year": "2023",
      "poster": "https://image.tmdb.org/t/p/w342/xxx.jpg", "summary": "…", "genres": ["科幻"], "originalLanguage": "zh",
      "tmdbRating": 7.3, "tmdbVotes": 1000 }
  ],
  "totalSeasons": null,
  "totalEpisodes": null,
  "seasons": [],
  "tmdbRating": 6.4,
  "tmdbVotes": 1205,
  "imdbId": "tt7605074",
  "popularity": 45.2
}
```

当 `mediaType` 为 `tv` 时，`totalSeasons` 和 `totalEpisodes` 分别表示总季数和总集数；`seasons` 会按季号升序返回每季信息。特别篇使用 `seasonNumber: 0`，尚未公布集数的季度会返回 `episodeCount: null`。`lastEpisode` 和 `nextEpisode` 为最近播出和下一集的 `{ season, episode, date }`，没有时为 `null`；电影则返回 `releaseDate`（`YYYY-MM-DD` 或 `null`）。

```json
{
  "totalSeasons": 3,
  "totalEpisodes": 20,
  "seasons": [
    { "seasonNumber": 0, "name": "Specials", "episodeCount": 2 },
    { "seasonNumber": 1, "name": "Season 1", "episodeCount": 10 },
    { "seasonNumber": 2, "name": "Season 2", "episodeCount": 8 },
    { "seasonNumber": 3, "name": "Season 3", "episodeCount": null }
  ]
}
```

---

### 4. 豆瓣搜索

通过豆瓣电影搜索接口获取搜索结果。

```
GET /api/douban/search?q={query}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `q` | string | 是 | 搜索关键词 |

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/douban/search?q=流浪地球"
```

**Example Response：**

```json
[
  {
    "title": "流浪地球",
    "original_title": "The Wandering Earth",
    "alt": "https://movie.douban.com/subject/26266893/",
    "id": "26266893",
    "year": "2019",
    "images": {
      "small": "https://img9.doubanio.com/view/photo/s_ratio_poster/public/p2545472803.webp"
    },
    "rating": {
      "average": "7.9"
    }
  }
]
```

> 返回格式为豆瓣原始接口格式，Worker 仅做代理和缓存。

---

### 5. 豆瓣详情

通过 HTML 抓取获取豆瓣电影详情页信息。

```
GET /api/douban/detail?id={id}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 豆瓣条目 ID |

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/douban/detail?id=26266893"
```

**Example Response：**

```json
{
  "rating": 7.9,
  "votes": 2150000,
  "genres": ["科幻", "冒险", "灾难"],
  "summary": "近未来，科学家们发现太阳急速衰老膨胀...",
  "imdbId": "tt7605074"
}
```

> 使用 Cloudflare HTMLRewriter 实时解析豆瓣详情页，提取评分、类型、简介和 IMDb ID。
>
> 豆瓣会以 `403`、`429` 或验证页拒绝 Worker 访问详情页。Worker 不绕过该限制：收到拒绝后返回 `503` 与 `Retry-After: 1800`，并在 30 分钟内对所有条目直接返回 `503`，不再请求上游。前端收到 `503` 后在同一会话中 30 分钟内跳过豆瓣搜索与详情请求，评分改由 TMDB 提供。

---

### 6. 资源搜索（夸克网盘）

搜索影视资源的夸克网盘分享链接。

```
GET /api/resource?q={query}&id={id}&type={type}&year={year}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `q` | string | 是 | 搜索关键词 |
| `id` | number | 否 | 已选作品的 TMDB ID；必须与 `type` 一起提供，用于隔离作品资源缓存 |
| `type` | string | 否 | 已选作品类型：`movie` 或 `tv`；必须与 `id` 一起提供 |
| `year` | number | 否 | 已选作品年份。上游只按片名搜索，年份在本地校验：电影要求标题含该年份、相邻年份（帖子常写本地上映年份）或覆盖该年份的区间（如「2019-2023」）；剧集还接受更晚的年份或未写年份的标题（帖子常写最新一季年份）。醉都音合集的小标题未写年份时，可由帖子标题或该作品小节的正文证明；分享链接中的数字不计为年份。 |
| `refresh` | `1` | 否 | 发起新的上游扫描。所有来源暂时不可用时，可返回已有缓存，并带 `resourceMeta.stale: true`、`X-iPlay-Stale: 1` 与 `Cache-Control: no-store` |

`GET /api/resource/cache` 接受相同的作品参数，只读取 Worker 在当前节点、作品和 WPZY 登录态下的缓存。缓存未命中返回 `410`；此接口不发起上游扫描，按普通 API 限流。确认登录失效、回帖限制或 VIP 限制后，Worker 会移除旧快照，后续可显示本次取得的结果。

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/resource?q=流浪地球&id=550988&type=movie&year=2019"
```

**Example Response：**

```json
{
  "resources": [
    {
      "title": "流浪地球 4K HDR 夸克网盘",
      "url": "https://by669.org/d/12345",
      "isQuark": true
    }
  ],
  "wpzysResources": [
    {
      "title": "流浪地球 4K 夸克资源",
      "url": "https://wpzy.org/thread-12345.htm",
      "isQuark": true,
      "source": "wpzys"
    }
  ],
  "zuidouyinResources": [],
  "quarkUrls": [
    {
      "title": "流浪地球 4K HDR 夸克网盘",
      "url": "https://pan.quark.cn/s/xxxxxxx",
      "password": "a1B2",
      "sourceUrl": "https://by669.org/d/12345",
      "sourceTitle": "流浪地球 4K HDR 夸克网盘"
    }
  ]
}
```

`resources`、`wpzysResources` 和 `zuidouyinResources` 分别保存 By669、WPZY 和醉都音搜索结果。同一标题的转帖在选择详情页时排在不同标题之后，避免占用扫描名额。这些来源的帖子标题都必须在片名边界处包含所选作品名：片名前后须是标点、空白、年份或常见发布词（如「电视剧」「全39集」「国语」「年番」），因此搜索「狂飙」不会返回《公路狂飙》《F1：狂飙飞车》，「流浪地球2」也不会作为「流浪地球」的结果。WPZY 关键词高亮插入的空格在匹配时忽略。提供 `id` 与 `type` 时，Worker 并行读取该作品的 TMDB 原名及中国大陆、港台、新加坡、美英地区别名（最多 8 个，3 秒上限，结果缓存），标题含任一名称即视为匹配，例如「哪吒之魔童闹海」也接受「哪吒2」「哪吒之魔童鬧海」「Ne Zha 2」；少于 4 个字母的拉丁别名不参与匹配。名称内部的标点与空格差异（「哈利·波特」/「哈利波特」）不影响匹配。Worker 并行查询各来源，再轮流从各来源选择详情页，将去重后的分享汇总到 `quarkUrls`。需要额外请求的 By669 和 WPZY 详情页合计最多 12 个。By669 搜索响应已附带每帖首楼正文，没有回复的帖子直接使用该正文、不再请求详情页，但仍计入这 12 个名额。醉都音通过公开 WordPress 接口一次读取最多四篇文章及正文，这些文章不占详情页名额，扫描预算耗尽时也保留其证据。帖子标题匹配时使用整篇正文；仅 h2–h6 小标题匹配时（小标题内可含 `<strong>` 等内联标签），只提取从该小标题到下一个同级或更高级小标题之间的分享，避免合集中的其他作品混入。来源状态见 `resourceMeta.providers.zuidouyin`。Telegram 频道启用时返回 `quarkChannelResources`。个别频道失败时，`resourceMeta.failedChannels` 返回频道名，保留这些频道原有的有效快照，并标记为部分结果。

详情页最多并发 6 个请求，连接空闲后立即调度下一页。By669、醉都音和频道搜索完成后，无论 WPZY 返回什么都会入选的前 6 个 By669 帖子即开始请求详情页，不等待较慢的 WPZY 搜索；WPZY 搜索未完成时占用其中一个连接，因此提前开始的详情页不会让同时打开的上游连接超过 6 个。每页最多采样 25 个新分享，整次请求最多返回 100 个链接。已进入全局结果的分享如果也出现在其他选中页，仍会合并密码证据并记录在页级快照中。约 15 秒总预算耗尽后停止启动新请求，保留已开始页面的证据。

任一来源或选中详情页失败时，响应通过 `partial: true` 和 `resourceMeta` 报告进度。超过详情页上限的帖子标记为 `unattempted`，前端保留原帖入口。所有来源暂时不可用且没有缓存时返回 `502`。明确的 WPZY 登录失效随部分结果报告。

分享 token 最长 128 字符，原始分享 URL 与来源 URL 最长 2048 字符。超限地址整项拒绝，不截断为另一个分享；来源卡片仍保留。聚合 JSON 编码后最多 2 MiB，超过预算返回 `502` 且不缓存，防止多页有界输入在页面证据与去重列表中被重复放大。

正文解析用相邻 URL 迭代器保留密码边界，避免把所有外站 URL 和重复分享保存在中间数组中。达到单页 25 个新分享的采样上限后，仍继续检查页内已保留分享的后续密码证据；若超限链接已在其他选中页进入全局结果，该链接的额外证据也会进入页级快照并参与最终对账。外站密码隔离和等置信度冲突规则不变。

资源响应对浏览器统一返回 `Cache-Control: no-store`，前端查询和重试也都使用 `cache: 'no-store'`。Worker 按当前登录态指纹缓存，完整且含夸克链接的结果通常保留 12 小时，空结果 30 分钟，首次取得的部分结果 15 分钟。刷新时沿用的页面证据保留到原缓存期限。登录凭据更换会切换缓存作用域。WPZY 明确要求重新登录时，该登录态下的所有作品切换到新的缓存代次，在途旧扫描无法恢复已失效的分享。

WPZY 新上游为 `https://wpzy.org`；为兼容客户端，`wpzysResources`、`source: "wpzys"` 及 `resourceMeta.providers.wpzys` 名称不变。每次最多选择六个 WPZY 详情页。需要登录时由服务端 `WPZY_COOKIE` Secret 提供登录态，不接受客户端 Cookie、不返回账号凭据；仅访问搜索和帖子路径，不执行回帖或其他账号操作。

提取码按相邻链接、段落/行与资源卡片范围配对，不跨其他网盘链接或独立卡片、页脚取码。支持链接前后文本、HTML 行内格式、中文及 ASCII 括号包裹，以及 URL 的密码查询/Hash 参数；URL 自带密码优先于附近文字，去重后保留该密码的实际来源。相同优先级的密码相互矛盾时省略 `password` 并返回 `passwordConflict: true`，仍保留链接，不猜测归属。单页 25 个新分享的采样上限按去重后的夸克链接计算；重复 HTML/JSON 表达与其他网盘提取码不占此配额。跨页已进入全局结果的重复链接可作为额外页级证据返回，不占该页的新分享采样额度。

`resourceMeta.pages` 为每个搜索结果提供本次扫描证据 `{url, source, status, quarkUrls?}`。`status` 为 `ok`、`failed`、`restricted`、`login_required` 或 `unattempted`，只有 `ok` 页包含该页的 `quarkUrls`（成功但无直链时为空数组）。`resourceMeta.retainedPages` 记录暂时无法重扫、仍可沿用原缓存的页面。页内链接携带 `passwordRank`（文本密码为 1、URL 密码为 2）与可选的 `passwordConflict`，用于跨次扫描对账。

前端按作品与查询身份保存页面快照：成功页替换旧证据，临时失败和未扫描页保留旧证据；成功搜索移除已消失的帖子，受限或登录失效的页面移除旧分享。各页证据重新去重后最多展示 100 个分享，避免部分 HTTP 200 覆盖既有结果或复活旧冲突密码。列表初始显示 6 项，展开后可访问全部返回项，来源列表和分享列表不再额外截断为 12 项或 50 项。

`resourceMeta.providerIssues.wpzys` 可为 `login_required` 或 `upstream_unavailable`，用于区分登录维护和一般上游故障。`restrictedPages` 与 `loginRequiredPages` 分别记录回复/VIP 受限、详情页要求重新登录的数量，均计入 `failedPages` 并使结果为部分完成。受限内容不会提取链接，但原帖卡片仍可访问；客户端不应把登录页当作空搜索结果，也不应通过重复重试解锁受限内容。

### 6.1 夸克分享状态

`GET /api/resource/quark-status?id={shareId}&id={shareId}` 每批最多 12 个分享 ID（网页每批发送 8 个：带目录读取时每个分享最多占用 4 次平台请求，免费版 Worker 每次调用上限 50 次；达到上限时其余分享返回 `unknown`，网页稍后自动重查）。响应包含 `available`（夸克已颁发分享令牌）、`passcodeRequired`（夸克要求提取码）、`unavailable`（分享 ID 到失效原因的映射）和 `unknown`（网络或上游限制导致暂时无法判断）。失效原因包括 `missing_files`、`missing`、`deleted`、`blocked`、`restricted`（分享者账号被限制）、`invalid`、`cancelled` 和 `expired`。Worker 缓存明确状态 5 分钟，使用独立的每分钟 30 次生产限流额度。

包含提取码的核验使用 `POST /api/resource/quark-status`（`Content-Type: application/json`），正文为 `{"ids":["shareId"],"passcodes":["shareId:code"],"content":true}`；`passcodes` 的每项也可以是 `shareId:code:proof`，`proof` 是资源接口和聚合接口在该提取码旁返回的 `passwordProof`。不带提取码时 GET 仍可用；GET 的 `pwd` 参数不再生效。返回数据结构、批次与限流相同。

可选参数：`content=1` 同时读取每个可访问分享的顶层内容，响应多一个 `content` 对象（分享 ID → `{items, names}`，`items` 为 0 表示空分享）；POST 正文中的 `passcodes` 数组 提交页面上列出的提取码（只在夸克要求提取码时尝试一次），响应多 `passcodeVerified`（提取码可用）和 `passcodeMismatch`（提取码不符）。不带这些参数时响应与之前完全相同。

#### 聚合搜索（独立模块）

```text
GET /api/resource/aggregate?q={query}&id={id}&type={movie|tv}&year={year}&refresh=1
```

聚合搜索并行查询 PanSou 和[盘搜索开放 API](https://www.pansousuo.com/api-docs)，再逐条到夸克核对。PanSou 默认使用 `https://so.252035.xyz`，可用 `PANSOU_API_URL` 换成自建实例。盘搜索使用只读夸克索引，每次最多读取 30 条候选。参数与 `/api/resource` 相同，`id` 与 `type` 必须同时提供（用于加入 TMDB 别名匹配）。

处理步骤：

1. PanSou 并行查询 `src=all` 和 `src=tg`，优先使用及时返回的完整结果。两家索引独立限时和暂缓重查，任一家失败仍可返回另一家的结果。
2. 所有聚合源都没有返回时，间隔约 0.5 秒自动再查一次。保留标题（含别名）和年份与作品相符的结果，没写年份的电影帖排在最后核验，丢弃小说、有声书、原声、解说等非影视内容，按分享去重，新帖优先。
3. 对每个分享向夸克公开分享接口取令牌。分享要求提取码时先核对收录的提取码；夸克明确拒绝该码、另一索引又有不同提取码时，最多核对一个备用码。令牌有效再读取顶层文件夹名（最多 4 项）。每次调用最多向夸克发 36 个请求，超出的候选记为 `unchecked`。
4. 只返回可访问的分享；已失效、被取消、分享者受限、提取码不符、非影视内容、帖子和分享都没有写明年份的电影（`year_unconfirmed`），以及分享标题带年份却与本作品无关（`other_work`，例如索引把别的作品挂在本作品名下）的分享只计入 `meta.hidden`。

```json
{
  "enabled": true,
  "results": [{
    "title": "帖子标题", "url": "https://pan.quark.cn/s/…", "password": "abcd",
    "status": "available", "passcodeVerified": true, "contentMatch": true,
    "shareTitle": "分享标题", "entries": [{"name": "文件夹", "dir": true}], "totalItems": 3,
    "source": "tg:channel", "datetime": "2025-06-01T00:00:00.000Z"
  }],
  "meta": {"provider": "multiple", "providers": {"pansou": {"status": "ok", "found": 131}, "pansousuo": {"status": "ok", "found": 5}},
           "found": 136, "matched": 14, "verified": 1, "available": 1, "passcodeRequired": 0, "unknown": 0, "unchecked": 0,
           "hidden": {"invalid": 9, "cancelled": 1, "restricted": 3}, "hiddenCount": 13, "cacheExpiresAt": 0}
}
```

`status` 为 `available`（令牌已颁发；`passcodeVerified` 表示提取码经验证可用）、`passcode_required`（需要提取码但没有可验证的提取码）或 `unknown`（检查没有结论）。`contentMatch` 表示分享自己的标题或文件夹名匹配作品，且没有明确的年份冲突；刻意混淆的名字无法确认，仅不带这个标记。令牌、分享者等夸克返回的其他字段不会缓存或返回。

统计中，`meta.available` 只计可访问的分享，`meta.passcodeRequired` 单列缺少可用提取码的分享。`meta.verified` 保留历史口径，包含这两类；`unknown` 为检查无结论，`unchecked` 为尚未检查。

盘搜索的分享来源标为 `index:pansousuo`。`meta.providers` 分别提供候选数和 `ok`、`failed` 或 `cooldown` 状态。成功结果缓存 10 分钟，单个来源失败、候选过少、有 `unknown`，或夸克请求额度还没用完就留下 `unchecked`、`contentPending`（例如到达整体期限）时缓存 2 分钟。只因额度用完而留下的分享，新的搜索也会同样留下，因此结果仍缓存 10 分钟，由 `resume=1` 继续核验。`resume=1` 从仍未核验的分享继续，并保留已有结论；首次搜索有聚合源失败时，续查只重试失败来源，并继续核验其他来源的剩余分享。续查不会延长结论的有效期：缓存最长到首次搜索后 10 分钟。没有剩余工作时直接返回已缓存的结果。机器人对夸克的请求上限为 22 次，给 Telegram 自身的调用留出余量。`refresh=1` 重新查询聚合源，单个分享的核验结果仍缓存 5 分钟。设置 `PANSOU_API_URL=off` 可关闭 PanSou，`PANSOUSUO_SEARCH=1` 启用盘搜索，`AGGREGATE_SEARCH=0` 关闭整个模块。使用资源限流器，但按 `aggregate` 单独计数：每个 IP 每分钟最多 10 次聚合搜索，与 `/api/resource` 的 10 次资源扫描互不占用。同一聚合源在 90 秒内有两个不同查询失败后暂缓访问，每个失败关键词独立到期。所有源都在冷却期时，非 `refresh` 请求返回 `503`（`Retry-After: 60`），避免每个访客都等待超时；整体期限 28 秒（机器人为 20 秒），对夸克的每一步检查都受这个期限约束。有 `unknown` 结果时，`meta.checkFailures` 按原因计数（如 `timeout`、`http_429`、`code_<夸克代码>`、`budget`、`deadline`、`subrequest_limit`、`network`），只含这些固定词，便于判断是夸克变慢、被限流还是 Worker 自身的上限。正式环境用 `AGGREGATE_SNAPSHOT` Durable Object 原子保存结果，拒绝旧发布或基于过期快照的续查覆盖更新结果。快照过期且 2 分钟内没有新的搜索开始后，对象删除自身存储（只被读取过的对象也一样）；重建后的计数从当前时间起算，删除前领取的发布序号不会再被接受。聚合检查对夸克最多 32 次请求（约 16 个分享），不读写单个分享的缓存（整个聚合结果已缓存）；平台请求数到达上限时立即停止，剩余候选计入 `unchecked` 而不是 `unknown`。

`/api/resource/quark-status` POST 正文的 `passcodes` 只用于确认页面上列出的提取码：同一分享由 `QUARK_PASSCODE_ATTEMPTS` Durable Object 统一预留尝试额度。一小时内最多保留两次正在处理或已被拒绝的尝试；没有得到夸克答复（超时、故障）的尝试只保留 10 分钟，提取码正确或分享另有结论时立即归还。夸克对某个提取码的结论（按哈希）记住 1 小时：已被拒绝的提取码直接返回 `passcodeMismatch`，不再提交，也不占额度；在首次拒绝记下之前同时提交同一个错误提取码的多个请求，合计只占一次额度；已验证可用的提取码不受次数上限限制，随时可以再次确认。额度用尽时返回 `passcodeRequired`。带有效 `proof` 的提取码（Worker 自己从页面或索引读到的）和聚合搜索在服务端核验的提取码，使用另一份每小时 4 次的额度，任何人提交的随意提取码都占不到这份额度，因此无法再把列出的提取码核验锁住一小时。这些记录全部过期后，该分享的协调对象删除自身存储。目录没有读完时，状态接口的 `contentPending` 列出待确认的分享 ID，聚合接口在相应结果与摘要中报告待确认状态。

---

### 7. 海报获取

仅从 TMDB 获取海报。已选作品应传入 `id` 与 `type`，避免匹配同名作品；没有海报时返回 `404`。

```text
GET /api/poster?title={title}&year={year}&id={id}&type={movie|tv}&refresh=1
```

`title` 必填；`year` 可选；`id` / `type` 必须同时提供；`imdb`（如 `tt1234567`）可选，必须与 `id` 一起提供，用于拒绝 IMDb 编号不一致的 TMDB 条目。`refresh=1` 绕过海报聚合及 TMDB 缓存。缓存命名空间为 `poster-v7-cache.local`，成功结果缓存 24 小时，错误不缓存。

```json
{"poster":"https://image.tmdb.org/t/p/w500/xxx.jpg","tmdbRating":6.4,"tmdbVotes":1205,"tmdb":true,"tmdbId":550988,"mediaType":"movie"}
```

---

### 8. 中文 Wikipedia 摘要

获取与片名相符的中文 Wikipedia 摘要。提供媒体类型和年份可避免误用同名小说、旧版改编或消歧义页；没有可靠匹配时返回 `404`，前端保留 TMDB 简介。

```
GET /api/wiki/zh?q={query}&type={movie|tv}&year={year}
```

**Query Parameters：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `q` | string | 是 | 搜索关键词 |

可选参数 `type` 为 `movie` 或 `tv`，`year` 为四位年份。

类型与年份校验使用消歧义后缀、摘要描述和中文简介首句中的作品身份信息，不把片名中的“小说/漫画/电视”或数字当作类型/发行年份，也不把改编原著的类型和年份当作电影自身信息。可靠年份证据与所选年份冲突时返回 `404` 并保留 TMDB 简介；同名小说和消歧义页仍被拒绝。片名中的英文句点不会截断首句。未出现年份的文本仍须通过片名和媒体类型校验；这不等同于已确认上映年份。前端请求额外携带发布版本 `v`，隔离先前发布的浏览器摘要缓存。

搜索候选均未通过校验时，Worker 再用一次 `action=query&converttitles=1&redirects=1` 请求解析标准条目名（顺序执行，避免触发 Wikimedia 对匿名并发请求的限流）（如 `狂飙 (2023年电视剧)`、`狂飙 (电视剧)`、`片名 (电影)`），因为搜索排名可能遗漏条目本身，且中文维基只保存一种字形（`狂飆 (電視劇)`），摘要接口不做简繁转换。只请求真实存在的条目；经转换解析出的条目视为同名，仍须通过类型与年份校验。可选参数 `id` 为所选剧集的 TMDB ID：首播在 11–12 月的剧集也接受下一年，1–2 月首播的也接受上一年（《繁花》2023-12-27 首播，维基记为 2024 年）；其他情况与电影一样要求年份一致，以区分改编（2017 年 1 月的《斗破苍穹》动画不是 2018 年的真人剧）。404 响应的 `lookup` 字段为 `ok` 或 `failed`，表示标准条目名解析是否成功。请求按 Wikimedia 规范使用 `iPlay/{version} (站点 URL)` 作为 User-Agent，并以 `Accept-Language: zh-CN` 获取简体文本。

多年份简介优先使用明确作品定义、首映或发行年份；修复、重新上映和导演获奖年份不能覆盖原作年份。两个真正的地区发行年份仍可分别匹配。标题消歧义年份、描述和引言分别校验，后两者出现所选年份不能抵消标题中的明确冲突。

**Example Request：**

```bash
curl "https://iplayw.hackx64.eu.org/api/wiki/zh?q=流浪地球&type=movie&year=2019"
```

**Example Response：**

```json
{
  "title": "流浪地球 (电影)",
  "extract": "《流浪地球》是一部2019年中国科幻电影...",
  "thumbnail": {
    "source": "https://upload.wikimedia.org/wikipedia/...",
    "width": 320,
    "height": 480
  }
}
```

---

## Rate Limits / Caching

Worker 通过 Cloudflare Rate Limiting bindings 按客户端 IP 限制请求：普通接口每 60 秒 60 个请求，资源搜索每 60 秒 10 个请求。计数在各 Cloudflare 节点本地执行，不是全球严格总额或计费配额。未配置 binding 时仅在开发/测试环境回退到进程内计数器；production 缺少 binding 或 binding 故障时会 fail closed 返回 `503`。预检请求不计入限流。限流或限流服务不可用响应带有 `Retry-After: 60`。

| 接口 | Worker 内部缓存时长 | 缓存键 |
|------|----------|--------|
| `/api/tmdb/search` | 24h；空搜索结果与空 IMDb `/find` 结果 1h | TMDB 原始请求 URL |
| `/api/tmdb/person` | 24h | TMDB 人物搜索与 combined credits 请求 URL |
| `/api/tmdb/detail` | 24h | TMDB 原始请求 URL |
| `/api/douban/search` | 24h；空结果 1h | `douban-search-cache.local/?q={query}` |
| `/api/douban/detail` | 24h | `douban-detail-cache.local/?id={id}` |
| `/api/resource` | 完整结果 12h；没有夸克链接的完整结果 30min；提供方或详情页部分失败 15min | `resource-search-v23-cache.local/?q={query}&id={id}&type={type}&year={year}&scope={loginStateHash}` |
| `/api/poster` | 成功结果 24h；查询失败不缓存 | 有 TMDB 身份时 `poster-v7-cache.local/?id={id}&type={type}&imdb={imdb}`，否则 `poster-v7-cache.local/?title={title}&year={year}` |
| `/api/wiki/zh` | 24h | `wiki-zh-v10-cache.local/?q={query}&type={type}&year={year}&id={id}` |

> 大部分缓存使用 Cloudflare Worker 的 `caches.default` API；聚合快照使用 SQLite Durable Object。内部命中时不向上游发起请求。TMDB 作品详情与人物条目只缓存规范化时读取的部分（前 8 位演员、导演与编剧类职务、人物的出演作品），旧的完整条目仍可直接使用。资源响应对外另设 `no-store`，不把服务器登录态结果存进浏览器 HTTP 缓存。完整成功的 `/api/tmdb/search`、`/api/tmdb/person` 与 `/api/tmdb/detail` 响应允许浏览器缓存 5 分钟，前端请求附带 `v={release}`，使历史返回/前进不必重复往返，新版本也不会读取旧版本的浏览器缓存；失败或降级结果保持 `no-store`。

详情页即使返回 HTTP 200，只要是维护、临时不可用或频率限制状态页，也会计为失败页、保留来源入口、返回部分完成并仅在 Worker 内缓存 15 分钟。普通帖子正文讨论这些问题不会被误判。缓存命名空间带版本号（当前为资源 v20、海报 v7、Wiki v9），匹配规则变化时递增，以排除旧规则产生的条目。

TMDB 返回 429、500、502、503、504 或连接中断时，Worker 最多再试两次（约 0.3 秒和 0.9 秒后，遵循 `Retry-After`，并受整次请求的期限约束）；仍失败时，作品详情、人物和首次片名搜索使用 14 天内的上一份完整答案。没有可用旧答案且原因是限流时，`503` 响应带 `code: "tmdb_rate_limited"`。

Worker 还配置了 6 小时一次的 Cloudflare Cron Trigger。定时任务只刷新 `CRON_REFRESH_TITLES`（逗号分隔，最多 12 个，超出部分忽略并记录警告）中配置的标题，绕过旧缓存重新写入 TMDB 搜索和详情缓存；任一标题的搜索或详情刷新失败时，本次运行在 Cron 事件中记为失败；未配置时不发起任何请求。

---

## 前端 API Client 参考

前端使用 `js/api.js` 中的模块与 Worker 通信。所有方法均支持 `options.signal` 传入 `AbortController.signal` 以取消请求。

### 前端搜索与恢复行为

`js/main.js` 先检查影视标题，仅在没有可靠标题匹配时查询演员；若 `searchMeta.exactPerson` 存在而最佳片名不是精确匹配（`matchedBy` 不以 `-exact` 结尾且不是 `external-id`），包含姓名的纪录片或合集不算可靠匹配，前端改为查询演员，演员不可用时仍回到这些影视候选。精确片名与演员同名时仍打开影视。命中高置信度演员时按电视剧 / 电影分组展示出演作品；影视查询则使用 `js/match.js` 对 Worker 返回的候选进行二次判断，高置信度且分数明显领先的结果会直接加载详情，中低置信度或分数接近的结果会先展示最多 6 个候选，让用户确认标题、年份和媒体类型。详情页的 TMDB 演员名以按钮形式复用演员搜索。

搜索结果会先于详情接口出现，详情接口失败时页面会保留 TMDB 搜索候选中的基础信息，并在结果顶部显示“重试详情”；详情显示后资源扫描立即开始，不再等待资源区进入视口。资源接口返回部分成功时，三个资源列表会保留可用内容，并显示“重试补全资源”；完全失败时三个资源列表各自显示可重试状态。资源列表首屏最多渲染 6 项，用户可展开到接口返回上限，减少移动端首屏高度和无效 DOM。

同一作品的详情重试保留已加载的简介、海报和豆瓣评分；确认的片名、类型、年份或 IMDb ID 变化时，会清除不再匹配的补充数据。豆瓣和 Wikipedia 查询等待详情完成后使用确认的身份。

资源扫描先查询 Worker 缓存，命中后展示上次结果，并继续发起新的扫描。新扫描结束时合并各来源，本次新发现的链接和帖子排在对应列表前面。扫描或补全失败时保留可用结果和展开状态，可再次重试。页面另外分批检查已展示的夸克链接，展开列表时检查新增可见条目。

演员候选或分享链接的加载失败后，“重试演员作品”继续请求已选人物 ID。分享链接中明确提供但无效的 `type`（包括空值）会显示错误，不按同 ID 的其他媒体类型回退；类型值会去除首尾空白并转为小写。

分享链接明确提供的 `person` 或影视 `id` 必须是 1–12 位正整数；空值、零、负数、混合字符或过长值会显示错误且不请求 API。未提供 `person` 的旧版演员姓名链接仍支持姓名搜索。

剧集详情会在 TMDB facts 和数据档案中展示总季数、总集数以及每季集数。季数数据由 Worker 归一化后交给 `js/seasons.js` 格式化，未知集数会明确显示为“待定”。搜索词带季号时，Worker 会确认该季存在后才允许加载豆瓣、Wikipedia 与资源补充信息；复制或恢复详情链接时也会保留季号。

资源请求会附带所选作品的 TMDB ID、媒体类型和年份。Worker 按作品身份隔离缓存，年份参与上游搜索与结果校验。部分成功的扫描会更新可用结果，暂时无法重扫的页面可沿用旧证据。确认访问受限后移除该页面的旧分享。

### 通用配置

| 配置项 | 值 |
|--------|-----|
| `API_BASE` | `https://iplayw.hackx64.eu.org` |
| 默认超时 | `12000ms` |

### `TmdbAPI`

```javascript
import { TmdbAPI } from './api.js';

// 搜索
const results = await TmdbAPI.search('流浪地球');

// 演员作品
const filmography = await TmdbAPI.searchPerson('汤姆·汉克斯');

// 详情
const detail = await TmdbAPI.getDetail(550988, 'movie');
```

| 方法 | 签名 | 返回值 |
|------|------|--------|
| `search` | `(query, options = {})` | `{ page, totalResults, results[], searchMeta }` |
| `searchPerson` | `(query, options = {})` | `{ person, credits[], totalResults, offset, limit, hasMore, counts }` |
| `getDetail` | `(id, type, options = {})` | 详情对象 |

### `DoubanAPI`

```javascript
import { DoubanAPI } from './api.js';

const results = await DoubanAPI.search('流浪地球');
const detail = await DoubanAPI.getDetail('26266893');
```

| 方法 | 签名 | 返回值 |
|------|------|--------|
| `search` | `(query, options = {})` | 豆瓣原始搜索结果数组 |
| `isAvailable` | `()` | 豆瓣详情返回 `503` 后 30 分钟内为 `false`，期间 `search` 返回 `[]`、`getDetail` 直接抛出 `status: 503` 的错误 |
| `getDetail` | `(id, options = {})` | `{ rating, votes, genres[], summary, imdbId }` |

### `WikiAPI`

```javascript
import { WikiAPI } from './api.js';

const summary = await WikiAPI.getSummary('流浪地球');
// 失败时返回 null，不会抛错
```

| 方法 | 签名 | 返回值 |
|------|------|--------|
| `getSummary` | `(query, options = {})` | `{ title, extract, thumbnail }` 或 `null` |

### `ResourceAPI`

```javascript
import { ResourceAPI } from './api.js';

const { resources, wpzysResources, zuidouyinResources, quarkUrls } = await ResourceAPI.search('流浪地球');
// HTTP 或网络失败时会抛出异常
```

| 方法 | 签名 | 返回值 |
|------|------|--------|
| `search` | `(query, options = {}, { refresh = false, cacheOnly = false, identity } = {})` | `{ resources[], wpzysResources[], zuidouyinResources[], quarkUrls[], resourceMeta, partial }` |
| `checkQuarkLinks` | `(ids, options = {})` | `{ available, passcodeRequired, unavailable, unknown }` |

### `PosterAPI`

```javascript
import { PosterAPI } from './api.js';

const poster = await PosterAPI.getPoster(selected.title, selected.year, {
    mediaId: selected.id,
    mediaType: selected.mediaType,
    imdbId: selected.imdbId,
    signal: controller.signal
});
// 失败时返回 null
```

| 方法 | 签名 | 返回值 |
|------|------|--------|
| `getPoster` | `(title, year, options = {}, { refresh = false } = {})` | 身份验证后的海报 / 资料对象 或 `null`；`options` 可含作品身份和取消信号 |

### 取消请求示例

```javascript
const controller = new AbortController();

// 5 秒后自动取消
setTimeout(() => controller.abort(), 5000);

try {
  const results = await TmdbAPI.search('流浪地球', { signal: controller.signal });
} catch (e) {
  if (e.name === 'AbortError') {
    console.log('请求已取消');
  }
}
```

---

## 部署与配置

Worker 源码位于 `worker/_worker.js`。自行部署时：

1. 在 Cloudflare Dashboard 创建新的 Worker
2. 使用 `npm run deploy:worker` 部署完整模块项目；`worker/_worker.js` 引用共享 `js/release.js`，不能单独上传一个文件
3. 在 Worker Settings > Variables 中添加环境变量：
   - `TMDB_ACCESS_TOKEN`（推荐）或 `TMDB_API_KEY`
   - `CORS_ALLOWED_ORIGINS`（可选，额外前端 Origin 的逗号分隔列表）

详见 [DEPLOYMENT.md](DEPLOYMENT.md) 和 [CONFIGURATION.md](CONFIGURATION.md)。
