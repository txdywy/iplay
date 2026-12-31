# Changelog

## [Unreleased]

## [1.2.2] - 2026-12-31

### Fixed

- 用「作品名 + 大电影 / 剧场版 + 篇名」也能找到电影：搜「chiikawa 大电影 海岛篇」会列出《超剧场版吉伊卡哇：人鱼之岛的秘密》供选择。篇名对不上片名时，按作品名列出候选，简介或片名提到该篇的排前面，不会直接打开。机器人同样生效。
- 识别「大电影」「剧场版」「电影版」「映画」「the movie」和繁体的「電影」「電視劇」等类型词；「chiikawa 电影」这类英文名加中文类型词也能找到。
- 译名里多一个或少一个「之」「的」不再影响搜索（人鱼岛的秘密 / 人鱼之岛的秘密）。
- 片名以「剧场版」等开头的电影，按去掉这个开头的名字搜资源，资源帖多半不写它。

## [1.2.1] - 2026-12-23

### Fixed

- 剧集资源里漏掉的同名特别篇、总集篇和衍生剧：识别「片名：副题》·2026·」「片名：副题》（2022年）」「片名 VS 副题 (2024)」等写法，以及被简写的衍生剧名（《行尸走肉：死亡之城》常写成「死城」）。写明附带本剧的合集仍会保留。

## [1.2.0] - 2026-12-23

### Added

- 首页新增「本周热门」：取 TMDB 本周热门影视，按你的推荐偏好打分排序，最多 6 部；首屏显示后才加载，取不到时不显示。
- 详情页和机器人卡片显示连载剧的进度：更新到第几集、下一集哪天播出、新一季哪天开播；未上映的电影显示上映日期。
- 机器人：选了某一季后，夸克资源、聚合搜索、资源帖和翻页都会记住这一季，把写明该季的资源排在前面，返回卡片时也停在这一季。

### Changed

- 演员页的「高分作品」从全部作品里挑，不再只看最新的 36 部；点一下直接打开。
- 线上 Worker 不再允许来自 localhost 网页的跨域请求，本机运行的 Worker 不受影响。

### Fixed

- 同名衍生作品混进资源：《鱿鱼游戏》不再列出综艺《真人挑战赛》，《行尸走肉》不再列出《死亡之城》等衍生剧，《名侦探柯南》等剧集不再列出同名剧场版。聚合搜索会同时检查分享本身的名字。
- 动画不再配上同名真人剧的维基百科简介，反过来也一样。
- 搜「海贼王」能找到动画本身（TMDB 收录为《航海王》），不再只有《海贼王女》和剧场版。

## [1.1.1] - 2026-12-22

### Fixed

- 搜「進擊的巨人」不再打开真人版电影，先查繁体片名再认别名。
- 搜英文名时，如果中文资料里只有同名冷门作品，会再用英文查一遍（Parasite 能找到《寄生虫》）。
- 选季时识别「片名1-3合集」这类写法。

## [1.1.0] - 2026-12-22

### Added

- 多季剧集可在资源区选择「想看」第几季：标题、分享名或文件夹名写明该季（含 S02、第二季、片名2、1-3季）的资源排在前面，选择会写入分享链接。
- 详情页末尾新增「看完还可以看」：取 TMDB 的相关推荐，按你的推荐偏好打分排序，最多 6 部。
- 手机上点「分享」直接打开系统分享面板；聊天软件内置浏览器不支持新版复制接口时改用旧接口复制。

### Changed

- 聚合搜索一次没核验完时自动继续核验一次，不必手动点「继续核验」。
- 资源扫描：By669 有结果后马上开始读帖，不再等最慢的 Telegram 频道。
- 没有评分的作品在分数旁注明「暂无评分，仅为估算」；尚无集数的季显示「待定」。

### Fixed

- 搜索时常报「数据服务暂时不可用」：TMDB 限流或短暂出错时，Worker 会稍等再试，仍失败则使用 14 天内的旧资料；网页端断线时也会自动再试一次。
- 搜不到或搜错的片名：繁体名（進擊的巨人）、英文名（Parasite）、别名（哪吒2、刺激1995）、带版本年份（1986版西游记）、带季数（鱿鱼游戏2、咒术回战第二期）和「周星驰电影」。
- 同名冷门作品不再盖过大家要找的作品（搜「哪吒」会让你选）；搜尚未上映的续集不再直接打开前作。
- 资源匹配：识别「39集全」「三季」「更至39集」等写法、片名本身带年份的作品（请回答1988）、只在正文写年份的电影帖；链接后紧跟文字、表情时不再截错；不再把带花絮、附原著小说的影视资源当成非影视内容。
- 聚合搜索：两个聚合源同时失败时自动再试一次；没写年份的电影分享，核对分享内容后再决定是否显示。

## [1.0.99] - 2026-12-21

### Fixed

- 资源筛选「已核验可用」：此前只核验显示在第一页的链接，其余从未核验也就一直不出现；现在会继续核验隐藏的夸克链接，核验中显示剩余条数。帖子链接栏（论坛原帖）没有可核验的夸克分享，改为直接说明。
- 某栏没有任何链接时切到「已核验可用」，核验完成后的重排不再在控制台报错。
- 选过「星标」或「已核验可用」后，下次打开不再丢掉之前保存的「只看未打开」。
- 推荐依据：扣了「简介资料不足」2 分时，分项相加与总分因取整对不上，现在也会注明「总分按未取整的分项计算」。
- 窄屏下（含 macOS Safari、Firefox 和 iPad）点「最近搜索 / 试试搜索」的词，不再因搜索框先失焦、词条先被隐藏而点不中。
- 「最近查看」在当前页面直接打开作品，不再整页刷新；清除记录后不再在手机上弹出键盘。
- Worker 聚合搜索：判断分享名是否对应作品时改用线性匹配，片名较长、分享名重复字较多时不再卡死整个请求（此前最坏可达数十秒并超出 CPU 限制）。

## [1.0.98] - 2026-12-14

### Changed

- 首页采用暖色放映厅背景和宋体标题。搜索候选按类型、年份对齐，演员作品、收藏和详情采用统一排版。
- 详情页并列显示个人推荐和平台评分，标明各自满分。点击分数可查看来源、取整与扣分说明，推荐算法保持不变。
- 手机端将集数和时长移到片名下方，优先显示资源、收藏和分享。资源区精简扫描提示，保留筛选、核验状态和原始信息。

### Fixed

- 移除错误放在文档头部的重复记录区。最近查看可直达指定季，和搜索记录分开清除。
- 修复减少动态效果时按 Esc 收起搜索建议的延迟。窄屏下分开放置复制和返回搜索按钮。

## [1.0.97] - 2026-12-13

- 新增最近查看、首屏推荐指数、简介折叠、已核验和星标筛选，优化同名候选、演员数量和移动端布局。

### Changed

- 推荐指数：豆瓣暂时拿不到评分时，中文作品（TMDB 原语言为中文或粤语）的 TMDB 评分改按「TMDB 上的中文作品」标准换算。TMDB 上中文剧的评价人数通常只有几十到几百（如《繁花》71 人），此前按欧美作品的标准会被当作冷门、评分被大幅拉低（《繁花》约 60 分），现约 71 分。豆瓣评分可用时仍优先用豆瓣。Telegram 机器人同样生效。
- 豆瓣详情页拒绝 Worker 访问后，Worker 6 小时内不再重试（原为 30 分钟），少浪费免费套餐有限的子请求次数。

### Fixed

- 聚合搜索和资源扫描：标题只写格式标签（如「[MOBI-AZW3-EPUB]」）或写明「电子书」的电子书分享不再当作影视资源列出。此前只识别带扩展名的写法（如「.epub」）。

## [1.0.96] - 2026-12-10

### Fixed

- 网页字体重新加载：字体请求的字重范围超出 Instrument Sans 实际提供的 700，整套字体此前一直加载失败。范围改为 400–700，原来的 800 字重改为 700。
- TMDB 新上线一季时，Worker 缓存的季列表（最多一天）过期会先向 TMDB 复核，不再误报「未找到第 N 季」。复核后仍没有的季号一小时内不再重复复核。
- 资源帖中，`<br>` 后换行写的提取码不再丢失；夸克链接紧贴「提取码」字样时，不再被丢弃或丢失提取码。
- 聚合搜索：多位访客同时冷启动同一作品时，不再一齐提交错误的列出提取码，把正确的备选提取码锁住一小时。
- 资源扫描进行中点「重试补全资源」不再发起第二次聚合搜索，也不再丢弃第一次的结果。
- 「收起列表」后视口回到「显示更多」按钮处，焦点不再落在屏幕外；粤语作品显示「粤语」，不再显示「语言 cn」；在聚合列表点收藏只重绘一次，焦点按钮保持可见。
- Telegram：按钮操作失败（非 Telegram 自身故障）时立即回复「操作失败」，不再静默重试 45 秒无回应。聚合结果里点「🔙 夸克链接」不再把已核验列表覆盖成「已过期」，并可返回聚合结果。
- 定时刷新最多处理 12 个标题，以符合免费版每次 50 个子请求的上限；超出的标题会记录警告，某个标题刷新失败时本次运行如实记为失败。
- 查不到结果的 IMDb 编号只缓存 1 小时，与空搜索相同，此前为 24 小时。

### Performance

- 详情确认后立即开始扫描资源，手机上不再固定等待约 800 毫秒。
- 分季搜索（如「怪奇物语 第二季」）在 TMDB 列有该季时直接带回详情，少一次往返，简介、豆瓣和资源更早开始加载。
- 首屏背景图按屏幕宽度预加载；首页提示点的脉冲动画改为只用 transform 和 opacity，不再每帧重绘阴影，输入更跟手。
- 豆瓣不可用的标记在刷新页面后保留 30 分钟，不再每次加载都重复两次失败的请求。
- Worker 资源扫描：
  - By669 搜索结果已经带有帖子正文，只有一楼的帖子直接复用，最多省去 12 次详情页请求。
  - 详情页在各自来源返回后即开始请求，不再等最慢的 WPZY 搜索。
  - 判断失败页时不再为了一个长度检查剥离整页 HTML。
- Worker TMDB：
  - 缓存的详情只保留页面用到的演职员（前 8 位演员和导演、编剧），每次读取解析的数据大幅减少。
  - 「第N部」续集搜索与原搜索并行。
  - Telegram 搜索不再先做网页专用的预取、再重复读取同样的 TMDB 数据。
- 聚合搜索：
  - 因单次请求预算没核验完的快照按完整结果缓存，由「继续核验」补全，热门作品不再每 2 分钟重跑整次搜索。
  - 备选提取码核验省去一次重复的无密码请求。
- Durable Object 存储会回收：过期的提取码核验记录和聚合快照由闹钟清理，不再永久保留。
- Telegram：
  - 群聊闲聊、服务消息和机器人消息直接确认，不再写入收件箱。
  - 收件箱不再在 48 小时后被唤醒，只为删除一条去重记录。
- Worker 部署包启用压缩，上传体积约从 304 KiB 降到 166 KiB。

### Changed

- 开发工具链：wrangler 升级到 4.172.1，miniflare 与之对齐（5.20261207.1），minimatch 的覆盖版本改为 11.0.12，`npm audit` 结果为 0。受影响的只是开发和部署工具，不影响线上代码。
- CI 浏览器冒烟任务去掉两个没有用到的步骤：安装 Chrome 和安装依赖。浏览器冒烟测试去掉多余的固定等待。
- 删除失效的解析差分脚本、两个没人调用的导出（`findBestMatch`、`resetSeenTelegramUpdates`），以及提取码协调器中没有用到的 DELETE/PATCH 接口；测试文档与现行代码对齐。

## [1.0.95] - 2026-12-09

### Fixed

- 聚合搜索不再列出索引挂在本作品名下、实际是另一部作品的分享（例如搜「庆余年」出现「密室逃生2 (2021) 4K」）：分享标题带年份却与片名毫无关系时隐藏并计入「不是本作品」。乱码命名（「庆余N」）和没有年份的简称照常保留。
- 聚合源冷却只记录聚合源自身的故障：被拒绝的请求（4xx，429 除外）和调用方缩短期限导致的超时（如 Telegram 机器人）不再让同一机房的所有搜索暂停。
- 在另一个标签页收藏或取消收藏后，本页按钮同步更新，不再把「收藏」点成「取消收藏」；最近搜索也同步。
- 演员作品卡片的读屏名称包含年份、评分和角色，不再只读「查看剧集 片名」。

### Performance

- 切换作品时环境光只在背景光层渐变，不再让整页每帧重新计算样式 1.4 秒；去掉按钮、标签和评分胶囊上的背景模糊和全屏噪点的混合模式，桌面滚动不再掉帧。
- 搜索加载和结果出现时页面先占满一屏，页脚不再跳动（此前布局偏移约 0.1）。
- Worker：片名匹配只看匹配处附近的文字（长帖子 CPU 约降至四分之一）；每个资源页只规范化一次；续查不再重复查询片名别名；PanSou 对冲请求中落败的一方会被取消；夸克状态批次按 50 次子请求上限分配预算；提取码签名在同一响应内复用。
- 读屏在一次搜索中的播报大幅减少：海报、简介状态和已打开计数不再是实时区域，聚合摘要在核验完成后才播报。

### Changed

- 后台任务失败按来源记录（`aggregate_check_failed`、`quark_check_failed`），不再都记成定时刷新失败；删除几个无用的包装函数和重复引用。

## [1.0.94] - 2026-12-09

- 分季链接区分作品不存在和所选季度不存在，演员候选页和空搜索页同步浏览器标题。
- 修正小样本高分被描述为低分，以及存储不可用时偏好重置误报成功。
- WPZY 会话绑定缺失或初始化失败时使用访客模式，夸克核验复用同次请求的提取码摘要。

## [1.0.93] - 2026-12-09

### Security

- 提取码核验不能再被人为锁死：此前任何人对一个分享提交两次错误提取码，所有用户在一小时内都无法确认该分享的真实提取码。现在 Worker 给自己列出的提取码附上签名（`passwordProof`），网页回传签名后使用另一份额度；聚合搜索在服务端核验的提取码也使用这份额度。随意提交的提取码仍按原规则每小时最多两次。

### Fixed

- 推荐指数校准：没有评分的作品不再排在 7 分作品前面；评价人数很少的高分会向常见水平收拢并注明「仅供参考」；热度按来源的量级计算，国产剧不再因 TMDB 评价少被一律标为冷门；取到豆瓣评分时优先用豆瓣评分和人数；「Wiki 收录」改称「有中文维基百科条目」，「w+人评价」改为「万+人评价」。
- 分享链接里的 `title` 未经 TMDB 确认前，若条目不存在或无法确认，标题改为「条目不存在 / 作品尚未确认」，不再一直显示链接里的文字；`title` 和 `actor` 参数最多取 100 字。
- WPZY 会员会话协调（Durable Object）暂时不可用时，资源搜索改为以访客身份继续（不发送会员 cookie），By669、醉都音和频道照常返回，不再整体 503；响应带 `X-iPlay-Degraded: wpzy-session`。

### Changed

- 浏览器标签页标题随页面变化：详情页「《片名》· iPlay」，演员页「演员名 · iPlay」，候选页「「搜索词」的搜索结果 · iPlay」。
- README 的偏好说明改为页面上的「推荐偏好」面板。

## [1.0.92] - 2026-12-08

- 网页与 Telegram 支持《信号》第 2 季的简繁、英文和韩文别名；以季度年份匹配。
- 英文同名电影仍可搜索；候选结果独立携带季数，不影响普通数字片名。

## [1.0.91] - 2026-12-04

- 聚合来源续查保留其他来源已核验的分享；网页与 Telegram 分开显示可访问、需要提取码和待核验。
- Telegram 遇到明确的发送限流时，按返回的等待时间安排队列重试，不抢发通用失败提示。
- 浏览器海报冒烟测试使用普通缓存行为，验证复用和切换页面后的过期海报回调。

## [1.0.90] - 2026-12-03

### Fixed

- 在详情、演员或候选页清空搜索框后回车，不再清掉当前页面（此前只剩报错，返回键直接离开网站），改为提示并保留页面。
- 论坛和频道栏不再列出「【游戏资源】」「【有声书】」等非影视帖子，与聚合搜索使用同一套过滤规则。
- 聚合区标题改为「聚合搜索」（列表里也有待确认的条目）；三个都在续查的按钮合并为一个「继续核验（N 条）」。
- 推荐偏好输入框改为 16px 文字和 44px 高度（iOS 不再放大页面）；超出 -5 到 5 范围的分值会提示错误，不再悄悄改值后显示「已保存」。
- 重新排序后已知的核验结果同步显示，展开列表时页面不再跳动。

### Changed

- 文案统一：「复制提取码」、核验状态统一为「核验中 / 待核验 / 未能确认」；无标题分享显示「夸克分享」；「同名帖」改为「同名」；聚合来源统一写作「频道 @名称」；未扫描的是「帖子」而非「来源」。
- 详情页副标题去掉容易被误读为评分的 TMDB 编号。
- 夸克分享的内容（文件夹名）直接显示在行内，不再只在悬停提示里。
- 手机上悬浮按钮改为左下角圆形图标（不再挡住收藏和失效按钮），页脚留出空间；触屏点击只回到顶部，不再弹出键盘。按钮改名「回到搜索」。
- 加星标有提示；收藏按钮不可用时说明原因；收藏数量有读屏标签；复制提取码按钮带上分享标题。
- 演员页切换筛选时保留原有卡片（半透明）直到新结果到达；排序按钮直接显示当前方式「排序：按年份 / 按评分」。
- 资源扫描开始前只保留一个「开始扫描资源」按钮；手机上隐藏行首装饰图标给标题留空间。
- 快捷标签、筛选和清除按钮的点击区域达到 44px；提示标题去掉中文字间距；候选标题聚焦时不再出现大白框；已打开序号对比度提高；搜索失败不再被读屏重复朗读。

## [1.0.89] - 2026-12-02

- 聚合搜索保留已核验的分享，只重试暂时失败的聚合源；Durable Object 拒绝旧快照覆盖新结果。
- Telegram 按实际消息长度分页，长链接仍可翻页查看；Webhook 先持久化接收，再用可恢复后台处理和发送检查点避免重复回复。
- 网页在聚合重试失败时标注保留的上次结果；夸克提取码移到 POST JSON，GET 只检查无凭据状态。

## [1.0.88] - 2026-12-02

### Performance

- 「10 分钟内不重扫」也适用于只因论坛帖子需回复或 VIP 而不完整的扫描（其余来源均正常）：这类帖子重扫同样读不到，此前热门作品几乎每次都被判为部分完成而重扫。

## [1.0.87] - 2026-12-02

### Fixed

- 提取码额度：同一分享在多个索引中列出不同提取码时，每次新的聚合搜索都会重新提交已被拒绝的提取码，一小时内把额度用完，连正确的提取码也无法确认。现在夸克的结论按提取码记住 1 小时：已拒绝的不再提交，已验证的不受次数限制。
- 聚合续查：首次有聚合源失败时，续查会重新查询该源；续查不再延长已有结论的有效期；没有剩余工作时直接返回缓存。
- Telegram 机器人的聚合搜索给自身的调用留出平台请求余量，避免最后一次编辑消息失败、停在「⏳」。
- 网盘列表：排序后新进入第一页的链接也会核验；后台核验结果不再展开整个列表或滚动页面；指针或键盘焦点在列表中时不重排，点击链接也不再即时重排；「标记失效」按分享和提取码记录，重新扫描或在其他栏目出现时保留。

### Performance

- 10 分钟内完成的完整扫描直接使用缓存，不再每次重扫（约省 4 秒和一整轮上游请求）。
- 资源扫描在详情显示后 0.8 秒开始（原 1.5 秒）。
- 同一时刻渲染的各栏目合并发送夸克状态检查，最多 3 批并行（原逐批串行）。
- 核验结果到达后合并在 0.7 秒内统一排序，不再每批重建整个列表。

## [1.0.86] - 2026-12-01

### Fixed

- 聚合续查优先处理未核验结果，保留已完成的检查，区分备用提取码待确认和明确错误。
- 资源重排不再触发额外的后台核验，自动重试和键盘焦点更稳定。
- 按来源保存新的失效标记，来源栏统一处理提取码冲突，聚合来源降级时提示并可重试。
- 修复片名中包含非影视关键词时的误拦，Telegram 聚合操作为发送结果预留时间。

## [1.0.85] - 2026-11-30

### Added

- 网盘资源支持本机标记和撤销失效，列表结合本机访问次数、星标和核验状态排序，已标记或核验失效的资源排在末尾。

## [1.0.84] - 2026-11-23

### Fixed

- 热门作品的聚合结果约一半显示「未确认」：线上诊断确认是免费版 Worker 每次调用 50 次平台请求的上限（缓存读写也计入）。聚合检查不再读写单个分享的缓存，每个分享从 4 次降到 2 次请求，预算改为 32 次；达到平台上限时立即停止，剩余候选记为「未检查」。
- 网页的夸克状态检查每批从 12 个降到 8 个，避免同一上限；接口仍接受 12 个。

## [1.0.83] - 2026-11-23

### Fixed

- 没有得到夸克答复的提取码尝试只占用额度 10 分钟（被拒绝的仍为 1 小时），夸克变慢时不会把分享的提取码核验锁住一整个小时。

### Added

- 聚合接口在有未确认结果时用 `meta.checkFailures` 按原因计数（超时、限流、夸克代码、预算、期限等），用于定位热门作品大量「未确认」的原因。

## [1.0.82] - 2026-11-23

### Fixed

- 跨节点协调夸克提取码尝试额度，Telegram 白名单无有效成员时拒绝访问。
- 频道部分故障保留该频道的旧资源。网页按提取码核验、更新所有对应卡片，并保留聚合中可用的新提取码。
- 聚合检查区分可访问和目录待读取，年份冲突不会获得内容匹配标记，各关键词失败独立过期。
- 过滤更多续集标题写法，搜索中清空后保留输入焦点。

## [1.0.81] - 2026-11-22

### Fixed
- 夸克有效性检查（`/api/resource/quark-status`）每一步最多等 7 秒，整批 15 秒为限：线上实测夸克从边缘节点响应要 3 到 4 秒，偶尔超过 4.5 秒，原先 4.5 秒的超时会让这些检查变成「暂未确认」，线上冒烟也因此偶发失败。整批期限保证在网页 20 秒的等待之内结束。

## [1.0.80] - 2026-11-22

全面代码审查后的修复。

### Security
- 夸克检查接口不再能被用来猜提取码：同一个分享一小时内最多接受两次错误提取码（所有调用方合计），之后不再提交给夸克，只返回「需要提取码」。

### Fixed
- 聚合搜索的整体期限现在约束到每一步夸克检查：以前期限只在开始检查某条分享前判断，单次请求可能拖到近一分钟，机器人也可能超出 Telegram 后台处理时间而停在「⏳」。
- 提取码那一步没有得到确定答复（超时、限流或预算用完）时，结果记为「暂未确认」并且不缓存，不再被当成「需要提取码」缓存 5 分钟；读取内容没完成的结果也不缓存。
- 熔断改为同一聚合源在 90 秒内有两个不同查询失败才触发，单个难查的关键词不会让所有人都用不了聚合搜索。
- 「只查 Telegram」的补充请求改为在「全部来源」2.5 秒没回来或已失败时才发出，健康时只请求一次，减轻公共实例负担。
- 提取码来自旧帖时，来源和日期也显示那条旧帖。
- 前端：给链接加星标后，只属于醉都音或 Telegram 的分享不再回到「夸克直链」；切换作品时清除上一部的聚合面板；同时进行的聚合请求只采用最新一次，重试按钮不再丢失；聚合模块的操作按钮在内容不变时保留，键盘焦点不再丢失；聚合结果与所有来源列去重；摘要只在内容变化时更新；「暂未确认」的检查会在约 3 秒后自动重查一次。
- 续集过滤识别更多写法（「冰雪奇缘.2.2019」「冰雪奇缘·2」「《冰雪奇缘》2」「Frozen II」），「流浪地球 1+2 合集」不再被当成续集排除。
- 频道搜索并发限制为 3，频道名匹配不区分大小写；运行时测试覆盖全部默认频道（此前 6 个里有 5 个在测试中静默失败）。

### Docs
- `QUARK_CHANNEL_SEARCH`、`QUARK_CHANNELS` 移到普通变量表并补进 CONFIGURATION.md；预览环境启用频道搜索；API 文档修正聚合搜索的限流说明，补充熔断、期限和提取码尝试上限。

## [1.0.79] - 2026-11-22

### Fixed

- 聚合搜索的同一分享有两种索引提取码时，首个码被明确拒绝后可核对另一来源的码。
- 续集标题匹配保留片名后有小数体积或音轨规格的正常结果。

## [1.0.78] - 2026-11-22

### Added

- 网页和 Telegram 的夸克聚合搜索接入盘搜索开放索引，和 PanSou 独立查询，共用作品匹配、去重和分享核验。

### Fixed

- 电影资源匹配识别片名后的空格及续集编号，避免误收相邻年份的续集。

## [1.0.77] - 2026-11-22

### Fixed
- 聚合搜索在公共聚合源过载时不再让每个人干等：「全部来源」和更快的「只查 Telegram」同时请求，先成功的用（全部来源 2 秒内也回来则优先用它，结果更多）；源头失败后 90 秒内，后续访客立即得到「暂时不可用」（503），点「重试」仍会真正请求。实测公共实例 `so.252035.xyz` 当前严重过载（从 Worker 5 次请求全部超时），稳定可用需要自建实例，部署文档新增「自建 PanSou」一节。

## [1.0.76] - 2026-11-22

### Changed
- 网盘资源排版统一：两排各三列，每列都有图标徽章、标题、计数和说明——第一排「夸克直链 / By669 / WPZY」，第二排「醉都音 / Telegram 频道 / 聚合搜索」。聚合搜索改为和其他来源一样的普通列。
- 醉都音和 Telegram 频道两列改为列出各自帖子里提取到的夸克链接（带提取码、复制按钮和核验标记），没提取到链接的帖子仍保留原帖入口；「夸克直链」只放 By669 与 WPZY 原帖里的链接，同一分享不再在多列重复。
- 所有夸克链接统一核验标准：是否可访问、页面列出的提取码是否可用（只尝试一次）、分享里有没有内容。标记为「分享可访问 · N 项内容」「提取码可用 · N 项内容」「分享可访问 · 无内容」「需要提取码」「提取码不符」或具体失效原因，鼠标悬停可看分享里的前几个名字。聚合搜索隐藏能打开但没有内容的分享。

### Added
- Telegram 频道从 1 个扩展到 6 个：在 PanSou 收录的 66 个公开频道里，用 5 部片子测试「标题对得上且带夸克链接」的帖子数，选出 yunpanx、hdhhd21、yydf_hzl、Quark_Movies、bdbdndn11、baicaoZY。新的通用解析器能识别「名称：」「【标题】：」及表情开头等不同写法；单个频道失败不影响其他频道，结果在频道间交错，最多 10 条帖子。可用 `QUARK_CHANNELS` 覆盖频道列表。
- 夸克检查接口新增 `content=1`（读取顶层内容）和 `pwd=分享ID:提取码`（验证列出的提取码），不带参数时行为不变。

## [1.0.75] - 2026-11-22

### Added
- Telegram 机器人接入聚合搜索：详情卡片和夸克资源页新增「🌐 聚合搜索」。结果和网页版一样先逐条到夸克核验再显示——分享是否有效、提取码是否通过（「已核验」）、分享里的文件夹名、「内容匹配」和来源；每页 5 条，📋 复制提取码，翻页只读缓存，聚合源不可用时给出提示并可重试。打开和重新搜索按资源扫描计入限流；机器人侧整体期限 20 秒，避免超出 webhook 后台处理的时间。
- `handleAggregateSearch` 支持 `cacheOnly`（缓存未命中返回 410）和 `timeoutMs`。

## [1.0.74] - 2026-11-22

### Fixed
- 聚合搜索：夸克整体变慢时（第一轮检查超过一半没有结论）不再做第二轮重试，避免把等待时间翻倍并加重对夸克的请求；检查并发退回 4。线上曾出现一次 28 秒、23 条里 18 条未确认。
- 线上冒烟对「夸克确认不存在的分享」这一项最多用新的随机 ID 重试 3 次再断言：夸克的分享接口从边缘节点调用的延迟在同一分钟内可以从 0.5 秒到超过 4.5 秒，慢的那次被如实报告为「暂未确认」，断言本身（必须得到明确的失效结论）不变。

## [1.0.73] - 2026-11-22

### Fixed
- 夸克有效性检查的单次超时从 3.2 秒放宽到 4.5 秒：线上实测夸克从边缘节点响应要 2 到 3 秒，原超时贴着边界，一慢就让整批检查变成「暂未确认」，线上冒烟也因此偶发失败。聚合搜索对夸克的单次检查给 6 秒，并发提高到 6（Workers 单请求的连接上限），整体期限放宽到 28 秒。

## [1.0.72] - 2026-11-22

### Fixed
- 聚合搜索：从 Worker 发往夸克的检查偶尔超时或被限，导致一部分分享「暂未确认」（线上实测一次 22 条里有 7 条）。现在同一次请求里对没有结论的分享自动再检查一遍（仍受 36 次请求的预算限制），多数可以直接得到结论。

## [1.0.71] - 2026-11-22

### Fixed
- 聚合搜索：结果都已在上方夸克直链中时，明确显示「聚合源找到的分享都已在上方夸克直链中」，不再误写成「无法访问」；聚合源返回少于 5 条时提供「聚合源返回偏少，重新搜索」按钮（该公共聚合源同一查询的返回量在 1 到 47 条之间波动）。

## [1.0.70] - 2026-11-22

### Fixed
- 聚合搜索：公共聚合源的返回数量波动很大（同一部剧实测 1 到 47 条），返回条数过少时只缓存 2 分钟，避免长时间看不到更多结果。
- 「通过核验」只统计确实检查通过的分享，暂未确认的另行统计（此前被一并计入）。

## [1.0.69] - 2026-11-22

### Added
- 网盘资源新增独立模块「聚合搜索 · 已核验」：向公开聚合搜索（PanSou 兼容接口，默认社区实例，可用 `PANSOU_API_URL` 换成自建）查询夸克分享，保留标题和年份与作品相符的结果，再逐条到夸克核对后展示。聚合源常含大量失效链接（实测一部剧 136 条里只有 1 到 18 条可用），因此只显示可访问的分享。
- 核验内容：分享是否有效；需要提取码时用索引附带的提取码验证一次（显示「提取码已核验」）；读取分享顶层的文件夹/文件名（最多 4 项），分享自己的标题或文件夹名对得上作品时标「内容匹配」。小说、有声书、原声、解说等非影视内容自动隐藏，摘要里写明已隐藏的失效、受限和非影视数量。
- 模块与论坛扫描并行、独立加载和重试：聚合源慢或不可用不影响原有结果；已在夸克直链中的分享不重复显示；支持序号、已打开标记、星标、筛选和复制提取码；一次最多向夸克发 36 个请求，剩余的可点「继续核验」。
- 新接口 `GET /api/resource/aggregate`（与 `/api/resource` 共用限流额度）；聚合源失败时自动改用更快的 Telegram 源重试一次。新增环境变量 `PANSOU_API_URL`、`PANSOU_SOURCE`、`AGGREGATE_SEARCH`。

### Changed
- 夸克分享检查抽成共用模块，新增状态 `restricted`（分享者账号被限制，接口代码 41031，此前被当作「暂未确认」）。

## [1.0.68] - 2026-11-22

### Changed

- 夸克直链显示分享可访问、需要提取码、明确失效和暂未确认等状态。Telegram 直链同时显示频道来源。

## [1.0.67] - 2026-11-22

### Added

- 网盘资源社（By669）原帖独立展示，并新增 Telegram 夸克影视频道的公开帖子和分享链接。

## [1.0.66] - 2026-11-21

### Fixed

- WPZY 登录失效后，即使缓存协调故障也移除旧分享。
- 网盘计数兼容旧标签页。存储恢复后合并待保存的点击和星标，保留其他标签页的修改。
- 取消星标后补回满额列表里的新分享，跨标签页同步时保持键盘焦点可见。
- 收藏入口可从单季回到全剧，Telegram 演员分页会恢复到最后一个有效页。

## [1.0.65] - 2026-11-19

全面代码审查后的修复。

### Fixed
- 夸克提取码不再误取「解压密码」「压缩包密码」「登录/会员密码」等，也不再把 `www.example.com` 中的 `www` 当成提取码（此前会导致错误提取码或丢掉正确提取码）。
- WPZY 登录态协调服务（Durable Object）故障时资源接口返回 503 而非 500；已缓存的结果在协调短暂不可用时仍可返回。
- 上游 TMDB/维基/豆瓣的 429 改为向浏览器返回 503（数据服务暂时不可用），上游 5xx 统一为 502，不再被误显示为「请求过于频繁」。
- 搜索停在候选列表或「未找到」时写入 `?q=` 历史记录：地址栏不再残留上一部作品，收藏夹可正常打开该作品，后退回到上一部作品；带 `?q=` 的链接可复现搜索。
- 搜索结果较慢返回时，如果用户已在搜索框输入新内容，不再把焦点抢到片名或演员标题上。
- 资源筛选栏在提前返回的列表中也会刷新统计；键盘触发「开始扫描/重试」后焦点留在资源区；空搜索不再显示无效的「重试搜索」；读屏软件不再重复播报统计和「已复制」。
- Telegram：演员作品页页码不会显示成「4 / 3」；重发的同一条更新只处理一次；setup 密钥至少 16 位；`TELEGRAM_WEBHOOK_SECRET` 格式错误时记录警告。
- 字体请求补齐 800 字重；补充缺失的 `cinema-200` 颜色；桌面端展开「调整推荐偏好」时评分面板可滚动，保存按钮不再被挤出屏幕。

### Changed
- IPv6 访问按 /64 前缀计入限流；夸克有效性检查使用独立的 30 次/分钟限流（`QUARK_STATUS_RATE_LIMITER`，未部署时沿用资源额度）。
- TMDB 空搜索结果只缓存 1 小时（命中结果仍为 1 天），新片收录后更快可搜。
- WPZY 搜索页解析改用有界正则，异常页面不会造成超线性耗时。
- 手动部署工作流只向需要的步骤提供 Cloudflare 凭据。

### Docs
- 更新 Telegram 排查表（POST + Bearer 流程）、`compatibility_date`、Wrangler 版本说明、环境变量表（`WPZY_COOKIE`、`CRON_REFRESH_TITLES`）与自托管时需同步修改的 CSP；新增测试确保 CSP 与 API 地址一致、字体字重覆盖样式所用字重。

## [1.0.64] - 2026-11-18

### Fixed

- 点击次数使用独立记录，旧标签页仍能读取打开标记。浏览器存储写满时，本页继续记录星标和打开次数。
- 刷新结果满 100 条时为仍可展示的星标链接留出位置。用键盘加星或取消星标后焦点保持可见，折叠列表不再意外展开。

## [1.0.63] - 2026-11-18

### Added

- 网盘资源可加星或取消星标。星标资源优先出现在各栏顶部，星标保存在当前浏览器。

## [1.0.62] - 2026-11-18

### Added

- 每条资源显示当前浏览器的打开次数。次数越多，编号和次数标签的强调色越强。已有打开标记按一次计入，跨标签页同步。

## [1.0.61] - 2026-11-18

### Fixed

- WPZY 登录失效后，所有作品切换到新的缓存代次，旧扫描无法恢复已失效的直链。
- 临时失败的夸克探测可在资源重扫时复查。重复扫描达到展示上限的列表时，保留本轮验证的直链，避免误报新增。
- 多标签页同步「已打开」标记。刷新后列表为空时，键盘焦点移到空状态提示。

## [1.0.60] - 2026-11-18

### Fixed

- 修复 Cloudflare Worker 上的夸克分享探测，使用夸克网页的公开端点，并在收到重定向时结束检查。

## [1.0.59] - 2026-11-18

### Added

- 搜索影视后先展示上次缓存的网盘资源，再启动新的扫描。三栏分别标记「本次新增」，刷新失败时保留已有结果并可重试。
- 夸克直链出现后会分批检查。夸克确认分享不存在、已删除、已取消或已过期时，链接旁显示原因。

## [1.0.58] - 2026-11-17

### Added
- 网盘资源三栏的每条结果带序号（01、02…，颜色跟随所在栏），筛选或展开后序号不变，方便指认位置。
- 点开过的链接（包括中键在新标签打开）会被记住：序号变为实心、标题变暗并显示「✓ 已打开」，同一链接在多栏中同步标记，刷新后保留。
- 资源区顶部新增筛选栏：「全部 / 只看未打开」切换（选择会被记住）、「已打开 N / 总数」统计，以及只清除当前作品标记的「清除标记」。

## [1.0.57] - 2026-11-17

### Fixed

- 桌面提交搜索后收起最近搜索，避免挡住提示或候选。出现候选时可从标题继续键盘操作，按 Escape 可收起最近搜索。
- 豆瓣补充题材或切换备用海报时，主演按钮和 IMDb 链接保留焦点。桌面演职员区使用真实标题，主演和角色较长时可换行，手机仍可折叠。
- 重新打开同一部影片时恢复它的氛围色。离开详情后返回的海报不会再改变首页或演员页的颜色。

## [1.0.56] - 2026-11-16

### Added
- 影片自适应氛围色：从 TMDB 海报缩略图提取最鲜明的主色（OKLCH 色彩空间，按饱和度加权），整页环境光、详情页背景、海报投影、玻璃面板、小节眉标与文字选中色随之变化，切换影片时沿色环最短路径平滑过渡；黑白海报和非 TMDB 海报保持默认琥珀色，减少动态效果时直接切换。

### Changed
- 小节标题加上英文眉标（SYNOPSIS、CAST & DETAILS、WHERE TO WATCH、FOR YOU），桌面端「剧情简介」「演职员与作品资料」「网盘资源」统一为同一级标题字号。
- 片名使用带氛围色的细腻纵向渐变。

## [1.0.55] - 2026-11-15

### Changed
- 「演职员与作品资料」在桌面端常驻展开，手机端仍可折叠。主演改为带 TMDB 头像和「饰 某角色」的卡片网格（桌面端每行 4 位，点击查看演员作品，无头像时显示姓名首字）；导演、编剧与其余资料合并为「幕后与资料」信息表，长字段按宽度跨列。
- 状态和语言显示为中文（如「已完结」「中文」），IMDb 编号可直接打开 IMDb 页面，剧集片长标注为「单集片长」。

## [1.0.54] - 2026-11-15

### Changed
- 网盘资源三个来源用颜色、图标徽章和条数区分：夸克直链蓝色（云图标）、资源原帖琥珀色（链接图标）、WPZY 论坛紫色（对话图标）；桌面端三个来源改为等宽三列并排、顶部对齐，移动端依次堆叠。

## [1.0.53] - 2026-11-15

### Changed

- Desktop results use a full-bleed cinematic band: the TMDB still spans the page width behind the sticky search bar and fades into the page on the left, where the title sits, and at the bottom. The poster, title, metadata and actions keep the page grid.
- Below the band, desktop sections drop their boxes. Seven bordered cards had made the page heavy, and the equal-height cards left large empty areas. Sections now use whitespace, hairlines and one heading scale: the score column sits under the poster, and the synopsis and the resource lists share the title's edge.
- Larger desktop reading sizes: 1.0625rem synopsis with a wider line height, larger section and list headings, a larger score ring.
- Phones and tablets keep the card layout.

### Fixed

- The desktop search bar is about 80px tall, not 64px as the 1.0.52 notes said.

## [1.0.52] - 2026-11-14

### Changed

- A desktop layout grid. Card padding, card gap and poster width set every column, so the hero poster lines up with the text of the score card below it and the hero title with the text of the synopsis card.
- The score card is a side column under the poster and the synopsis, TMDB overview and cast details share one main card; both columns end on one line.
- Every content block uses one card style with the same radius, padding, title and caption sizes. Resource lists in all three cards are rows separated by hairlines, and the right resource column ends level with the Quark card.
- The desktop search bar is a single 64px row centred on the page. Recent searches open in a panel exactly under the search field on focus.
- Rating and genre pills share one height and sit on one line beside the title.

## [1.0.51] - 2026-11-13

### Fixed

- Bring newly opened titles into view below the desktop search bar and use the measured header height for scroll offsets.
- Keep ratings and actions readable on narrow screens and provide a favorites panel for browsers without native Popover.
- Reuse the displayed poster for the detail background. Load decorative stills after the poster and retain the poster background if the still fails.

## [1.0.50] - 2026-11-13

### Changed

- A cinematic visual refresh. The detail hero is lit by the work's own TMDB still (or its blurred poster), with a larger poster, a 4rem title and glass rating and genre pills. On phones the poster sits beside the title, score and genres, with the three actions on one row.
- The recommendation score is a conic ring gauge coloured by tier.
- Panels, buttons, chips and the favorites popover are frosted glass over an ambient warm stage with film grain; primary actions use an amber gradient.
- On desktop the search bar becomes a full-width frosted bar that stays at the top while a result is open.
- Candidates are poster-forward cards with a match badge; resource rows are spaced cards with a hover lift.
- Loading previews shimmer, and panels rise in as they scroll into view where the browser supports scroll-driven animation (not with reduced motion).

## [1.0.49] - 2026-11-13

### Changed

- Give the search page a warm cinema treatment with responsive artwork. Keep search compact after results arrive, with a keyboard shortcut, a clear button and a dedicated favorites panel.
- Refine film, actor and resource views around the most-used actions. Improve loading feedback, disclosures, reading contrast and reduced-motion behavior.

## [1.0.48] - 2026-11-13

### Fixed

- Keep synopsis, recommendations and expandable cast and credits together before a dedicated resource section. Prioritize direct Quark links, group source posts separately, and use one page scroll on every screen size.

## [1.0.47] - 2026-11-13

### Changed

- On phones and tablets the poster sits beside the title instead of alone above it, so the title, year and actions share the first screen.
- The three title actions (夸克资源, 收藏, 复制影视分享链接) are one row of equal-sized buttons.
- Wide cards in the data dossier span the full width; they used to leave the right third empty on desktop.

## [1.0.46] - 2026-11-13

### Fixed

- Telegram webhook registration uses POST with an independent operator secret. Resource pagination reads cached results and offers a rescan when the cache is unavailable.
- Explicit movie sequel numbers rank ahead of the first film. The Quark shortcut moves keyboard focus to the resources, and resource labels describe links as extracted shares.

## [1.0.45] - 2026-11-12

### Fixed

- `沙丘 第二部` also finds the film TMDB lists as 沙丘2: a "第N部" query looks up the numbered sequel as well as the title without the marker.

## [1.0.44] - 2026-11-12

### Fixed

- The 收藏 button shows its saved state in gold; the neutral style used to win. The same fix applies to the actor sort toggle.
- A title can be saved only after TMDB confirms it, so a shared link with a made-up title cannot be added to favorites.
- Recent searches record only searches typed or picked on the page, not shared links or back/forward navigation, and a broken shared link no longer removes a recent search.
- Opening the favorite already on screen no longer adds a history entry.
- `第N部` is recognised before a year, a type word or a bracketed note (`沙丘 第二部 2024`) and ignored when the query already names a season (`最终季 第2部`). A film found this way keeps its detail prefetch.
- Telegram: a slow Wikipedia lookup for the card score finishes in the background and is cached for the next card.

## [1.0.43] - 2026-11-12

### Fixed

- A search with a season (`庆余年 第二季`) no longer waits up to 1.5 seconds for a detail prefetch the page cannot reuse; the lookup still warms the cache in the background.
- `第4部` is read as a season hint: the title is searched without it and the season applies to a series result. Films stay in the results, because the same words name a film in a franchise.

## [1.0.42] - 2026-11-12

### Changed

- Telegram: the synopsis and season messages have **↩ 详情卡片** and **🔍 夸克资源** buttons, so the card can be reopened without scrolling back.
- Telegram: the recommendation score on a card counts a Chinese Wikipedia article, as the page does. The card waits at most 2.5 seconds for that lookup.

## [1.0.41] - 2026-11-12

### Added

- Favorites: **☆ 收藏** on a title saves it in this browser (up to 30) and lists it under the search box.
- Quark links opened in this browser are marked 已打开过.
- **按评分排序** on an actor's works (`sort=rating` on `/api/tmdb/person`); works with fewer than 20 votes stay after the rated ones.
- A **↑ 再搜一部** button on long pages that returns to the search box.

### Changed

- Start the resource scan 1.5 seconds after the details are confirmed, without waiting for the lists to scroll into view.
- Show one synopsis: the TMDB overview is folded under 查看 TMDB 概述 when Chinese Wikipedia provides the synopsis, and hidden when it is the synopsis.
- On phones, shrink the masthead after a search and the poster on the detail page so the title and score start on the first screen.
- Use Chinese labels for the detail facts, the subtitle (`2023 · 剧集 · TMDB 106841`) and section headings.

## [1.0.40] - 2026-11-11

### Added

- A **夸克资源 ↓** button under the title that jumps to the resource lists and starts the scan.
- Recent searches under the search box, stored in this browser, with example titles before the first search and a 清除 button.
- Posters and TMDB ratings in the candidate picker.

### Changed

- Show the resource lists directly below the synopsis; the data dossier moves below them, and on desktop it no longer repeats the facts shown in the sidebar.
- Quark cards show the share address as written (it was displayed in upper case although share tokens are case-sensitive) and repeat the source post only when its title differs from the card.
- Number reposts that share a title (`同名帖 2/4`).
- When links were found, an incomplete scan is a small note below the lists instead of a warning above them.
- A search that finds nothing offers 修改关键词, which returns to the search box, instead of repeating the same search; the message no longer repeats its hint.
- Focus the search box on the desktop home page.
- Enlarge the preference buttons to a 44px touch target.

## [1.0.39] - 2026-11-10

### Fixed

- Telegram: a requested season is attached only to series, so "某片 第二季" no longer fails on movie results.
- Telegram: every state of the resource message keeps a rescan button, and a failed or interrupted scan becomes a retry instead of staying on "正在扫描".
- Telegram: in groups the bot ignores unknown commands and commands addressed to another bot, replies to the asking message and stays in its forum topic.
- Telegram: rate limits apply before any reply and a limited user gets no reply; only opening or rescanning resources counts against the scan limit, so paging no longer exhausts it.
- Telegram: Quark links and forum posts switch inside one message; long URLs can no longer cut the message markup; Telegram and runtime error text is not shown to users; a short `retry_after` is honored once.
- Search keeps a work whose title contains a type word: `truman show` finds The Truman Show instead of filtering it as "not a TV show". A separate type word (`The Truman Show 1998 TV`) still filters.
- Resource search accepts series threads that name a season after the title (`庆余年2 全36集`, `庆余年1-2季`, `鱿鱼游戏S03`, `庆余年Ⅱ`) and quality tags glued to the title (`长安的荔枝HDR`); numbered subtitles and movie sequels are still excluded.
- Resolutions and bitrates such as `1920x1080` are no longer read as release years.
- A missing season offers 查看全剧 and a missing entry says 条目不存在 without a retry that would repeat the same `404`.
- Search errors are shown in Chinese instead of the Worker's English messages.
- Allow the Cloudflare Web Analytics beacon in the Content Security Policy; it had been blocked since v1.0.34.

### Changed

- Cache a complete resource scan with no Quark links for 30 minutes instead of 12 hours.
- `/telegram/setup` keeps pending messages unless called with `drop=1`.
- Link the committed touch and PNG icons, add a canonical URL and a share image.

## [1.0.38] - 2026-11-09

### Added

- A Telegram bot in the same Worker. Send a title or actor name, or use `/search` and `/actor`, to get the web page's flows as chat messages and inline buttons: candidate pickers, a detail card with poster, TMDB rating, iPlay recommendation score, cast and seasons, the actor's works with filters and paging, the full synopsis, and the Quark resource scan with paged links, one-tap password copy buttons, forum posts and rescans. Setup is in `docs/TELEGRAM.md`.
- `POST /telegram/webhook`, authenticated with a secret derived from `TELEGRAM_BOT_TOKEN`, and `GET /telegram/setup?token=…` to register the webhook and command menu. Each Telegram user is rate-limited like a web client; `TELEGRAM_ALLOWED_USERS` restricts the bot to listed user IDs.

### Changed

- Logs redact Telegram bot tokens in API paths.

## [1.0.37] - 2026-11-08

### Fixed

- Show toast messages such as "提取码已复制" again. Tailwind 4 positions the toast with the `translate` property, and the script moved `transform`, so the toast stayed below the viewport.
- Pressing Enter during a slow search starts the new query; the disabled search button blocked form submission. Repeating Enter for the query already running does not restart it.
- Replace the preference genres no data source returns (轻松, 职业, 血腥, 暴力, 悲剧) with 家庭, 动画 and 战争; split TMDB's `War & Politics`, `Sci-Fi & Fantasy` and `动作冒险`; and add Douban genres to the score once the Douban match is confirmed, so 灾难 and 战争 can apply.
- An emptied preference field keeps the default instead of saving 0, and a failed reset no longer reports success.
- Show "未找到第 N 季" only for a `404`; a timeout or outage on a season search says the details are temporarily unavailable.
- Before the detail request finishes, the resource lists say they are waiting rather than "nothing found".
- Move focus to the retry button when a failure hides the control that started the load, restore the actor list meta line after a failed page, count only the actor candidates shown, and replace raw JSON parse errors with a readable message.
- Scan Quark passwords in linear time. A "密码" label followed by a long whitespace run in a forum post backtracked quadratically: 200,000 spaces took 95 seconds of CPU.
- Decode HTML entities once, so `&amp;lt;` stays the text `&lt;`; decode entities in Douban genres and summaries.
- Key the Wikipedia cache on the request instead of the TMDB adjacent-year lookup, so a cache hit no longer waits up to 3 seconds on TMDB or misses when TMDB is slow.
- Report upstream `401`/`403` as `502` rather than the visitor's own authorization failure, and send `Retry-After` with `429` and `503`. Douban search blocks, throttling and challenge pages return `503`, which opens the page's Douban back-off.
- A forced resource refresh returns the cached result, marked `X-iPlay-Stale: 1`, when every provider fails.

### Changed

- Cache empty Douban suggestions for 1 hour instead of 24.
- Key poster results with a TMDB identity on the identity only (`poster-v7-cache.local`), so different title spellings share one entry.

## [1.0.36] - 2026-11-08

### Fixed

- Find Chinese Wikipedia articles stored under the bare name in another script, such as 《狂飙》 as `狂飆`; the summary still needs media type and year evidence.

### Changed

- Split the Worker into one module per data source (`tmdb.js`, `douban.js`, `resources.js`, `poster.js`, `wiki.js`) with shared infrastructure in `core.js`; `_worker.js` only routes requests. The deployed bundle is unchanged in behavior.

## [1.0.35] - 2026-11-08

### Fixed

- Accept an adjacent Wikipedia year only for a series that premiered in November–February, using the TMDB premiere date. v1.0.33 accepted any adjacent year and matched the 2018 live-action 《斗破苍穹》 to the January 2017 animation.
- Resolve standard Wikipedia article names only after the search candidates fail, one request at a time; the concurrent lookup was throttled and 《狂飙》 still had no summary. A `404` now reports whether the lookup succeeded.

## [1.0.34] - 2026-11-08

### Added

- A **调整推荐偏好** panel to change genre weights (-5 to 5), re-score the current title and reset to defaults.
- A Content Security Policy that limits scripts to the site, network requests to the Worker and fonts to Google Fonts.

### Fixed

- Resolve standard Chinese Wikipedia article names with variant conversion and redirects in one request. 《狂飙》 is stored as `狂飆 (電視劇)`, which the summary endpoint did not find from the simplified name.
- Scan distinct resource titles before reposts with identical titles.
- Stored preference keys such as `__proto__` no longer reach the weight object's prototype.
- The scheduled refresh no longer refreshes a built-in title; it only runs for `CRON_REFRESH_TITLES`.

### Changed

- Update ESLint to 10.14, Tailwind CSS to 4.3.5 and Wrangler to 4.158.0, and the Worker compatibility date to 2026-10-01.

## [1.0.33] - 2026-11-08

### Fixed

- Stop waiting on Douban detail pages that Douban blocks for Worker requests. A 403, 429 or challenge page now returns `503` with `Retry-After` and opens a 30 minute circuit for every subject; the page skips Douban for the same period and keeps the TMDB rating.
- Find Chinese Wikipedia summaries the search ranking omits by trying standard article names such as `狂飙 (电视剧)`, and accept an adjacent premiere year for series (《繁花》 premiered on 2023-12-27; Wikipedia lists 2024).
- Identify Wikipedia requests with an `iPlay/{version}` User-Agent and contact URL as Wikimedia requires, and request simplified Chinese text.
- Match resource posts that use the work's TMDB original or regional titles (「哪吒2」, 「哪吒之魔童鬧海」, 「Ne Zha 2」), ignore punctuation and spacing inside names, and accept an adjacent year for movies.

## [1.0.32] - 2026-11-07

### Fixed

- Keep only resource posts whose title names the selected work at a title boundary. Searching "狂飙" no longer returns 《公路狂飙》, 《F1：狂飙飞车》, 《GT赛车：极速狂飙》 or WPZY posts that merely mention the word; sequels such as "流浪地球2" are excluded as well.
- Search By669, WPZY and 醉都音 by title only and verify the year locally. A year-qualified By669 search took 7–11 seconds and exceeded the 5 second provider timeout, so By669 was reported as failed for most selected works; WPZY rejected nearly every title because the query included the year.
- Accept year ranges such as "（2019-2023年）" for movies, and later season years or no year for series whose threads list the latest season.
- Match WPZY titles without the spaces its keyword highlighting inserts, and 醉都音 headings split by inline markup.

## [1.0.31] - 2026-11-07

### Fixed

- Only collect Quark shares listed under the matched work heading in 醉都音 collection posts, so other works in the same post are no longer attributed to the search.
- Match 醉都音 work headings that contain inline markup such as `<strong>`.
- Accept a requested release year from the post title or the matched work section when a collection heading omits it; share tokens no longer count as year evidence.
- Stop 醉都音 posts, whose bodies arrive with the search response, from consuming the 12 fetched detail-page slots, and keep their evidence when the scan deadline expires.
- Send the same browser User-Agent to 醉都音 as to the other resource providers.

## [1.0.30] - 2026-11-07

### Added

- Search the 醉都音 public film and TV index for Quark shares and show the original posts alongside By669 resources.
- Use the `动画片` and `动画版` suffixes to find animated works with the same title as live-action adaptations.

## [1.0.29] - 2026-11-07

### Fixed

- Smooth recommendation scores at the 7.0 rating boundary.
- Reject Wikipedia summaries when either the description or extracted introduction identifies a different media type.
- Keep resource searches scoped to the selected TMDB identity and release year, and preserve complete cached results when a refresh is partial.
- Reject poster matches whose IMDb ID conflicts with the selected work.
- Validate requested TV seasons against TMDB detail and preserve the season in shared URLs.

### Tests

- Add regressions for score continuity, media-type conflicts, resource identity and refresh caching, poster identity, and requested seasons.

## [1.0.28] - 2026-11-02

### Fixed

- Recognize season markers attached directly to Chinese titles, and let an exact whole-title match override a season-like title prefix.
- Preserve a pending poster fallback when a browser repeats the primary image error during detail repaint.
- Restore history entries with identical URLs by tracking their entry identity while continuing to ignore fragment-only navigation.
- Parse Quark shares wrapped in ASCII parentheses or square brackets.
- Merge password evidence for globally retained shares across page sampling limits and keep that evidence in page snapshots.

### Tests

- Cover Chinese season suffixes, literal season-like film titles, ASCII-wrapped shares, cross-page password conflicts, repeated image failures, and same-URL history restoration.

## [1.0.27] - 2026-11-02

### Fixed

- Stop reading the possessive in titles such as "Ocean's 8" as a season marker, which filtered the film out of TMDB search.
- Ignore fragment-only history steps (the skip link and its Back step) instead of reloading the current detail or clearing the search box.
- Keep the history mode when a restored shared actor link resolves to a title, so Back no longer re-pushes the same entry.

### Tests

- Add regressions for possessive titles, fragment navigation and restored actor links that resolve to titles.

## [1.0.26] - 2026-11-01

### Fixed

- Require an exact same-year title or original-title match before attaching a Douban rating to a confirmed work.
- Parse Quark links wrapped in Chinese punctuation and keep foreign-provider extraction codes away from nearby Quark shares.
- Allow canonical titles up to 300 Unicode characters in enrichment endpoints while retaining the 100-character TMDB search limit.
- Reconcile all selected resource pages before applying the 100-link response cap so password conflicts do not depend on response timing.
- Reload saved genre preferences during each score calculation and omit zero-weight genres from avoidance warnings.

### Documentation

- Rebuild frontend assets after changing `API_BASE` in the deployment guides.

### Tests

- Add regressions for exact Douban identity, long canonical titles, Chinese-wrapped shares, provider-code isolation, preference updates and resource response ordering.

## [1.0.25] - 2026-11-01

### Fixed

- Clear exhausted poster state and show an unavailable message when the fallback image also fails, rather than leaving a successful recovery notice.
- Keep the search scoring benchmark comparable to its historical baseline by disabling follow-up prefetch only in the instrumented benchmark module. Production prefetch remains covered independently.

### Tests

- Add browser coverage for primary and fallback image failures, including a terminal status and no retry loop.

## [1.0.24] - 2026-11-01

### Removed

- Remove OMDb endpoints, client requests, API-key configuration, external rating panels and poster fallback. TMDB remains the poster and detail provider; keep IMDb IDs supplied by TMDB for work identity checks.
- Update active documentation and tests, while retaining historical release/review records.

## [1.0.23] - 2026-10-31

### Security

- Override the ESLint toolchain's transitive minimatch to 11.0.1, the patched version for GHSA-g3hv-75wg-m249. Keep the existing ESLint version and Node 22/24 CI matrix.

### Fixed

- Reject Quark source paths containing literal or encoded dot segments before URL normalization can rewrite them into another share.
- Validate TMDB detail titles against the requested media type, and use movie/TV-specific title, original-title and date fields throughout search, details and poster selection. A same-number ID from the other media type no longer passes detail validation or enters its cache.
- Invalidate older resource and poster aggregates after these identity corrections.
- Decode HTML numeric entities as complete Unicode code points so supplementary Chinese characters and emoji do not corrupt resource titles or hide matching WPZY results.

## [1.0.22] - 2026-10-30

### Fixed

- Try the next verified Chinese Wikipedia result when an earlier same-title page is missing, belongs to another work, or has the wrong year. Prefer candidates with an explicit matching year and stop on provider failures under the existing shared deadline.
- Preserve the IMDb ID attached to a Douban rating and clear that rating if a detail retry confirms a different IMDb identity, even when title and year are unchanged.
- Validate complete Quark share paths before returning links. Extra path segments and encoded slashes no longer get truncated into a different share URL.
- Show how many source posts were scanned when the fixed detail-page cap leaves additional original posts unscanned.

### Verification

- Add Worker and browser regressions for candidate fallback, identity changes, malformed share paths and unscanned source status.
- Bump the Wiki cache namespace to v6 and resource cache namespace to v13 so prior cached results do not hide corrected selection and link parsing.

## [1.0.21] - 2026-10-30

### Security

- Reject TMDB redirects before following them, preventing bearer credentials from reaching redirect destinations under the configured Workers compatibility target. Native workerd checks assert that no redirected request is sent.

### Fixed

- Preserve TMDB HTTP errors even when gateways return HTML or empty bodies, so authentication failures, rate limits and outages stop fallbacks, and legacy untyped details can still recover from a movie `404` to the matching TV namespace.
- Validate embedded TMDB detail identities and person payloads before caching them. Explicit `no-store`, `reload` and `no-cache` requests bypass and invalidate memory entries.
- Discard fallback posters after details establish a conflicting IMDb identity; retain usable images when the identity is unchanged.
- Verify direct OMDb profiles against the requested IMDb ID before applying ratings or posters, matching the existing poster-endpoint identity checks.

### Verification

- Add Node, native workerd and browser regressions for these failures, including valid empty/ambiguous prefetch results, refresh invalidation, redirected credentials and poster recovery. Update deployment-tool documentation to the already locked Wrangler 4.155.0.

## [1.0.20] - 2026-10-29

### Performance

- A search response now carries the TMDB answer the page requests next, so the page skips one browser-to-Worker round trip (about 0.45–0.55s per request on the measured link). A confident title that opens directly embeds its detail; a weak, absent or actor-preferred title embeds the default actor lookup, including the ambiguous-name picker (`张译`). The Worker waits at most 1.5s within the search deadline. A slower lookup keeps running to warm the edge cache, and failed or degraded follow-ups are never embedded.
- Pages stop calling `/api/omdb` for the rest of the session once the Worker answers `OMDb API not configured`. Before, every detail view sent one request that could not succeed.

### Security

- Update wrangler 4.149.0 → 4.155.0 and the matching miniflare 5.20261023.2-beta. This removes the high-severity undici advisories (GHSA-4qv8-2p9j-2685 and seven related) and the moderate miniflare/wrangler advisories from the development and deploy toolchain. `npm audit` reports 0 vulnerabilities; all installed packages with attestations verify.

### Verification

- Add Worker tests for detail and person embedding, confirmation-gap exclusion, failed, slow and degraded follow-ups, and upstream stop signals. Add client tests for single-identity reuse, copy isolation, malformed payloads and abort handling, and a browser flow that proves neither the detail nor the person request is sent. Call-budget tests now count title searches separately from the follow-up that replaces the page's request.
- Local CPU measurement with a 231 KB actor payload: the combined search and embedded person use 2.5 ms at p50 and 4.6 ms at p90, against a 0.8 ms search and a 2.0 ms person request measured separately.

## [1.0.19] - 2026-10-29

### Fixed

- Searching an actor's exact name opens the actor's filmography instead of a documentary or compilation that merely contains the name. Production examples: `周星驰` opened `周星驰合集`, `梁朝伟` opened `这一刻，梁朝伟对你说`, and `斯嘉丽·约翰逊` matched `Chris Grace: As Scarlett Johansson` through a Douban alias. The Worker reports `searchMeta.exactPerson` from the people TMDB multi-search already returns; an exact title still wins, and directors keep the previous behavior.
- Chinese actor names with no exact title stop after one TMDB request instead of running en-US, typed and Douban alias fallbacks (`张译`: three sequential attempts and ~2.9s Worker time before the person lookup could start). Latin names keep the en-US pass that can find an exact English title.

### Performance

- The API preconnect now uses `crossorigin`. The frontend's anonymous CORS requests could not reuse the previous credentialed connection, so the first API call paid a full TCP/TLS handshake (about 0.6s on a measured high-latency link).
- Complete TMDB search, person and detail responses allow 5-minute browser caching on release-tagged URLs. Back/forward navigation reuses them instead of repeating round trips; failed and degraded responses remain `no-store`.

### Verification

- Add Worker regressions for actor intent, fallback suppression, Latin-name preservation, non-actor exclusion and cache headers, plus a browser flow for actor-versus-title routing. The new Worker tests fail against 1.0.18.

## [1.0.18] - 2026-10-20

### Performance

- Reuse pure query/title text scores across search fallbacks in a request-owned cache of at most 1,024 pairs. Re-evaluate identity, year, media type and ranking on every pass; keep the existing upstream budget and result order.
- Select actor-card posters from TMDB w185/w342/w500 variants using the actual grid breakpoints and device pixel ratio. Keep lazy loading, non-TMDB sources and placeholder recovery after responsive image errors.
- Scan resource URL boundaries with an iterator instead of retaining every foreign URL and duplicate share. Preserve leading/trailing password pairing, conflict resolution and evidence arriving after the result cap.
- Skip the redundant poster lookup when canonical TMDB details and a successful matching OMDb profile have both confirmed no image. Provider failures, unconfirmed identities and failed image loads retain the existing fallback.

### Verification

- Add public-route search and parser benchmarks, deterministic old/new parser comparison, five image-density byte models and regressions for intent changes, cache capacity, late password evidence and image fallbacks.
- Extend native workerd checks for repeated search scoring and near-limit foreign-link pages; browser regressions execute the generated production entry.

## [1.0.17] - 2026-10-18

### Performance

- Bundle and minify the frontend into one versioned ES module with locked esbuild 0.28.2, eliminating the eight-import discovery waterfall. Source modules remain editable; CI verifies committed JavaScript and CSS match a clean build.
- Append actor filmography pages to existing groups instead of rebuilding every card. Loaded image state, listeners and card identity survive pagination; a newly introduced TV group retains its position before movies.
- Refill resource detail requests as connections become available, with a maximum of six concurrent reads and twelve selected pages. Reconcile results in source order and retain password conflict, page evidence, result-cap and deadline behavior.

### Verification

- Add reproducible mobile/desktop browser benchmarks with optional Chrome traces, fixed-upstream Worker measurements, scheduler regressions and native workerd queue checks.
- Browser regressions execute the actual production bundle and verify card preservation. Live release validation checks the generated entry as well as source modules.

## [1.0.16] - 2026-10-16

### Fixed

- Reject oversized resource URLs and share tokens without returning shortened identifiers, bound aggregate JSON to 2 MiB, and replace the resource cache namespace. A native Workers reproduction fell from 45.6 MB to 2.2 KB while preserving source entries.
- Keep resource results in the credential-scoped Worker cache while prohibiting browser HTTP caching on all reads, so changed or revoked server access is consulted on the next request.
- Wrap long resource filenames and source titles within mobile cards. Keyboard expansion reaches the first new share and its password control; collapse restores the expansion control without jumping to the list end.
- Wiki work-year validation distinguishes original release dates from restoration, rerelease and award years, validates explicit title years independently, and keeps genuine regional release years supported. A new cache namespace excludes prior mismatches.

### Improved

- Native Workers tests consume the actual Wrangler entry point, compatibility target, variables and rate-limit bindings; configuration policy regressions fail before runtime startup.
- HTTP and Chrome readiness checks bound stalled response headers and bodies, release unused bodies and detect early process exits. The optional manual production deployment job only runs on main.
- Add resource-size, cache-isolation, year-evidence, long-title and real keyboard regressions, plus production checks for resource `no-store` headers.

## [1.0.15] - 2026-10-16

### Fixed

- Year-qualified titles keep media words belonging to their actual names, including `The Truman Show 1998`, `The TV Set 2006` and `电影少女2018`. Explicit years and external type hints still constrain matches; stripped shorter names cannot silently become exact aliases for unrelated works.
- Explicit empty person IDs, detail types and IMDb IDs return validation errors before upstream requests. API clients preserve those parameters for validation; genuinely omitted legacy detail types remain supported.
- Resource expansion exposes all returned sources and up to 100 reconciled Quark shares, removing hidden 12-source and 50-share truncation while retaining six initial entries.
- Detail retries retain loaded enrichment during pending and failed refreshes. Successful recovery clears stale title/year-based data and mismatched IMDb profiles when canonical identity changes.
- Automatic Workers Builds deployments preserve optional Dashboard variables through `keep_vars=true`, matching the manual CLI fallback.

### Added

- Public API, real workerd and browser regressions for literal title boundaries, fail-closed identity validation, complete resource visibility and enrichment retention across failed and successful retries.
- Production smoke checks compare the unversioned homepage with the release, verify year-qualified literal searches and reject explicit empty identities. Isolated browser tests block external font requests to keep cold startup deterministic.
- A fresh audit record and synchronized API, architecture, testing and deployment documentation.

## [1.0.14] - 2026-10-13

### Fixed

- Partial HTTP 200 resource retries reconcile independent page snapshots: temporarily failed pages retain links, successful pages replace stale evidence, and restricted or expired-login pages drop old shares. Password conflicts and URL-bound priority survive alternating provider failures; displayed shares remain capped at 100.
- Resource queries wait for TMDB details to settle and include the canonical title, year and selected identity in their state key. Corrected detail retries cannot reuse resources from an older title.
- Canonical detail posters replace candidate images; repainting the same failed image no longer cancels a pending verified fallback. Failed URLs are tracked to avoid repeating broken-image loops.
- Wikipedia separates article names from media and release-year evidence, preserving films with novel/comic words or years in their titles while rejecting wrong adaptations, disambiguation and remake years.
- Recommendation scoring uses a compatible own-property check while retaining protection against inherited genre keys.

### Added

- Executable resource-state regressions, browser race/retry checks and Worker/runtime coverage for page evidence and Wikipedia identity boundaries.
- Live release validation discovers all frontend modules and checks version/CORS on optional API responses. Source-only Node coverage and browser support documentation now state their actual verification scope.
- Tailwind scans only production HTML/JavaScript, keeping test fixtures and review documents out of generated styles.
- A comprehensive review record and synchronized API, architecture and deployment instructions. Resource v11 and Wiki v4 cache namespaces exclude earlier response contracts.

## [1.0.13] - 2026-10-11

### Fixed

- Explicit invalid or empty person/media IDs in share links fail before any API request; malformed person links cannot fall back to a different same-name actor. Legacy name-only actor links remain supported.
- Douban, Wikipedia and OMDb enrichment use the canonical title, media type and year after TMDB details finish. Search metadata remains immediately visible, and an early old-title synopsis can no longer survive a corrected detail response.
- TMDB media details require the requested credits cast/crew arrays and external-ID object before caching; incomplete cached entries are evicted and refetched, while valid empty fields remain supported.
- Updated the matched Wrangler/Miniflare toolchain to 4.149.0 / 5.20261006.1-alpha (sharp 0.35.5) and source-map-js to 1.2.2 to resolve the two underlying security advisories reported across four development dependencies.

### Added

- Browser regressions for share ID validation and canonical enrichment; API and native workerd checks for incomplete media details and cache recovery.
- A dated review record, corrected development/deployment instructions and an immutable commit pin for the CI Chrome installer.

## [1.0.12] - 2026-10-08

### Fixed

- Resource completion preserves usable links, password-copy controls and expanded lists during pending and failed retries; retry buttons remain disabled until the request completes.
- Selected actor and actor-share recovery retries retain the exact person ID and history behavior instead of repeating an ambiguous name search.
- Shared detail links reject invalid explicit media types before any API request and normalize valid type values.
- TMDB person payloads require the requested combined-credit cast array before caching; incomplete cached entries are evicted and refetched, while valid empty filmographies remain supported.
- Wikipedia checks opening-sentence years as well as title/description years. Wiki v3 Worker caches and release-tagged client requests exclude earlier incorrect summaries.

### Added

- Regression tests for actor payload validation/cache repair and Wiki remake-year mismatches, native workerd recovery checks, and browser coverage for resource preservation and selected/shared actor retries.
- A dated code-review record and updated API, architecture and testing documentation.

## [1.0.11] - 2026-10-07

### Fixed

- Quark passwords stay associated with their share across consecutive links, leading/following labels, rendered line breaks and HTML formatting. Other providers' URLs and explicit labels, separate cards and footers are pairing boundaries; Baidu extraction codes no longer leak into Quark shares.
- URL-bound passwords take priority over nearby prose during same-page and cross-page deduplication, with provenance from the winning source. Equal-confidence disagreements, including conflicting URL parameters, omit the password rather than choosing by page order. Overlong tokens are not truncated into plausible codes.
- Duplicate markup and other providers' passwords no longer consume the unique-link/password scan limits. Reaching the total link cap still reconciles duplicate passwords from already-fetched pages. Resource v10 and release-tagged browser requests exclude cached incorrect URL/password associations. Case-insensitive schemes/hosts preserve the actual share token.

### Added

- Public resource API regressions for password pairing, foreign-provider isolation, formatting, row/line boundaries, conflict handling, limits and unchanged response fields; native Workers and browser checks verify the same associations and password-only copy behavior.

## [1.0.10] - 2026-10-02

### Fixed

- Literal TMDB title matches take precedence over type/year words inferred from a title, so titles such as The Truman Show, The TV Set and 电影少女 are not discarded by an incorrect media-type filter.
- Poster and OMDb enrichment stay bound to the selected TMDB ID and media type. Known IMDb IDs use exact lookups; all identified OMDb profiles must map back to the selected TMDB work. Mismatched frontend responses cannot replace confirmed metadata or images, and verified profiles remain usable without a poster.
- Resource and broken-poster retries bypass the browser HTTP cache as well as Worker caches, including repeated retries of the same URL.
- HTTP 200 maintenance/unavailable resource detail pages retain their source cards, count as incomplete scans and use the 15-minute recovery cache. Normal resource posts discussing maintenance remain readable. Resource v9 and poster v4 cache namespaces exclude earlier false successes and identity-free poster entries.
- Actor filters keep the unfiltered TV + movie total in the “全部” count and accessible label instead of displaying the currently filtered total.

### Added

- Public-route regressions for literal titles, selected poster/IMDb identity, verified metadata without images, invalid identity parameters and both resource providers' detail maintenance pages.
- Browser checks for mismatched TMDB/IMDb poster responses, identity-verified title enrichment, fresh repeated retries and stable actor filter totals; native Workers checks for literal-title recognition, identity-isolated poster caches and partial detail maintenance scans.
- Live release checks for The Truman Show and exact selected movie/TV posters, alongside byte-for-byte static release matching.
- Isolated browser startup waits up to 60 seconds for healthy cold CI Chrome, checks process exit immediately and bounds each debug request, avoiding false failures before page tests begin.

## [1.0.9] - 2026-10-02

### Fixed

- Resource completion retries remain functional after retrying TMDB details; retained results are rebound to the current request ID and abort signal.
- HTML tag cleanup and WPZY result-item scanning avoid repeated full-page scans on malformed input; incomplete result markup is rejected as an upstream failure.
- HTTP 200 WPZY maintenance, soft-block and unknown pages are no longer cached as healthy empty searches. Recognized empty results remain valid; a v8 resource cache namespace excludes earlier false successes.
- API error responses only expose application-controlled messages, never raw transport/provider diagnostics. Provider HTTP statuses remain intact and structured logs redact Bearer/Basic credentials as well as API keys and login cookies.
- Native rate-limit verification accounts for wall-clock window rollover using bounded fresh-key attempts, while still requiring the configured quota and a real HTTP 429.

### Added

- Browser regression for resource completion after detail retry, malformed-HTML performance checks, safe-error fault injection across API routes, and deterministic rollover/negative rate-limit tests.
- A credential-free empty-search fixture verified against WPZY's current page structure; native Workers checks cover maintenance, valid empty searches and safe provider-error responses.

## [1.0.8] - 2026-10-01

### Fixed

- Migrated the unavailable WPZYS upstream to wpzy.org while preserving the `wpzysResources` API collection and source identifiers.
- Login redirects and HTTP 200 login pages are reported as provider failures instead of successful empty results. Posts requiring replies or membership retain their source cards without extracting gated links.
- Resource cache and request coalescing are isolated by a SHA-256 fingerprint of the normalized server login state in a new v7 cache namespace.

### Added

- Optional `WPZY_COOKIE` Worker Secret for a dedicated, authorized read-only account; only site login cookies are sent to the exact HTTPS host, never to www aliases, other providers, responses, logs or frontend code.
- Read-only path validation, cross-provider redirect blocking, canonical forum links, and a maximum of six WPZY detail pages per search.
- Regression coverage for authenticated search/detail requests, expired logins, restricted posts, cookie validation, redirect isolation and credential-sensitive caches; browser and native workerd checks cover the new access states.

### Changed

- Forum labels now identify WPZY. Partial-scan notices distinguish login maintenance, site access restrictions and temporary outages; reply/VIP-only results do not encourage ineffective retries.
- Deployment and API documentation explain secret renewal, sharing scope, access limitations and the preserved API contract; version metadata and frontend module URLs are synchronized.

## [1.0.7] - 2026-10-01

### Fixed

- Actor results now complete their live loading announcement consistently after cast-ID navigation, candidate confirmation, name search and history restoration. Successful views report loaded/total counts instead of retaining a stale "loading" message.

### Changed

- Added browser regression assertions for cast navigation and ambiguous/medium-confidence actor confirmation; synchronized release metadata and cache-busted module imports for the patch publication.

## [1.0.6] - 2026-09-30

### Fixed

- Wrong-year exact TMDB titles now require confirmation; unrelated or wrong-year Douban suggestions cannot become trusted search aliases.
- OMDb validates primary and fallback title/year matches and exact IMDb identities before use or caching. Supplemental Douban ratings cannot override a different known IMDb identity.
- Wikipedia summaries reject unrelated titles, non-media pages, disambiguation and incompatible adaptations; type/year-aware misses preserve TMDB text.
- Request coalescing is isolated to each Workers execution context, avoiding cross-request Response-stream and credential reuse.
- Already-aborted API calls do not fetch; late responses cannot bypass cancellation or timeouts.
- Cast clicks reuse the selected person ID; ambiguous actor matches remain selectable, and rapid credit filters cannot be overwritten by stale requests.
- Missing cinema palette tokens now generate working filter colors. Release-versioned entry points and module imports prevent new/old frontend code mixing.

### Added

- Shared release metadata, visible frontend version and `X-iPlay-Version` Worker response headers.
- Native workerd regression checks for real rate-limit bindings, cache/concurrent streams, HTMLRewriter and production fail-closed behavior.
- Browser coverage for actor identity, medium-confidence confirmation and filter races; live validation now compares HTML and every frontend module.
- Sampled Workers logs/traces with URL query-string redaction and credential-safe structured application logs.

### Changed

- Publishing tools are lockfile-pinned to Wrangler 4.144.0 and its matching Miniflare runtime; development now requires Node.js 22+, with CI on 22 and 24.
- Updated official GitHub Actions to immutable release SHAs and patched vulnerable `brace-expansion`; dependency audit reports no known vulnerabilities at release verification.
- OMDb, poster and Wikipedia cache namespaces exclude pre-validation entries; deployment documentation uses complete-module Wrangler publishing.

## [1.0.5] - 2026-09-27

### Fixed

- Rating cards now remain truly hidden when their source has no usable rating, including in Tailwind's layered CSS.
- Explicit TMDB media types never fall back to unrelated same-number IDs, and malformed/mismatched detail identities are rejected before caching.
- Deep links resolve canonical title/year/type before supplementary searches; selected same-name actor identities survive reloads and history navigation.
- Unrelated poster/Douban matches and OMDb year fallback to different remakes are rejected.
- Year suffix normalization no longer consumes the preceding title character (e.g. 三体2023).
- TV runtimes use episode data; assistant directors no longer appear as directors.
- Resource detail challenge/empty pages report partial failures rather than falsely complete scans.
- Douban rating, vote and genre extraction preserves streaming text chunks; duplicate and prototype-like genres cannot corrupt recommendation scores.
- TMDB overview retains its own source text instead of being replaced by Wikipedia after detail refresh.

### Added

- Copy-share controls for media and actor views, keyboard skip navigation, and a JavaScript-disabled notice.
- Production smoke validation (`npm run test:live`) checks deployed frontend bytes, real API identities, CORS and recoverable optional-provider failures.

### Changed

- Recommendation UI explicitly describes its rule-based score instead of claiming an AI prediction.
- Production fail-closed rate limiting is declared in Wrangler configuration; cache namespaces changed where old data could violate the new contracts.
- Browser regression coverage includes actual computed visibility, canonical deep links, sharing, actor reloads, desktop layout and reduced motion.

## [1.0.4.2] - 2026-09-23

### Fixed

- Late actor search responses can no longer replace a newer search result.
- Exact actor matches with no credits now show an empty filmography instead of a misleading not-found error.
- Douban challenge and empty detail pages are rejected instead of cached as valid data.

### Changed

- Douban summary extraction now uses the HTMLRewriter selector's scoped text callback directly.

## [1.0.4.1] - 2026-09-21

### Changed

- Upstream TMDB, Douban, Wikipedia, OMDb, and resource payloads now receive stricter validation, normalization, and input bounds before use or caching.
- Poster rendering now accepts only safe HTTP(S) or bounded raster data URLs.

### Fixed

- Actor candidate selection no longer allows a slower stale response to replace the latest choice.
- Failed actor filters can be retried without retaining stale credits or pagination state.
- Request timeouts remain distinguishable from simultaneous caller cancellation.
- Returning to the initial history entry now clears the previous search input.

## [1.0.4.0] - 2026-09-18

### Added

- Added same-name actor candidate selection, TV / movie filters, paginated filmography loading, and browser history restoration for actor and detail views.

### Changed

- Actor filmographies now return the complete normalized credit set through bounded pages instead of silently truncating at 200 entries.
- Title searches skip the actor endpoint when a reliable title match is already available, reducing unnecessary upstream requests.

### Fixed

- Actor endpoint failures are surfaced as recoverable UI errors instead of being silently treated as title-search misses.
- Cast actor controls now meet the mobile touch-target baseline.

## [1.0.3.0] - 2026-09-17

### Added

- Actor-name searches now list the actor's TV and movie credits, with each work linking to its full detail view.
- Cast names in detail views are now searchable, enabling direct navigation from one actor to another.

### Changed

- TMDB actor credits are normalized, deduplicated, and exposed through a dedicated person-search API with recoverable fallback behavior.

## [1.0.2.0] - 2026-08-30

### Added

- Added an isolated Chrome smoke runner and CI job covering progressive details, retry recovery, stale-search cancellation, poster fallback, and mobile layout.

### Changed

- Search results now render immediately while TMDB details, metadata, and resources fill in asynchronously.
- The Worker now coalesces identical upstream requests and reports partial resource results for transparent recovery.

### Fixed

- Resource and poster retries now bypass stale cached data.
- Production Workers fail closed when distributed rate-limit bindings are unavailable.
- Poster fallback and child-request cancellation prevent broken images and stale responses from replacing current results.

## [1.0.1.0] - 2026-08-28

### Added

- Search results now fill in IMDb / OMDb details by confirmed IMDb ID, with a title-based fallback when the ID is unavailable.
- Resource scanning can start automatically as the resource section enters the viewport, or manually from an explicit action.
- Added a repeatable Chrome DevTools Protocol browser smoke test for loading, retry, stale-search, and compatibility paths.

### Changed

- The first detail view renders independently from resource aggregation, with clearer progress, completion, and recovery states.
- TMDB posters use the `w500` rendition for a faster initial image load, while backdrops retain `w780` quality.
- Replaced the external icon-font dependency with inline SVG icons and made web fonts non-render-blocking.

### Fixed

- OMDb provider application failures and malformed responses now keep their meaningful error status instead of appearing as missing titles.
- Existing TMDB posters are preserved when OMDb data arrives, avoiding unnecessary image replacement and layout movement.
- Mobile interactive controls meet the 44px touch target baseline, and dynamic resource updates are announced accessibly.
