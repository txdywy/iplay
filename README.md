<!-- GSD-DOCS: README | mode=supplement | generated=2026-04-24 -->

# 🎬 iPlay - 沉浸式观影指南与推荐系统

> 一个懂你的追剧神器：偏好分析 · TMDB 主数据 · 夸克资源直达

iPlay 是一款拥有暖色暗调影院界面的前端应用，结合个人观影偏好算法与互联网公开数据（TMDB、豆瓣、Wikipedia 剧情、夸克网盘资源），为你生成个性化的剧集推荐指数。

![iPlay 私人放映厅首页](./assets-readme-screenshot.jpg)

## ✨ 核心亮点

- 🍿 **私人放映厅** 用片名、海报和剧照呈现作品。首页可按 `/` 聚焦搜索，最近查看可直接回到选定的作品和季数。
- 📖 **推荐依据** 同屏显示百分制个人推荐和十分制平台评分。点击分数可查看分项、资料来源和偏好设置。
- 🔖 **资源筛选** 支持只看未打开、已核验可用或已加星的条目。多季剧集可选想看的季，对应资源排在前面。部分来源失败时保留已有结果，支持重试。
- 🍵 **看完还可以看** 详情页末尾按你的偏好排序相关推荐。
- 🧠 **私人定制推荐算法**：不仅看豆瓣客观评分，更结合你的主观类型偏好（喜爱喜剧/melo，拒绝恐怖/惊悚）以及全网热度，得出专属"iPlay 推荐指数"
- 🎯 **更稳的搜索确认**：高置信度结果直接进入详情，同名或低置信度结果先展示候选，避免误打开热门同名条目
- 🎭 **演员作品检索**：直接搜索演员即可按电视剧 / 电影查看出演作品，作品和详情页演员名均可继续跳转
- 🧭 **可恢复的渐进加载**：搜索结果先展示，TMDB 详情和资源扫描在后台补齐；失败时保留已加载内容并提供重试，资源列表默认分页
- 🔎 **多源夸克搜索**同时查询网盘资源社（By669）、WPZY、醉都音和 Telegram 夸克影视频道。夸克直链集中展示，原帖按来源分区，可核对版本。片名后加「动画片」或「动画版」可筛选动画作品。
- 🤖 **Telegram Bot**：在 Telegram 里发送片名或演员名，用按钮查看详情、推荐指数、演员作品并扫描夸克资源，一键复制提取码（配置见 [docs/TELEGRAM.md](docs/TELEGRAM.md)）
- ⚡️ **全无感破墙架构**：使用 Cloudflare Worker 完美绕过浏览器 CORS 跨域限制，实时抓取 TMDB、豆瓣和资源站数据
- 📦 **真正的 Serverless**：前端纯静态托管于 GitHub Pages，零服务器运维成本

## 🏗 技术栈与架构设计

本项目采用极致轻量级的"前后端分离 Serverless"架构：

### Frontend (前端)
- **核心框架**：HTML5 + Vanilla JavaScript (ES Modules)
- **生产 JavaScript**：esbuild 将源码合并压缩为单个 `assets/app.min.js`，减少依赖发现瀑布和传输体积
- **视觉样式**：Tailwind CSS CLI
- **部署平台**：[GitHub Pages](https://pages.github.com/)
- **特点**：前端结构轻量，样式通过本地 Tailwind CLI 生成

### Backend (后端代理抓取层)
- **运行环境**：[Cloudflare Workers](https://workers.cloudflare.com/)
- **核心逻辑**：TMDB 优先，豆瓣 / Wikipedia 作为补充来源，Worker 统一做数据聚合和跨域代理
- **特性**：全球 CDN 边缘节点计算，处理跨域(CORS)和数据聚合

## 📁 项目结构

```
iplay/
├── index.html              # 主入口页面（暗黑影院主题 UI）
├── assets/app.min.js        # 生成并提交的生产 JavaScript，勿手工修改
├── scripts/build-frontend.mjs # 固定版本 esbuild 构建入口
├── css/
│   ├── input.css           # Tailwind 入口、首页与导航
│   ├── base.css            # 颜色、字体与通用控件
│   ├── catalog.css         # 同名选片、演员和收藏
│   ├── work.css            # 作品详情、评分与简介
│   ├── resources.css       # 资源列表、状态与操作
│   └── output.css          # Tailwind CLI 构建产物（已 minify）
├── js/
│   ├── main.js             # 前端主逻辑：搜索、渲染、详情展示
│   ├── api.js              # API 客户端封装（TMDB/Douban/Wiki/Resource/Poster）
│   ├── resources.js        # 按页面合并资源快照与密码证据的纯状态逻辑
│   ├── match.js             # TMDB 候选排序与歧义确认规则
│   ├── seasons.js           # 剧集季数格式化与资源标题的季数识别
│   ├── quark.js            # 夸克链接与提取码复制文本格式化
│   └── scorer.js           # 个性化推荐打分算法与标签体系
├── worker/
│   ├── _worker.js          # Worker 入口：路由、CORS、定时刷新
│   ├── core.js             # 共享基础：校验、缓存、限流、超时
│   ├── tmdb.js / douban.js / wiki.js / poster.js / resources.js   # 各数据源
│   └── telegram.js         # Telegram bot
├── tests/                  # Node.js 内置测试运行器测试
├── package.json            # npm 脚本与开发依赖
├── wrangler.toml           # Cloudflare Worker 部署配置
└── README.md               # 本文件
```

## 🚀 部署属于你自己的 iPlay

### 1. 部署后端 (Cloudflare Worker)
1. 使用 Node.js >= 22.13.0，克隆仓库并运行 `npm ci`。
2. 运行 `npm run wrangler -- login`，使用 Wrangler 部署完整 ES Module 项目；不要只复制 `worker/_worker.js` 到 Dashboard，因为它还引用共享版本模块。
3. 在 Worker 的 **Settings** -> **Variables** 中配置：
   - `TMDB_ACCESS_TOKEN`：TMDB v4 Read Access Token（推荐）
   - 或 `TMDB_API_KEY`：TMDB v3 API Key（二选一）
   - `CORS_ALLOWED_ORIGINS`：可选，额外允许的前端 Origin，多个值用英文逗号分隔
4. Wrangler 会读取 `wrangler.toml`，自动配置生产限流 bindings、`ENVIRONMENT=production` 和 `0 */6 * * *` 定时预热。
5. 记录下部署成功后的 Worker 域名（例如：`https://iplay-api.yourname.workers.dev`）。
6. 如果使用 Cloudflare CLI，也可以执行：
   ```bash
   npm run wrangler -- secret put TMDB_ACCESS_TOKEN
   ```
   然后按提示粘贴对应的密钥值。
7. 首次配置或自动发布故障时，可使用本机 Wrangler OAuth 部署：
   ```bash
   npm run deploy:worker:dry-run
   npm run deploy:worker -- --message "本次变更说明"
   ```
   首次使用前运行 `npm run wrangler -- login`，并确认本机账号具备 Worker 部署权限。命令会读取 `wrangler.toml`，使用 `--keep-vars` 保留 Cloudflare Dashboard 中已有的变量和密钥。
8. 本仓库生产 Worker 已连接 Cloudflare Workers Builds：功能分支构建预览，合并到 `main` 后自动部署 Worker；GitHub Pages 独立发布前端。自托管时在 Worker **Settings → Build** 连接仓库并确认生产分支。两个发布均完成后运行 `npm run test:live`；详见 [部署指南](./docs/DEPLOYMENT.md)。
9. `.github/workflows/deploy-worker.yml` 保留为手动工作流；若未来改为 GitHub Actions 部署，需配置 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。

### 2. 部署前端 (GitHub Pages)
1. Fork 本仓库。
2. 修改 `js/api.js` 中的 `API_BASE`，将生产地址指向你刚刚部署的 Worker 域名：
   ```javascript
   const API_BASE = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
       ? 'http://localhost:8787'
       : 'https://iplay-api.yourname.workers.dev';
   ```
3. 运行 `npm run build`，提交源码及 `assets/app.min.js`、`css/output.css` 后推送到 GitHub。
4. 将你的 GitHub Pages Origin（例如 `https://yourname.github.io`）加入 Worker 的 `CORS_ALLOWED_ORIGINS`。
5. 在 GitHub 仓库的 **Settings** -> **Pages** 中，选择 `main` 分支作为 Source 进行部署即可。

### 3. 本地预览与验证
1. 使用 Node.js >= 22.13.0（推荐 24 LTS），安装依赖并生成样式：
   ```bash
   npm install
   npm run build
   ```
2. 在一个终端中准备本地密钥并启动 Worker：
   ```bash
   cp .dev.vars.example .dev.vars
   npm run wrangler -- dev
   ```
   本地页面会按 `js/api.js` 的配置请求 `http://localhost:8787`；至少需要在 `.dev.vars` 中配置 `TMDB_ACCESS_TOKEN` 或 `TMDB_API_KEY`。
3. 在另一个终端中启动静态服务器：
   ```bash
   python3 -m http.server 8080
   ```
4. 打开 `http://localhost:8080`，搜索一个中文片名、一个中文剧集名和一个英文片名。
5. 确认 TMDB 结果优先展示，Douban 仅在需要时补缺；同名结果会先要求选择候选，剧集详情会显示总季数、总集数和每季集数。

## 🛠 自定义你的打分算法
详情页「推荐偏好」面板可以直接调整每个题材的权重（-5 到 5，保存在当前浏览器）。想修改所有人的默认值，再改 `js/scorer.js` 里的 `PREFERENCE_WEIGHTS` 常量。

推荐指数的基础分优先用豆瓣评分（取到时），否则用 TMDB；评价人数少的评分会向常见水平收拢，热度按各自来源的人数量级计算。

## 🧪 可用脚本

| 命令 | 说明 |
|------|------|
| `npm run build` | 构建生产样式与单文件 JavaScript (`css/output.css`、`assets/app.min.js`) |
| `npm run build:js` | 使用锁定的 esbuild 0.28.2 重建生产 JavaScript |
| `npm run lint` | 使用 ESLint 检查项目 JavaScript 代码规范 |
| `npm run test:coverage` | 仅统计 Node.js 测试实际加载的 `js/` 和 `worker/` 源码；DOM 交互另由浏览器测试验证 |
| `npm test` | 依次运行 Node.js 测试、lint 和生产构建 |
| `npm run test:runtime` | 在真实 workerd 中验证生产 bindings、缓存、并发响应流、HTMLRewriter 和限流；上游使用本地 mock |
| `npm run test:browser:ci` | 自动启动隔离 Chrome，验证移动端和桌面交互 |
| `npm run test:performance` | 测量固定 API/字体隔离条件下的加载、分页和资源展开；`PERF_PROFILE=desktop` 切换桌面环境 |
| `npm run test:performance:worker` | 以固定上游时延测量资源调度，无真实网络或凭据 |
| `npm run test:performance:search` | 对比历史版本与当前公开搜索路由的合成成本、完整响应和上游调用序列 |
| `npm run test:performance:parser` | 测量普通及接近正文上限的资源解析；不访问真实网络 |
| `npm run test:performance:images` | 使用预先下载的真实 JPEG 字节模型核对五组屏幕密度；准备步骤见脚本及测试文档 |
| `npm run test:live` | 核对生产 HTML、全部 JS 模块、CSS、版本和真实 API；单独报告可选来源可用性 |
| `npm run wrangler -- <command>` | 使用仓库锁定版本的 Wrangler 运行本地 Worker 或部署命令 |

## 📜 协议

[ISC License](./LICENSE)
