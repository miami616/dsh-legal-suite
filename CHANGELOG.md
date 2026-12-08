# Changelog

## 0.3.23 — 支持讯飞「同声传译」录音与实时翻译

- **接入 `interpret` 类型**：讯飞 `record interpret` 的同声传译录音，此前不在同步范围
  （只取 call/live/media），界面上看不到。现在默认一并同步，归类为「会议」，文件名标
  「同传」，主键仍是 `viaim:<record_id>`。
- **实时翻译落库**：传译录音的逐字稿每段自带 `translation`（原文在 `content`、译文在
  `translation`，各带 `source_language`/`target_language`）。同步时把译文按同一时间轴
  拼成第二份文本，存进 `views.translation`。
- **逐字稿可切原文/译文**：详情页逐字稿工具栏出现「原文 / 译文」切换（仅在有译文时），
  复制跟随当前语言。
- 实测（真实传译录音）：原文 30 行 / 译文 30 行对齐，报告 685 字，音频正常入库；
  第二条 31 行对齐。
- **改：纪要写法按信息量分档，不再套结构**。原来要求「每节 2-4 条、每条 ≤40 字」，
  模型会把 11 秒的通话也硬拆成两节、再补「已对齐」「未再展开」这类空话。现在：不到
  30 秒不分节直接写短记；30 秒~3 分钟 2-3 节；更长或多议题 3-5 节；允许缩进子项写
  因果、允许把对方原话短引、允许对推断标「（判断）」；并明确列出禁止的空话词。
- **新增：机械度判定 + 自动重跑**。`assessReportQuality()` 检查三件事：凑数空话、
  纪要长度与逐字稿不匹配、短通话被拆成多节。不合格时把具体问题回喂模型重写一次
  （只重跑一次）。用真实数据回放：132 秒那条合格；11 秒那条因「未再展开」被判不合格，
  会触发重写。
- 回归：类型映射、端到端同步（通话+现场+同传）、译文落库、纪要质量判定，
  `check:viaim-sync` 8 项、`check:callrec` 33 项全绿。

## 0.3.22 — 修：云犀同步的录音被标成「本地」

- **问题**：云犀 H5 同步下来的录音，来源徽章显示「本地」。根因是 `run.mjs` 从详情页
  URL 取 callId（`id=` 参数），某些页面形态下取不到就传空；入库拿不到 callId 时主键
  退化成 `file:<sha16>`，而 `source` 的兜底逻辑是 `isCallId(id) ? 'yunxi' : 'local'`，
  于是被判成本地。
- **修复**：
  · `core.inferSource()`：按可核实证据还原来源——`local` 只算兜底默认值，不当作用户
    声明；主键是 callId，或「有呼入/呼出方向 + 云犀规范命名（含 id8）」就认回云犀。
    `viaim/icloud/auday` 等明确声明一律尊重，会议类录音仍是本地。
  · `store.list()` 读取时套用该推断（不动物理文件、不写盘），重启即生效。
  · `recording_ingest` 增加 `source` 参数；`run.mjs` 显式传 `source: 'yunxi'`，
    从源头不再依赖文件名猜来源。
- 真实库实测：来源分布由 `local 6 / viaim 309 / yunxi 23` 修正为
  `yunxi 28 / viaim 309 / local 1`（剩下那条确是会议录音，本就该是本地）。
- 回归新增「来源推断」用例，`check:callrec` 32 项全绿。

## 0.3.21 — 未发布：修复套件整体消失 + 侧栏折叠组 + 播放器缓冲

> 0.3.21 一直没发出去，本轮改动全部并入这一版，不另起版本号。

- **事故**：0.3.19 把录音页改成原生面板时，在客户端读了 `ctx.layout`，但聚合入口的
  `inject` 里没声明 `layout`。cordis 对未声明服务的取值会抛错，异常从 callrec 的
  apply 冒到聚合层的 apply，**整个套件的客户端挂载中断**——诉讼 / 非诉 / 任务 /
  技能工具 / 我的录音的侧栏条目全部消失（宿主侧其实正常挂载，所以插件列表里仍显示
  active，看起来才奇怪）。
- **修复**：
  · 聚合客户端 `inject` 增加 `layout`，`dsh.client.inject` 增加
    `@deepseek-ai/dsh-client-ui-layout`，声明与顺序都对上；
  · callrec 一律用安全的 `ctx.get(...)` + try/catch 读服务，读不到就降级而不是抛错；
  · **各域挂载加隔离**：单个域抛错只 `console.error` 打出来，不再连坐其它域。
    这个隔离是防复发的关键——之前是一行 `applyA(ctx); applyB(ctx)` 直排。
- **修：侧栏折叠组错位**。宿主侧栏滚动区是 `grid-template-columns: 4px 264px 6px`
  （指示条 / 内容 / 滚动条位），注入的组头和子项没指定列，被自动排进 4px 那一列：
  表现为「网格图标压在插件行上、子项容器 0 宽」，整组入口看不见。改为把组作为
  面板列表 `nav` 的第一行插入，天然排在「插件」之上，也不碰宿主 grid。
- **改：撤掉自绘「新建任务」**，恢复 DSH 原生「新会话」按钮（同时删掉那条
  `[class*=newSession] { display: none }` 的隐藏样式）。
- **改：折叠组收纳全部套件入口**：诉讼 / 非诉 / 任务 / 技能与工具 / 我的录音 / 模拟法庭，
  顺序固定，折叠状态持久化。
- **修：播放器打开时一直转圈**。`waiting` 在暂停状态也会被派发，而加载态初始为 true、
  换片时又会被重置成 true，一旦没有后继事件就永远清不掉。现在缓冲指示只在
  「正在播放且等数据」时出现（`loading && playing`），播放/快进按钮始终可点，
  实际时长未就绪前用列表时长兜底。Playwright 实测：打开即 `aria-busy` 为空、
  无缓冲指示、时长显示 30:04；点播放后 `paused=false`、`currentTime` 正常推进。
- 回归 `check:callrec` 31 项、`check:viaim-sync` 8 项全绿。

## 0.3.20 — 报告小节改为话题驱动，不再套固定模板

- **问题**：0.3.18 的提示词里点名「覆盖沟通结论、关键事实、争议与风险、后续安排」，
  等于把小节写死，模型照着摆四块，还配一堆「未提及……」「需补充确认……（待核）」。
  0.3.19 只把数量放宽成 3-4 个，示例又给了这三个固定名字，模型仍会照抄。
- **改法**：小节按「这段沟通实际谈的话题」划分，一节一个话题；标题必须取自内容里的
  具体话题（二期款审批 / 两案开票 / 仲裁送达 / 社保补缴），禁止用空泛模板名；
  节数由话题数决定（单话题短通话 1-2 节，多议题会议 3-6 节）；「后续安排」只在确有
  动作要跟时成节；「风险」只在确有分歧时写且最多 2 条。示例也换成话题式标题。
- 回归 `check:callrec` 31 项、`check:viaim-sync` 8 项全绿。

## 0.3.19 — 录音页改成宿主原生面板；纪要写法对齐讯飞；播放器不再卡转圈

- **改：录音页从覆盖层改成原生面板**。旧实现把页塞进会话列当绝对定位覆盖层，还要
  DOM 注入侧栏行，后果是**点侧栏其它面板时页面不关**，看着像卡死在录音页。现在按宿主
  的扩展点注册：`main`（key=`callrec`）渲染页面，`sidebar.panellist`（id=`callrec`,
  order=80）提供侧栏条目，面板切换与返回对话都由宿主处理；页面右上角仍保留关闭按钮
  （`layout.selectPanel(null)`）。同时删掉 `CallRecView.tsx` 与 `sidebar-entry.ts`。
- **改：侧栏「我的录音」排到 MediaHub 之前**（order 80 < 87），图标沿用 16px 线性风格。
- **改：本地纪要写法对齐讯飞**。原提示词只说「3-6 条分行要点」，模型就写成整段散文，
  还塞满「未提及……」「需补充确认……（待核）」这类元陈述。现在明确要求：小节标题用
  2-6 字名词短语、要点必须是 `- ` 单行且不超 40 字、需要标签时写 `- **材料**：…`、
  禁止复述原话与元陈述、「争议与风险」只在确有分歧时写且最多 2 条、「（待核）」全文
  最多 2 处并只用于确实听不清的人名/金额/期限，并给了 report 的格式示例。
- **修：播放按钮长时间转圈**。加载态原先以「元数据到达」为唯一解锁条件，元数据不来
  就一直转。现在：播放/快进按钮**始终可点**，缓冲时只在时间旁显示一个小转圈；时长在
  实际时长未到前用列表里的时长兜底，不再显示 0:00；12 秒后提示「可直接点播放（边下边播）」。
- 回归 `check:callrec` 31 项、`check:viaim-sync` 8 项全绿。

## 0.3.18 — 采纳讯飞云端整理成果；本地模型同构生成；音频流式播放

- **修：讯飞现成的报告一直没用上**。旧代码只读 `detail.summary`，而讯飞对会议/通话
  该字段常为空，真正整理好的正文在 `st`（结构化报告）与 `mind`（思维导图）里。结果
  库里 309 条讯飞录音的纪要全都由本地模型重做了一遍。现在优先采用云端成果，来源标
  `viaim · 讯飞`，并阻断本地重复提炼。
- **多视图分别保存**：报告 / 思维导图 / 实时摘要 / 一句话各自落库（`views` +
  `viewsSource`），详情页可切换。实时摘要取自 `muti_summary_list` 的
  `version-detail`，按议题分段并带起止时间。旧字段 `viaimViews` 读取时兼容。
- **图形化思维导图**：新增 `mind-layout.ts`（纯函数布局，有单测）与渲染组件，把层级
  Markdown 排成横向树——根在左、分支居中、叶在右，SVG 曲线连接，按分支着色，支持
  缩放与点击展开深层要点。原先只是把标题堆成文字。
- **实时摘要按讯飞观感重做**：彩色议题标签 + `mm:ss – mm:ss` 时间段 + 连接线 +
  同色浅底卡片。
- **本地识别录音同构生成**：本地模型的提示词升级为输出 overview / report / mind /
  topics(带时间) / todos 五段；whisper 改 `--output_format json`，逐字稿带 `[mm:ss]`，
  议题才有真实时间轴（无时间信息时明确要求不编时间）。token 预算 1600 → 3200。
- **修：讯飞没给待办时待办区为空**。讯飞 `todo_list` 对多数会议是空数组。新增
  `extractTodos`：只读纪要正文、由本地模型提取「我方待办」，同步后后台补（一次最多
  10 条）、拉取讯飞纪要时顺带补、待办空态可手动补。解析器拒绝把模型的一句解释当成
  待办。
- **修：模型不可用时静默返回 0 条**，界面会误报「没有需要跟进的事项」。现在明确
  报错；本地提炼失败也不再抹掉原有纪要。
- **修：打开录音时播放按钮长时间转圈**。根因是音频路由每次 `readFileSync` 读整份
  文件再切片：15MB 会议录音每次约 60ms，录音库落在网络卷时更久，而且会占住事件
  循环；浏览器起播要发多个 Range 请求、切换录音的旧请求还会把整份文件读完。改为
  `statSync` + `createReadStream` 按范围流式发送，请求中止即销毁读流，并加
  `cache-control`。实测 40MB 文件取 1KB 首字节 1.2ms，拖动取中间 256KB 也约 1ms。
  Range 解析抽成 `range.ts` 并覆盖整份/区间/后缀/越界 416。
- **播放器状态兜底**：`loadeddata`/`canplay`/`canplaythrough`/`playing`/`seeked`
  都能解除加载态；12 秒仍未就绪则停止转圈、允许直接播放并提示「加载较慢」。
- 维护对话框新增「补全纪要视图」：本地录音一次 20 条、后台串行重生成多视图。
- 新增 `scripts/viaim-backfill-summaries.mjs`：存量讯飞录音换用云端纪要与多视图。
  默认 dry-run；只写旁车不动索引（避免与运行中的实例并发写索引）；逐条节流，
  连续鉴权失败即中止；旧本地纪要留 `localSummaryBackup`。
  `--apply` 才会写入，尚未在真实库执行。
- 回归：`check:callrec` 31 项（新增 Range 解析、多视图解析、待办提取、导图布局、
  whisper 时间戳），`check:viaim-sync` 8 项，全绿。修了讯飞同步测试的夹具缺陷：
  两条录音共用同一段音频，被 0.3.16 的内容级去重判成一条。

## 0.3.17 — 「我的录音」前端整体重做

- **页面重做**：单页长条改为双栏工作台——左侧录音库、右侧详情；窄屏（≤760px）
  改为列表与详情互斥分屏，点进一条进详情、`返回录音列表` 回去，不再上下堆成一条长龙。
- **统一搜索**：原来只搜逐字稿/纪要/待办，现在名称、联系人、号码、备注、关联案件、
  逐字稿、纪要、待办走同一入口（`searchCallRecordings`），空格分词按 AND 匹配，
  每条记录只返回最相关的一处命中并带片段。接口与前端共用同一函数，避免两套规则。
- **筛选**：新增来源筛选与状态筛选（待转写/处理中/失败缺失/已有纪要/有待办），
  回收站显示条数；筛选状态与搜索互不干扰。
- **播放器重写**：真实音频事件驱动（play/pause/waiting/canplay/error），支持 ±15 秒、
  倍速、拖动进度、缓冲与加载失败提示；修掉「按钮显示在播放但实际没有声音」的状态错位。
- **详情分区**：重点纪要 / 逐字稿 / 待办三栏切换（`role="tablist"` + 方向键），
  不再纵向堆叠；待办可勾选、可一键转入任务中心。
- **对话框**：设置、编辑、删除确认、库维护改为标准对话框，支持 Escape、
  焦点圈定与关闭后焦点归还；删除改为二次确认后进回收站，可恢复。
- **视觉**：全部改用宿主主题变量（`--dsw-alias-*`），深浅色自动跟随，不再硬编码颜色；
  统一图标体系（lucide），重做层级、间距与状态色；尊重 `prefers-reduced-motion`。
- **移动端**：触控目标 ≥44px、输入框 16px 防自动放大、底部 `env(safe-area-inset-bottom)`、
  `overscroll-behavior: contain`。
- **顺带修的缺陷**：
  · 详情轮询改为每个选中项一条读取链，切换录音即取消旧链，杜绝旧详情串到新录音；
  · 设置里点「生成纪要」时后端没有 `/summary` 路由（404），补齐并加前置校验；
  · 云端转写失败后一直停在 `running`，改为落 `failed` 与错误原因；
  · 本地转写失败时 `asrInput` 抛错会跳过清理，改为安全清理；
  · 自动流水线会把回收站里的录音也重跑，改为跳过 `deleted`；
  · 「待转写」统计把已有纪要的录音也算进去，统一口径；
  · 搜索请求加取消与序号保护，慢响应不再覆盖新关键词的结果。
- 回归新增「统一搜索」用例 2 项，`check:callrec` 共 24 项全绿。

## 0.3.16 — 修复同一段音频重复入库

- **问题**：同一段录音可能以两个主键进库两次——先用 `file:<内容哈希>` 收进本地，
  来源系统（viaim / 云犀）随后又按自己的 id 同步一次。只按 id 去重拦不住，
  界面上就会出现两条一模一样的录音。
- **修复**：入库前按内容 sha256 比对整库，命中已有记录就判 `duplicate` 并指向原记录，
  不再落第二份文件、不再新增索引条目。
- 回归新增「换主键再入库」用例（22 项）。

## 0.3.15 — 「我的录音」独立成页；移动端适配

- 录音从「技能与工具 → 小工具」里拆出来，独立为一级入口 **我的录音**，
  边栏排在「技能与工具」正下方，面板直接覆盖会话中间列。放在技术工具里既不好找，
  也和「录音是每天都要用的东西」这件事不匹配。
- **移动端重做**：
  · 窄屏下列表与详情互斥 —— 点一条进详情、`← 返回列表` 回去，不再上下堆成一个长条；
  · 搜索框占满整行，按钮加大到可点尺寸；
  · 列表行、分组头、详情的字号与间距按手机重排。
- 面板壳与边栏入口行样式独立定义，深浅色跟随宿主主题。

## 0.3.14 — 会议/现场录音统一命名

- 会议、现场、音视频类录音不再沿用设备自动生成的标题（「现场录音」「12-06 16-57」「12月03日 12时38分」），
  统一为 `YYYY-MM-DD_HHMMSS_<标签>_<时长>s_<id8>.<ext>`：
  · 有语义的标题保留 ——「体育公司清算组会议1204」→ `2026-12-04_093558_体育公司清算组会议1204_1836s_7e087e30.m4a`
  · 无语义标题换成类型 —— 现场 / 会议 / 音视频 / 通话 / 录音
  · 标题本身是纯号码的（耳机通话录音常见）仍走通话命名，并从本机通话记录补出呼入/呼出
- 文件名一律带时长与 id8：时长便于扫一眼，id8 是去重与回填的锚点，缺了它重名只能猜。
- 新增 `core.buildMeetingName()` / `isGenericTitle()` / `channelFolder()`，入库与「修复命名与归位」共用。

## 0.3.13 — 录音库按渠道分目录；索引幂等写（修云同步反复上传）

- **录音库支持按渠道分子目录**：`云犀` / `耳机` / `语音备忘录` / `Auday` / `其他`。
  一个库里可能同时有运营商录音、耳机、语音备忘录，全塞在月份目录里分不清来源。
  入库与「修复命名与归位」共用 `channelFolder()` 这一份映射，新增渠道只加一处。
- **索引改为幂等写**：内容没变就不落盘。原先每次启动 reconcile 都会整份重写
  `recordings.json`（实测内容差异 0 字段、mtime 却变了），而录音库常放在云同步目录
  （Synology Drive 等），客户端按 mtime 判定改动，于是每次启动都触发整库重传。
- 测试同步更新：入库/归位断言改为渠道目录下的路径。

## 0.3.12 — 讯飞耳机录音接入；来源标签；录音页重构

- **新增「同步讯飞」**：调本机已登录的官方 `viaim-cli` 拉取耳机录音（通话 / 现场 /
  音视频），逐条取音频直链后立即下载，走既有的命名、去重与索引。直链是阿里云 OSS
  预签名、会过期，所以不排队、不先记账。手动按钮触发，不做定时轮询。
- **逐字稿直接用讯飞的**：`record detail` 已带回分段逐字稿、纪要、待办，写入旁车后
  本地不再重跑 ASR（`asrSource = viaim · 讯飞`）。只有一个说话人时不加「说话人N」前缀。
- **来源标签**：录音可来自云犀 / 耳机 / 语音备忘录 / Auday / 本地，列表与详情显示彩色徽章。
- **外部主键白名单**：`viaim:` / `icloud:` / `auday:` 不再被索引体检归一成 `file:<sha16>`。
  否则重启后按原 id 存落的逐字稿旁车会全部失联。
- **修**：自动流水线对「已有逐字稿但没有纪要」的录音会重跑 ASR，覆盖来源侧文本；
  改为只补纪要。
- **修**：`viaim-cli` 调用加 120ms 串行节流。该 CLI 没有 refresh 能力，高频调用会被
  服务端判定异常并清除凭证，只能重新短信登录。
- **录音页重构**：工具栏拆成主/次两层；列表按今天 / 昨天 / 本周 / 年月分组并吸顶；
  每行只留「名称 + 时长」主行与「来源 + 时间 + 状态」副行；分批渲染 60 条。

## 0.3.11 — 修云端识别重复跑两遍（锁提升到进程级）

- 事故：30 分钟会议录音被云端识别**两轮**（14 次调用 = 7 片 × 2），成本翻倍。
  根因是 `inflight` / `pipelineRunning` 建在 `makeRoutes` 闭包里，设置变化或重挂载后
  会生成新的空锁，两个 surface 各跑一轮；旧版云端分支也没有 per-id 锁。
- 修复：两个锁提升为**模块级**（进程内共享）；云端识别路由与自动流水线在调用前
  先写 `asrStatus: running`，30 分钟内已有 running 的直接跳过；重复点击不再发请求。

## 0.3.10 — 自定义名称；电话/会议标签前置

- 每条录音可设「名称」（title）：列表、详情、导出清单优先显示它；留空则回落到
  联系人、号码。文件名保持规范不变——文件名是索引与通话匹配的锚点，不能随手改。
- 「电话 / 会议」做成小标签，放在每条录音标题前（列表与详情一致）。
- 入库与「修复命名与归位」都会保留自定义名称、备注、关联案件，不会被覆盖。

## 0.3.9 — 管理入口补上；长音频显示识别进度；云端转写防重复

- **修**：0.3.8 的工具栏漏加「管理」按钮，管理功能实际进不去。现在默认只有「管理」，
  点开才有勾选/删除/编辑/导出/回收站/修复命名，点「退出管理」收回。
- 识别中在详情标题下显示「已用 X」，逐字稿区域显示占位说明，长音频不再像没反应。
- 云端识别加进程内幂等锁：同一条录音在跑时重复点击直接返回，不会重复发送、
  重复计费；自动流水线也会避开正在手动识别的条目。
- 启动时清理上次进程被杀留下的 `running` 状态（只清一次），避免自动流水线永远跳过。

## 0.3.8 — 支持会议录音等非 wav 音频；管理功能收进「管理」模式

- 扫描不再只认 `.wav`：`m4a/mp3/aac/amr/ogg/flac` 也收录。非 wav 用 `ffprobe` 取时长，
  保留原文件名（「清算组会议1204.m4a」这类语义不能丢），不移动文件。
- 播放按扩展名返回正确 MIME；本地识别前用 `ffmpeg` 统一转 16k 单声道 wav 再识别。
- 管理操作（勾选、删除/恢复、编辑备注与案件、导出、回收站、修复命名与归位）默认隐藏，
  点右上角「管理」才出现，退出即恢复干净列表。

## 0.3.7 — 录音库日常管理：删除/恢复、备注与案件、批量导出

- 新增「删除（移入回收站）」：录音与逐字稿/纪要一起进 `<录音目录>/_trash/`，索引标记
  `deleted`，可随时恢复；扫描不再把回收站里的文件当新录音收录。
- 新增「恢复」：从 `_trash/` 移回月份目录并按规范名重排。
- 新增「编辑备注 / 案件」：可改联系人显示名、备注、关联诉讼案件或非诉项目；
  入库与「修复命名与归位」都会保留这些用户编辑。
- 新增「导出」：单条或勾选多条，导出 wav + 逐字稿/纪要/待办 + 清单到
  `~/Downloads/通话录音导出-<时间>/`。
- 列表支持勾选、回收站视图；「整理库」更名为「修复命名与归位」，避免与日常管理混淆。

## 0.3.6 — 修复浏览器下载点不到按钮；无头浏览器用完即关

- 云犀下载页的按钮实际是 `<button><span>下载音频</span></button>`，0.3.5 的匹配条件
  要求「无子元素」，导致一次都点不中（表现为 90 秒超时）。改为优先点真实 `button`、
  其次点最内层元素（点击冒泡），并在失败时把页面可见文字带进错误信息。
- 无头浏览器超时 90s → 45s；关闭顺序改为 `Browser.close` → 杀进程组 → 删临时
  profile（重试）；启动前清理 1 小时以上的残留 profile。全程独立 user-data-dir
  与独立端口，不碰用户前台浏览器。
- 新增真实按钮结构（button>span）的 mock 回归测试。

## 0.3.5 — 删除云犀直连实现与硬编码密钥，改为浏览器下载

- `download.ts` 的 AES-128-CBC 复刻、`verifyCode` 生成、`recording/download/wx` 直连、
  `Client-Type: h5` 伪装**全部删除**；`src`/`lib`/live 三处已核查为零命中。
- 下载改为 `browser-download.ts`：本机 Chrome headless + CDP 打开云犀下载页，
  点「下载音频」由页面自己完成加密与请求，插件在 Response 阶段截获音频字节。
  零密钥、零伪造请求头，页面改版自动跟随。
- 已发布版本核查：0.3.2、0.3.3 含旧实现；0.3.1 及更早不含。
  0.3.2/0.3.3 已 `npm deprecate`，`latest` 已切回 0.3.1；
  `unpublish` 因 npm 的 2FA 策略需账号本人执行（granular token 被拒）。
- 本地 mock 页面验证浏览器下载链路：19 项测试全绿（含 1.5s 端到端下载）。

## 未发布 — 移除云犀下载器：插件不再访问云犀接口

### 改动

- 删除 `src/domains/callrec/download.ts`：不再复刻云犀 H5 的 AES 加密、不再请求
  `recording/download/wx`、不再带 `Client-Type: h5` 伪装。`recording_ingest` 的
  `url` 参数作废，改为 `file`（本地 wav 路径）+ 可选 `id`/`time`。
- 删除 `/api/agentlex-callrec/yunxi-asr` 路由与前端调用：不再把录音上传回云犀转写。
- `ingestFile` 取代 `ingestLink`：按文件名里的 callId（或内容哈希）去重、匹配本机
  通话记录补号码与方向、统一命名、写入唯一索引；源文件导入后从下载目录移走。
- 注释与 CHANGELOG 不再声称「不随插件分发」——现在是真的不访问。

## 未发布 — 通话录音库夯实：单一索引、稳定主键、统一命名

### 数据为什么老是变（根因）

1. **两个索引文件**：`~/.dsh/agentlex/callrec/recordings.json` 与录音目录下的
   `recordings.json` 各写一份，谁后写谁生效；两个 DSH 实例（live 3080 + 测试 3081）
   共用同一个录音目录，各自持有内存索引并互相覆盖。
2. **主键随文件名漂移**：外部收录的文件用 `local:<文件名>` 当 id，文件一旦被
   改名/移动，旧条目失效、又被当成新文件重新收录，转写/纪要挂在旧 id 上就丢了。
3. **维护把好文件当垃圾**：`repairLibrary` 还原 callId 的正则写成 `^26\d{22}$`（24 位），
   而云犀 callId 是 32 位 —— 永远匹配不上，于是把 9 条正常录音全移进 `_orphans`，
   索引指向的路径随后失效，列表里就「变来变去、时有时无」。
4. **命名规则有两份**：入库和维修各拼一套文件名，时长一个按文件大小硬减 44 字节、
   一个按 wav 头，边界情况互相覆盖。

### 修复

- 新增 `src/domains/callrec/core.ts`：wav 头解析（按 data chunk 算时长，只读前 64KB）、
  callId 规则、**唯一命名** `YYYY-MM-DD_HHMMSS_方向_号码_时长s_id8.wav`、通话记录匹配
  （时间 ±180s + 时长容差，兼容 iOS 把时长写成 0 的记录）。
- 索引只留一份，固定在录音目录；`local:` 主键自动归一到 callId 或
  `file:<sha256 前 16 位>`（内容寻址，改名不变），转写/纪要随之迁移。
- 索引体检：路径失效按文件名/id 尾号找回；文件真丢了的条目标 `missing` 保留，
  不再静默删除；扫描改为 30 秒节流，不再每次列表刷新都扫盘。
- 库维护重写：能按 id 尾号把 `_orphans` 里的文件认回 callId 并恢复原位；
  认不出的文件原地保留；同一录音的重复副本进 `_duplicates/`；全程只移动不删除、
  幂等（第二次跑 renamed=0）。新增 `callrec_repair` 的 `dryRun` 与页面「整理库」。
- 入库：删除 `statSync('')` 死代码与未使用的 sqlite 探测；同名同大小不重复写盘；
  返回 `matchStatus`（matched/unmatched）。
- 配置路径统一到 `dataDir/cloud-asr.json`（此前读一份写另一份）。

### 验证

- `node scripts/check-callrec.mjs`：14 项全绿（wav 解析、命名往返、匹配含 0 时长、
  入库、重复入库、local: 归一、路径自愈、missing 保留、_orphans 恢复、幂等、去重）。
- 真实库**副本**端到端：10 条录音全部恢复并规范命名，`recovered=9`、`unmatched=0`、
  `unrecognized=0`、第二次运行 `renamed=0`。
- live 3080 已更新 host 侧代码（未重启）；重启后 6 秒自动执行一次维护
  （`meta.json.maintenanceVersion` 记住，只跑一次）。

## 0.2.38 — 适配 DSH 0.2.2-rc.5

### 版本对齐

- 17 个 harness devDependency 由 `0.2.2-rc.3` 提到 **`0.2.2-rc.5`**（rc.4 于 2026-11-17、
  rc.5 于 2026-11-18 发布，对应 tag `dsh-v0.2.2-rc.5`，commit `9c2670d3bc`）；
- `@deepseek-ai/cordis` **4.1.0**、`@deepseek-ai/schemastery` **3.19.0** 不变
  （rc.5 各包 peer 仍为 `~4.1.0` / `~3.19.0`）；
- `peerDependencies.dsh-mcp-client` 追加 `^0.2.2-rc.5`，保留 `^0.2.2-rc.1` 分支
  （`^0.2.2-rc.1` 覆盖 rc.3，live 的 0.2.1-rc.3 走 `^0.2.1-alpha.1` 分支）；
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 74 条同步到 rc.5。

### rc.3 → rc.5 的实质差异

区间只有 **13 个提交、131 个文件（+180 / −149）**，且全部落在与本插件无关的区域：

- rc.4：Web 搜索默认模型改为 DeepSeek（`ui-settings-web-search`、`tool-web`、
  `bundle/base` 的 patch）；
- `llm-deepseek`：新增内容安全审查开关 `safetyCheck` 与拒答码（refusal）处理；
- `experimental/liveshare`：tunnel worker 在 Host 的 Electron Node 模式下启动的修复；
- 其余为测试、文档与各包 `package.json` 版本号。

本插件实际依赖的 `ui-slots` / `ui-conversation` / `ui-sidebar` / `ui-settings` /
`dsh-tools` / `dsh-settings` / `dsh-system-prompt` / `dsh-mcp-client` /
`host-webserver` / `api-*` **源码零改动**，因此无需改业务代码，本轮只做版本对齐与回归验证。

### 验证（隔离实例，未触碰 live 3080）

- `pnpm install` 19.6s（store 复用）；`pnpm run build` 通过（tsc 按 rc.5 类型 + tsdown + banner）；
- 离线自测全部通过：`check:settings` 26、`check:defaults` 46、`check:preset` 16、
  `check:redact` 55、`check:calendar` 16、`check:reconcile` 9、`check:event-type`、
  `check:reminder` 19、`check:weekly` 19，失败 0；`pnpm install --frozen-lockfile` 一致；
- **rc.5 测试台**：`/Volumes/MEE/dsh-rc5`（npm 装 `@deepseek-ai/dsh@0.2.2-rc.5`）+
  `DSH_HOME=/Volumes/MEE/dsh-rc5-home`，profile `agentlex-rc5`，端口 **3102**；
  本地 mock OpenAI 兼容服务（127.0.0.1:3199）制造真实回合；
- 浏览器实测（1600×1000，本机 Chrome）：
  - 四个侧栏入口、9 个 `style[data-agentlex-skin]`、`data-agentlex-theme="pure"`、品牌正常；
  - 四个面板全部挂载可见（含 `data-dsh-*-active`）；点宿主全局面板「插件」后套件面板自动关闭，
    0.2.34 的面板切换死锁修复仍生效；
  - AgentLex 设置页整页渲染，版本显示 **0.2.38**；
  - 真实 2 轮会话：`_viewTabs` 与 2 个 tab 按钮正常；正文 `textAlign=justify`、
    `letterSpacing=-0.42px`；`nav[aria-label="轮次导航"]` 2 个 mark，且被套件接管
    （`data-agentlex-nav="right"`、`data-agentlex-nav-hover-bound`）；
  - 插件 API 13 项全部 200（含 `events-stream` 的 `text/event-stream`）；
  - `console.error` / `pageerror` 均为 0。
- 运维变动：`/tmp` 下的旧测试台被系统清理，本轮起适配台改放
  `/Volumes/MEE/dsh-rc5` 与 `/Volumes/MEE/dsh-rc5-home`（持久目录），
  截图与核对脚本在 `/Volumes/MEE/pw`。

## 0.2.37 — 适配 DSH 0.2.2-rc.3

### 版本对齐

- 17 个 harness devDependency 由 `0.2.2-rc.1` 提到 **`0.2.2-rc.3`**（2026-11-13 08:05 UTC
  发布的 npm 包，对应 tag `dsh-v0.2.2-rc.3`，commit `38a6a5c965`；rc.2 于 11-12 发布，
  本轮直接对齐 rc.3）；
- `@deepseek-ai/cordis` **4.1.0**、`@deepseek-ai/schemastery` **3.19.0** 保持不变——
  rc.3 各包 `peerDependencies` 仍为 `~4.1.0` / `~3.19.0`，类型面与运行面同代；
- `peerDependencies.dsh-mcp-client` 追加 `^0.2.2-rc.3` 分支（保留 rc.1 及更早的分支）；
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步改为 rc.3（74 条）。

### rc.3 与本插件相关的实质差异（逐项核对）

rc.1 → rc.3 区间共 **1574 个提交**（rc.2 / rc.3 两次发布之间并入 master 的大量改动），
逐个比对本插件实际依赖的包，结论是**新增能力为主，没有破坏性变化**：

- `ui-slots`：新增 slot 类型 **`hoc`**（`conversation.hero.frame`、`sidebar.session.action`
  用），既有 `single/list/keyed/chain` 语义不变；
- `ui-sidebar`：只新增（`sidebar.panel.icon` 工厂、`sidebar.session.action` hoc、
  `sidebar.workspaces` 增加 hookContext/inject）；本插件占用的
  `sidebar.brand.mark` / `sidebar.brand.name` / `sidebar.right.*` / `sidebar.panellist`
  契约未变；
- `ui-conversation`：`conversation.composer.bar` 注入面新增 `registerFileIntake` /
  `retry`（只增字段）；`conversation.session` / `conversation.session.header` 的
  `data-slot` 锚点与 `_tabs` / `_viewTabs` / `_tab` 类名仍在；
- `ui-settings`：`openSettings` 签名放宽为 `(sectionId?: string)`，向后兼容；
- 宿主侧 `ctx.layout` / `ctx.settings` / `ctx.tools` / `ctx.systemPrompt` 在本插件使用范围内
  无破坏性变化（tsc 按 rc.3 类型面全量编译通过）。

因此**本轮不改业务代码**，只做版本对齐与回归验证。

### 验证（隔离实例，未触碰 live 3080）

- `pnpm install` 15.3s（pnpm store 复用，仅下载 74 个 rc.3 小包）；`pnpm run build` 通过
  （tsc 按 rc.3 类型 + tsdown 出包 + banner 归一）；
- 离线自测全部通过：`check:settings` 26、`check:defaults` 46、`check:preset` 16、
  `check:redact` 55、`check:calendar` 16、`check:reconcile` 9、`check:event-type`、
  `check:reminder` 19、`check:weekly` 19，失败 0；
- **rc.3 测试台**：`/tmp/dsh-rc3-1113`（npm 装 `@deepseek-ai/dsh@0.2.2-rc.3`）+
  `DSH_HOME=/Volumes/MEE/dsh-rc3-1113-home`，profile `agentlex-rc3`，端口 **3102**；
  本地 mock OpenAI 兼容服务制造真实回合；
- 浏览器实测（1600×1000，本机 Chrome）：
  - 四个侧栏入口（诉讼 / 非诉 / 任务 / 技能与工具）、AgentLex 皮肤 9 个
    `style[data-agentlex-skin]`、品牌与欢迎语正常；
  - 四个面板全部挂载可见（含 `data-dsh-*-active`），宿主全局面板「插件」点击后套件面板
    自动关闭——0.2.34 的「面板切换死锁」修复在 rc.3 上仍生效；
  - AgentLex 设置页整页渲染（版本 0.2.37、8 套主题、品牌字段、模块开关）；
  - 会话区：真实回合下 `conversation.session.header` 的 `_viewTabs` 两个 tab 正常；
    正文两端对齐生效（`textAlign=justify`、`letterSpacing=-0.42px`）；
    `nav[aria-label="轮次导航"]` 渲染且被套件接管（`data-agentlex-nav="right"`、
    `data-agentlex-nav-hover-bound`）；
  - 右侧边栏：`sidebar.right.*` 槽位正常，「案件卷宗」tab 类型注册成功并可打开文件树；
  - `console.error` / `pageerror` 均为 0。
- HTTP：`/api/agentlex-suite/config`、`/api/agentlex-skin/config`、item / memo health、
  `read` / case events / schedules、nonlitigation projects、`events-stream`（text/event-stream）
  全 200；`/api/agentlex-moot/health` 404 属「模拟法庭实验性默认关闭」的预期行为。

## 0.2.36 — 适配 DSH 0.2.2-rc.1（npm 正式包）

### 版本对齐

- 17 个 harness devDependency 由 `0.2.2-alpha.3` 提到 **`0.2.2-rc.1`**（2026-11-04 09:20 UTC
  发布的 npm 包，对应 tag `dsh-v0.2.2-rc.1`，commit `66491b05e3`）；
- `@deepseek-ai/cordis` 4.0.6-alpha.2 → **4.1.0**、`@deepseek-ai/schemastery`
  3.18.6-alpha.2 → **3.19.0**（rc.1 各包 `peerDependencies` 为 `~4.1.0` / `~3.19.0`）；
- `peerDependencies.dsh-mcp-client` 追加 `^0.2.2-rc.1`（保留 `^0.2.2-alpha.3` 分支）；
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步到 rc.1 / cordis 4.1.0 /
  schemastery 3.19.0 / cosmokit 1.9.0，pnpm 自动补入 cordis-plugin 三件套 1.1.0。

### rc.1 与 alpha.3 的实质差异：无

- tag 区间只有 4 个提交（`release(dsh): 0.2.2-rc.1` 与 `release(vendor): …`），
  `git diff dsh-v0.2.2-alpha.3 dsh-v0.2.2-rc.1` 全文只改各包 `package.json` 的
  `version` 字段（372 个 packages + 14 个 vendor/apps 文件，各 1 行），**没有任何源码改动**；
- 逐包比对 npm 产出的 alpha.3 / rc.1 tarball：`dsh-tools` / `dsh-settings` /
  `dsh-system-prompt` / `dsh-client-ui-conversation` 内容完全一致；
  `dsh-client-ui-sidebar/lib/client.js` 唯一差异是内嵌版本串
  `0.2.2-alpha.3-43a1ef1` → `0.2.2-rc.1-c59d10a`；
- 因此**本插件不需要改任何业务代码**，本轮只做版本对齐与回归验证。

### 验证（隔离实例，未触碰 live 3080）

- `pnpm install` 16.7s 通过，解析到 cordis 4.1.0 / schemastery 3.19.0 / 17 个 rc.1 包；
- `pnpm run build` 通过（tsc 按 rc.1 类型面编译 + tsdown 出包 + banner 归一）；
- 离线自测全部通过：`check:settings` 26、`check:defaults` 46、`check:preset` 16、
  `check:redact` 55、`check:calendar` 16、`check:reconcile` 9、`check:event-type`、
  `check:reminder` 19、`check:weekly` 19，失败 0；
- **rc.1 测试台**：`/tmp/dsh-rc1`（npm 装 `@deepseek-ai/dsh@0.2.2-rc.1`）+
  `DSH_HOME=/Volumes/MEE/dsh-rc1-home`，profile `rc1web`，端口 **3090**：
  - 四个侧栏入口（Litigation / Non-litigation / Tasks / 技能与工具）与
    AgentLex 设置页整页正常渲染（页面显示「版本 0.2.36」、8 套主题、品牌字段、功能模块开关）；
  - 诉讼看板读到真实种子案件（2026-001 / 2026-002）、非诉项目、任务面板 27 项台账；
  - HTTP：`/api/agentlex-suite/config`、`/api/agentlex-skin/config` 200，
    `item` / `memo` health 200，`/api/agentlex-case/events-stream` 200 `text/event-stream`；
  - 浏览器 `pageerror` / `console.error` 均为 0；
- **回退对照**：同一份 0.2.36 tarball 挂到 0.2.1-rc.3 宿主（全局 dsh，端口 **3091**），
  四个面板渲染结果与 3090 逐项一致（body 长度 573 / 425 / 2077 / 253），无报错；
- **上游阻塞已解除**：`dsh-mnemon@0.5.40`（2026-11-04 发布）在 rc.1 上启动无
  `ctx.agents.roots` 报错、无 pending 条目，0.2.35 记录的 mnemon 阻塞不再是升级障碍
  （其余第三方插件未在本轮逐一复验）。

## 0.2.35 — 适配 DSH 0.2.2-alpha.3（master，源码本地构建）

### 版本对齐

- 17 个 harness devDependency 由 `0.2.1-rc.3` 提到 **`0.2.2-alpha.3`**（2026-11-03 的
  `origin/master` HEAD `8bd073392e`，即仓库 tag `dsh-v0.2.2-alpha.3`）；
- `@deepseek-ai/cordis` 4.0.5 → **4.0.6-alpha.2**、`@deepseek-ai/schemastery`
  3.18.5 → **3.18.6-alpha.2**，与 alpha.3 各包 `peerDependencies` 声明的范围一致
  （`~4.0.6-alpha.2` / `~3.18.6-alpha.2`）——类型面与运行面不能错代；
- `peerDependencies.dsh-mcp-client` 追加 `^0.2.2-alpha.3` 分支；
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 同步改为 alpha.3，另按 pnpm
  提示补入 cordis 系列 6 项 + `dsh-fs-patch` / `dsh-official-bundles`。

### 0.2.2-alpha.3 改了什么、与本插件的关系（逐项核对）

| alpha.3 变更 | 影响面 | 结论 |
|---|---|---|
| `@deepseek-ai/dsh-tools` 重构：`ToolRuntime` → `ToolsService`，入口按 `contracts/executor/presentation/schema` 拆文件 | 本插件只依赖 `defineTool` + 类型增强 | **无需改动**，导出仍在，工具照常注册、按预设作用域挂载可用 |
| `dsh-host-webserver` 新增 `WebResource` / `WebResourceRoute` | 静态资源路由 | 纯增量；本插件 13 处 `import type {}` 增强不受影响，自有路由族全部正常注册 |
| `dsh-settings` **零改动**（rc.3 → master diffstat 为空） | 设置注册 / `settings.register(ns, schema, {base})` | 无需改动；设置页字段渲染、开关写入并落盘到 profile patch 实测通过 |
| `dsh-client-ui-slots` 仅版本号变化 | 槽位声明 | 无需改动 |
| `dsh-system-prompt` 新增 `PromptPresentation`（`PromptAssembly` 继承它） | 系统提示装配 | 纯增量，管家 persona 注入正常 |
| `ui-conversation` / `ui-sidebar` 大量内部重构（+5355 / +1637 行） | 会话头、视图切换、侧栏行 | 本插件对二者只做 type-only 导入 + DOM 锚点/CSS 覆盖；实测 `[class$="_body"]`、`[data-lexical-editor]`、`[data-slot="conversation"]`、`[data-slot="conversation.composer.bar"]` 在旧/新两代 DOM 上**计数完全一致**，皮肤与排版增强无漂移 |
| `ISessions.list` 固化为 `ObservableSnapshot<SessionListState>`（`getSnapshot` + `subscribe`） | 会话列表订阅 | `subscribe` 仍在（`packages/client/store/src/contract.ts`），绑定案件的 tab 同步链路不断 |

### 验证（隔离实例，未触碰 live 3080）

- **本地源码构建台**：`/Volumes/MEE/dsh-latest` 切到 `origin/master`，`pnpm install` +
  `pnpm run build` 全 10 道 gate 通过（80s），产物 `node apps/cli/lib/bin.js` 版本
  `0.2.2-alpha.3`；
- **隔离 home**：`DSH_HOME=/Volumes/MEE/dsh-next-home`，两个 profile：
  - `nextweb`（base + web-app + 本插件，端口 3081）——干净环境；
  - `liveclone`（live `web` profile 的 package.json + cordis.patch.yml 全量克隆，端口 3083）
    ——真实环境压力测试；
- Playwright 实测（两处实例）：五个侧栏入口、诉讼/非诉/任务/技能与工具面板挂载与数据渲染、
  AgentLex 设置页整页（全部开关/主题/品牌字段）、开关写入后落盘 `- id: agentlex` +
  `conversationJustify: false`、输入框 `#` 备忘浮窗、真实会话收发（LLM 通）、
  `data-agentlex-theme` 与 5 段皮肤 CSS 注入、右侧边栏面板挂载；`pageerror` / `console.error` **0**；
- 预设端到端：选「诉讼管家」建会话 → 提问「列出所有诉讼案件」→ 6s 内答出 `2026-001`，
  证明 agent-preset 挂载 + 作用域工具 + host 路由在 alpha.3 上整链可用；
- HTTP 冒烟（3083）：suite/skin、case（建案→回读）、task（含 `time` 字段的独立任务）、
  item/unified、memo（建→列）、case/task SSE（`200 text/event-stream`）全部通过；
  未注册路由返回 401（如关闭状态下的 `moot`）属宿主既有语义；
- 回退兼容：同一份构建产物挂回 **0.2.1-rc.3** 旧宿主（端口 3084）照样跑通五个入口与面板，
  即插件可先发、宿主后升；
- 离线自测：`check:settings / defaults / preset / redact / calendar / reconcile / event-type /
  reminder / weekly` 全部通过（26+46+16+55+16+9+… 项）。

### 已知外部阻塞（不在本仓库范围）

`dsh-mnemon@0.5.39`（当前 latest）在 alpha.3 上抛
`TypeError: this.ctx.agents.roots is not a function`，连带其 5 个 source/strategy 子条目
pending，Memory System 整块不可用。全量 profile 升级前需等 mnemon 适配，或临时禁用该插件。
其余第三方（dshmarket / genui / im / bridge / modsearch / mhub / media-hub-remote /
video-producer / opencode-go）在 alpha.3 上均正常激活。

## 0.2.34 — 修正：套件面板盖住宿主全局面板导致「切不过去」；账号菜单加「重启 DSH」

### 问题一（用户 2026-11-02 反馈）

「打开三模块或者技能与工具页的时候，没法直接切换到别的插件的边栏入口，得先调整到
新建任务，然后再点选别的，比如点边栏的插件市场什么的。」

根因是两套导航互相不知道对方：

1. DSH 0.2.1 起「插件市场 / 自动化任务 / MediaHub / 更多」是宿主的**全局面板**，选中
   状态记在 `ctx.layout.panelInfo.activePanelId`；套件面板（诉讼/非诉/任务/技能与工具/
   模拟法庭）是挂在会话列上的 DOM 覆盖层，打开时只设 `html[data-dsh-*-active]` 并用
   CSS 把 centerCol 的其它子节点 `display:none`，**从不通知宿主**；
2. 于是宿主的 activePanelId 一直停在打开套件面板之前选中的那个插件面板上（侧栏那行
   仍是假的「选中」高亮）；用户再点它，`selectPanel(同一个 id)` 不产生状态变化，
   壳不重渲染，覆盖层也不关闭 → 点了毫无反应，只能先点「新建任务」把宿主的选择清掉。

### 改动（新增 `src/shared/shell-panel-bridge.ts`）

- `clearShellPanel()`：套件面板打开时把宿主的面板选择清成 `null`，高亮与真实视图一致，
  「再点同一行」重新变成一次有效的状态变化；
- `onShellPanelChange()`：订阅 `ctx.layout.panelInfo`，用户点了任意全局面板时套件面板
  自行关闭，把中间列交还宿主；
- 接入五处面板挂载：`litigation` / `nonlitigation` / `task` / `skills-tools` /
  `moot-court`（各域 apply 里 `initShellPanelBridge(ctx)` 一次，幂等）；
- 跨版本安全：0.1.x 的 `layout` 没有 `selectPanel` / `panelInfo`，全部按能力探测，
  缺失时整条链路降级为无操作；服务晚到用退避重试补绑。

### 问题二 / 需求（同一条反馈）

「需要在底部这里 退出登录上方增加一重启按钮，可以实现 dsh 的重启。」

账号菜单由宿主 `dsh-client-ui-settings-account` 渲染，**没有对外声明任何槽位**，无法用
`slots` 注册。新增 `src/domains/skin/client/account-menu-restart.ts`：菜单出现时克隆
「退出登录」那一行的 DOM（连宿主 class 一起复制，宿主换主题/换类名前缀也不掉样式），
在它上方插入「重启 DSH」（带刷新图标）。

- 点击 → 确认框 → `POST /api/agentlex-case/plugin-restart`（沿用 0.2.x 已有的宿主自
  重启：常规 CLI 模式派生同参数 detached 子进程接管后退出）→ 底部提示「正在重启…」
  → 轮询宿主恢复 → 自动 `location.reload()` 加载新客户端 bundle；超时给出
  「请在终端重新启动 dsh」的明确提示；
- 跟随套件总开关（`agentlexEnabled`），关掉套件时该项不注入。

### 验证（隔离 home `/tmp/dsh-navtest-home` + 3099，未触碰 live 3080）

- 技能与工具 → 点「插件市场」：**直接切过去**（此前无反应），覆盖层卸载、宿主面板
  1160×900 可见、侧栏高亮正确；
- 反向：插件市场 → 诉讼案件 / 任务管理 → 自动化任务，四段来回切换全部正常，
  宿主面板选中态与套件面板互斥；
- 账号菜单：设置 / 意见反馈 / **重启 DSH** / 退出登录，顺序正确、图标与样式与宿主一致；
- 点「重启 DSH」：确认框 → 提示 → 宿主退出并重新拉起（新 PID 接管 3099）→ 页面
  5.4s 后自动刷新并完整渲染。

## 0.2.33 — 修正：下载按钮放到文件预览头部（文件树顶部的整目录下载撤掉）

### 问题（用户 2026-10-29 反馈）

「不对，工作区这个错误。应该是在文件预览的时候有这个下载的按钮，不是在工作区显示文件树的时候」。

0.2.32 把「下载」做在文件树顶部（owner 只给文件夹路径），语义变成整个目录打 zip，
既不是用户要的位置，也不是要的粒度。

### 改动

- 撤掉 `sidebar.right.tab.files.actions` 的「下载」与 `FilesArchiveAction`；
- 撤掉文件树右键的「打包下载（zip）」，以及 host 的 `folder-archive` /
  `folder-archive/check` 路由和统计/zip 预检辅助（下次重启后彻底消失）；
- 新增 `sidebar.right.tab.document.actions` 槽位的「下载」：owner 传**预览文件的
  绝对路径**，前端拆成 `root=dirname / path=basename`，复用已在跑的
  `/api/agentlex-workspace/download-stream`（createReadStream 流式 +
  `Content-Disposition: attachment`），**不新增 host 路由**；
- 文件树右键的「下载到本机」（单文件）保留；host 侧把流式响应抽成
  `streamFilePath()`，两个入口共用。

### 验证（隔离 profile `agentlex-dl-test` + 3199，未触碰 live 3080）

- 文件树顶部：只剩 自动刷新 / 重新读取 / 用访达打开 / 更多打开方式，无下载按钮；
- 打开 `CHANGELOG.md` 预览：头部出现「下载」，点击落盘 200,402 字节，与源文件一致；
- 文件树右键：预览 / 引用 / 打开 / **下载到本机** / …，文件夹菜单不再有打包下载。
- 该修复是纯前端（复用 0.2.32 已在跑的 `download-stream`），装好后**刷新页面即生效**，
  不需要再重启；host 里旧路由随下次重启自然消失。


## 0.2.32 — 工作区文件栏：文件「下载到本机」+ 文件夹「打包下载（zip）」

### 需求（用户 2026-10-29）

「再就是工作区 打开方式按钮那里也加一个下载按钮啊」（截图指向文件页顶部
`/Volumes/MEE/agentlex-legal-suite` 的「打开方式」菜单）。

### 改动

- **文件页顶部（打开方式右侧）新增「下载」**：`sidebar.right.tab.files.actions`
  槽位，当前显示的文件夹整体打包成 zip。服务端 `zip -r -q -` 直接写 stdout，
  不落临时文件、不整包进内存；`node_modules` / `.git` / `.pnpm-store` 等依赖与
  版本库目录不打包；点击前先 `folder-archive/check` 预检文件数/体积/zip 可用性，
  超过 1.5 GB 或宿主无 zip 时用浮层提示改为单文件下载。
- **原生文件树右键新增「下载到本机」**（文件行）与「打包下载（zip）」（文件夹行）：
  单文件走 `GET /api/agentlex-workspace/download-stream`（createReadStream 流式，
  不再受旧的 base64/50MB 限制），先 HEAD 预检再交给隐藏 iframe，浏览器按
  `Content-Disposition` 存到**当前设备**的下载目录。
- 新增 `browser-download.ts` 统一预检/隐藏 iframe/浮层与按钮样式；交付卡片与
  改动卡片的下载按钮复用同一套样式。

### 验证（隔离 profile `agentlex-dl-test` + 3199，未触碰 live 3080）

- `download-stream`：CHANGELOG.md 198,478 字节逐字节一致，中文名
  `content-disposition` 正确；HEAD 返回同样的头。
- `folder-archive/check` + `folder-archive`：小文件夹 7 个文件 30,793 字节打包成功，
  zip 目录结构/文件名正确；超过上限返回提示。
- 浏览器实测：文件页顶部「下载」→ 落盘 zip；文件行右键「下载到本机」→ 落盘原文件；
  文件夹行右键「打包下载（zip）」→ 落盘 zip；均无 console error。

## 0.2.31 — 会话文件卡片增加「下载」动作（远程登录落客户端本机）

### 问题（用户 2026-10-29 反馈）

「需要增加一个下载的功能，会话中的文件不是可以选择各种方式打开吗 现在需要增加一个下载的
选项，支持下载到本地文件夹，尤其是远程登录的时候下载的是客户端的本地」。

会话里 present 工具产出的交付文件卡片原本只有「用某个应用打开 / 在文件夹中显示」两个动作，
两者都由运行 DSH 的那台机器执行。浏览器开在另一台设备（远程登录）时，打开的仍是服务端的
文件，用户拿不到；卡片上也没有任何把文件取回当前设备的入口。

### 改动

- 新增 host 域 `src/domains/file-download/`：
  - `GET /api/agentlex-download/presented?sessionId&seq&index` —— 按交付卡片自带的事件
    坐标，经 `sessionQuery` 读出 `deliverables/presented` 事件里声明的文件路径；
  - `GET /api/agentlex-download/changed?sessionId&seq&index` —— 同样服务于「改动文件」
    评审卡片（`workspaceChanges` 摘要）；
  - 读取走宿主的 `workspaceFiles` 服务（与 Harness 自身文件读取同一套权限/沙箱口径），
    512 KiB 分块流式写出，`Content-Disposition: attachment` + RFC 5987 中文文件名，
    浏览器按普通下载保存到**当前客户端设备**的下载目录；
  - 文件不存在返回 404，服务缺失返回 501，参数不合法返回 400，均为 JSON。
- 新增浏览器半 `src/domains/file-download/client/`：通过 `slots.inject` 在
  `deliverables.file.actions`（交付卡片）与 `deliverables.review.file.actions`（改动卡片）
  两个槽位各加一枚 24px 高的「下载」按钮（下载中 / 已下载 / 下载失败三态，失败 title 带原因）；
  按钮不依赖 `available`（宿主桌面可用性）——远程登录、宿主无桌面时「打开方式」整组隐藏，
  「下载」仍在，这正是远程场景的入口。
- 样式只注入一条带 `data-plugin` 标记的 style，配色/圆角/字号沿用 `--dsw-alias-*` token，
  与旁边的打开控件同高对齐；深色主题自动跟随。

### 验证（隔离 profile `agentlex-dl-test` + 端口 3199，未触碰 live 3080）

- host 路由：`presented` 正常返回 200 + `content-type: text/markdown` +
  `content-disposition: attachment; filename="SKILL.md"`，10,973 字节与源文件一致；
  缺参 400、事件里无此文件 404、改动记录无 live 摘要 404，均按预期返回 JSON。
- 浏览器实测（Chrome for Testing + CDP `Browser.setDownloadBehavior`）：「法律视频口播复刻与
  技能封装」会话的交付卡片上出现「下载」按钮，点击后 `/tmp/agentlex-dl` 落盘
  `公司法小课_EP01_v6_卡通版.mp4`，171,942,003 字节与源文件完全一致（中文文件名正常）。
- 拦截 `/api/present.host` 返回 `{available:false}` 模拟远程登录：打开控件整组消失，卡片上
  只剩「下载」按钮，无 console error / pageerror。

## 0.2.30 — 会话页顶部视图切换：从「散落的胶囊」收成紧凑分段控件

### 问题（用户 2026-10-29 反馈）

「插件现在的会话页面中 顶部的 对话 轨迹 记忆等按钮很松散 也不美观」。实测（Playwright 量 DOM +
CDP 取匹配规则）定位到三层叠加的毛病：

- **两套互相打架的样式**：`conversation-header.ts` 把每个 tab 做成 28px 胶囊，
  `sidebar.css.ts` 里给右侧面板页签写的 `[role="tab"]` 分段控件也命中会话视图 tab（它也带
  `role="tab"`），两边特异性相同、后写的赢——结果每个胶囊一半是胶囊样式（28px 高）、一半是
  分段样式（7px 圆角、14px 内衬、透明底），激活态还被覆盖成浅蓝底 + 蓝字，同一排里像三种控件；
- **header 单行化的选择器从来没生效**：原写法 `[data-slot="conversation.session.header"] > header`
  方向写反了——真实 DOM 是 `header > [data-slot="conversation.session.header"]`，slot 挂在
  header 里面。于是 header 一直是原生 76px 高、带 0.5px 分隔线，tab 行虽然被 JS 搬进了标题行，
  上下却留着空档，看着「松散」；
- **tab 组宽度被撑满**：`_tabs` 带着 `width:100%`，整组在 1320px 的标题行里横着散开。

### 改动

- `conversation-header.ts` 重写 CSS：header 用
  `[class$="_header"]:has(> [data-slot="conversation.session.header"])` 选中，压到 56px 单行，
  分隔线换成一根 `--dsw-alias-border-l1` 的极轻 hairline；
- 视图切换改成一块真正紧凑的分段控件：10px 圆角托盘（`bg-layer-3` + 1px inset 描边、3px 内衬、
  2px 间隙），每个 tab 是 26px 高 / 7px 圆角 / 左右 12px 内衬的胶囊，激活态白底 + 1px inset
  描边 + 轻投影，未激活透明底、`label-secondary`；三枚 tab 的整组宽度从 290px 收到 188px；
- 深色单独一档（托盘 `bg-layer-2` 更沉、激活胶囊 `bg-layer-1` 更亮），门控改为
  `body[data-ds-dark-theme]`——DSH 把深色标记打在 body 上（`body.setAttribute`），不是 html；
- 规则特异性补到 (0,4,1)：多带一层 `[class$="_tabs"]`，稳定压过 `sidebar.css.ts` 里右侧面板
  页签的 `[role="tab"]`（0,3,1），不用删那组规则；同时把 `_tabLabel` 文字节点从
  `[class*="_tab"]` 的命中里摘出来，避免文字撑出内衬；
- 保留 `_tabs` 的 `width:100%` 与 flex：harness 用 `clientWidth` 算「…」溢出预算
  （`floor((clientWidth - 48) / 120)`），宽度一收预算就变 1，除第一个 tab 全被塞进菜单；
- 设置项文案同步为「会话标题行与视图切换合并为单行，切换做成紧凑分段控件」。

### 验证（隔离实例 3081，未触碰 live 3080）

- 测试 profile（`agentlex-ls-test`，3081）实跑：header 76 → 56px，tab 组 290 → 188px，
  胶囊 26px/7px/0 12px 内衬，`box-shadow` inset 托盘描边，无 pageerror / console error；
- 深色按真实路径（body 上 `data-ds-dark-theme` + 深色 token）实测托盘 `#0f1012`、
  激活胶囊 `#1f2124`、header `#161719`，层次方向与浅色一致；
- 1440 / 1280 / 1100 / 980 四个宽度下托盘不越界、不与标题/操作区重叠，「…」溢出菜单正常；
- `node scripts/verify-client-bundle.mjs`（版本串）、`node scripts/verify-ui-consistency.mjs`
  （面板激活/深色接线）全过。

## 0.2.29 — 周报卡也走图片版（周一/周五不再是老版文字卡）

### 问题（用户 2026-10-26 反馈）

「任务通知怎么又成了老版本文字的了，不是改用图片了吗」——当天 09:00 收到的是**文字**的
周一「本周重点工作」（18 项），而 09:17 的补充提醒是图片卡。原因不在配置（`imageMode` 默认开、
线上也是 true），而是 0.2.28 的两处设计缺口：

- **周报卡固定走文字**：`sendWeeklyCard` 只拼飞书文字元素，`imageMode` 只覆盖「每日摘要」和
  「即将开始」两条路径，周报（周一计划 / 周五总结）压根没有图片分支；
- **周一卡替代当天日报**：0.2.28 为了避免同批事项推两遍，周一早上只发这一张周报卡——
  于是周一（以及周五下午）看起来就像「退回老版本文字卡」。

### 改动

- 新增 `scripts/weekly-card.template.html` + `scripts/render-weekly-image.mjs`：与每日提醒图片版
  同一套视觉（1080px、米色底、宋体标题、分区色条），周报的分区/行（时间 + 事项 + 案件 + 标签）
  直接进模板，整页截图成 PNG；
- 新增 `src/domains/push/weekly-image.ts`（渲染）与 `sendWeeklyImageCard`（上传 PNG + 图片卡）；
  上传逻辑抽成 `uploadImage`，与每日图片卡共用；
- `push.ts` 新增 `sendWeekly`：`imageMode` 开时先出图片，**渲染或上传失败自动回退文字卡**，
  仍然只发一条消息，不会出现「图片 + 文字」两张；
- 设置页「测试推送」也按 `imageMode` 走图片（此前固定文字卡，测出来像功能没生效）；
- 周一/周五卡的内容与去重口径完全不变（`lastWeeklyPlanWeek` / `lastWeeklyReviewWeek`、
  周一替代日报、空周不发、失败退化日报等均未改动）。

### 验证（隔离实例 3103，未触碰 live 3080）

- 新增 `scripts/check-weekly-image.mjs`：19 项全过——PNG 魔数与体积、总结卡渲染、
  上传失败抛错、`imageMode` 开时周一/周五走图片上传且只发一条、关时仍是文字卡；
- `pnpm run check:reminder` 全绿（92 + 27 + 周报 + 19）；
- 打包后在测试 profile 实跑：`node_modules/dsh-legal-suite/scripts/render-weekly-image.mjs`
  与 `lib/domains/push/weekly-image.js` 都能在安装目录下正确解析模板/脚本并出图；
- 隔离实例（`DSH_HOME=/tmp/dshhome-weekly`，端口 3103）实测 `/api/agentlex-push/config` 返回
  `imageMode: true`、`/status` 返回周报档期，插件 0.2.29 正常挂载；
- 样张：`docs/周报样张-图片版.png`（周一）/ `docs/周报样张-图片版-总结.png`（周五）。

## 0.2.28 — 周报：周一「本周重点工作」+ 周五「本周总结与下周重点」

提醒系统在原有每日早报之上加两张周报卡，口径与日报一致（同一条飞书通道、同一套期限数据、
同一套降噪思路），重点解决「周一/周五要不要单独提醒」和「别把同一批事项推两遍」。

### 两张卡

- **周一早上「本周重点工作」**（随每日推送时间发，默认 08:30）
  - 分区：本周硬节点（开庭/法定期限，全列）→ 本周要推进（任务）→ 提前提醒（T-30/T-7 等落到下周及更远的进阶提醒）→ 逾期未办（数量 + 前 3）→ 案件进展需要核对。
  - **替代当天日报**：周一早上只发这一张，同批事项不再推第二遍；卡里已含今天的事项（带「今天」标签）。
- **周五下午「本周总结与下周重点」**（默认 16:30）
  - 分区：本周完成（来自统一事项里本周 done 的任务）→ 本周顺延（只列已经过去且仍未完成的，今天在办的不算）→ 下周重点（硬节点优先，任务最多补 3 条）→ 需要核对；更早的积压只给数量。
  - 独立档期，不与当天早报抢一条消息。

### 降噪与可靠性

- 按 ISO 周次去重（`lastWeeklyPlanWeek` / `lastWeeklyReviewWeek`），同一周不会重复发；
- 周一/周五碰上法定假日按「本周首个/末个工作日」顺延，调休上班日也算；
- **空周不发空卡**（只记周次，不反复重试）；
- 周一卡发送失败自动退化为当天日报，并把本周标记掉（宁少一张周报，不空一天）；
- 补「提前提醒」一节并记台账，避免日报被替代后 T-30/T-7 的进阶提醒丢失或次日重复；
- 设置页「期限提醒」新增：周一卡开关（默认开）、周五卡开关、周五时间（16:30），以及「发送本周重点 / 发送本周总结」手动发送按钮；状态栏显示下次周报档期。
- 顺带修：`push-run.lock` 在 push 数据目录尚不存在时会误判「另一实例正在推送」（首次手动触发周报必现），现在会先建父目录再拿锁。

### 验证

- `pnpm run check:reminder`：92 + 27 + 59 项全过（新增 `scripts/check-weekly.mjs`，覆盖周历/假日顺延、
  两张卡装配、周一只发一张、周五不重复、失败退化、空周不发、手动档）；
- 适配台 3100（DSH rc.3 + 空数据）与 `/Volumes/MEE/dsh-data` 3102 均实测：设置页周报块正常渲染、
  状态返回下次档期（周一 10-26 08:30 / 周五 10-30 16:30）、手动发送在缺飞书凭据时返回明确错误；
- 样张：`docs/周报样张.html` / `docs/周报样张.png`。

## 0.2.27 — 适配 DSH 0.2.1-rc.3（官方最新）

### 版本对齐

- 17 个 harness devDependency 由 `0.2.1-alpha.5` 提到 **`0.2.1-rc.3`**（官方 2026-10-23 发布，
  也是仓库 tag `dsh-v0.2.1-rc.3` 对应版本）；
- `@deepseek-ai/cordis` 由 4.0.1 提到 **4.0.5**、`@deepseek-ai/schemastery` 由 3.18.3 提到
  **3.18.5**——与 rc.3 自带 vendor 版本一致，避免类型面按旧版编译、运行面按新版执行；
- `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 白名单同步改为 rc.3（过 24 小时可整块删除）。

### rc.3 改了什么、与本插件的关系（逐项实测）

| rc.3 变更 | 影响面 | 实测结论 |
|---|---|---|
| 侧边栏面板 Pin + 「更多」菜单（`panel-pins`、`sidebar.panellist.actions`） | 官方面板行新增收起能力；默认「更多」只列插件浏览/创建 | AgentLex 自绘分组与四个入口不受影响，收起/展开、面板切换正常 |
| 会话视图 More（`conversation.session.header.views.actions`，`view-pins`） | 会话头 tab 行改为 `.tabs > .viewTabs + 视图更多` 两层结构 | 「会话页融合」把整行 tab 搬进标题行后，对话/轨迹/案件详情页三个 tab 仍全部可见（1280/1440/1600 三档实测），More 菜单可开 |
| 入口定制（`ui-entry-customization`） | 侧栏/会话/右边栏新增入口菜单 | 与本插件无注册冲突，菜单可开、无报错 |
| 导航与预设选择埋点（`trackEntryClick`） | 官方面板行上报 | 自绘入口不经官方 onClick，不受影响 |
| DeepSeek Search/Fetch、`/models` 列表跟随 | 模型/检索设置 | 与本插件无交集 |
| `ui-workspace` 新会话语义（复用工作区空会话、按预设跳过空壳） | 新建任务 / 管家会话 | 「新建任务」转发原生按钮、管家会话走 gateway 建会话，均正常；案件会话标题、seed、绑定案件（面包屑 + 「案件详情页」tab）实测通过 |

### 验证（隔离实例，未触碰 live 3080）

- 适配台：`DSH_HOME=/tmp/dshhome-rc3` + npm 安装的官方 `@deepseek-ai/dsh@0.2.1-rc.3` + 端口 **3100**；
- Playwright（本机 Chrome）实测：四个侧栏入口、诉讼/非诉/任务/技能与工具/模拟法庭面板挂载、
  备忘录浮窗与 `#` 引用、AgentLex 设置页整页、会话页融合、轨迹导航（3 轮 → 轨道 + 预览卡元信息/指标）、
  右侧边栏「案件卷宗」、小工具 9 项（诉讼费 100 万 = ¥13,800 复核一致）、文书脱敏面板；
  `console.error` / `pageerror` 全程 **0**；
- HTTP 冒烟：suite/skin、item/task/memo/nonlitigation/case/redact/workspace 等 26 项检查中
  除两处缺少入参的接口外均 200（`moot` 未开启时 404、`skills` 需 POST、`read-case` 需 caseId 属预期），写入路径
  （建案/独立任务/备忘）落库可回读；模拟法庭开关从设置页打开后 `moot-court` 路由即时注册（health 200、
  `mootToolRegistered: true`）；
- 离线自测：`check:event-type / reminder / settings / defaults / calendar / reconcile / preset / redact`
  全通过；`verify-*` 20 个通过（`verify-stage-expansion` 的 `trial` 阶段名是既有脚本漂移，与本轮版本无关）。

## 0.2.26 — 修「未来日程」：昨天的不再挂着、开庭与期限真的会红

### 问题（用户 2026-10-20 反馈）

- **19 号已过去的开庭仍留在「未来日程」并标红**，日历的「今天」也停在 19 号；
- **21 号开庭既不显示时间也不标红**，看着像一条全天普通事件。

### 根因

1. `TaskManager` 在**模块顶层**写 `const todayStr = localTodayStr()`。面板是常驻页面，
   跨过 0 点后这个值永远停在打开那天：过滤用的是「昨天」→ 已过期的日程继续留下；
   而 `daysUntil()` 内部又取新的今天 → 同一条被判成「≤3 天」，于是过去的事红着。
2. 开庭/期限事件大量**没有 kind**（关键日期搬家、手工登记、部分工具调用只写
   `type:event`），服务端映射只能落到 `case_event`，界面无从知道它是开庭还是上诉期；
   旧实现的红色白名单只有 4 种类型，`上诉期/答辩期/履行期限/缴费期限`从来没红过。
   21 号那条就是典型：`kind` 与 `time` 都缺（出庭通知书载明 14:00，已补录）。

### 改动

- **新增 `utils/useTodayStr.ts`**：响应式「今天」——30 秒轮询 + 页面重新可见 +
  窗口聚焦时校正，跨 0 点自动滚动；`keyDates`/今日事项/分桶/日历高亮全部改用同一个今天。
- **紧急判定改为白名单 + 禁止过去日期**：`URGENT_EVENT_TYPES`（开庭、仲裁、各类
  法定期限、缴费期限、法院通知）且 `0 ≤ 距今天数 ≤ 3` 才标红；送达、立案、普通进展
  不标红。已过去的条目只做展示，不再冒充紧急。
- **开庭缺时间显式暴露**：开庭/仲裁类没有 `time` 时显示「时间待登记」，不再看起来像
  全天日程。
- **类型按标题兜底推断（双端同规则）**：新增 `src/shared/event-type.ts`
  的 `inferEventType` / `resolveEventType`，服务端 `itemToTimelineEvent` 与
  litigation 期限聚合、客户端 `normalizeTimelineEvent` 共用同一套规则（显式 kind
  优先）。覆盖开庭/庭审、举证、答辩、上诉、再审、时效审限、立案截止、送达、
  「届满」期限、预交缴款；「收到开庭传票」按送达处理，不被误判成开庭。
- **写入时补 kind**：`itemStore.upsertItem` 在新建/更新日程（event/both）且调用方
  没给 kind 时，把标题推断结果写进 `items.json`——治的是「管家登记日程」本身，
  不只让界面事后猜。显式 kind 永不覆盖。
- **新增自检** `pnpm run check:event-type`：锁定 20 条真实标题的推断结果与
  「kind 优先」行为。

### 验证（测试实例 3081 → live web profile）

- 2026-10-20 实况：未来日程首条为 `10/21 开庭 14:00`（红）、`10/22 开庭 09:00`（红），
  10/19 开庭不再出现；
- 假时钟 2026-10-15 23:59：`举证期限届满`、`预交上诉费期限` 标红，`收到当事人补充
  材料`/`电子送达` 不红；跨到 10/16 00:05 后三条 10/15 条目**无需刷新自动消失**，
  计数 20 → 17；
- 服务端 `/api/agentlex-item/legacy` 返回 `开庭 → hearing`、`判决履行期限届满 → deadline`、
  `预交上诉费期限 → deadline`。

### 2026-10-21 补充：修「一天四张卡」+ 图片版样张

用户反馈当天收到 08:31 精确提醒、09:01 摘要、09:01 进展检查、09:03 补充共四张卡，
且 09:01 摘要仍把 09:00 的庭列为「今天」。修复：

- **已过时间的今日事项不再进摘要**：09:00 的庭由 2h/30m 精确提醒负责，09:01 的日报
  不再出现「庭都开了才提醒」。
- **摘要后不再立刻发补充**：摘要成功即写入 `lastIncrementalAt`，启动 15 分钟冷却；
  补充只发「今天新出现」的事项，不再把因限额暂缓的条目在几分钟后倒出来。
- **进展检查并入摘要卡**：当天有提醒事项时附在卡尾「需要核对」，不再单独发一张；
  没有任何提醒时才单独发检查卡。
- **跨进程推送锁**：新增 `push-run.lock`，live 与测试实例共用数据目录时只允许一个实例
  发提醒；同时停掉了共用 live 数据的 3081 测试实例。
- **图片版样张**：新增 `scripts/reminder-card.template.html` +
  `scripts/render-reminder-image.mjs`，HTML → 无头浏览器整页截图，产出
  `docs/提醒样张-图片版.png`（1080×2627）。图片仅作可选概览，不替代可复制的文字卡。

- **工作日/节假日**：每日摘要只在工作日发（含调休上班的周末），周末/法定节假日静默；
  最后一个工作日把假期内的开庭/硬期限补进摘要；精确提醒不受限制。
  新增 `src/shared/workday-calendar.ts`（2026 按国办发明电〔2025〕7 号）。
- **图片版提醒**：新增 `imageMode`（默认开）——当天摘要与「即将开始」都渲染成 PNG
  发飞书，失败自动回退文字卡；渲染走 `scripts/reminder-card.template.html` +
  `scripts/render-reminder-image.mjs`（Playwright/Chrome headless）。
- **低频提醒**：新增 `frequency: low`（默认）——法定期限 30/7/3/1/0，普通任务/程序期限
  3/1/0，开庭只提前 2 小时提醒一次（不再发 30 分钟第二次）；需要旧档位可切 `normal`。
- **进展检查补丁合回源码**：「收到开庭传票」不再算已开庭；证据去掉“今天 X”，
  指纹稳定、不再每天重推（此前只改了 live lib，本次合入 `src`）。
- 提醒逻辑总览见 [`docs/提醒逻辑总览.md`](docs/提醒逻辑总览.md)。

## 0.2.25 — 提醒系统重构：智能分级 · 精确到点 · 失败可见

### 问题

旧提醒只有「每天一次 + 今天/明天」的固定窗口，且失败只写日志：

- 上诉期/举证期/保全到期没有提前量，T-1 才第一次出现；
- 开庭与日报同一时刻到达，没有 2 小时/30 分钟缓冲；
- 笔记本休眠、进程重启会丢掉当天的单次 `setTimeout`；
- 飞书发送失败无任何用户可见提示；
- 日期用 `toISOString()`，凌晨 0–8 点「今天」会错一天。

### 改动

- **新增 `src/domains/push/reminder-plan.ts`**：按期限性质（法定长期间/法定不变期间/
  保全/开庭/程序期限/任务/事实日程）配置阶梯 T-90…D0，支持错过档位的补发窗口；
  纯函数，含分类、排序、分区、逾期后果、精确提醒与预览。
- **重构 `push.ts`**：摘要卡之外增加「当日补充」「即将开始」两条路径；按
  `事项+日期+档位` 长期去重；失败落 `push-state.json`，10 分钟节流重试，连续失败弹
  macOS 通知兜底（6 小时冷却，只传数量）；下次成功卡注明「上次推送失败」。
- **信息预算（防刷屏）**：新增 `density: concise`（默认）——今天全列、明天最多 6 条、
  提前提醒只到 T-7、逾期只推前 3 天；T-15/T-30 周一汇总，积压只给数量。
  逾期任务从「每天重推」改为 1/2/3 天逐日 + 7/14/30 升级；卡片改为一条一行、
  分区限额，逾期积压不再挤占今日事项。按真实数据模拟 30 天：旧逻辑平均每天 59.3 条、
  峰值 68 条；新逻辑平均 7.2 条、峰值 25 条（峰值日确实有 13 项当天到期）。
- **「案件账实核对」更名「案件进展检查」**：原名称是会计术语，与律师的「案件进展」语境不符。
  功能保留（当前真实数据命中 2 条「裁判文书已送达但上诉期未登记」，是提醒引擎无法覆盖的
  漏登风险），但改为按严重度投递：高优先级新发现当天推，中/低优先级（结案未清任务、
  重复登记）只在**周一汇总**，避免清理型问题每天打扰。内部工具 id（`patrol_scan` /
  `mute_patrol_finding`）不变。
- **`index.ts` 定时器**：单次 `setTimeout` → 5 分钟心跳 + 启动 20 秒补跑；配置变更不再
  依赖重建定时器，休眠/重启后能补发。
- **`feishu-card.ts`**：新增 `sendReminderCard`——逾期任务/今日必办/今日安排/明日安排/
  提前提醒 五分区，按最高严重度变红/橙/蓝，法定期限附「逾期后果」，补发标「（补）」。
- **`routes.ts`**：新增 `GET /status`、`POST /preview`；config 支持
  `smartLead`/`preciseReminder`/`includeConsequence`/`maxDigestRows`；测试卡改用真实
  智能卡；手动执行走状态机并记录状态。
- **设置页**：三个新开关 + 运行状态（上次成功/失败、下次摘要、今日计划）+ 逐条预览。
- **本地日期修正**：`deadlines.ts` 与推送链路统一用本地日期，修掉凌晨错一天。
- **`computeDeadlinesV2`**：事件/关键日期透出 `ruleId`/`cite`，提醒可按规则 id 分类。
- **分类防误判**：任务标题中的「开庭/举证/调解」按任务处理（如「制作庭审提纲」），
  「递交财产保全申请」不再被判成保全到期，「申请强制执行」不再被判成 2 年期间。

### 验证

- 新增 `pnpm check:reminder`：`check-reminder.mjs` 62 项 + `check-reminder-tick.mjs` 15 项；
- `test-push-core.mjs` 33 项；`verify-deadline-rules.mjs` 全过；
- `check:settings` 26 / `check:defaults` 46 / `check:calendar` 16 / `check:reconcile` 9 /
  `check:preset` 16 / `check:redact` 55 全过；
- 隔离实例 3081（`DSH_HOME=/tmp/dshhome-reminder-025`，推送关闭）实测 `/status`、
  `/preview`、配置开关；真实 65 案/653 事项下旧窗口 14 项、新计划 44 项；
- live（:3080）未触碰，**未 commit / 未 push / 未发布**。

### 说明

详细分析与实务依据见 [`docs/提醒系统-分析与改进方案.md`](docs/提醒系统-分析与改进方案.md)。

---

## 0.2.24 — 适配 DSH 0.2.1-alpha.5 + 修设置项被托管区块吞掉

### 适配结论

`0.2.1-alpha.2 → 0.2.1-alpha.5` 全量比对（340 → 349 个 `@deepseek-ai/*` 包：333 个有代码改动、
**9 个新增、0 个移除**），与本插件相关的接口面**零断裂** —— 本轮无需改任何插件业务代码，
只有依赖对齐。

### 改动

- **依赖版本对齐 0.2.1-alpha.5**：17 个 harness devDependency（`dsh-client-*`、`dsh-tools`、
  `dsh-settings`、`dsh-system-prompt`、`dsh-mcp-client`、`dsh-host-webserver`、控制器与
  `dsh-util-values`）由 `0.2.1-alpha.1` 升至 `0.2.1-alpha.5`。
- **vendor 版本跟进**：`@deepseek-ai/cordis` devDependency 追加 `^4.0.5-alpha.2`
  （alpha.5 自带 cordis 4.0.5-alpha.2 / cosmokit 1.8.6-alpha.2 / loader 1.0.6-alpha.2）；
  `@deepseek-ai/schemastery` 放宽为 `^3.18.3 || ^3.18.5-alpha.2`（alpha.5 宿主期望
  3.18.5-alpha.2，旧范围按 semver 预发布规则判 unmet）。
- **`pnpm-workspace.yaml`（新增文件，pnpm 自动生成）**：pnpm 11 的 `minimumReleaseAge` 默认
  拦截「发布不足 24 小时」的版本，alpha.5 于 2026-10-16 20:31(CST) 发布，故安装时 pnpm 把
  alpha.5 各包写进 `minimumReleaseAgeExclude` 白名单。**此文件需随仓库保留**，否则在
  2026-10-17 20:31 之前 `pnpm install` 装不上 alpha.5；该时点之后可删。

### 接口面比对（alpha.2 → alpha.5，逐项核对）

- **新增包 9 个**（均与本插件无关）：`dsh-api-remote-access`、`dsh-plugin-market`、
  `dsh-client-ui-plugin-market`、`dsh-client-ui-secret-mask`、`dsh-harness-dev-context`、
  `dsh-cua`、`dsh-experimental-cua-macos`、`dsh-experimental-plugin-market-bundle`、
  `dsh-plugin-market-index`；**移除 0 个**。
- **本插件实际消费的具名符号零变化**：`defineTool`、`ISessions`、`ConvViewProps`、`JsonValue`
  签名逐字未变（其余 19 个 `@deepseek-ai/*` 依赖都是 `import type {}` 式模块增补，只要求包存在）。
- **三处类型变更，本插件均未消费**：
  - `dsh-host-webserver`：`WebServer.port` 由 `number` 变 `number | undefined`，新增 `getOrigin()`；
    本插件只用 `ctx.webServer.register()` 注册路由，不读 `port`。
  - `dsh-client-ui-settings`：`ConfigFormSnapshot.mode: 'host' | 'memory'` **删除**（持久化策略改为
    「所有已认证浏览器都经宿主文档持久化」），`status` 去掉 `'unavailable'`；本插件用自有的结构
    等价类型 `ClientSettingsScope` 包一层，只依赖 `getSnapshot/subscribe/set/unset` 行为，
    不引用 `mode`/`unavailable`。
  - `dsh-util-values`：仅 package.json 版本号变动，包字节等价。
- **槽位契约未变**：`conversation.view`、`sidebar.right.pane.tab`（keyed/session）、
  `sidebar.workspaces.session.menu.item` 等仍由原包声明；`ui-slots` 只新增可选 `inline?: true`（增量）。
- **DOM 锚点无一消失**：插件依赖的 21 个 harness 锚点（`[data-slot="conversation"]` /
  `main.conversation` / `conversation.session`、`[data-lexical-editor]`、`[class$="_body"]`、
  `[class$="_bubble"]`、`[class*="centerCol"]`、`[class*="sessionRow"]`、`[class*="projectRow"]`、
  `[class*="composer"]`、`[class*="newSession"]`、`[class*="logoRow"]`、`[data-queue-dock]`、
  `[data-submission-echo]`、`[data-pending-steering]`、`[data-tree-row]` …）逐条在 alpha.2 /
  alpha.5 两版源码中核对，**无一条消失**。
  值得记录的一处大改：`ui-chat` 的 `MessageItem` 被重写（用户消息改由 `conversation.user.text`
  工厂槽渲染，新增 `UserContent` 组件、`UserTextFacts` 类型）——但 `AssistantMarkdown` 的
  `css.body` 与用户气泡的 `css.bubble` 类名仍在，故本插件的会话排版（`_body` / `_bubble` 两端
  对齐与字号覆盖）锚点未断。

### 本地 DSH 构建对齐

`/Volumes/MEE/dsh-latest` 由 `dsh-v0.2.1-alpha.1`（build 记录 `DSH_CLIENT_VERSION 0.2.1-alpha.1`，
2026-10-03）切到 **`dsh-v0.2.1-alpha.5`**（= 当前 npm `alpha` dist-tag，也与 `origin/master` 同
commit `1517a4d`），`pnpm install` + `pnpm build`：9 个 gate 全过、329 个客户端产物，build 记录
`DSH_CLIENT_VERSION 0.2.1-alpha.5`；CLI `dsh --version` 报 `0.2.1-alpha.5`。

### 验证

- **自测**：`check:settings` 26 / `check:defaults` 46 / `check:calendar` 16 / `check:reconcile` 9 /
  `check:redact` 55 —— 合计 **152 项全绿**；`pnpm build`（tsc + tsdown + banner）在 alpha.5 类型下
  **零编译错误**。
- **新版本适配台（本地构建 alpha.5）**：隔离 `DSH_HOME=/tmp/dshhome-a5` + 本地构建
  `dsh-v0.2.1-alpha.5` + 全新 profile `agentlex-a5` + 端口 **3100**，从零装本次 tarball。
- **对照台（alpha.2，与 live 同版本）**：隔离 `DSH_HOME=/tmp/dshhome-a2` + npm `dsh@0.2.1-alpha.2`
  + 同构全新 profile + 端口 **3101**，同一 tarball。
- **两台 Playwright 实测结果逐项一致**：composer 锚点在、4 个侧边栏入口、9 个皮肤
  `style[data-agentlex-skin]`、右侧面板 `[data-dsh-litigation-view]` 挂载且可见 +
  `data-dsh-litigation-active` 生效 + 渲染真实案件数据（2026-002）、会话列 `centerCol` 存活、
  **`console.error` 与 `pageerror` 均为 0**。
- **宿主路由**（带会话 cookie）：`/api/agentlex-suite/config`、`/api/agentlex-skin/config`、
  `/api/agentlex-redact/health`、`/api/agentlex-case/read`、`/api/agentlex-item/health|items`、
  `/api/agentlex-memo/health` 全 **200** 且返回真实数据。
- **预设写入与二次启动**：全新 profile 首启把 2 条预设写进 `cordis.patch.yml`（占位 `[]` 注释为
  `# []` 后追加托管区块），**二次启动不崩**、幂等（日志「already declared」）。
- live（`:3080`）全程未触碰。

### 修复：设置页改了又变回去（托管区块吞掉宿主设置项）

全功能验证时发现：设置页点一下「文书脱敏」开关，值写进宿主（`settings/mutate` 返回
`ok`、`user:{redactEnabled:false}`），**几秒后又被清空**，刷新页面回到默认；「诉讼案件
数据目录」同样——宿主确实按新目录迁移了数据（启动日志可见），但设置页读回空、配置也没落盘。

根因（`src/shared/preset-sync.ts`，2026-10-18 实测钉死）：

- 宿主把设置页的写入持久化成 profile patch 里的**条目覆盖**（`- id: ui-settings-general`
  / `- id: agentlex` + `config:`），插入位置是「最后一个顶层条目之后」。区块的结束标记
  是一行**注释**而不是条目，于是宿主的条目正好落在我们两个标记**之间**。
- 下次插件 apply 重渲染托管区块时，把「标记之间的一切」当成自己的产物整体重写，宿主那条
  设置项就被删了。实测：一次开关点击触发 **7 次插件重载**，每次重渲染都把刚写入的设置项
  抹掉一次——用户看到的就是「改了又变回去」。
- 修复：区块内**不以 `- insert:` 开头的顶层条目一律视为宿主内容，逐字保留**（我们只生成
  `- insert:` 段落），并留在结束标记之前（宿主每次插在同一位置，位置稳定才不会形成
  「插入→搬走→再插入」的写循环）；区块被整块摘除时同样保留。

验证：

- 新增 `pnpm check:preset`（16 项：区块内宿主条目保留、区块后条目保留、标记成对、
  第二次同步 `unchanged` 不写盘、区块摘除时不吞条目、preset 不重复声明）。
- 实机（本地构建 alpha.5 + 端口 3100）：点「文书脱敏」→ 6 秒后仍为**关**（此前会自己回到开）、
  `cordis.patch.yml` 出现 `redactEnabled: false`、**整页刷新后仍为关**；「诉讼案件数据目录」
  写入 `/tmp/...` → patch 出现 `litigationDataDir` → 刷新后读回该路径 → 清空后条目同步移除。
- 六个自测套件合计 **168 项全绿**（settings 26 / defaults 46 / calendar 16 / reconcile 9 /
  redact 55 / preset 16）。

## 0.2.22 — 修「日历选项点不动、改了没反应」+ 同步加自动对账与串行化

### 一、设置页读错了命名空间（用户「选择框点选不了 / 改了几次还是不行」的根因）

0.2.x 宿主重新回到「每个域 `settings.register(自己的命名空间)`」，服务的是
`agentlex-litigation` / `agentlex-legal-suite` 这些**域命名空间**；客户端却仍按 0.1.7
那代固定 `configForms.get('agentlex')` 去读那个**没人注册的条目命名空间** → 表单
`status='unavailable'`、`value=undefined`，于是：

- 「日程同步 Apple 日历」显示为**关**（宿主里其实是 true）；
- 下面的同步范围整块 `pointer-events:none` —— **「同步到日历」下拉框点不动**（浏览器实测
  该 `<select>` 计算样式就是 `pointer-events: none`）；
- `set()` 写到不存在的命名空间 → **静默无效**，用户改几次都一样。

修复：先看宿主**实际在服务**哪个命名空间（挂镜像的已服务目录），是域命名空间就用它、
字段名按域 schema 的逻辑名（**不再折叠前缀**）；只有老代合并条目（0.1.7）才退回
`agentlex` + 前缀映射。判定随「已服务命名空间集合」变化重新通知订阅者，避免启动早期
目录还没到就锁死选择。

实机验证（测试实例 :3081，Chrome）：主开关由 `false` → **`true`**（与宿主一致），
下拉框 `pointer-events` 由 `none` → **`auto`**。

### 二、日历同步补上「自动对账」（用户「日程没有实时同步」的根因）

此前日程进日历只依赖「写事项时派发一次事件」这条链路：派发丢失、或 osascript 瞬时失败
（Calendar 忙 / 权限弹窗 / 20 秒超时 / 目标日历临时不可写）都会让这条日程**永久**漏在
日历外 —— 没有重试、没有提示。实测：6 条应同步的未来日程（10/30 上诉期届满、两条
10/22 预交诉讼费期限、10/22 开庭、12/02 开庭，以及新案 2026-064 的收案）在日历里缺失。

修复：启动后 45 秒起、每 10 分钟做一次**增量**对账 —— ① 补「规则上该同步、但日历映射里
没有」的日程；② 删「映射里有、items.json 已不存在」的日历事件（只认事项被删，不认
「日程过了 / 命中跳过词」，不反过来删用户日历里的历史）。正常情况两项都是 0，不产生
任何 osascript 调用。设置页「手动同步」与它共用同一实现。回归自测
**`pnpm check:reconcile`**（9 项，纯函数判定，不读盘、不碰真实日历）。

### 三、日历映射读写串行化

`calendar-sync-map.json` 是「读 map → 调 osascript → 写 map」的读-改-写，并发同步会互相
覆盖：丢条目 → 下次同步又新建 → 日历里出现重复事件；删条目的写被旧快照覆盖 → 映射残留
（本次实测就出现过条目丢失与被旧快照回填）。现把整段操作串行化，顺带避免同时拉起多个
osascript 把 Calendar 拖住。

### 四、验证

- `pnpm check:settings` 26/26（新增「命名空间选择」回归 8 项）、`check:reconcile` 9/9、
  `check:defaults` 46/46、`check:calendar` 16/16、`check:redact` 55/55。
- 测试实例 :3081（agentlex-ls-test）实机：设置页主开关与宿主一致、下拉可点；自动对账跑通
  （清掉 10 条「事项已删、日历事件残留」的映射）。
- live 现场：手动同步把 6 条漏掉的日程补进「AgentLex日历」（含 2026-064 收案、
  10/30 上诉期届满、两条 10/22 预交诉讼费期限等）。

## 0.2.21 — 修「关键日程不进 Apple 日历」（合包层漏默认值）+ 切日历不再删丢旧事件

0.2.18 起 Apple 日历同步整条失效：设置页里「日程同步 Apple 日历」是开着的、手动「立即同步」
也点得动，但一条日程都进不了日历。

### 一、根因：合包层漏了默认值，域里的 default 永远不生效

`litigationCalendarSyncEvents` / `litigationCalendarSyncTasks` / `litigationCalendarName` 在
0.2.18 加进聚合 Config 时写成 `required(false)`（没有默认值），而 `litigationConfigOf()` 是用对象
字面量**直接构造**域 Config 传给 `litigation.apply()` 的，不会再过一次域自己的 schema —— 诉讼域里
的 `calendarSyncEvents: z.boolean().default(true)` 因此从不生效：运行时 `current().calendarSyncEvents`
恒为 `undefined`，`calendar-sync/rules.ts` 判定成 `disabled`，**所有日程（自动同步 + 手动同步）
一条都不进日历**。任务侧因为域默认本就是 `false`，症状一致，更难看出是「漏默认值」而不是「开关关着」。

线上证据：`/api/agentlex-case/calendar-resync` 返回 `{enabled:true,total:560,synced:0,failed:0,skipped:560}`；
`calendar-sync-map.json` 最后一次写入停在 9/28 12:31，而 0.2.18 发布于 9/28 16:18。

### 二、修复

- 聚合层补齐与各业务域一致的默认值：`litigationCalendarSyncEvents` → `default(true)`、
  `litigationCalendarSyncTasks` → `default(false)`、`litigationCalendarName` → `default('个人')`；
  顺带把同类的 `litigationAnnounceToAgent`（→ `true`）、`litigationCalendarSyncEnabled`（→ `false`）
  显式化，避免同一个坑再踩。
- 新增回归自测 **`pnpm check:defaults`**（`scripts/check-config-defaults.mjs`）：从 `src/index.ts`
  现场抽「聚合字段 → 域字段」映射（当前 46 对），在空配置下比对两侧 schema 的解析结果，**只要聚合层
  漏默认值就报错并打印该补什么**。把本修复回滚掉，它会立刻报 `✗ litigation.calendarSyncEvents：聚合层缺默认值`。

### 三、顺带修掉一个会删数据的坑（同日实测复现）

`syncEventToAppleCalendar` 在「目标日历变了」时原本是**先删旧事件 + 清 map 条目 + 递归重建**：
只要新日历不存在（改名/删除/设置里填错/暂时不可写），重建就返回 null —— 用户日历里那条日程已经
被删掉了、map 也没了，日程凭空消失且没有任何提示。现改为**先在新日历建好、成功才删旧的**，建失败
则原样返回 null、旧事件与 map 条目都保留。新增自测 **`pnpm check:calendar`**
（`scripts/check-calendar-switch.mjs`：假 osascript 执行器 + 临时 DSH_HOME，不碰真实 Apple 日历与 map）。

### 四、验证

- `pnpm check:defaults` 46/46 通过、`pnpm check:calendar` 16/16 通过。
- 新端口 3081（`agentlex-ls-test` profile，配置里**故意不含**任何 calendar 子键）实测：
  `/api/agentlex-case/calendar-resync` 由 `{synced:0,failed:0,skipped:560}` 变为
  `{synced:0,failed:8,skipped:552}` —— 日程已被新默认值放行（8 条指向故意写错的日历所以失败），
  且旧事件与 map 条目都没被破坏。
- live 恢复：宿主配置补 `litigationCalendarSyncEvents: true` 后「立即同步」写回 8 条关键日程
  （10/21 开庭、10/22 09:00 开庭、10/27 上诉期届满、10/15 预交上诉费期限…），目标日历「AgentLex日历」。

## 0.2.20 — 适配 DSH 0.2.1-alpha.2 + 本地化脱敏

本次发布三块内容：**DSH 0.2.1-alpha.2 适配**（alpha.1 全量比对 + alpha.2 逐包复核 + 三方实机核对）、
**本地化脱敏**（新域：文本 / docx / PDF / 目录批量 + 命令行，含还原闭环）、
**agent 预设改为写进 profile 组合**（修好「新 profile 第二次启动必崩」）。

### 一、适配 DSH 0.2.1-alpha.2

#### 适配结论

DSH `0.2.0-rc.2 → 0.2.1-alpha.1` 全量比对（288 个 `@deepseek-ai/*` 包：93 个有代码改动、5 个新增、2 个移除），
与本插件相关的接口面**只有一处类型断裂**，运行时接口（`ctx.slots`/`locale`/`sessions`/`theme`/
`inputTriggers`/`workspaces`/`connection`、槽位契约、DOM 锚点）**未变**。

#### 改动

- **`SettingsScope` 类型断裂修复**：宿主不再导出 `@deepseek-ai/dsh-client-ui-settings/client` 的
  `SettingsScope`（`0.1.5-alpha.1` 时代尚有，rc.2 起全树已无此符号）。皮肤域两处类型标注改用本套件
  自己的结构等价类型 `ClientSettingsScope`（`getSnapshot`/`subscribe`/`set`/`unset`），只依赖行为、
  不依赖宿主符号，日后宿主类型再搬家也不会断编译。
- **依赖版本对齐 0.2.1-alpha.1**：17 个 harness devDependency（`dsh-client-*`、`dsh-tools`、
  `dsh-settings`、`dsh-system-prompt`、`dsh-mcp-client`、`dsh-host-webserver`、控制器与
  `dsh-util-values`）从 `0.1.5-alpha.1` 升至 `0.2.1-alpha.1`；`@deepseek-ai/cordis` devDependency
  追加 `^4.0.5-alpha.1`。
- **peer 范围放宽 + 标 optional**：`cordis: >=4.0.0-rc <5 || >=4.0.5-alpha.1 <5`、
  `dsh-mcp-client: ^0.1.5-alpha.1 || ^0.2.0-rc.1 || ^0.2.1-alpha.1`（semver 预发布规则：旧范围在
  alpha 宿主下判为 unmet）；两者均由 dsh 宿主提供、随 profile 安装永远「缺」，按生态惯例
  （dsh-genui / dsh-mnemon）在 `peerDependenciesMeta` 标 `optional`，装插件不再刷无关 peer 告警。
- **新 profile 第二次启动必崩修复（严重）**：dsh 新建 profile 的 `cordis.patch.yml` 模板正文是一行
  空数组 `[]`。本插件写入预设区块时直接追加块序列，得到「第一个文档已结束、又来了一个没有 `---`
  的第二个文档」→ profile 组合期 YAML 解析抛错、**整个 dsh 起不来**（实测：新 profile 首启正常，
  我们写入预设后第二次启动即失败）。现按 dsh 既有约定把占位 `[]` 注释为 `# []` 再追加；托管区块被
  整块摘除后若文件只剩注释，补回 `[]` 占位。
- **数据备份在活目录上必然失败修复**：备份对数据目录递归拷贝时，原子写的中间态
  （`<file>.tmp-<pid>-<rand>` 与 `mkdir <file>.lock`）会在目录扫描与拷贝之间消失，`lstat ENOENT`
  让整次备份中断（冷启动播种时必现，日志一串 `backup failed`、备份目录缺失）。新增
  `src/shared/data-backup.ts`：排除中间态 + 撞上竞态短暂重试（最多 3 次），litigation /
  nonlitigation 共用。备份失败不再打断启动，也不再一直失败。

#### 验证

- 环境：隔离 `DSH_HOME=/tmp/dshhome` + `dsh@0.2.1-alpha.1` + 全新 profile `agentlex-alpha` + 端口 3100；
  对照环境 `dsh@0.2.0-rc.2` + 同构 profile + 端口 3101。两处均从零构建安装本 tarball。
- 端到端一致（浏览器实测，Chrome + Playwright）：4 个侧边栏入口、9 个皮肤 `style`、面板挂载与内容渲染、
  `data-dsh-litigation-active` 生效，`console.error` / `pageerror` 均为 0；`/api/agentlex-suite|skin|redact/*`
  全 200。
- 冷启动（清空数据目录重跑）：无 `backup failed`，两份备份快照正常生成；新 profile 的
  `cordis.patch.yml` 首启后被写成合法 `# []` + 块序列，再次启动正常。
- `pnpm peers check`：本包自身无 peer 问题。唯一提示来自 workspace 里的 harness devDependency
  `dsh-settings@0.2.1-alpha.1` 想要 `@deepseek-ai/schemastery ~3.18.5-alpha.1`，而本包自带 `^3.18.3`
  （工作区实装 3.18.3、live profile 实装 3.18.4）；该包由宿主在运行期提供、本包自带副本供自测，
  不影响安装与运行。

#### alpha.1 → alpha.2 复核（2026-10-12）

`0.2.1-alpha.2`（2026-10-09 发布）比本次适配目标又新一版，逐包复核并实机跑通：

- **逐包比对**：本插件 import 的 18 个 `@deepseek-ai/*` 包中，8 个字节完全一致（`dsh-client-locale`、
  `dsh-settings`、`dsh-client-ui-slots`、`dsh-client-ui-session`、`dsh-mcp-client`、`dsh-util-values`、
  `dsh-api-workspace-controller` 等），其余仅增量或文档级改动，**公开符号零删除**（只新增
  `isRemoteAuthority`、`TlsConfig` 等）。
- **实际依赖面**：本插件只 import 四个具名符号 —— `defineTool`（签名逐字相同）、`ISessions`（仅新增
  `allowMigration?`）、`ConvViewProps`（仍是 `PropsRuntime<'conversation.view'>`）、`JsonValue`（包字节
  一致）。唯一破坏性类型变更是 `dsh-tools` 的 `ToolPresentationMode` 去掉 `'both'`；本插件未使用 ptc
  模式，无影响。
- **三方实机核对**（同一 0.2.20 tarball，各自隔离 `DSH_HOME` + 独立 profile）：`:3101` rc.2、`:3100`
  alpha.1、`:3102` alpha.2 三个实例结果逐项一致 —— composer 锚点在、4 个侧边栏入口、9 个皮肤
  `style`、右侧面板挂载并渲染真实案件数据、`console.error` / `pageerror` 均为 0、
  `/api/agentlex-suite|skin/config` 全 200。

### 二、本地脱敏（Local Redaction）

#### 背景

案件材料要发往云端大模型或对外提供时，当事人姓名、身份证号、手机号、案号、法官/法院
等身份信息会随文本一起出去。通用脱敏工具两条路都不可行：调云 API 脱敏等于「脱敏前先泄密」，
本地 NER 又依赖模型运行环境、且律师无法逐条审计。用户的定调是「无论诉讼还是非诉，重点是
**本地化**脱敏」。

#### 改动

- 新增 `src/domains/redact/` 域（host 半自包含），引擎为**纯函数**（不 import cordis、不碰
  I/O），识别三层全部本地运行、零网络、零模型：
  - **层① 规则**：身份证（GB 11643 校验位 + 出生日期真实性）、统一社会信用代码（GB 32100
    校验位）、手机号、银行账号（**需「账号/卡号/开户」上下文窗口**）、邮箱、护照号；金额默认
    不打码（多为案件要素）可配置。校验位过滤把随机数字串误报压到≈0。
  - **层② 案件词典**：直接读诉讼 `case-registry.json`、非诉 `project-registry.json` /
    `services/registry.json`，把当事人/法定代表人/案号/案名/法官/法院/代理机构/地址/电话
    编成白名单做**全词精确匹配**（独门优势：比通用 NER 准）。长词优先、被覆盖短词不留幽灵
    映射；`masked` 模式不留掩码类原文。
  - **层③ 锚点启发**：识别词典未覆盖的人名候选（对方律师、证人等），**只报告不替换**；
    确认后经 `terms_add` 入自定义词典，下次由层②精确命中——误报永不污染正文。
- 假名体系：自然人「姓+某」（张某，冲突加序号）、机构/项目/案件名/案号/地址为「前缀+字母」
  （机构A、案号B…）。同 scope 重复脱敏**假名稳定**（既有映射优先，只追加）。
- 两种模式：`reversible`（默认，映射表落本机，可 `restore` 还原原文）；`masked`（对外提供，
  **单向不可还原**——`restorable` 单调收缩，一经 masked 永久拒绝 restore）。
- 映射表 `$DSH_HOME/agentlex/redact/mappings/<scope>.json`：写入后补 **0600** 权限，提示词与
  工具文档明确「含原文，绝不外发/推送/贴会话」。
- 接口：agent 工具 `redact`（scan 预检 / redact / restore / terms_add|list|remove /
  mappings_list / config_get|set）+ REST `/api/agentlex-redact/*`（health/scan/redact/restore/
  terms/mappings/config），两条入口共用同一 `service.ts` 与存储实例。
- 文件输入只写副本（`<原名>.redacted<ext>`），**原件不动**；二进制/扫描件（PDF/docx）明确
  拒绝并提示先走 OCR 取文链路。
- **界面**：**并入「技能与工具 → 小工具」**（不单独做图标）——新增分组「隐私与脱敏」+
  卡片「文书脱敏」，点开即工具视图（`src/domains/redact/client/`），三个 tab：
  - 脱敏：粘贴材料 → 预检命中 / 脱敏（假名 + 掩码）/ 还原 → 一键复制结果；底部是行为开关
    （金额打码、启发层、跨案词条）。
  - 词条：按归属（全局 / 案件）增删自定义词条；启发层报告里的候选有「加入词条」按钮。
  - 映射：按归属查看「原名 → 假名」对照（含原文，仅本机查看，页面有醒目告警）。
  设置页「功能模块」新增「文书脱敏」总开关（与其它模块开关同款，写入 `redactEnabled`；
  关闭后小工具里的卡片一并消失）。
  安全口径：候选**原文**只随本机界面响应返回（`reveal: true`），agent 工具不传该参数，
  模型上下文里永远只有打码展示（`王**`）。
- 自测：`pnpm check:redact`（引擎）+ `node scripts/check-redact-e2e.mjs`（打运行中宿主的端到端，21 项）（脚本 `scripts/check-redact.mjs`，38 项断言：校验位、掩码、
  词典/长词优先、跨次稳定、还原往返、masked 拒还原、启发只报告、文件 I/O）。fixtures 全部
  为合成数据，可入 git。

#### 文件级重做（同日，用户裁定「按实际来重做」）

第一版只有粘贴框，接不上「工作围绕 Word 文件」的实际。本次改为**文件进 / 文件出**：

- **docx 保格式脱敏**：本机 `unzip → 改 word/document.xml（含页眉/脚注/批注）→ zip`，
  出 `<原名>.redacted.docx`（版式、表格、批注一字不动）+ `<原名>.redacted.txt`。
  关键实现约束：一个 `<w:t>` run 只能产出一条编辑（否则同 run 多命中会啃掉标签），
  跨 run 命中在首 run 落替换文本、后续 run 删覆盖段；zip 用 `-D` 保持条目集合一致。
- **PDF / 文本 / 图片**：pdftotext 取文（无文字层自动回退本地 vision-ocr OCR）；PDF 只出
  脱敏文本，不假装能保版式。
- **还原闭环**：文本与 docx 都能还原（同一套 run 位置图），出 `.restored.docx` / `.restored.txt`
  并列出「未还原清单」；caseNumber 假名改为【案号A】形态，减少模型改写导致还原失败。
- **批量目录**：`batch` 动作 / `/api/agentlex-redact/batch`，整卷一次性脱敏，同一 scope 共用映射表。
- **命令行** `scripts/redact-file.mjs`：`node scripts/redact-file.mjs <文件|目录> [--scope …]
  [--mode masked] [--restore] [--text] [--json]`，不依赖界面即可用。
- **界面**：小工具「文书脱敏」新增 输入方式（文本 / 文件 / 目录）+ 产物路径与说明展示。
- 自测扩到 **55 项**（新增 docx 跨 run、同 run 多命中、标签完整性、写回后可再解析等断言）。

#### 验证要点

- `pnpm check:redact` 全绿；
- 新端口 profile（agentlex-ls-test:3081）实测：域挂载无报错、`/api/agentlex-redact/health`
  200、工具注册可见、scan/redact/restore 链路通；
- live（web:3080）未受影响。


### 三、agent 预设改为写进 profile 组合（DSH 0.1.7+ 的正确姿势）

#### 背景

DSH 0.1.7 起 agent 预设不再从 `$DSH_HOME/.agent-presets/` 目录自动发现 —— 预设必须在 profile
组合（`cordis.patch.yml`）里用 `@deepseek-ai/dsh-agent-preset` 行声明。插件此前一直往那个废弃
目录写，于是升级后「诉讼管家 / 非诉管家」在选择器里消失；手工补 patch 又只能覆盖单个 profile
（web 补了、desktop 没有），每装一个 profile 都要再补一次。

#### 改动

- 新增 `installShippedPresets()`：宿主 apply 时把随包预设声明直接写进**当前 profile** 的
  `cordis.patch.yml`，用首尾标记圈出托管区块，**区块外内容一字不动**。
  - 内容按 `presets/` **全集**渲染：suite 与 litigation / nonlitigation 三处并发调用也得到同一
    结果（此前实测过「各写各的」会把 patch 写成两个残缺区块）；写入路径串行化，临时文件带进程内
    序号，rename 原子替换。
  - 托管区块之外已经声明过的 preset **不再重复声明**（重复 id 会被 preset registry 拒绝）；若随包
    预设都已被 profile 自己声明，托管区块自动移除 —— 0.2.19 手工补过的 patch 会在首次启动时自愈。
  - 生成内容与现有文件逐字相同时**不写盘**：patch 变动会触发 Loader 重载，无脑重写会变成重启循环。
  - 没有 `profileContext` 服务时（0.1.6 及以前）回退旧的 `.agent-presets` 目录，旧行为不变。
- 预设的子插件行统一改写成**本包在当前 profile 里的绝对 `file://` 入口 URL**（沿用既有 rewrite），
  避免「Cannot find package 'dsh-legal-suite'」。
- 首次写入需要重启一次（或 patch 热重载）预设才会出现在模式列表。

#### 验证（DSH 0.2.1-alpha.1 本地构建，隔离 DSH_HOME）

- 干净 profile（desktop 组合，无任何预设声明）：装插件启动 → patch 自动出现 1 个托管区块 +
  2 条 preset 声明；重启后模式列表 = 4 内置 + 诉讼管家 + 非诉管家。
- 已有手工声明的 profile（web，5 条重复声明）：启动后托管区块自动移除（不与手工声明重复），
  模式列表仍是 7 项、无 Duplicate 报错。
- 回归：皮肤/排版正常，会话导航悬停 15/21/30/39/30/21/15、预览卡「第 4 / 14 条」，
  `/api/agentlex-suite|skin|task` 均 200，页面 0 报错。

### 四、修复：设置页「日程同步 Apple 日历」整块点不上（0.2.18 起的投影方向错误）

用户 2026-10-12 报「日历功能怎么没法用了，点选框点不上」。根因在 `src/shared/client-settings.ts`
的 `aliasSettingsScope`：读快照做投影时把**承载字段名**（`litigationCalendarSyncEnabled`）
当成了逻辑名再去算前缀，得到不存在的 `litigationLitigationCalendarSyncEnabled`，
于是整个投影被清成 `{}`（node 复现：宿主 `{litigationDataDir, litigationCalendarSyncEnabled:true, …}` → `{}`）。
设置页所有读取因此退回默认值——宿主里日历同步明明是 `true`，界面显示为关，
下面「同步日程 / 同步带日期任务 / 同步到日历 / 手动同步」整块 `pointer-events:none`、透明度 0.5，
怎么点都没反应（0.2.18 引入该包装函数起就坏了）。

- 修复：投影改为按「快照的键（承载名）→ 逻辑名」单向折叠；新增 `unprefixedField()`
  （`litigationCalendarSyncEnabled → calendarSyncEnabled`；不含前缀、或前缀后非大写开头则原样返回），
  `ResolvedClientSettings` 增加 `logicalOf`，skin client 两处 `aliasSettingsScope` 传入双向映射。
  写入方向本来就是对的（`set` 一直按 `prefixedField` 走），未改。
- 顺带修好：设置页两个「数据目录」输入框此前同样读不到宿主值（同一投影问题）。
- 回归自测：新增 `pnpm check:settings`（19 项断言：双向映射、读投影、写入映射、恒等映射、未就绪快照）。
- 实机验证（测试实例 `agentlex-ls-test`:3081，0.2.20 构建）：主开关读到宿主 `true` 并显示为开；
  子块 `pointer-events:auto`；勾「同步带日期任务」能勾上、能取消；主开关关掉后子块按设计变灰不可点、
  开回来即恢复；`console.error` / `pageerror` 均为 0。

## 0.2.19 — 会话轨迹导航回归修复 + 适配 DSH 0.2.0-rc.1

### 修复：会话轨迹导航美化失效（DSH 0.1.7-rc.2 起）

0.1.7-rc.2 把轮次导航重写为虚拟化结构：标记本身就是 button（父级不再有 markPosition 包装层），
长度改用 `transform: scaleX()` 表达，轨道槽自带 padding-inline。旧选择器全部失配，表现为
「悬停不变宽、分级波动消失、轨道被推出视口裁掉、预览卡恒显示第 1 条」。

- 悬停/波动改挂 button：`> div > button:hover` + `button:has(+ button:hover)`；未加载回合 6px 区分；
- 重置 `::before` 的 `transform: translateY(-50%) scaleX(1)`（只改 width 会被原生缩放）；
- 轨道盒 28px → 52px，避免 scroller 的 `overflow-y:auto`（连带 overflow-x 计算为 auto）裁掉 39px 长横；
- 左右定位改 `right/left: 12px`（旧公式重复减了一次槽位 padding，实测把轨道推到视口外）；
- 预览卡回合定位改用 `closest('button')`（原来上溯取容器内首个按钮，恒显示「第 1 条」）。

Playwright 实测（0.1.7-rc.2 与 0.2.0-rc.1）：悬停宽度 39px，邻近 30/21/15，预览卡显示「第 N / 总数 条」。

### 适配：DSH 0.2.0-rc.1 插件兼容门禁

0.2.0 起 harness 在挂载前按 `peerDependencies` 校验插件与运行时版本，不匹配即**整包跳过**
（日志 `skipping profile bundle "dsh-legal-suite"`）。

- `@deepseek-ai/dsh-mcp-client` 的 peer 范围由 `^0.1.5-alpha.1` 放宽为
  `^0.1.5-alpha.1 || ^0.2.0-rc.1`，一条范围同时覆盖 0.1.6-alpha.2 / 0.1.7-rc.2 / 0.2.0-rc.1 / 0.2.0。

### 修复：模拟法庭 SSE 无条件订阅

客户端原先无条件订阅 `/api/agentlex-moot/events-stream`，而 `mootCourtEnabled=false` 时 host
不注册该路由 → 每个页面都发一次 404 并反复重连。改为随开关订阅（挂载时订阅，关闭/卸载时断开）。

### 验证（DSH 0.2.0-rc.1 本地源码构建，隔离 DSH_HOME）

- 插件正常挂载，无 `skipping` / `disabling`；
- `/api/agentlex-suite/config`、`/api/agentlex-skin/config` 均 200；
- 皮肤与排版正常；会话导航悬停波动 39/30/21/15，预览卡回合号正确；
- 预设下拉 7 项：标准 / PTC / 极简 / 创造 + 诉讼管家 / 非诉管家 / 广电合同审查；
- 页面 0 报错（moot 的 404 已消失）。

## 0.2.18 — 模拟法庭（实验性，默认关闭）+ 适配 DSH 0.1.7-rc.2

### 新功能（实验性，默认关闭）：模拟法庭（moot-court）

> **实验性开关**：`mootCourtEnabled` 默认 **false** —— 关闭时 host 不注册路由/工具/播报，
> 客户端不挂侧边栏入口与面板。开启方式：①「AgentLex 设置 → 功能模块 → 模拟法庭（实验性）」
> 勾选（立即生效）；②给 `agentlex` 条目加 `config: { mootCourtEnabled: true }` 后重启。
> 界面标识：设置项标题「（实验性）」、面板标题旁徽标 + 顶部常驻提示（含关闭指引）、
> 工具描述前缀「实验性功能」。验收覆盖见 `scripts/verify-moot-experimental.mjs`。

开庭前的「照妖镜」：把案卷材料喂给「裁判者 + 对方代理人」两个对抗视角，产出争点评分、
攻击线路、材料缺口、改进建议与一份模拟判决书/裁决书。方案见
`docs/模拟法庭-设计方案.md`（唯一设计基准）。

**范围与模式**
- 四类程序：民事一审、民事二审、劳动仲裁、商事仲裁（**刑事不做**）。程序骨架按现行法
  （《民事诉讼法》一审普通程序 / 第二审程序、《劳动争议调解仲裁法》、《仲裁法》及各仲裁委规则口径）
  写成 playbook：`src/domains/moot-court/playbook/`。劳动仲裁的**调解环节为必走步骤**（辩论后
  先调解、调解不成才裁决）；二审强制要求一审裁判文书与上诉理由（缺失即阻断建会话，错误码
  `MISSING_FIRST_INSTANCE_JUDGMENT` / `MISSING_APPEAL_GROUNDS`）。
- 三种模式：文书压力测试（不开庭，直接出攻击面报告）、全自动演练（模型演双方 + 裁判者，
  出完整判决书）、单方预演（律师本人实时输入我方发言）。

**架构（host 侧确定性状态机）**
- 引擎 `engine/orchestrator.ts`：阶段/节点驱动，程序性话术硬编码不进模型；每条发言落盘即断点，
  支持暂停/继续/中止/快进与**按已完成阶段断点续跑**；token 预算硬控（超限收束进评议并标注截断）。
- 模型调用走 `ctx.llm.stream(...)`，复用部署模型路由（裁判者/对方可按角色分别路由），
  **零额外 API key**；对方模型可单独配置并提高温度以增强攻击性（治同模型互搏失真）。
- 检索锚定 `engine/retrieval.ts`：从 host 平面直接调用元典 MCP 工具（法条 + 类案），
  **不硬编码工具名**（按语义关键词评分发现）、**按工具真实 schema 构造参数**（字段名族映射 +
  递归嵌套过滤对象）；PII 剥离（当事人姓名替换为甲/乙）；失败/欠费时降级不阻塞——
  报告写 `retrieval.degraded`、判决书末尾追加「锚定说明」。
- 金额测算 `engine/calc.ts`：判决金额一律由 `legal_calc` 回填，测算输入与结果落进报告
  `calculations` 留痕，禁止模型口算；材料金额不足时 `calculationSkipped` 写明原因。
- 引用合规：判决书生成后校验引用是否落在 citation pool 内，越界引用记入 transcript 提示复核。

**产物隔离（硬性）**
- 一切产物只落 `$DSH_HOME/agentlex/moot-court/sessions/<id>/`（session.json / dossier.json /
  transcript.jsonl / issues.json / judgment.md / report.json），**绝不写入案件卷宗**；
  案件输入只做一次性快照复制，之后与卷宗完全解耦。
- 唯一回流案件的「改进建议 → 任务树」只写任务记录（新增任务组「模拟法庭改进建议」，按标题幂等），
  **不产生任何卷宗文件**（验收脚本断言卷宗目录文件清单前后完全一致）。

**界面与工具**
- 侧边栏「模拟法庭」入口 + 中栏面板四视图（列表 / 4 步新建向导 / 庭审直播 / 报告）；
  直播视图按角色分色、引用可展开、支持暂停/继续/中止/快进与预演发言输入。
- agent 工具 `moot_court`：`list / status / prepare / create / start / control / intervene /
  transcript / report / writeback / delete`。工具与 HTTP 面共用同一实现
  （`executeMootAction`），另提供内部执行面 `POST /api/agentlex-moot/tool`，供面板与
  其它插件在无 agent 会话时复用，并让工具路径可被验收脚本覆盖。
- 设置并入聚合条目（0.1.7 volatile 口径）：`mootCourtEnabled / mootCourtDataDir /
  mootCourtLitigationDir / mootCourtJudgeModel / mootCourtOpponentModel / mootCourtRetrievalEnabled /
  mootCourtMaxRounds / mootCourtTokenBudget / mootCourtMaxTokensPerTurn`。
- 诉讼管家 persona 新增「十、模拟法庭」一节（使用口径 + 硬口径：不得向当事人承诺裁判结果）。
- 新增域 `src/domains/moot-court/`（host + client），由聚合插件 `src/index.ts` 挂载；
  客户端由 `src/client/index.ts` 聚合。

**验收脚本（测试实例 3081；`DSH_TEST_PORT` 可换端口，脚本拒绝在 3080 运行）**
- `scripts/verify-moot-basics.mjs`（全链路四件产物）、`-interrupt.mjs`（暂停/续跑）、
  `-citations.mjs`（引用合规或降级标注）、`-money.mjs`（金额来自 legal_calc）、
  `-writeback.mjs`（回写幂等 + 产出隔离）、`-appellate.mjs`（二审强制输入）、
  `-labor.mjs`（调解必经 + 45 日）、`-arbitration.mjs`（管辖确认 + 一裁终局）、
  `-rehearsal.mjs`（单方预演：挂起等待我方发言、原话进入记录、跑完出判决）、
  `-tool.mjs`（工具面：注册可见性、只读动作、缺料阻断码、主链路）、
  `-experimental.mjs`（实验性开关：`--expect=off/on` 断言表面挂载与否）；共用库
  `scripts/moot-verify-lib.mjs`。十一个用例在 3081 全绿（开启态）。

### 修复（本轮新增）
- **模型调用失败被静默吞掉**：dsh 的 llm 流把失败编码成结构化 reason
  （`{kind:'error', failure:{message,code}}`；成功时同样也是对象 `{kind:'stop'}`），
  早期实现按字符串比较终止原因，导致失败被当成「成功但空回复」——整场庭审静默产出空发言、
  空判决，会话状态仍是 done。现按四种形态判定并响亮抛错（会话转 failed 并带原因）。
  实测触发：测试实例默认路由首个模型 `deepseek-v4-flash:0731` 已于 2026-09-25 下线（410）。
- 新增排障面 `GET /api/agentlex-moot/llm-selftest[?model=…]`：真发一次极短模型调用，
  回报路由/正文/token/原始终止原因；设置页在开关下方补「裁判者模型 / 对方代理人模型」输入。

### 工具链
- 新增 `scripts/verify-moot-all.mjs`：一键并行跑完全部 11 个验收用例（`--concurrency=4`，
  实测约 3 分钟；串行需 1–2 小时）。
- 新增 `scripts/verify-client-load.mjs`：客户端产物静态校验——V8 编译、加载器契约
  （`__ModuleLoader__.load` + `return module.exports`）、聚合域标记齐备（新增域漏挂即失败）。
  已知边界写在脚本头：不执行 factory，故覆盖不到「模块顶层 throw」，那类问题需在浏览器复验。

### 修复
- `scripts/deploy-test-instance.sh`：`step "...（$PROFILE）"` / `（$PORT）` 两处变量未加花括号，
  bash 在 UTF-8 locale 下把全角右括号吞进变量名，`set -u` 下报 `unbound variable` 导致部署中断。
  已改为 `${VAR}`。

## 0.2.17 — 修「新会话顶着别人案件名」：空壳会话复用 + seed 失败兜底

### 一、现象与根因
- 用户反馈：从会话主页开的**全新会话**，标题却是一些不相干的案件名；从案件详情页开的新会话标题正确。
- 根因链（2026-09-22 实测确认）：
  1. DSH 0.1.6 的「在工作区开新会话」（`dsh-client-ui-workspace` 的 `connectWorkspace` /
     侧边栏工作区 `+`）会**复用该工作区里已有的空会话**（`summary.blank && cwd === workspace.path`），
     而不是每次新建 —— Playwright 实测：点一下并未产生新会话目录。
  2. 0.1.6 早期 `sessions.binding()` 在「只建未选」时返回 undefined，导致案件会话的
     **首条上下文投喂（seed）失败**，留下「空壳 + 标题=案件名」的会话（实为事故期产物：
     `session-054a1e54` 首条消息是「哈喽」、`session-05bb91ff` 是「山东省律师费计价标准…」，
     标题却都是「案件: 郝忠国诉乐拍公司代位权纠纷案」）。
  3. 复用逻辑挑中这些空壳 → 新会话继承别人的案件名，且它并未绑定该案。
- 另：这类空壳的会话写句柄被 **live 宿主**持有（`already owned by an active write handle`），
  其它进程的 `session.rename` 会被拒 —— 修护只能由持有句柄的那个宿主/其客户端发起。

### 二、修复
- `createBusinessSession` 新增第 6 步**兜底改名**：案件/项目会话 seed 失败时，把标题退成中性名
  `诉讼管家 · MM-DD HH:mm`（新增 `neutralTitle` 选项，诉讼/非诉 launcher 都传），空壳不再伪装成某案会话。
- `renameBusinessSession()` 抽出并**校验 RemoteResult.ok**（0.2.16 的写法在 RPC 业务失败时也会返回 true，
  会把「改名没生效」误报成功）；`face.rename(title)` 保持字符串重载。
- 一次性修护 3 个已受影响的会话（事故期被复用的空壳）：
  `054a1e54 → 诉讼管家 · 09-22 16:52`、`05bb91ff → 诉讼管家 · 09-22 15:57`、
  `fd7f6030 → 诉讼管家 · 09-21 14:33`。因写句柄在 live 宿主手里，修护由 live 客户端一次性执行
  （临时构建经 tar 覆盖部署 → 客户端自动重载执行 → 随即换回干净构建）。

### 三、验证（测试实例 3081 / 0.2.17，Playwright）
- 模块主页「诉讼管家」按钮：新建 1 个会话、标题 `诉讼管家 · HH:mm`、自动跳转、面板关闭。
- 案件详情「诉讼管家 (N) ▾ → 新建会话」：新建 1 个、标题 `案件: 四维律动诉山东台合同纠纷案二审`、
  **turns=1（seed 成功 → 非空壳，不会再被复用顶名）**。
- live 3080 服务端 bundle 实测含修复、不含一次性修护代码。

## 0.2.16 — 适配 DSH 0.1.6-alpha.2：管家按钮失效 + 会话标题回归

> 版号说明：本次修复原按 0.2.15 提交，但 0.2.15 在 npm 首次发布时被登记为
> **staged（待 2FA 批准）**且此后 stage 列表为空，该版号已被占用无法重发，
> 遂改用 0.2.16（同时避开 `wip/knowledge-0.2.15` 分支的号段）。代码内容一致。

### 一、根因（实测 0.1.6-alpha.2 客户端契约变更）
- `ISessions.open()/openSubagent()/clear()` 与 `SessionListState.current` **一并删除**：
  会话选择（导航）搬到 `ctx.uiWorkspace.openSession(id)`（dsh-client-ui-workspace）。
- 插件仍在调 `sessions.open(id)` → `TypeError: sessions.open is not a function`。
  该异常发生在**会话已建好之后**的导航步骤，被 launch-manager 的重试循环误判成
  「创建失败」：**一次点击连建 3 个会话**（实测 14:33 / 14:39 / 14:44 三批各 3 个），
  且 `onLaunched` 永不触发 → 按钮「点了没反应」。侧边栏里随即堆出一串同名/重复会话
  （caseless 批次标题就是「诉讼管家」×3），即用户看到的「会话标题只显示一个诉讼管家」。
- `list.getSnapshot().current` 在 4 处被直接读取（右边栏当前会话、案件详情页 tab、
  会话轮次指标、会话 cwd），0.1.6 起恒为 undefined。

### 二、修复
- 新增 `src/shared/current-session.ts`：当前会话的唯一跨版本读法 ——
  ≤ 0.1.5 读快照 `current`，≥ 0.1.6 读 `byId[*].retainedBy.mainView > 0`
  （官方 `mainSessionId` 口径；选择变化时列表快照仍会通知订阅者）。
- `session-bridge`：新增 `selectSession()` —— 优先 `uiWorkspace.openSession`，
  旧版退回 `sessions.open` 的「等列表收录再选」；`createBusinessSession` 改为
  **创建→改名→切换→投喂**，切换与投喂全部 best-effort、**永不抛出**，拿到会话 id 就返回
  （导航失败不再触发重建）；`ensureWorkspace`/工作区改名补 `ctx.workspaces` 服务面回退；
  会话标题面 `face.rename(title)` 修成字符串重载（0.1.5/0.1.6 契约都是 string）。
- 通用管家会话标题改为 `诉讼管家 · MM-DD HH:mm` / `非诉管家 · MM-DD HH:mm`
  （同一按钮点多次时侧边栏可区分，不再一排同名）。
- 4 处 `current` 读点全部改接新解析器：`workspace-sidebar/session-scope`、
  `official-sidebar`（当前会话 cwd / 卷宗 tab 自动带出 / 文件链接会话地址）、
  `litigation/case-detail-view`（案件详情页 tab 重新可注册）、
  `skin/conversation-turn-data`（轮次指标恢复）。
- 新增 `src/shared/dsh-services.ts`（root-first 服务解析，属性访问包 try）并统一
  `session-bridge` / `session-snapshot` / `folder-picker` 的解析口径：
  0.1.6 起客户端服务是**严格代理**，未在注入表声明时 `ctx.xxx` 属性访问直接抛
  `cannot get property "xxx" without inject` —— 皮肤「数据目录 → 选择目录…」就
  静默失效在这条上（`ctx.uiWorkspace`），现改走解析器。
- 顺带清掉 `session-bridge` 里一段悬垂的 JSDoc（0.2.5 遗留）。

### 三、验证（新端口测试 profile `agentlex-ls-test` / 3081，Playwright 实测）
- 点「诉讼管家」按钮：**新建会话数 = 1**（修复前 3），`agentPreset=litigation-manager`，
  标题 `诉讼管家 · 09-21 17:59`，面板自动关闭（`onLaunched` 触发），会话视图已切换。
- 案件详情页「诉讼管家 (2) ▾」里点一条绑定会话：`localStorage['dsh.sessions.current']`
  = 该绑定会话 id，**新建 0 个会话**，面板关闭。
- 绑定案件的会话重新出现「案件详情页」第三个 tab（0.1.6 下曾整块消失）。
- 控制台无 `sessions.open is not a function` / `without inject` 告警。
- live 3080 未被触碰（本机 live profile 与测试 profile 各自独立）。

## 0.2.14 — 技能与工具新增「小工具」集合（律师常用测算）+ legal_calc 工具

### 一、8 个纯本地测算小工具（面板 + agent 双入口）
- **诉讼费测算**：财产案件受理费分段累计（50 元起）、执行申请费、保全申请费（5000 元封顶）、
  支付令（受理费 1/3）、公示催告、撤销仲裁裁决、破产（减半封顶 30 万）、管辖权异议；
  非财产案件（离婚/人格权/其他/知产/劳动争议/行政）；调解撤诉与简易程序**不重复减半**；受理费反算标的额。
- **律师费测算**：按标的额分段累进区间（山东 2017 / 北京 / 市场参考三套标准）、计件、计时、
  风险代理分档上限（18%/15%/12%/9%/6%，司发通〔2021〕87 号）与禁止风险代理案件提示。
- **利息测算**：1 年期 / 5 年期以上 LPR 分段计息（内置 2019-08-20→2026-08-20 完整月度报价表）、
  倍数、固定利率、365/360 口径、算头不算尾/算头算尾。
- **违约金测算**：日万分之 / 年利率 / 月利率 / LPR 倍数四种口径，并对照 4 倍 LPR（民间借贷上限）
  与 1.5 倍 LPR、1.5 倍 LPR×1.3 参考值。
- **迟延履行加倍利息**：未清偿金钱债务 × 日万分之一点七五 × 迟延天数（法释〔2014〕8 号）。
- **期限计算**：次日起算、月/年「到期月对应日」、末日遇法定休假日顺延（内置 2025–2026 节假日与调休表）、
  工作日口径；14 条法定期间预设（上诉期/答辩期/举证/再审/执行/仲裁时效/复议/行政诉讼/国家赔偿等）。
- **日期差计算**：自然日、工作日、周数。
- **金额大写**：人民币大写（壹佰贰拾叁万元整）+ 元角分拆分。

### 二、入口
- 「技能与工具」面板新增第三个选项卡**小工具**（分组卡片 → 详情页表单，即输即得，可复制结果）；
- 输入框「技能」按钮菜单新增「测算工具」入口；`/` 命令新增「打开律师小工具」；
- 新增 agent 工具 **legal_calc**（action + input，纯计算无副作用），会话里直接算。

### 三、界面设计优化（前端设计规范）
- **宽屏双栏**：左侧参数卡、右侧结果卡**粘性跟随**（改一个数立刻看到结果；<1180px 自动改上下堆叠）。
- **分段控件**：测算类型/审理程序/结案方式/LPR 品种/天数口径等少量选项由下拉改为原生 radio 分段控件（键盘与读屏可用）。
- **输入升级**：金额右对齐 + `tabular-nums`，带「元 / % / 倍 / 万分之 / 小时」单位后缀；金额快捷值（1万–1000万）带选中态。
- **结果层级**：主结论独立「英雄区」（22–30px/800 字重），其余指标进自适应网格，明细表带斑马纹与表头。
- **依据折叠**：法条与口径默认收起为「依据与口径 · N 条」，需要时展开（页眉常驻主要依据）。
- **逐字段校验**：失焦即提示（`aria-invalid` + `aria-describedby` + `role="alert"`），整体测算失败时兜底提示空着的必填金额。
- **可访问性**：所有可点元素补 `:focus-visible` 焦点环（2px，3:1 对比）；开关/分段用原生控件 + 视觉隐藏 input；
  复制结果带 `role="status"` 播报与 `execCommand` 回退；`prefers-reduced-motion` 下关闭位移与过渡；
  注释文字对比度从 `--lit-ink-subtle`（约 2.5:1）提到 `--lit-ink-muted`（约 5.3:1）。
- 验收：Playwright 脚本扩到 **25 条断言**（面板三 tab 回归、双栏几何关系、分段控件、单位后缀、失焦校验、
  折叠、复制反馈、深色主题、375px 无横向溢出与上下堆叠），另截图留档 `docs/design/calc-0214-*.png`。

### 三、规则与数据来源（全部落在代码注释与详情页「依据」中）
- 《诉讼费用交纳办法》第十三至十八条；司发通〔2021〕87 号；法释〔2014〕8 号；
  合同编通则解释第六十五条；民间借贷司法解释 4 倍 LPR；
  LPR 月度报价（中国人民银行授权全国银行间同业拆借中心，转录中国银行 LPR 页）；
  国办发明电〔2024〕7 号、〔2025〕7 号（2025/2026 节假日）。
- 校验：`scripts/verify-calculators.mjs`（73 条断言全绿，含手工核算的确定值）。

## 0.2.13 — 数据收敛回「任务/日程」两类 + 日历同步按业务口径重写

### 一、数据模型：keydate 退役，回到两类
- `ItemType` 回到 `event | task | both`（`both` 保留）。0.2.12 引入的 `type='keydate'` 删除：
  关键日期本来就是日程，只是搬家时多开了一个类型（实测 4 种 type 里 both 0 实例、消费端 40 处按 type 分派）。
- 读时归一 `normalizeItemType`（历史 keydate → event）+ 落盘迁移（备份
  `items.json.bak-keydate-merge-0.2.13`、幂等标记 `.agentlex-keydate-merged-0.2.13`）。
- 消费端 23 处 type 分派改为按属性判断：日程 = event/both；期限来源 = 带 ruleId/baseDate。
- `case.keyDates` 退化为**兼容投影**（= 该案全部日程），仅供旧读接口；期限闸门/巡检/UI 口径不变。
  计划 0.2.14 拆除该壳。`addKeyDate`/`upsertKeyDate` 默认写 `source='keydate'` 便于识别。

### 二、日历同步：规则集中到一处，按业务意义筛
- 新增 `src/domains/calendar-sync/rules.ts`——「什么该进日历」的唯一判定处。
- 只同步「今天及以后」的日程；过去的日程是历史时间轴，不进日历（**逾期只属于任务**）。
- 有时间点必带时间点（不再退化成全天）；无时间才是全天。
- 标题格式「【事项标题】案件名」；案件名统一查 registry（此前监听路径退成编号 `【开庭】2026-021`）。
- **不进日历**：答辩期 / 举证期（实践中废止，属噪音）、送达（当天收到无意义）、
  当事人的履行期限（对方的付款义务，与我方无关）。
- **必须进日历**：上诉期、起诉期、申请仲裁时效等影响我方程序权利的实质期限（即使无时间点）。
- 任务严格按 `calendarSyncTasks` 开关；同一「归属+日期+标题」去重，**优先保留带 time 的那条**（修全天化）。
- `enforcement.apply`（申请执行期限届满）**停用**：原 scope 挂在执行程序上，语义错误；
  重新启用前需补「scope 支持多值 + 已有执行案判定」。

### 三、界面
- 案件搜索**默认包含已归档案件**（此前先剔归档再过滤 → 搜不到）；归档卡片加「已归档」标记 + 结果提示。
- 卡片/详情页编号统一为系统字体栈 + `tabular-nums`（原来硬编码 'Microsoft YaHei'，本机未装 →
  静默 fallback 成 Monaco/Menlo，0 带斜杠且与非诉的等宽不一致），字重提到 800、字号 20px。

### 四、数据清理与工具
- 新增 `scripts/cleanup-items-0213.mjs`（干跑默认，`--apply` 落盘，带备份）：
  同名同日重复合并（保留信息最全的一条并补齐缺失字段）、动作类改回任务、`--drop-ids` 删除残留条目、
  同步清理日历台账陈旧键。
- 管家 SOP 增「期限登记纪律」：不登记当事人履行期限；申请执行期限只在尚未申请执行时登记。

### 五、验证
- 新增 `scripts/verify-calendar-sync-0213.mjs`（30 断言全绿，含真实数据干跑）。
- 全量套件 24/25 通过，唯一失败是既有失效脚本 `verify-stage-expansion.mjs`（改前即红，用废弃 stageId trial）。
- `tsc` 与基线一致（99 个既有 vendor 报错，无新增）。

## 0.2.12 — 全面完整统一：items.json 成为唯一真相源

> 来源：2026-058 案「看板卡片没有提醒」复盘（`docs/ISSUE-看板卡片提醒与三桶存储口径.md`）。
> 结论：0.2.2 的「统一」只做了**读时合并**（任务+事件进 items，关键日期仍在案件档案），
> 且旧写入口仍活着——同一件事在 4 处各存一份，漏一处就出问题。
> 本版把统一做实：**一处存储、一处写入、多处派生**。

### 一、关键日期并入统一事项（新 `ItemType = 'keydate'`）

- `case.keyDates` / `project.keyDates` 不再落 registry，改为 items.json 里的
  `type='keydate'` 事项（保留 id、`ruleId`/`baseDate`/`cite`/`computeTrace` 审计字段）。
- `Item` 新增审计字段：`ruleId`/`baseDate`/`cite`/`computeTrace`/`source`；
  `upsertItem` 建新分支此前还会丢掉 `keyDateId`/`remindKeyDate`（潜在数据丢失），一并修复。
- 新增类型判定助手 `isEventItem` / `isTaskItem` / `isKeyDateItem`，全库 20+ 处
  `type !== 'task'` 式分派改为显式判定——否则 keydate 会漏进时间轴/任务树。

### 二、一次性统一迁移（幂等、带备份）

- 新增 `src/domains/litigation/unify-store.ts`：registry 残留 taskGroups + keyDates →
  items，随后剥离两个字段；`schedules.json` → items(event) 并改名 `.legacy`。
- 新增 `src/domains/nonlitigation/unify-store.ts`：项目 keyDates → items + 剥离字段。
- 新增 `src/domains/task/unify-store.ts`：`tasks/standalone-tasks.json` → items
  （`ownerType='standalone'`）并退役。
- 迁移前自动写 `*.bak-unify-0.2.12` 备份；磁盘标记 `.agentlex-unified-*` 保证只跑一次。
- **修一个会丢数据的顺序 bug**：0.2.2 的 `stripTaskGroups` 原先会连 keyDates 一起删，
  使 0.2.12 迁移无 keyDate 可迁。现拆分为 `stripTaskGroups`（只剥任务镜像）与
  `stripLegacyFields`（两者都剥，仅在并入 items 之后调用）。

### 三、写路径收口：不再有第二个写入口

- `case-store` / `project-store` 的任务与关键日期方法**全部委托 itemStore**，
  registry 从此只存案件/项目元信息。`updateCase`/`updateProject` 显式删除
  任何试图写回 `keyDates`/`taskGroups` 的 patch（发现即删，杜绝复活）。
- `task-store`（独立任务）改为 items 代理版；`readRegistry`/`listTasks` 都从 items 读。
- 新增 `readRegistryRaw()`：只有一次性迁移能读到盘上原始字段。

### 四、读路径：形状不变，来源唯一

- `readCase` / `readRegistry` / `readProject` 实时从 items 装配 `keyDates` +
  `taskGroups`——期限汇总、健康检查、阶段检测、读接口、GUI 全部无需改动。
- `/api/agentlex/read` 的 timeline 明确排除 keydate（关键日期走 keyDates 通道，不重复）。

### 五、看板卡片：法定期限不再漏（2026-058 修复）

- `CaseDashboard` 的 `keyDateChips` / 紧急日程弹层 / 一周角标 / 「下次关键节点」排序
  改为消费**统一期限清单**（关键日期 + 时间轴日程，按 日期+标签 去重、关键日期优先），
  与 host 侧 `computeDeadlines` 同口径。
- 客户端 `normalizeCase` 读 `kd.done`（此前只读 legacy `completed`，而 host 只下发
  `done` → 已完成的 keyDate 在前端恒为未完成）。
- 卡片底部提示标签（关键节点倒计时 chips 与标签 chips）字号/内边距整体缩小一档
  （`text-xs` → `text-[10px]`，图标 10 → 9，内边距 `px-2 py-0.5` → `px-1.5 py-[1px]`，
  间距 `gap-1` → `gap-0.5`），卡片信息密度更清爽。
- **底部提示行固定单行**：去掉 `flex-wrap`，改 `h-6 + whitespace-nowrap + overflow-hidden`
  ——高度恒定、任何数据量都不换行（原来 2 枚 chips + 标签一多就把卡片撑高、行高跳动）。
- **多个提醒不再并列**：提示只出「最近 1 条」一枚 chip，其余折成一枚 `+N`
  （悬停 title 列出全部待办节点与日期）；标签 chip 限宽 `max-w-[5rem]` 截断。
  实测 live 数据：13 个案件有未来节点，其中 4 个会折叠（2026-020 `+7`、2026-057 `+2`）。
- 卡片底部的「N 会话」统计换成**任务统计**：未完成时显示「未完成/总数 项任务」，
  全部完成时显示「N 项已完成」（会话数对办案进度没有信息量）。

### 六、法定期限二期（原定 0.2.12，与本版合并发布）

> 来源：`docs/期限规则表设计.md` §九 分期落地——0.2.11 把「登记范式」换成「只给事实、
> 系统算届满日」，但**没有人负责检查「该登记的到底登记了没有」**。本期补上这道闸门。

- **闸门（write-time）**：状态进入含**不变期间**的档位（庭后管理 / 上诉期）时，若该案
  没有期限登记 → 落 `case.periodGate`（阻断级提示 + 派生建议：哪份文书、什么期间、
  依据哪条、用哪个工具落库）。**独立于阶段展开**——阶段早就展开过的案件一样会漏登，
  所以它是案件级字段，不是 `pendingExpand` 的子字段（与设计稿的偏差，见文档实施记录）。
- **每日巡检（read-time）**：`patrolPeriodGaps()` 扫描同一批案件；闸门只在状态变化时
  复查，巡检兜住历史存量。复用每日推送 ticker（0.2.9 通道），有缺口时即使当天没有到期
  事项也发一张卡（尾部一行「法定期限待登记」）。新增工具 `period_patrol` +
  路由 `/period-patrol`。**巡检只读，不修改任何数据**。
- **措辞纪律（重要）**：提示**不断言「文书已送达」**，只说「**记录待核对**」——我们只看到
  「档案里登记了这个节点」，而记录可能是预判或测试数据（实测 2026-034 的「裁判文书送达
  2026-08-28」就是一条脏记录，用户确认「没有，那是个脏数据」）。提示把两种可能和对应动作
  都摆出来：属实 → `register_service` 补登记；不实 → `delete_keydate` 删掉。
  **脏记录比缺失更有害**，它会让闸门/巡检基于假事实报警。
- **新增 `delete_keydate`**（工具 + 路由 + store）：此前系统里**没有任何删除关键日期的入口**，
  录错/脏数据只能手工改 JSON。
- **不再往飞书卡片塞巡检提示行**：巡检每天仍跑（结果进 run 结果与日志，便于审计），
  但在记录可信度被确认之前不主动推给律师；需要时用 `period_patrol` 按需查。
- **触发条件（重要，实施中修正过两次）**：**只认「裁判文书已送达」这一个证据**——
  即案件里存在标题同时含【判决书/裁定书/裁决书/裁判文书】与【送达/收到/领取】的
  **事实节点**（event/keydate，任务不算），且不含【撤诉/保全/管辖/指定/不予受理/执行】
  这类不产生上诉期的裁定；已结案不提示；该轨无可用规则不提示。
  - 教训：**不能用状态当条件**。`庭后管理`（post_trial）只是「开完庭、等判决」——
    上诉期根本还没起算，什么都不该登记。按状态触发在真实数据上产生 8 个误报（用户当场
    指出「这都是开完庭没有判决的啊」）；放宽成「标题含判决/裁定」又变成 25 个（连
    `判决履行期限届满`、`财产保全裁定`、任务「领取裁判文书」都算进去了）。按送达证据
    精筛后，真实数据只剩 2 个，其中 1 个是真缺口。
  - 巡检行还给出**推算届满日**与**是否已过**：期限已过时提示改成「立即核对是否已上诉/
    是否需补记」，而不是「请去登记」。
- **判定口径**：规范术语由规则表按程序轨派生（**任一即满足**——终局裁决的 15 日起诉与
  30 日撤裁是互斥备选，不是并列义务）；与 `health.ts` 的 `hasNode`（labels.some）同源。
- **顺带修掉的真 bug**：`caseStore.deleteCase` 原先只删案件记录，**不清该案的事项**——
  编号会被复用（`nextCaseId` 取 max+1，删掉末尾案件后新案拿回同一编号），新案一读就
  「继承」了旧案的关键日期/任务（实测：删案后重建同号案，旧的上诉期届满复活）。
  现删除时级联清理该案的 items 与阶段组壳。
- **确认闸门**：确实无需在本案登记期限时可确认撤下提醒（典型：二审独立建档后一审案的
  上诉期由二审案跟踪），留 `reason` 备查；工具 `mute_period_gate`。
- **`proposed` 回流**：规则表未命中 → 不落库、只提示；新增工具 `propose_period_rule`
  （**cite 必填**，无依据的提案不予受理）/ `resolve_period_rule`（accept/reject）。
  硬闸门：`confidence='proposed'` 的规则**绝不参与匹配**，律师 accept 后才升
  `local-practice` 进补丁表并立即生效。
- **本地补丁表**：新增 `$DSH_HOME/agentlex/litigation/period-rules.json`
  （`overrides` + `proposals`）。支持按 **id 覆盖**内置规则，也支持新增**按受理法院
  限定**的本地口径（`PeriodScope.court`，匹配时算一维具体度 → 天然优先于全国通用口径）。
- **提示措辞分叉**：巡检/闸门的提示区分两种情形——**已登记「裁判文书送达」**但缺期限
  → 这是确定的漏登，动作是直接 `register_service`；**连送达都没登** → 可能是文书尚未送达
  （案件刚进庭后、判决未下），也可能漏登，提示把两种可能都摆出来
  （已送达→登记；未送达→`mute_period_gate` 确认暂不适用），避免天天误报。
- **提前量任务链同日碰撞修复**：动作截止日落在休息日要往前挪，但前移会让相邻两环撞到
  同一天（上诉期链 T-3=周五、T-2=周六 → 都变周五，「起草复核」和「递交」挤一天，链条退化）。
  现前移之后**从最晚一环往前**保证严格递增：把起草/确认往前挤，让「递交」留在最贴近届满日
  的位置（09-11 / 09-14 / 09-16 / 09-17 / 09-18，届满 09-21）。
- **§八 接线收口**：飞书推送不再自建聚合——`collectAllDeadlines` 改调
  `computeDeadlinesV2`（唯一出口），非诉项目/独立事项通过新增的 `opts.ownerMeta` 补元信息，
  因此推送与期限汇总、体检共用同一套去重与 kind 优先级，不再出现「汇总一行、推送两行」。
  `health.ts` 的规范术语集合与闸门共用 `period-gate.expectedJudgmentTerms`（同一口径）。

### 七、案件账实核对（巡检，0.2.12）

> 用户定调：「巡检这个有必要做，但是想想怎么能做好它」——**定位是账实不符核对**
> （发现实际状态与登记不一致：漏登记、登记错了、该推进没推进）。

- **与另两件事划清边界**：字段完整性归 `case_health`，任务逾期归任务台账；巡检只做
  账实不符，否则同一问题三处各报一次。
- **新增 `src/domains/litigation/patrol.ts`**：规则集是纯函数（证据 + 期望 + **一键动作**），
  可单测可增删。第一批 6 条：
  1. `period.missing_after_service` 裁判文书已送达但期限未登记（口径复用 `checkPeriodGate`）；
  2. `period.expired_needs_progress` **期限已过但案件未推进**（用户明确要求的一条）；
  3. `hearing.passed_state_not_advanced` 开庭已过但状态仍「庭前准备」；
  4. `status.filed_but_not_advanced` **已有立案证据（传票/受理通知/开庭排期/案号）但状态仍立案前**
     （用户补充的场景）；
  5. `period.duplicate_registration` 同一期限重复登记；
  6. `case.closed_with_open_tasks` 已结案仍有未完成任务。
- **立案日期不参与核对**（用户裁定）：被告几乎不可能知道准确立案日，这是客观不可得、
  不是账实不符；但"收到传票了状态还写立案中"是硬矛盾，与日期精度无关。
- **独立消息**：新增 `sendPatrolCard`（橙色标题）——**单独一张「案件账实核对」卡**，
  不与每日到期提醒混（一个回答"今天要干什么"，一个回答"你的账可能记错了"）。
- **去重台账**：新增 `patrol-ledger.json`（`store/patrol-ledger-store.ts`）——指纹
  `caseId|ruleId|证据`，**只有新出现或证据变化才推**；问题修好后指纹自动清理（复发能再报）；
  `mute_patrol_finding` 确认无需处理的（留 reason）。
- **新增工具/路由**：`patrol_scan`（只读）、`mute_patrol_finding`（确认/取消确认）；
  取代此前的 `period_patrol` / `/period-patrol`。
- **误报防线**（开发中实测踩过、已固化为测试用例）：
  - 开庭节点已过但没勾完成（19 条）→ 读侧本来就当历史，**无后果**；
  - 立案中却没有案号（8 条）→ `filing` **本来就是"等案号"**；
  - 分期履行的同一标签不同日期（如「判决履行期限届满」2026-12-31 / 2027-06-30）→ **合法**，
    只有"同标签同日期"或"救济期限同标签多条"才算重复；
  - 任务「领取裁判文书」不是送达证据（**待办不是事实**）——只认 event/keydate；
  - 跨审级日期（一审判决早于二审立案日）→ 合法。
- **真实数据实测**：4 项异常、零误报 —— 2026-042/044（庭都开完了状态还写"收案"）、
  2026-015（判决送达未登记上诉期，其上诉期在 058 跟踪 → 可 mute）、
  2026-038（已结案仍有 4 条未完成任务）。
- 新增 `scripts/verify-patrol-0212.mjs`（33 项：6 条规则命中 + 6 条误报防线 + 去重台账 + 卡片）。

### 八、管家推进阶段不再弹确认框（0.2.12 修）

- **问题**：管家调 `update_case` 推进状态后，前端会弹出「状态已推进，是否展开阶段任务？」
  的确认框——那是给**手动改状态**用的 UI。根因：管家工具与浏览器**共用同一条 HTTP 路由**
  `/api/agentlex-case/update-case`，路由按案件级 `expandOnStatus` 解析模式，默认 `confirm`，
  于是管家的推进也被当成手动改。
- **修法**：
  1. 管家工具在请求体里带 `actor: 'agent'`（`buildBody`），路由据此判定调用方——
     `actor='agent'` → 一律 **agent 态**（案件设了 `off` 则 `off`）；无 `actor`（浏览器手动改）
     → 仍按案件设置 `confirm/agent/off`。
  2. `actor` 是调用方标记，**从 patch 里剔除**，不写进案件档案。
  3. 案件级 `expandOnStatus` 语义收窄为「**用户手动改时**要不要问」，管家不再继承
     `confirm`——管家自己推进就自己收尾（同回合 `resolve_pending_expand` 或
     `apply_stage_template`）。
  4. 前端 `PendingExpandBar` 按 mode 分流：`confirm` → 弹窗（不变）；
     `agent` → **不弹窗**，只在右下角留一枚不遮挡、不阻塞的窄条「管家推进到 X，Y 由管家处理中」
     （管家处理完即消失；万一没收尾也不至于界面上永远看不见）。
- 覆盖断言：`scripts/verify-status-transition.mjs` B7（8 条）。

### 九、验证

- 新增 `scripts/verify-unified-0212.mjs`（32 项：迁移/不丢数据/字段剥离/读侧装配/
  写路径收口/幂等/期限引擎）。
- 新增 `scripts/verify-period-0212.mjs`（40 项：闸门/巡检/确认闸门/proposed 回流/
  本地补丁表/法院限定口径/统一出口去重）。
- `scripts/verify-unified-022.mjs` 重写为 0.2.12 契约（旧版断言的是已被取代的 0.2.2 行为）。
- 全量 verify：除既有失效脚本 `verify-stage-expansion.mjs`（仍用废弃 stageId `trial`）外全绿。
- **3081 隔离实例实测**（live 数据副本）：巡检在真实数据里查出 **8 个案件**处于
  庭后/上诉期却没有期限登记（确认后 7 个）；闸门、提案→采纳→生效、register_service
  落三件套并自动解除闸门，全部走通。

## 0.2.11 — 法定期限规则表接线 + 期限链路两个接口 bug

> 来源：2026-002 案（劳动仲裁裁决送达后进入 15 日起诉期）登记遗漏复盘
> （`docs/ISSUE-法定期限登记遗漏与期限保障建议.md`）+ 规格与实施记录 `docs/期限规则表设计.md`。
> 核心口径：**把「记得登」换成「系统算」**——管家只登记触发事由（收到什么文书、
> 哪天送达），届满日由规则表派生；**逾期只属于任务，日程过期即历史**（不改
> CaseDetailPage / index.ts 的日期分流）。

### 一、法定期限规则表（新）

- **新增 `src/shared/playbook/period-rules.ts`**：`PeriodRule` 结构化规则表（程序轨 +
  案件类型 + 我方身份 + 文书种类 → 触发文书/事实 → 期间 + 起算 + 顺延 + 规范术语 +
  法律依据 + 生效区间 + 提前量锚点）。收表原则：只收**法条直接规定期间长度**的期间；
  法院在文书中指定的期间（举证期限）不入表，仍以通知书载明日期为准。
- **删除旧 `LEGAL_PERIODS`**（名称→天数平铺、全库零消费者、无法参与计算），
  **不保留双表**（双表必然再次分叉）。
- 首批 11 条规则，法条与条号已核对现行有效版本：劳动争议调解仲裁法 §48/§49/§50、
  劳动人事争议仲裁办案规则 §31、民事诉讼法 §85（起算与顺延）/§128（答辩期）/
  §171（上诉期）/§250（申请执行期间）、刑事诉讼法 §230。其中「申请执行期间」条号
  由旧写的 §246 更正为 **§250（2023 修正）**。
- **确定性派生**：起算日（次日起算，期间开始的日不计算在内）+ 期间（日/月/年）+
  末日顺延（民诉法 §85），产出 `computeTrace` 人读计算过程（回答「为什么是这天」）。
  节假日表暂为空（只按周末顺延），接入时只需往 `HOLIDAYS` 加日期即可，trace 会记明。
- **多候选不猜**：终局裁决未定性时同时给出「15 日起诉」与「30 日申请撤裁」两条并列
  候选（`ambiguous`），交模型结合案情判断或问律师——定性是判断，不是查表。
- **锚点链补齐**：`LEAD_TIME_RULES` 新增「起诉期届满」（T-10 研读 → T-7 当事人确认 →
  T-5 定稿 → T-3 递交）与「答辩期届满」；动作截止日落在周末时**往前挪**到最近工作日
  （不能把动作留到办不了的一天）。

### 二、登记三件套（新 `src/domains/litigation/period-service.ts`）

- `planPeriodRegistration()` 只读预览；`applyPeriodRegistration()` 一次落三件套：
  **关键日程**（规范术语 + 届满日 + `ruleId`/`baseDate`/`cite`/`computeTrace` 审计字段）
  + **时间轴日程**（触发事实，如「裁判文书送达」status=done，作纪年锚点）
  + **提前量任务链**（任务才有逾期与推送，提示因此逐级精确）。
- 幂等：关键日程按 `ruleId + baseDate` 更新不新增（旧版按 label 去重，措辞一漂移就出两行）；
  事件按标题、任务按「组名+标题」去重。歧义或规则未命中一律**不落库**并说明原因。
- `KeyDate` 增审计字段；`addKeyDate(caseId, label, date, meta?)` 支持派生元数据。
- 新工具 action：`period_rules`（看表）/ `derive_deadline`（只读预览）/
  `register_service`（落三件套）；工具描述内联规则表摘要，模型据此知道表里有什么、
  **不得自行推算日期**。对应 HTTP 路由 `/period-rules`、`/derive-deadline`、`/register-service`。

### 三、修两个接口 bug（登记链路可靠性）

- **`upsert_event` 的 `eventId` 不生效**：agent 工具层 `buildBody` 发 `id`，路由只读
  `b.eventId` → id 落空 → upsert 退化成新建，同一事项出现两条日程，幂等性被破坏。
  改为两个拼写都认（`b.eventId ?? b.id`）。
- **`eventType`/`kind` 不落库**：`/event` 路由压根没把 kind 传给 `upsertItem`，事件类型
  永远为 null，期限汇总只能按 `it.type` 归类 → 上诉期/举证期被标成「开庭」。修法：
  路由落 `kind`；期限引擎（`index.ts`）与推送聚合（`push.ts`）改读 `it.kind` 兜底
  `it.type`；`eventKind()` 对期限类事件返回 `deadline`。

### 四、期限提示

- **逾期任务不再被推送窗口吞掉**：`push.ts` 的 `WINDOW_DAYS=[0,1]` 原先对所有 kind 生效，
  一个 09-24 到期未完成的「递交起诉状」在 09-25 之后就从飞书提醒里消失——最该催的事
  被静默掉。抽出 `selectPushRows()`：逾期任务（`kind==='task' && daysLeft<0`）每日重推，
  日程仍维持 `[0,1]`（日程过期即历史，不产生逾期）。飞书卡片为逾期行加醒目
  「已逾期 N 天」标签，副标题相应调整为「今日与明日到期，及逾期未完成的任务」。

### 五、体检口径（消灭「漏登记却给满分」）

- **同时检查关键日期与时间轴日程**：旧版只遍历 `record.keyDates`，而工具描述明确要求
  「已发生节点只进时间轴、不进关键日程」——按规范做法登记反而在体检里等于没登记，
  本案就是漏登日程却拿到 100 分。
- **术语按程序轨匹配规则表**：旧版硬编码 `['裁判文书送达','上诉期届满']`（诉讼中心词表），
  劳动仲裁案按正确术语登记「起诉期届满」反被判缺失——**等于把管家推向错误的「上诉期」**。
  现在按案件 level 从规则表取术语（劳动仲裁 → 起诉期届满 / 撤销裁决申请期届满）。
- **届满日校验**：届满节点带 `ruleId` 时按该规则复算，与「送达日 + 法定期间 + 顺延」
  不一致即报缺口（写错日期与漏登记同样致命）。
- `case_health` 的进程内与 HTTP 两条路径都会带上时间轴日程参与体检。

### 六、验证

- 新增 `scripts/verify-deadline-rules.mjs`（33 条断言）：规则匹配/歧义、派生计算
  （含 2026-002 案 09-11 → 自然届满 09-26 周六 → 顺延 09-28）、登记三件套与幂等、
  歧义与未命中不落库、体检三项口径、`eventKind` 归类、推送窗口选择、锚点链完整性。
- `node scripts/verify-deadline-rules.mjs` 全绿；其余 verify 脚本无回归
  （`verify-stage-expansion.mjs` 为既有失效脚本：仍在用已废弃的 stageId `trial`，与本次改动无关）。

---

### 备忘 #30：官方右边栏 —— 原生树 + 右键功能 + 案件卷宗 tab

> 本条目经历**两次方向纠正**，最终定稿如下（前两版均已废弃）：
> ① 一开始把 AgentLex 整棵文件树接管官方 `files` 页 → 用户：「不是直接把边栏嵌套在里边」；
> ② 改成只挂右键、卷宗靠「把案件文件夹设为会话工作区」→ 用户：「**原则是不能改工作区啊！！**……我要的是在原生文件树，但是能自动打开案件文件夹，也能选择文件夹，不要原来那套啊」。
> 最终：**官方原生文件树原样保留**；「案件卷宗」以**独立 tab（我们自己的渲染层）**出现，靠**会话绑定/显式请求**自动打开，**绝不触碰会话工作区**。

- **原生树 + 我们的右键菜单**（官方 `files` 页保持原样、不接管、不改写它的 DOM）：`mountNativeTreeContextMenu` 在 `document` capture 阶段代理 `contextmenu`，只认官方锚点（`[data-files-state="tree"]`、`li[data-files-entry][data-files-path]`）。菜单项 —— 文件：插入 `@引用`／用默认应用打开／在 Finder 中显示／复制路径／复制相对路径／重命名／删除；文件夹：插入 `@引用`／新建文件／新建文件夹／在 Finder 中打开／复制路径／复制相对路径／重命名／删除；空白区：新建文件／新建文件夹／复制根路径／在 Finder 中打开／刷新。改动后点官方树自己的刷新控件重列目录。
- **「案件卷宗」独立 tab**（kind `agentlex-case-files`，标题「案件卷宗」）：
  - **自动打开**：会话绑定诉讼案件 / 非诉项目时，右边栏一展开就**静默带上**这个 tab（先记 active，开完 `focus` 回去，不抢官方「文件」页）；观察官方 frame 的 `data-rightbar-collapsed` 判定展开，每个会话只补一次。
  - **选择/定向文件夹**：案件/项目详情页文件夹那行的「在侧边栏打开」把该目录设为 tab 根（**该案是否绑定当前会话都成立**），非诉项目页本轮补上这个入口。
  - **外观与我们自己的右边栏一致**：tab 正文外层补上 `ThemeRuntimeProvider`（上一版漏了这层，落回 vendored 默认皮肤，才出现「套进来就变样 / 背景发黄」）；工具条走 `minimalChrome` —— 只留「搜索 / 切换目录（+ 定向后一个『返回卷宗』）」，去掉「案件·项目」跳转 chip、「回到工作区」以及 DirectoryPanel 自带的「工作区／案件文件夹」根切换。
  - ⚠ 刻意**不给引导入口**：官方默认页按「引导入口数」决议，多注册一个入口会让官方默认页从原生文件树退化成引导罗盘。
- **绝不改会话工作区**（用户红线，已加回归断言锁死）：`caseFolder`/`projectFolder` 这套「把卷宗当会话工作区」的写法**已完整撤销**（`git diff` 为空），launcher 回到模块数据目录。
- **首次打开宽度收窄**：官方默认窗宽 45%（1600px = 720px）。复用官方**拖拽把手**合成 `pointerdown → pointermove → pointerup` 让它的 store 写下 380px。⚠ 坑：把手把位移施加在 store 的**偏好宽度**上，而 `getBoundingClientRect()` 读的是**渲染宽度**——打开有 CSS 过渡，中途读会偏小（实测 440 vs 720）→ 必须等宽度稳定（连续两帧一致）再拖 + 拖后校验重试；另带 `nudge()`，很晚才首次展开也照样收窄（实测 40 秒后打开仍是 380px）。
- **修掉菜单叠加**：会话链接右键菜单原先在原生树上也会弹，与树菜单叠成两层；现让它在 `[data-side="rightbar"] / [data-files-state] / [data-agentlex-tree-menu]` 内直接放行。
- **验证**：`node scripts/verify-official-sidebar-memos.mjs`（含「绝不动会话工作区」回归防线）；`python3 scripts/probe-official-sidebar.py http://127.0.0.1:3081 <token>`（原生树在、我们的树 0 个、右键只出一个菜单、宽度 380px）；端到端实测根菜单**新建文件**落盘并在原生树刷出该行、右键删除后从磁盘消失（测试文件已清理）。

### 备忘 #30 二次反馈：五项修复（切换目录 / 原生预览 / 自适应宽度 / 常驻入口 / 设置适配）

- **① 切换目录没反应** —— 根因：`WorkspacePanel` 把绑定卷宗作为 `caseFolder` 传给 `DirectoryPanel`，而 DirectoryPanel 的 `effectiveRoot = viewMode==='case' && caseFolder ? caseFolder : agentDir` 会**把树根顶回卷宗**，用户选的目录被忽略。修法：精简档（右边栏）**不再传 caseFolder**，树根完全由 `agentDir`（= 我们解析出的 currentRoot）决定。实测：定向到 `docs/` 后树根随即跟随。
- **② 文件用 DSH 原生预览打开** —— 我插件不再自带预览：`DirectoryPanel` 新增 `onOpenFileNative`，文本/图片/富文档/搜索命中四条预览入口全部让位；`WorkspacePanel` 用 `onFilePreviewExternal` 关掉内置弹层，并把该回调指向原生打开；资源地址按官方 `dsh-resource://file/session/<sid>/<path>` 拼装。⚠ 坑：DirectoryPanel 的 `node.path` 是**相对树根**的，直接拼地址会到会话工作区里找同名文件（实测报「File not found」），必须先 `toAbsolute(root, path)`。实测：案件卷宗里点 `案件信息.md` → 右边栏新开原生预览 tab 并渲染出正文。
- **③ 宽度自适应** —— 官方默认 45% 窗宽（1600px = 720px）：看树太宽、看文件太窄。新增 `installAdaptiveRightbarWidth`：**树类 tab（官方 Files / 案件卷宗）→ 380px；预览/编辑类 tab → 视口一半（560–1040px）**；复用官方拖拽把手写宽度（等渲染稳定再拖 + 拖后校验）。用户一旦亲手拖过把手即**交还控制权**。⚠ 坑：会话区的 tab 条也用 `_tabActive` 类，全局查询会读到「Chat」把右边栏误判成预览类撑到半屏 —— 必须**限定在右边栏列内**查询。实测：树 380px ↔ 预览 800px 来回切换正常。
- **④ 卷宗面板关掉后没有入口** —— tab 条上常驻一枚「案件卷宗」按钮（`data-agentlex-case-tab`），一键开回；只**追加**自己的按钮、不改官方 DOM，React 重建 tab 条后由 body 观察者 + 低频兜底自愈。实测：关掉「案件卷宗」→ 点按钮 → 回到 tab 条。
- **⑤ 设置项适配** —— 「工作区右边栏」改名**「右侧文件栏」**（描述：官方右边栏：原生文件树 + 案件卷宗面板）；「侧边栏打开文件/链接」改成**「自动打开案件卷宗」**（新键 `autoOpenCaseTab`，默认 true；旧键 `openReferencesInSidebar` 仅作迁移回退读取，设置页不再写它）。会话内文件链接拦截改由总开关控制（它是右边栏本体能力）。
- **验证**：`node scripts/verify-official-sidebar-memos.mjs` 新增 13 条断言覆盖这五项；Playwright 端到端逐项实测通过。

### 备忘 #30 三次反馈：标题 / md 打不开（真根因）/ 按钮形态

- **① 切换目录后标题不变** —— 根因：标题写死成 `binding?.kind === 'case' ? binding.name : baseName(currentRoot)`，只要会话绑了案件就恒显**案件名**，与当前树根无关。修法：标题跟随**当前根**（根 == 绑定卷宗时用案件名，否则用目录名）。实测：卷宗 → `docs` → 返回卷宗，标题逐次跟随。
  顺带修掉一个连带的：「返回卷宗」原先只切 `rootSource`，但外部**根覆盖**还在（`preferredRoot`），auto 又把根解析回那个目录 —— 现在按钮同时清覆盖。
- **② md 等文件点不开（真根因）** —— 不是原生预览没接上（上一轮已接通，实测能开），而是**我们自己的会话链接拦截把点击吃掉了**：`mountConversationLinkHandler` 在 document capture 阶段把树里的文件名 `案件信息.md` 当成「会话里的文件路径」，`preventDefault + stopPropagation` 后树行自己的打开逻辑根本收不到事件。修法：该拦截器**跳过官方右边栏列（`rightbarCol`）与我们的卷宗面板（`data-agentlex-workspace-root`）内的点击**。实测：真实鼠标点击 md 行 → 右边栏新开原生预览 tab 并渲染正文。
  ⚠ 附带教训：这段「原生树右键菜单」逻辑两次被我做区间替换时误删，导致 `mountNativeTreeContextMenu is not defined` + **插件整包加载失败**。现已**拆成独立模块 `native-tree-menu.ts`**，不再与别的改动共处一文件，并加了断言。
- **③ 「案件卷宗」按钮形态** —— 原先是一枚 4 字文字按钮、夹在 tab 胶囊之间（看着像多了一个 tab）。现改为**28×28 图标按钮**（folder 线性图标 + 悬浮提示「案件卷宗」），放进官方**控件簇 `_stripChrome`**（全屏/折叠按钮那一组），与官方 iconButton 同尺寸同 hover 表现。实测：`28×28`、无文字、位于 `_stripChrome`。
- **验证**：`verify-official-sidebar-memos.mjs` 共 70 条断言全绿（含本轮 7 条）；Playwright 逐项实测：标题跟随、md 真实点击开原生预览、图标按钮位置/尺寸、关 tab 后图标按钮开回、原生树右键菜单仍在。

### 备忘 #30 四次反馈：卷宗树只剩一套右键菜单 + 会话右键加「在侧边栏打开」

- **① 案件卷宗树里冒出两套右键菜单** —— 根因：会话链接右键处理器（`mountConversationLinkContextMenu`）的**点击**拦截早已排除右栏，但**右键**拦截只排了 `[data-side="rightbar"]` 与 `[data-files-state]`；而我们的「案件卷宗」面板（DirectoryPanel）两者都没有 → 它自带的右键菜单与链接菜单同时弹出。修法：右键处理器与点击处理器对齐，**按整个右栏列 `[class*="rightbarCol"]` 排除**，另加 `[data-agentlex-workspace-root]`。实测：卷宗树右键只剩 DirectoryPanel 自带那套（Preview / Quote / Open / …）；官方原生树的菜单不受影响。
- **② 会话右键菜单新增「在侧边栏打开」** —— 原先只有 md 才有「在边栏预览」。现在**任何**路径（文件或目录）都有「在侧边栏打开」，md 额外保留「在边栏预览」。
  并且把它做对：**目录 → 作为卷宗面板的树根；文件 → 树根落到它所在目录 + 把文件送进 DSH 原生预览**（把文件本身当树根会得到一棵空树）。
  另修掉一个路径解析坑：会话正文里常只写裸文件名（`案件信息.md`），按会话工作区解析会指到数据目录（`~/.dsh/agentlex/litigation/案件信息.md`）→ 原生预览报 "File not found"。现在先 `local-check` 原路径，不存在则**在会话绑定的案件/项目卷宗里按文件名查找**，再退回会话工作区。实测：点「在侧边栏打开」→ 卷宗面板定位到 058 卷宗 + 原生预览渲染出 `案件信息.md` 正文。
- **验证**：`verify-official-sidebar-memos.mjs` 全绿（本轮 +6 条断言）；Playwright 实测两处右键各只出一套菜单、会话菜单四项功能、文件正确落到卷宗目录并预览。

### 备忘 #30 五次反馈：合并重复入口 + 打开不再两段式（并补构建防呆）

- **①「在侧边栏打开」与「在边栏预览」是同一件事** —— 直接合并：会话右键菜单现在只有「在侧边栏打开 / 用系统打开 / 复制路径」三项（md 不再单独多一项）。
- **② 打开是两段式（先闪一下卷宗面板，文件才慢一步出来）** —— 根因：上一版为了等「案件卷宗」tab 正文挂载拿到回调，写了 `openCaseTab() → setTimeout(1000) → 打开文件`。现在改成**一步到位**：文件路径直接 `openResource` 打开 DSH 原生预览并聚焦，卷宗面板用 `addCaseTabQuietly()` **静默**补进 tab 条（开完把焦点还回去，不抢）。实测：点击后 **+200ms** 文件预览已是活动 tab 且正文已渲染，没有中间的卷宗面板闪烁。
- **⚠ 构建防呆（本轮真正的坑）** —— 我连着两次用 `pnpm run build | grep ...` 之类的管道，把构建错误吃掉了；`pnpm pack` 随之失败，于是**静默部署了旧 tarball**，用户看到的仍是老行为（这就是「为什么还是一样」的原因）。已新增 `scripts/deploy-test-instance.sh`：构建失败即停并打印日志尾部、确认产物存在、按给定特征串校验（`bash scripts/deploy-test-instance.sh "在侧边栏打开"`）、再打包/部署/重启，最后直接打印带 token 的验收地址。**以后一律用这个脚本部署，不再手工管道。**
- **验证**：`verify-official-sidebar-memos.mjs` 79 条断言全绿（本轮 +4 条：无重复入口、一步到位、静默补 tab、文件落所在目录）；Playwright 实测会话右键三项、+200ms 文件预览已渲染、卷宗树右键仍只一套菜单。

### 备忘 #30 六次反馈：点 md 只开文件 / 两处右键统一 / 首次打开宽度不再闪

- **① 会话里点 md 会「先开卷宗面板、再开 md」** —— 两处原因叠加：
  1. 打开文件前会 `addCaseTabQuietly()` 把卷宗面板补进 tab 条（我上一轮加的），虽然随后切回焦点，但仍会闪一下 → **去掉**，文件路径现在**只开文件预览**（卷宗根仍然记下，用户下次点卷宗 tab 就是对的目录）；
  2. `panel-open` 事件里调了 `refresh()`（无参数会把目标重置成「按当前活动 tab 推断」= 树=窄），而 `panel-open` 与 `reveal-request` 是成对派发的 —— 于是先缩到 380、再撑到 800。改为 **`panel-open` 只 `arm()` 不设目标**。
  3. 另加 `revealInFlight`：reveal 进行中抑制「会话绑定自动带卷宗 tab」，不抢用户的目标。
- **② 原生树右键与卷宗面板右键不一致** —— 真因是**两套来源**：原生树那套是我手写 DOM 的（英文/自研样式），卷宗面板那套是 vendored ContextMenu（走 i18n）。修法：
  - 原生树菜单改用**与卷宗面板完全相同的类名**（`min-w-[160px] rounded-xl border border-[var(--line)] bg-[var(--paper-elevated)] py-1.5 shadow-lg` + `text-sm` + lucide 图标 + 同样的 hover/danger 色），并改成**中文菜单项**（预览/引用/打开/打开所在文件夹/复制文件路径/复制相对路径/重命名/删除 + 文件夹的新建/复制文件夹路径/刷新）；
  - 顺手修掉面板菜单**英文**的根因：vendored i18n 的初始语言取 `navigator.language`（英文环境就出英文，于是同一栏里一中一英）。现在把卷宗面板语言**钉到中文**（AgentLex 业务界面本就是中文产品）。
- **③ 首次打开右边栏先按原生 45% 撑开再缩进** —— 三个真问题：
  1. 早先 `frame` 是用 `handle.parentElement` 推出来的，而**收起态没有把手** → `armInstant()` 直接 return，从未生效；
  2. 官方 `setRightbar` 没有暴露（`binding.actions` 是 dockkit 的 tab 动作，不含它），所以只能在「把手出现」后写 store，中间那一帧必须自己抢：现在**展开前**就把目标宽度写到 frame 的 inline 网格上，且在 `MutationObserver` 的**微任务阶段**（早于本帧绘制）把 React 覆写的值再纠回来；
  3. 事件驱动的 `whenStable` 太脆 → 重写为**逐帧 settle 收敛循环**（有把手就 drag 写 store、没把手就抢 inline；到位即收工、1.2s 保险丝兜底恢复过渡）。
  4. 事件顺序也修了：`panel-open`（只 arm）与 `reveal-request`（带目标宽度）原先顺序不利，现在**先 reveal 再 panel-open**，且 reveal 内**同步**先按「像不像文件」定宽（路径解析是异步的，晚 10–50ms），避免先按树宽收一下；
  5. 活动 tab 感知改用**400ms 轻量轮询**（官方 tab 条增删 tab 时会被整体重建，挂在旧节点上的 MutationObserver 会失效 —— 实测「点文件开了预览 tab、宽度却停在树宽」）；
  6. 收敛完成后加 600ms 冷却（刚打开时官方 tab 条的活动标记可能还没落定，立刻重推会把 800 误判回 380）。
  实测（逐帧采样右列宽）：首开 = `0,0,0,380,380…`（**不再出现 720**）；会话点 md 首开 = `0,0,0,800,800…`（直接就是预览宽）；点文件切预览 / 切回树 = `380 ↔ 800` 自适应。
- **验证**：`verify-official-sidebar-memos.mjs` 全绿（本轮 +12 条断言）；Playwright 逐帧采样、两处右键菜单文案/样式比对、菜单开合均实测。

### 备忘 #30 事故与回退：绝不直接改官方 frame 的网格

- **事故（2026-09-11）**：为消掉「首次打开先按官方 45% 撑开再缩进」那一帧，我在上一轮加了 `paintInline()` —— 把目标宽度**直接写到官方 frame 的 inline `gridTemplateColumns`** 上占位，并在 MutationObserver 的微任务里反复盖回去。问题是：**官方 layout store 并未提交**，于是 frame 上出现了一个官方不知情的第三轨道（例如 800px），中心列被压到最小、右边栏像覆盖层一样压在会话上。用户实测到「打开右边栏直接成了覆盖在会话上的且宽度巨大的边栏」。
- **回退**：`paintInline` 与 observer 里的纠偏**全部删除**。宽度**只能**由官方把手（它自己的 drag 流程）写进官方 store；拿不到把手就放弃本次调整。宁可首帧按官方宽度闪一下，也不越过官方改布局。
  - 新增不变量并锁进断言：`official-sidebar.tsx` 里**不得出现** `gridTemplateColumns =`。
- **保留的**：把官方 `data-rightbar-instant` 打开（官方自己的「禁过渡」属性）→ 我们写宽度时不会被动画播出中间值；逐帧 settle 收敛 + 1.2s 保险丝；活动 tab 感知的 400ms 轮询兜底；收敛后 600ms 冷却。
- **新增**：目标宽度按窗口**实际可给空间**夹取（官方中心列最少留 400px），避免窄窗口下目标永远达不到、settle 白转满保险丝。
- **实测（布局完整性）**：1600 / 1280 / 1100 三种窗口下，frame 三列宽度**恰好等于窗口宽度**（280+940+380 / 280+620+380 / 280+440+380），无溢出、无覆盖，`data-rightbar-collapsed` 状态正确。

### 备忘 #30：侧栏打开的文件 **停靠在右侧面板**（弹窗方案已撤销）

- **需求变更**（2026-09-11）：先要求「以弹窗方式出来」，实现后用户改主意 ——「算了不用弹窗了，还是侧面板吧」。已**完整撤销**浮动面板方案。
- **现状**：文件仍以 **DSH 原生预览**打开，并**停靠在右侧面板**里（官方 tab，非浮动窗）。两条入口一致：会话里的文件链接、以及「案件卷宗」树里点文件。
- **撤销内容**：删除 `openFileAsFloat()` / `defaultFloatRect()` / 控制器上的 `float?()` 声明；不再调用官方 `sidebarRight.float()`。断言同步改成「不许再出现 float 弹窗」。
- **实测**：打开文件后右侧栏 `280 + 520 + 800 = 1600`（会话区让位、不覆盖），浮动弹窗数 **0**，tab 条 `Files / 案件信息.md`，正文正常渲染。
- **验证**：`verify-official-sidebar-memos.mjs` 95 条全绿（含「不再使用官方浮动面板」这条反向断言，防止以后又冒出来）。

### 备忘 #31：案件详情页增加「法官联系电话」

- 字段 `judgePhone` 全程打通：`CaseRecord`（`store/types.ts`）→ `registerCase` 写入（`case-store.ts`）→ agent 工具 schema 与两处字段白名单（`tools.ts`）→ 案件信息.md 模板新增「承办法官 / 法官联系电话」两行（`file-service.ts` + routes/tools 的 ensure 调用点传值）→ vendor `CaseEntry`/`DiskCase`/`normalizeCase` → 案件详情页「案件基本信息」的「承办法官」旁新增可编辑单元格「法官联系电话」（占位「未填写」）。
- **验证**：`node scripts/verify-judge-phone-store.mjs` 在**临时目录**跑真实 store 的 register → read → update（不碰用户卷宗数据），全绿；Playwright 实测案件详情页渲染出「法官联系电话 / 未填写」。

### 备忘 #32：管家按钮会话数不再把已归档会话算进去

- 根因：`AgentSessionButton`（诉讼 `CaseDetailPage` / 非诉 `NonLitigationDetailPage`）的归档集合初值是**空集**，只在**点开按钮时**才去取；于是按钮上的 `(N)` 含已归档会话，点开后 `mySessions` 被重算，数字「立刻掉回」真实值。
- 修法：归档集合改为 `ReadonlySet<string> | null`（null = 未取回），**进页面即预取**（绑定变化、窗口重新聚焦时刷新），取回前不显示数量徽标；计数与下拉列表用同一份过滤结果。取函数经 ref 持有，避免父级内联函数造成的重复请求。归档集合取自 `workspaces.list` 快照（纯内存读，无网络开销）。
- **验证**：Playwright 实测案件 2026-058（2 条绑定会话、其中 1 条已归档）——**点击前**徽标已是 `诉讼管家(1)`，点开后仍为 `(1)`，不再出现「点开就掉数」。

### 前端：只留一套面板 + 深色模式接线（视觉一律不动）

> 说明：本版曾尝试重做三业务模块的卡面/配色/标签体系，**用户看过全部否决，已完整还原到原版观感**。
> 下面只列最终保留的、肉眼看不见的改动。

- **删除被取代的原生重复面板实现**：三个业务模块早已统一挂载原 AgentLex（`vendor/panel-ui`）渲染层，原生那套已无人引用，删除 `task/client/TaskPanel.tsx`、`TaskDetailDrawer.tsx`、`mobile.module.css`、`use-mobile.ts`、`api.ts`、`nonlitigation/client/board.module.css`（含 `api.ts` / `format.ts` / `project-taxonomy.ts`）、`litigation/client/{case-format,case-taxonomy,party}.ts`、`litigation/client/detail/{tasktree,timeline}.module.css`、`skin/client/embed.ts` 及 3 个空目录；5 份完全相同的 `sidebar-entry-core.ts`（168 行/份）合并为 `src/shared/sidebar-entry-core.ts`。三个 `panel.module.css` **保持原样不动**（里面承载着不含类名的全局激活规则，见下方事故记录）。
- **深色模式接线**（浅色下零差异）：三个 `Original*Panel` 原本写死 `data-color-scheme="light"`，改为 `useColorScheme()`（`src/shared/color-scheme.ts`）跟随 DSH 的 `data-ds-dark-theme`（同时观察 `html` 与 `body`）；皮肤侧 `applyLitVars` 同样补上 body 观察，避免深色下 `--lit-*` 仍是浅色导致「深卡片 + 深字」。
- **新增防回归脚本** `scripts/verify-ui-consistency.mjs`：只断言结构与接线（面板激活规则仍在 / 只保留 vendor 一套面板 / 深色接线在位），**不断言任何视觉设计**。`node scripts/verify-ui-consistency.mjs`，1 秒跑完，失败退出码 1。
- ⚠️ **事故记录（务必保留）**：曾按「未引用类名」脚本剪枝三个 `panel.module.css`，把同一文件里**不含类名的全局规则**（`[data-dsh-*-view]{display:none}`、`html[data-dsh-*-active] …{display:block}`、会话列隐藏、`:root` 的 `--lit-*` token 块）当死代码删掉，三个侧栏入口点击毫无反应（面板 `display` 永远 none）。已 `git checkout` 还原；这些文件不再脚本化清理。

## 0.2.10（2026-09-10）

### 适配 DSH 0.1.5-rc.1：会话区 data-slot 变更（conversation → main.conversation）

- **根因**：0.1.5-rc.1 将顶层 `conversation` slot 迁移为 `main.conversation`，slot 渲染器注入的 `data-slot` 从 `"conversation"` 变为 `"main.conversation"`，皮肤 CSS 的 164 处 `[data-slot="conversation"]` 锚点（轮次导航 / 会话排版 / 会话头部 / 行内代码 / 侧栏会话区样式）全部失效，导航条美化等不生效。
- **修复**：全部改为 `:is([data-slot="conversation"], [data-slot="main.conversation"])` 双锚点（含 3 处 JS querySelector），兼容 0.1.3 与 0.1.5；子 slot（`conversation.session` / `conversation.session.header` / `conversation.composer.bar`）data-slot 值不变，未动。
- 已在 3081 测试实例（0.1.5-rc.1）目测验证通过。

## 0.2.9（2026-09-10）

### 期限提醒自包含化（不再依赖 dsh-timer-agent / dsh-im）

- **内置定时器**：每天按配置时间（pushTime，默认 08:30，设置页可改）推送一次「今日 + 明日」到期的日程与任务；删除对 dsh-timer-agent 的依赖（删 syncTimerJob / push-cli.mjs / copy-push-cli.mjs）。
- **固定飞书卡片**：直连飞书 open API 发结构化卡片（加粗标题 + 彩色「今天/明天」text_tag 标签 + 案件名/元信息/详情分层 + 日期副标题 + 来源 note），删除对 dsh-im 的依赖。
- **飞书凭据自包含配置**：设置页「期限提醒」新增「飞书机器人」表单（App ID / App Secret / 接收人 Open ID），写入 `$DSH_HOME/integrations/dsh-feishu/config.json` + `.credentials.yaml`（与每日早报同一套格式）；secret 只写不读回。新用户无需安装 dsh-im。
- **推送内容修正**：案件名按 ownerId 从 case/project-registry 补全（items ownerName 大量缺失）、detail 完整展示时间地点、按日期+时间排序。
- **去重按推送日**：台账只认今天的记录，次日 8:30 重新推送窗口内期限；手动「立即执行一次」force 绕过台账推全部（自动=去重，手动=全量）。
- **设置项归类**：期限提醒设置并入「日程与提醒」分区（PushSettings 直接渲染进 settings-section.tsx，删除独立 workbench item 与 workbench-slot.ts）。
- 卡片文案统一为「重要日程与任务提醒」。

## 0.2.8（2026-09-09）

### 融合 dsh-ui-harmonizer 设计：圆角卡片 + 会话页融合设计 + 段距调大

#### 圆角卡片（设置项 centerCard，默认关）

- 对话区域显示为左上圆角卡片（附投影），随侧栏宽度/详情列自适应（ResizeObserver 几何跟踪）。
- 分面绘制模型：会话 header（z-21）画卡片顶边（inset hairline + 18px 左上圆角），
  overlay 透明盒子只投 `--dsw-shadow-lv3` 阴影（含左侧溢出到侧栏的投影），零像素分割、无双重描边。
- 实现：`src/domains/skin/client/center-card.tsx`（`mountCenterCard` 手动挂 body 盒子 +
  ResizeObserver；因 0.1.5-alpha.1 slots 包 SlotMap 无 `shell.overlay` 槽，不用槽方案）。
- 独立类名 `html.agentlex-center-card-on`，与 dsh-ui-harmonizer 的 `enhc-center-card-on` 互不干扰。

#### 会话页融合设计（设置项 conversationHeader，默认开）

- header 单行化：会话/轨迹切换 tab 行搬进标题行（`_titleCluster`），header 折叠成一行；
  去官方分隔线与伪元素装饰，不透明表面 + z-21 抬升。
- tabs 胶囊化：28px 胶囊（radius 14px），激活态品牌蓝底白字（`#fff`，暗色主题下不黑字）。
- 实现：`src/domains/skin/client/conversation-header.ts`（`CONVERSATION_HEADER_CSS` +
  `mountConversationHeader` tabs 重定位，幂等检查与 harmonizer 并存不重复插入）。
- 锚点全部类名后缀匹配（`_titleCluster`/`_headerActions`/`_tabs`）+ data-slot，0.1.5 的
  `wSkVaW_*` 类名实测有效；不设 header `margin-right`（那是 harmonizer 给 better-sidebar
  toggle cluster 留位，本套件不依赖）。

#### 会话排版段距调大（备忘 #22）

- 排版增强段距：`p` 24→32px、`p+p` 28→36px、`ul/ol` 20→28px、`li+li` 10→12px（固定 px 不随字号缩水）。

#### 案件看板位置修复（备忘 #23）

- 诉讼页「案件看板」（CaseBoard 数据看板：新收/标的/收费/在办/逾期/类型分布）原渲染在
  案件卡片网格**下方**，改为渲染在工具栏下方、卡片网格**上方**——先看总览再看明细。
- 改动：`vendor/panel-ui/renderer/components/agentlex/CaseDashboard.tsx`（CaseBoard 块从
  卡片网格后移到工具栏与卡片网格之间）。

#### 紧急日程弹窗（范围可切换：未来 7 天 / 一个月 / 全部）
- 诉讼页统计区「紧急日程」按钮点击改为**弹窗**展示重要时间节点（日期 + 倒计时 + 日程类型 + 案件名），
  不再直接打开任务面板；弹窗内注释「默认显示未来 7 天的重要时间节点，可切换查看范围」。
- 弹窗内范围切换：**未来 7 天**（5 条）/ **未来一个月**（10 条）/ **全部**（不限）；按钮角标计数固定为未来 7 天。
- 点击日程条目**跳转该案案件详情**（`onOpenCase`），弹窗自动关闭；支持 backdrop/关闭按钮/Cmd+W 关闭。
- 改动：`vendor/panel-ui/renderer/components/agentlex/CaseDashboard.tsx`（urgentRange state +
  urgentWeekCount 角标 + OverlayBackdrop 弹窗）、`src/domains/litigation/client/locales.ts`。

#### 日程同步 Apple 日历（设置项 calendarSyncEnabled，默认关）

- **所有有日期的日程**（诉讼/非诉/独立的事件与任务）建立时自动写入 Apple 日历（macOS），iCloud 同步到 iPhone。
- 机制（参考 smart-calendar）：osascript 直接调用 Apple Calendar 创建事件，纯 Node child_process + AppleScript，零第三方依赖。
- 统一触发：item-store 层对「有 date 的 event/task」广播 `agentlex:calendar-sync`（建立/更新）与 `agentlex:calendar-sync-delete`（删除），litigation 域监听执行——诉讼/非诉/独立三条创建路径自动覆盖，无日期任务与子项不触发。
- 幂等：itemId → Apple 事件 uid 映射存 `$DSH_HOME/agentlex/calendar-sync-map.json`，事件更新时按 uid 更新（不重复创建），删除时按 uid 删除；AppleScript 的 uid 查询必须指定日历（全局查询失败）。
- 兜底：Calendar 未运行（-600）时自动 `open -a Calendar` 拉起重试；首次调用需在 系统设置 → 隐私与安全性 → 自动化 授权。
- 目标日历名可配置（默认「个人」）；设置页「功能模块」区诉讼案件子项开关。
- **同步范围可配置**：主开关「日程同步 Apple 日历」+ 两个子开关「同步事件」（默认开）/「同步带日期任务」（默认关），按 type 过滤（事件走 calendarSyncEvents、任务走 calendarSyncTasks）。
- 改动：`src/domains/calendar-sync/index.ts`（新）、`src/domains/item/store/item-store.ts`（广播）、`src/domains/litigation/index.ts`（监听 + Config）、`settings-section.tsx`（开关）。

#### 验证

- 3081 测试实例（0.1.5-alpha.1）实测：host API 返回新字段、设置页开关可操作、
  header 样式生效（borderBottom 0 / padding 12px 20px / z-21）、圆角卡片盒子几何正确
  （56px/700px/468px/z-20）、开关关闭干净卸载可逆、段距新值注入生效。
- 0.1.5 适配性核对：新代码全用既有模式 + 纯 DOM，无 0.1.5 不兼容 API。

## 0.2.7（2026-09-08）

### DSH 0.1.3-alpha.2 适配 + agent-preset persona 字段修复

#### agent-preset persona 字段修复（text → prefix）

- **`dsh-persona` 在 DSH 0.1.3-alpha.2 把配置字段从 `text` 改名为 `prefix`（必填）**，
  插件自带 preset 模板 `presets/*/agent.cordis.yml` 未跟上，导致诉讼管家/非诉管家
  preset 装配报 `$.prefix missing required value`。已把两个模板的 persona 配置
  `config.text` 改为 `config.prefix`；插件 apply 同步 preset 时自动带出修复。
- 验证：用 0.1.3-alpha.2 的 `dsh-persona` `Config` schema 校验——`prefix` 配置通过、
  `text` 配置报 `$.prefix missing required value`（精确复现原报错）；3081 测试实例
  （dsh-latest 0.1.3-alpha.2 + ~/.dsh-ls-test）插件宿主 API 200、preset 同步为 `prefix`。

#### DSH 客户端运行时拆分适配（dsh-client-runtime 退役）

- **`@deepseek-ai/dsh-client-runtime` 在 DSH 0.1.3-alpha.2 拆销**（无该版本发布），其
  类型与能力迁往独立包。本插件 18 处 `dsh-client-runtime/client` 类型导入全部迁移：
  - `ClientContext` → `Context as ClientContext` 改自 `@deepseek-ai/cordis`；
  - `ISessions` → `@deepseek-ai/dsh-api-session-controller/client`；
  - `IWorkspaces` → 由 `@deepseek-ai/dsh-api-workspace-controller/client` 提供，但该接口
    **不再含 `pickDirectory()`**（迁至 `ctx.uiWorkspace.pickDirectory()`），目录选择改走
    `dsh-client-ui-workspace` 的 `uiWorkspace` 服务（设置页数据目录选择 + 案件/项目文件夹
    选择两处同步适配，含 `ctx.get('uiWorkspace')` 惰性解析回退）；
  - `SettingsScope` → `@deepseek-ai/dsh-settings`。
- **依赖版本**：11 个 `@deepseek-ai/dsh-*` 依赖从 `0.1.1-rc.2` 升至 `0.1.3-alpha.2`
  （与 dsh-latest 官方最新 alpha 对齐），新增 `@deepseek-ai/dsh-api-session-controller`、
  `@deepseek-ai/dsh-api-workspace-controller`、`@deepseek-ai/dsh-util-values`；
  移除 `@deepseek-ai/dsh-client-runtime`；`dsh-mcp-client` peer/dep 升 `^0.1.3-alpha.2`。
- **`JsonValue`** 从 `@deepseek-ai/dsh-tools` 迁至 `@deepseek-ai/dsh-util-values`（memo
  域工具返回类型随之改源）。
- **`dsh.client.inject` 精简**：移除已退役的 `@deepseek-ai/dsh-client-runtime`，保留其余
  client runtime 包；`tsdown.config.ts` 的 `CLIENT_EXTERNALS` 同步替换为新的控制器子路径。
- 运行时兼容性已逐一核对：`sessions`/`workspaces`/`uiWorkspace`/`connection`/
  `inputTriggers`/`theme`/`settingsScope`/`locale`/`slots` 在 0.1.3-alpha.2 客户端 Context
  上均仍提供；`defineTool`、`settingsScope.bind`、`ISessions.list` 契约未变。
- **验证**：`tsc -p tsconfig.build.json`（宿主）+ `tsdown`（client bundle）构建通过，产出
  `lib/index.js` 与 `client/client.js`。运行时冒烟需在隔离 profile（agentlex-ls-test，
  端口 3081，需 0.1.3-alpha.2 DSH）回归，经用户确认后再 commit/push。

## 0.2.6（2026-09-08）

### 民商一审阶段对齐 + 事件纪年规则 + 状态变更三态展开（confirm/agent/off）

- **民商一审阶段模型按实务对齐**（user 逐条校正）：
  - 阶段流：收案 → 诉前准备 → 立案中 → 庭前准备 → 庭后管理 → 上诉期；
  - 收案：核查利益冲突 / **初步研判诉讼可行性并确定诉讼方案**（新增）/ 签订委托代理合同 / 风险告知与收费确认；
  - 诉前准备（立案前材料准备）：梳理案情并核查时效与管辖 / 起草起诉状 / 整理证据材料并编制证据清单；
  - 立案中（用诉前备好材料申请立案）：提交网上立案申请 / 跟进立案审查结果；
  - 庭前准备：**准备答辩状**（原「提交答辩状」，不预设提交对象；删除「查阅对方答辩状」）/ 答辩·举证·保全·庭审准备；
  - 庭后管理：「领取裁判文书」→「**确认裁判文书**」；
  - 上诉期（独立阶段）：分析判决并出具上诉研判意见 / 确认当事人上诉意向 / 起草·提交上诉状（条件）。
- **事件「是否随状态切换自动落盘」规则（`EventTemplate.auto`）**：只有日期能自主确定的事件
  （收案、立案、执行立案）随状态/建案自动落盘；日期依赖外部信息（**开庭需传票、答辩期/举证期
  需送达日/举证通知书、裁判文书送达/上诉期届满需送达回执**）一律**不自动落盘**，由管家收到
  对应文书后手动 `upsert_event` 登记（传票三件套流程）。开庭/出庭等庭审行为归入「开庭」旁路
  阶段的子任务（核对原件、举证质证、签庭审笔录）。
- **立案时间轴事件联动**（立案中→庭前准备 = 已立案）：进入庭前准备自动落「立案」事件；
  无受理通知→立案日期=进入阶段日期；已有/后续补录受理通知→以受理通知日期为准并修正立案日期。
- **事件纪年·头尾补齐**：事件词表新增 `engagement`（收案）/ `close`（结案）/ `archive`（归档）；
  建案自动落「收案」（原「收案/委托」）事件（kind=engagement，status=done）；
  `Item` 补回 `kind` 字段（0.2.2 并库时事件类型被硬编码的信息缺口修复）。
- **状态变更三态展开**：`expandOnStatus`（case 级，默认 confirm）——confirm（改状态后挂起
  `pendingExpand`，确认后再展开）/ agent（交管家按纪律自主处理）/ off（不展开）。所有改状态
  入口（工具 `update_case`、路由 `update-case` + legacy `/api/agentlex/update-case`，**UI 详情页
  手动改同样触发**）统一经 `handleStatusTransition`；`resolve_pending_expand`
  （expand 落任务+事件 / ignore 仅清除）收尾；读侧透出 `pendingExpand` 兜底。
- **UI 确认弹窗**（`PendingExpandBar` 由顶部条改为 modal）：改状态后弹出「状态已推进，是否展开
  阶段任务？」，[展开] / [忽略]；详情页视图挂当前案件、诉讼面板挂全部，监听
  `agentlex:registry-changed` 实时刷新。
- 工具 `eventType` 放开为自由词表；新增 `resolve_pending_expand` action；DESCRIPTION 补
  「事件纪年」「状态变更→阶段展开三态」纪律。

## 0.2.5（2026-09-07）

### 备忘录 #20–#21（独立任务修复 + 案件卡片排序 + 详情页实时联动 + 任务表单布局）

- **#20 ① 独立任务勾选完成方框不可用**：`updateStandaloneTask` 双写
  （standalone-tasks.json + items.json）并透传 status，忽略新建任务不在
  standalone-tasks.json 的 not found 错误（items.json 为真相源）；
  `/api/agentlex/read` 的 standaloneTasks 聚合 items.json 独立任务
  （ownerId 空 + ownerType standalone），新建独立任务不再不显示。
- **#20 ② 详情页自定义更改不实时更新**：CaseDetailPage `updateParty` 在我方
  当事人角色变化时同步推导 `ourSide`，「我方/对方」分组与诉讼地位标签实时更新；
  `setOurParty` 复用公共 `ourSideOfRole`，消除重复逻辑。
- **#21 新建任务后案件卡片排序不变**：litigation 路由（task/event/delete/toggle）
  与 task 域写穿路径（/api/agentlex-task/task、delete-task）增删改后 bump
  案件/项目 `updatedAt`，卡片按「最近更新」置顶。
- **布局**：详情页任务树溢出菜单 date/time 横排溢出 → 改竖排各占整行。

## 0.2.4（2026-09-05）

### 阶段状态按修正稿对齐 + 管家自适应升级 + 备忘录 #14–#19

- **状态标签全面对齐修正稿 docx 六套**（GUI 与服务端两处数据源同步）：
  - 民商一审：收案 → 诉前准备 → 立案中 → 庭前准备（含答辩/举证/开庭） → 庭后管理（含裁判送达） → 上诉期 → 二审中 → 已结案；
  - 民商二审：收案 → 诉前准备 → 上诉立案 → 庭前准备 → 庭后管理 → 已结案；
  - 执行：收案 → 立案 → 执行中 → 终本 → 恢复执行 → 已结案；
  - 再审 / 劳动仲裁（含起诉期）/ 商事仲裁（含组庭答辩）/ 刑事 均按修正稿独立成轨。
  一审不再有独立「待开庭/执行中」档（庭前准备含开庭、执行走执行轨）；二审不再有
  「二审审理/二审裁判」档。存量旧档位经 `normalizeStatusId` 自动归并（待开庭→庭前准备、
  审查中/二审审理→二审庭前/庭后、财产查控/处置/分配→执行中），存量案件不掉状态。
- **按案件自适应选轨与裁任务**：展开/体检按 案件 level（选轨）→ status（选阶段）
  → type + ourSide（裁任务）三级自适应。任务模板新增 `side`（原告/被告侧）与 `appliesTo`
  （案件类型）。一审模板按 docx 合并：开庭动作并入「庭前准备」组、裁判送达动作并入
  「庭后管理」组，`stageId` 参数可空（省略=自动展开当前阶段）。
- **备忘录 #14 审级历程缺信息**：register_case 建案即自动生成首个审级节点（原来不建 →
  面板常空）；节点回填 案号/法院/法官/立案日期 + **双方**当事人（原告/被告都从 parties
  抽取，不再只填我方一侧）；update_case 切审级追加节点同样双方齐全。
- **备忘录 #15 读取纪律省 token**：persona 新增——建案/补信息优先只读 案件信息.md，
  确需文书只读相关一份，不读证据册/扫描整册/视频音频/超大型文件，先 folder-search 定位。
- **备忘录 #16 任务面板「含已完成」默认关闭**：TaskManager 默认隐藏已完成，聚焦待办。
- **备忘录 #17 案由体系按 2026 案由规定重写**：CASE_CAUSES 按《民事案件案由规定》
  （2026-01-01 施行版）覆盖高频案由——民商含合同/公司/物权/侵权/婚姻家事等细分与新增
  数据/个人信息/网络虚拟财产纠纷；刑事按罪名、劳动含新就业形态用工、知产含数据权益等。
- **备忘录 #18 执行轨 A/B 双视角**：我方=申请执行人 展开申请/查控/回款/恢复；我方=被执行人
  展开 应对执行通知/核对执行金额/应对查封/执行异议/协商和解/终本后解除限高失信——不再照搬
  申请执行模板。
- **备忘录 #19 管家主动建任务**：register_case 响应内联返回 `nextStage`（当前阶段任务清单
  预览+提示）；persona 建案节硬规则——登记后立即 apply_stage_template 铺当前阶段任务并汇报，
  不等用户提醒。
- **GUI 状态数据源（vendor panel-ui）**：caseStatus.ts 阶梯与 shared playbook 同步 docx 档位
  + 存量归并；CaseDashboard 状态筛选菜单改为按审级联动显示完整阶梯（不再硬编码 5 档）。
- **测试**：新增 verify-adaptive-stages / verify-e2e-workflow / verify-exec-side /
  verify-instance-node；verify-optional-tasks / verify-seed-sync / verify-case-health /
  verify-owner-type 更新到 docx 语义；全量 14 个 verify 脚本通过。

## 0.2.3（2026-09-05）

### 备忘录 #10–#13（管家阶段智能 + 详情页精简 + 任务联动 + 案件记忆文件）

- **#10 任务模板去噪 + 管家阶段判定修复**：模板层把「收到触发才做的事」从固定
  任务改为 **optional 条件任务**——立案阶段删掉「计算并缴纳诉讼费」「领取受理
  通知书与举证通知书」两条噪音（缴费改为收到缴费通知后按需建；受理/举证通知书
  大多电子送达，改为「登记举证期限与开庭安排」，把举证期限落成关键日期而非
  「领取」任务）；庭后管理「分析上诉可行性/确认当事人上诉意向/提交上诉状」全部
  改为 optional，只有裁判对我方不利、确需评估上诉时才用 `only` 点名展开——我方
  全胜或调解结案的案件不再自动铺「上诉三件套」。stage-expansion 默认展开跳过
  optional（only 点名才建），预览同样过滤。**阶段判定**：把散落在「未分组」/自建
  组但 templateTitle 属本阶段模板的任务计入本阶段（管家直写 upsert_task 不再被
  误判成「阶段为空」而反复建议展开当前阶段）；case_health 阶段进度与建议共用
  同一判定。实测 2026-010：立案组 5/5 完成 → 正确建议展开「一审 · 庭前准备」。
  persona / 工具描述 / LITIGATION_GUIDANCE 同步「条件任务 + 电子送达 + 不铺上诉」
  指引；TASK_VERBS 增补「登记」。
- **#11 案件详情页概述精简**：右栏「案件概述」长文本默认折叠 3 行（line-clamp +
  内联 WebkitLineClamp 双保险），「展开全文/收起」切换，hover 露「编辑」。
- **#12 逾期/待办/紧急日程点击关联任务模块**：CaseDashboard（诉讼 + 非诉）顶部
  「N 项逾期 / N 项待办 / N 紧急日程」统计按钮原 onClick=onOpenCalendar 空实现
  → 现派发 `agentlex:open-task-panel`，任务管理 mount 监听后打开任务面板（面板
  互斥激活由既有 data-attr/CSS 保证），点击有实际反应。
- **#13 案件文件夹 案件信息.md 记忆文件**：file-service 增 writeTextFile（safeResolve
  约束 + 自动建父目录）与 readCaseInfoFile / ensureCaseInfoFile（兼容存量
  「案件信息.md」「案卷信息.md」两种叫法，新建统一「案件信息.md」并按登记信息
  生成骨架模板）；新增 `/api/agentlex-case/file-write` 与 `/api/agentlex-case/case-info`
  路由（read/ensure，caseId 自动解析 folder 或显式 path）；litigation 工具新增
  `case_info` action；persona「案件记忆文件」章节 + 工具描述 + LITIGATION_GUIDANCE
  指引管家：处理案件前先 case_info 读、没有则 ensure、有新进展用 file-write 同步
  补写。
- 验证：新增 scripts/verify-case-info.mjs、scripts/verify-optional-tasks.mjs 全过；
  既有 9 个 verify 脚本回归全过；3081 实测 case-health（2026-010 阶段推进建议）、
  case-info read/ensure、file-write E2E 通过。

## 0.2.2（2026-09-04）

### 备忘录新问题 5 项 + 字体（#6–#9 + 重复编号防护 + 卡片编号字体）

- **#6 新建案件拆双按钮**：表单按钮由单一「注册案件」改为「智能注册」（落库后跳
  agent 会话，由 agent 按 SOP 补全法院/法官/标的额等）与「普通注册」（仅落库、
  不跳会话，供纯手动登记）。CaseManager 新增 handleCaseSubmitPlain 分支，共用
  buildCaseEntry 纯函数；NewCaseModal 增加 onSubmitPlain prop 与双提交按钮。
- **#7 任务面板「全部」等数字基数 = 待办**：hero 时间排「全部 N」改为只计未完成
  任务（status ≠ done），不再把已完成混入待办基数。
- **#8 新建案件编号不被自动生成覆盖 + 重复编号防护**：NewCaseModal 之前每次打开/
  现有案件变化都会用 generateCaseId 重置编号 → 用户手填后也被改成自动号。现加
  caseIdTouchedRef 守卫：用户编辑过编号就不再自动分配（关闭重开才复位），自动
  生成仅在编号为空时。**重复编号绝不覆盖数据**：编号输入框下方即时红字提醒（已被
  哪个案件占用）、冲突时提交按钮禁用；`useAgentLex.addCase` 移除「冲突时静默回落
  update-case」的危险逻辑，改为一律抛错提示换号（服务端 register 冲突同样拦截），
  弹窗保持打开展示错误。
- **#9 日历点日弹窗点击外部自动关闭**：TaskManager 增加 document pointerdown 捕获
  ——弹层打开后点弹层外任意处（天格按钮除外）自动关闭，不再只能点 X。天格加
  `data-calday` 标记防误关。修复任务面板白屏：TaskManager 新用 useEffect 但 import
  遗漏 → 运行时 ReferenceError，补上 `useEffect` import。
- **案件卡片/详情页编号字体改微软雅黑**：案件总览卡片左轨编号（年份+序号）与案件
  详情页大标题编号由等宽 font-mono 改为微软雅黑（内联 fontFamily 保证生效）。

### 存储：task-groups.json 退役，并入 items.json（单文件单源）

- `items.json` 文档扩为 `{ groups: [...], items: [...] }`：任务组（阶段）壳与
  任务/事件正文同文件存储，磁盘上不再有第二套任务数据文件。
- 启动自动迁移旧 `task-groups.json` → `items.json.groups`（按 id 去重、已存在优先，
  补 ownerType），成功后旧文件改名 `.legacy` 退役。
- 读入兼容：旧 items.json（只有 items、无 groups 键）读写自动归一化，升级不断档。

### 老数据彻底下岗：一次性并库迁移（启动自动，磁盘标记只跑一次）

- `merge-legacy.ts`（诉讼）+ `merge-legacy.ts`（非诉）：把 case-registry 每案
  残留的 taskGroups 镜像（组 + 任务正文，含 deadline/time/subtasks/checklist/
  keyDateId）与 case-timeline.json 旧事件并入 items（按 id 去重、只补不覆盖，
  零丢失）。
- 迁移成功后剥离 registry 每案的 taskGroups（registry 只留案件元信息 + keyDates），
  case-timeline.json 改名 `.legacy` 退役。
- 迁移前先做数据快照（~/.dsh/agentlex-backups/），失败仅告警不致命、可重试。

### 读侧统一（不再从 registry taskGroups 计数/判存在）

- `/api/agentlex/read`（suite）、`/read-case`、legacy `/read-case`、`get_case`：
  任务组一律从 items 实时聚合（含未分组兜底，组行 name+title 双写兼容 health 与旧 GUI）。
- `case_health` / `stage_suggestions` / `update_case` 同回合建议：先重建 items 任务
  视图再计算 → **修复「展开任务成功但体检阶段任务数=0、反复建议展开当前阶段」**。
- `planStageExpansion` 已存在/已展开判断改读 items（幂等判断与写路径同源）。

### 写侧统一（全部落 items）

- litigation 原生路由 `/group /delete-group /reorder-groups /move-task /subtask
  /checklist /check` 的 itemStore 分支补全；`/set-task-keydate` 任务本体写 items、
  keyDates（案件字段）仍归 case-store 维护、item 记 keyDateId 链接。
- legacy-compat GUI 写路由（诉讼 + 非诉）：组/任务/子任务/检查项增删改、
  移动、排序全部改 itemStore → **修复 GUI 勾子任务/检查项写回旧库再分裂**；
  时间轴事件 add/update/delete/toggle 也改 items。
- 非诉原生路由同款 items 化（group/reorder/task/move/subtask/check/add-checklist/
  delete-checklist/health/stage）。
- 任务域写穿 `/api/agentlex-task/task`（source=litigation/nonlitigation）改
  upsertItem（items），`delete-task` 同步按 source 走 items 删除 → 任务面板勾选
  状态/编辑真正落到统一事项。
- 导入工具（AgentLex 迁移）：案件任务搬入 items（不再写 registry taskGroups），
  事件照旧入 items。

### 其他

- 工具/路由任务 upsert 补 groupName/templateTitle 溯源（幂等展开依据完整）。
- deleteGroup 一并清理组内任务（0.2.2 store 语义），删组不留孤儿。
- 验证：新增 `scripts/verify-unified-022.mjs`（并库/单文件/退役/展开→体检全链路），
  全量既有 verify 脚本回归通过；真实 live 数据克隆演练通过（2026-015 展开后
  体检阶段任务数=5、dryRun 正确跳过已存在 5 条）。

---
## 0.2.1（2026-09-04）

0.2.0 统一事项模型的收尾修复批次（备忘录 5 项 + 分叉根治 + 当事人模型重构）。

### 当事人「我方」模型重构（多次返工后定稿）

- **「我方」= 律所实际代理的具体当事人主体**（可多人），绝不由 ourSide（程序地位/
  原告系·被告系）推断；同侧多个主体（如劳动仲裁多个被申请人）只有显式标记的才是
  我方。数据字段：`parties.ourClientName` + `details[].ourClient: true`。
- **服务端 party-vocab.ts**：规范角色词表（含序数变体 canonical 识别）、写入时同名
  主体去重合并（role 并集进 roles[]，不重复列当事人）、ourSide 中文化归一。
- **详情页**：当事人信息右上角一个紧凑下拉选我方（选项=下方当事人，角色·名字）；
  行内 myClient 高亮「我方」；顶部原「我方诉讼地位」下拉移除。
- **新建案件**：废弃孤立「我方立场」下拉 →「我方当事人/对方当事人」两组动态行
  （角色下拉含序数变体 + 姓名，可增删）；我方组填的人自动 ourClient:true，ourSide
  由我方首行角色自动推导。
- **修复浏览器端丢标记**：useAgentLex normalizeParties 此前丢弃 ourClient/ourClientName
  → UI 永远拿不到我方指认（"一个我方都没有"）；已透传并补类型。
- **修复读取重复补行**：normalizeParties 的 legacy auto-populate 此前用精确字符串
  判定，把「申请人/第一被申请人」误判为缺原告/被告而补行 → 003 变 5 行；改为
  details 非空不补 + canonical 侧判定 + 顿号串（多人旧写法）不补。
- 卡片/详情「我方·对方」按阵营展示（我方多人逐行列出），角色编辑下拉固定规范词表。

### 备忘录其余项

- 审级自动追加节点回填案件已有信息（caseNo/court/judge/filedAt/我方当事人）。
- 推送设置模板预览改中性示例（去掉真实案号/当事人）；push 运行时实时解析投递渠道，
  不再因配置缺 channel 而把飞书走成普通文字。
- 内置 seed 演示减为诉讼/非诉各 2 个 + 磁盘播种标记（删光演示重启不复活）。
- 删除案件/项目级联清理 items/task-groups/legacy timeline/schedules（删除彻底）。
- 任务管理 hero「今日日程」→「今日事项」（事件 + 到期任务合并展示）。

### 统一事项模型收尾（split-brain 根治）

- 读路径 / 检查项 / 子任务 / 任务组 / 事件 toggle-delete 全部切 items.json，与写
  路径同源（list_events/deadlines/upsert_check/upsert_subtask/delete_event…）；
- items ownerType（litigation/nonlitigation/standalone）区分同号案件/项目，避免
  诉讼 2026-001 与非诉 2026-001 事项互串（suite 聚合按 ownerType 归属）。

---
## 0.2.0（2026-09-04）

### P0 · 统一事项模型重构（事件/任务统一为一个 Item）

彻底重构「关键日程 / 时间轴 / 任务」三个概念，统一为「事项 Item」模型：

- **一个事项一次登记，type 自动分流**：Item 有 `type: event/task/both`，登记一次
  自动分流到日程/时间轴（event/both）与任务树（task/both）。纯事件（立案）只进
  日程/时间轴，纯任务（起草起诉状）只进任务树，双重事项（开庭）两者都进。
- **新增统一事项域 `src/domains/item/`**：item store（items.json 扁平列表）+
  task-groups store + REST 路由 `/api/agentlex-item/*`。
- **数据源统一**：`/api/agentlex/read` 聚合、`/api/agentlex-task/unified` 聚合、
  期限推送 `collectAllDeadlines` 全部改为从 items.json 生成（替代从 case-timeline
  + case-registry taskGroups + standalone-tasks 三源读取）。
- **写路径统一**：useAgentLex 的 addTask/updateTask/deleteTask、addTimelineEvent/
  updateTimelineEvent/deleteTimelineEvent、addStandaloneTask/updateStandaloneTask、
  addTaskGroup/updateTaskGroup/deleteTaskGroup 全部重定向到 items.json；诉讼/非诉
  管家 upsert_event/apply_stage_template/task 路由改写 items。
- **登记入口统一**：TaskManager（类型选择 任务/事件/事件+任务）、CaseDetailPage
  新建事件、备忘任务 tab（MemoTaskTab，类型选择）→ 写统一事项。
- **推送去重**：both 事项在同一 deadline 只推一次（作为事件），不再重复。
- **修复（3081 实测）**：
  - upsert_event/apply_stage_template 写 items.json，时间轴/任务树数据源一致
  - upsert_task 透传 status（todo→pending/doing→doing/done→done）
  - 审级历程生成 instances（level 有值时生成 [{level,status}]），面板不恒为空
  - 审级历程「当前」标记 bug（reverse 后 i===arr.length-1 → i===0）
  - case_health ourSide 校验兼容 parties.ourSide
  - update_case 设 level 自动同步 instances（幂等），管家审级敏感
- 说明：本机现有数据已备份重建，本版为新模型设计，不含旧数据迁移。

## 0.1.26（2026-09-03）

### P0 · 三模块时间体系补全（统一 time 字段）

- **任务管理面板日历**：任务条目在日历里也能显示具体时间（此前只显示事件/关键日程
  的时间，任务漏传 time）。
- **诉讼/非诉模块任务条目**（CaseTaskTree）：任务行显示「截止日期 + 具体时间」；
  溢出菜单的截止日期旁新增「时间」输入框，可设置 time（HH:mm）。诉讼与非诉共用
  该组件，一处修改两模块同时生效。
- **诉讼管家 / 非诉管家工具**：`upsert_task` 增加 `time` 参数（HH:mm，与 deadline
  分开存），agent 能感知并写入任务的具体时间；host 侧透传到 task store。

## 0.1.25（2026-09-03）

### P0 · 修复期限推送独立任务不显示具体时间

- **修复**：期限推送（重要日程提醒）聚合独立任务时漏读 `task.time` 字段，导致
  独立任务即便设了具体时间也不显示（只有诉讼开庭等带 timeline time 的才显示）。
  现统一为 `timePart(deadline) ?? task.time ?? extractTimeFromDetail(detail)`，
  与诉讼/非诉任务一致。三个模块（诉讼/非诉/独立任务）的时间体系统一：deadline
  只存纯日期，具体时间存 `time` 字段（HH:mm），兜底从 detail 提取。

## 0.1.24（2026-09-03）

### P0 · 备忘录入口快速新增任务 + 任务时间字段 + 多项修复

- **备忘录面板新增「任务」tab（#6）**：备忘录面板顶部新增「备忘录 / 任务」两个
  并列大 tab，点「任务」可快速新增 **临时 / 诉讼 / 非诉**三类任务；诉讼可关联
  案件、非诉可关联项目（下拉带编号），支持设置子项、截止日、具体时间、优先级。
  任务写穿到对应案件/项目 taskGroups，与既有任务面板数据互通。
- **任务新增独立的「时间」字段**：`deadline` 只存纯日期（既有约定），新增
  `time` 字段（HH:mm）单独存具体时间。任务管理面板新建行、任务详情（移动端
  抽屉）、备忘录「任务」tab 三处统一提供**日期 + 时间**输入；任务列表与期限
  推送统一显示具体时间。
- **修复诉讼任务写穿新建报错**：统一写穿路由 `/api/agentlex-task/task` 此前对
  litigation/nonlitigation 强校验 `id`，导致新建任务报 `source write-through
  requires sourceId/groupId/id`。现 `id` 可缺省（缺省=新建，由来源 store 生成 id）。
- **修复诉讼案件状态标签（#5）**：`normalizeStatus` 此前未带审级（level），
  二审/执行案的状态被按一审套误归一（如「上诉立案」被改成「庭前准备」，且
  用户改完状态一刷新又变回去）。现按审级分套归一，并修正「立案/诉前」等
  自由文本到规范 id 的映射。
- **修复备忘按钮在 Chrome 上消失（#7）**：浮动按钮位置钳制回当前视口（旧坐标
  在窗口/分辨率变化后可能落在视口外）；按钮被外部从 DOM 移除时自动重建；
  默认给半透明底，浅色背景上也可见。
- **修复非诉/独立任务不显示具体时间点（#8）**：任务行现在显示实际截止日期
  与具体时间（优先 `time` 字段，无则从 detail 提取），不再只显示「X d」倒计时。
- **修复输入框 `#` 备忘引用不可用**：`findComposer` 选择器清单扩充到与
  chat-input-bridge 同款（覆盖 textarea[role=textbox] / chatInput / inputArea /
  autocomplete 等形态），适配当前 DSH harness DOM。

## 0.1.23（2026-09-03）

### P0 · 期限推送增强：三源聚合 + 飞书卡片 + 样式优化

- **三源聚合**：推送提醒覆盖**诉讼 + 非诉 + 独立任务**三个数据源（`collectAllDeadlines`），
  不再只基于诉讼。
- **时间解析统一**：独立任务/非诉 deadline 只存纯日期，具体时间在 detail 字段；
  新增 `extractTimeFromDetail` 解析中文时间（下午3点10分→15:10、下午2点半→14:30），
  与诉讼（timeline time 字段）统一按具体时间提前 24 小时提醒。
- **飞书卡片渲染**：飞书渠道改用 interactive 卡片（加粗标题/分区/分隔线/大字体），
  复用 feishu_push.py 的分区卡片逻辑（`feishu-card.ts`）；其他渠道保持纯文本。
- **样式优化**：去掉 emoji 图标（用户嫌丑），案号/法院/法庭逐行显示，独立任务不重复案件名。
- **修复**：`syncTimerJob` 不再依赖 dsh-im 服务可见性（嵌套插件作用域下会误禁用定时任务），
  只取决于用户开关；PATCH 同时校正 command/args 指向本实例 push-cli。

## 0.1.22（2026-09-03）

### P0 · 期限 IM 推送（关键日期快到期 → dsh-im 主动投递）

- **新增 push 域**（`src/domains/push/`）：关键日期快到期（**提前 1 天 + 当天**）时，向用户
  配置的 dsh-im 投递目标推送固定模板提醒。
- **定时复用 dsh-timer-agent**：自动注册一个 command 任务「期限IM推送」（`*/5 * * * *`），
  每次触发扫描所有案件期限；**按固定标题幂等**（timer-agent 不接受客户端 id，按标题查找更新，
  并清理历史重复任务），面板永远只占一行。
- **推送复用 @xmanrui/dsh-im 主动投递**：优先进程内 `ctx.get('dshIm')`，不可见时回退 HTTP
  `POST /api/dsh-im/delivery/messages`（实测 cordis 服务作用域隔离，HTTP 是可靠路径）。
- **固定推送模板**（决策 3）：`📌 重要日程提醒 · {N} 项待办`，每条含案件名/案号/法院/
  **时间（几点几分）**/**法庭（地点）**/日期，emoji + 结构化字段，任何渠道/时间格式一致，
  不含当事人隐私细节。
- **时间/法庭继承**：开庭的时间/法庭常记在已完成的 timeline 事件里，keyDate 只记日期；
  现在 keyDate 自动继承同案同日的 timeline 事件的时间/法庭，不再丢失。
- **去重台账**：`push-ledger.json` 记录已推 key（caseId|date|label），同一日期只推一次；
  推送失败不记录，下次 tick 重试。
- **设置 UI**：AgentLex 设置页新增「IM 推送」块（`agentlex.workbench.item` 槽位）——总开关 +
  Bot ID/Target ID（下拉枚举或手动粘贴）+ 标题前缀 + 模板预览 + 保存/测试/立即执行。
- **粘贴修复**：Bot ID/Target ID 输入框加 `onPaste` 强制文本粘贴，防御全局 paste 处理器
  把文本粘贴替换成图片路径。
- **依赖声明**（决策 4）：不声明 peer 依赖，README/设置页说明需安装 dsh-im 与 dsh-timer-agent，
  缺席时降级提示不崩溃。

## 0.1.21（2026-09-01）

### P0 · 会话轨迹导航（TurnNavigator）Codex 风格美化 + 数据源

- **轨迹导航美化**（`conversation-navigation.ts`）：把 DSH 原生 TurnNavigator 改造成
  dsh-codex-timeline 视觉风格——
  - 轨道透明、去掉竖线，只保留低对比短横标记；
  - 悬停标记扩展为 39px，邻近形成 30/21/15px 分级波动（`:has()` 相邻兄弟）；
  - 预览卡沿用原生外观（原生 10px 圆角/边框/阴影，不覆盖背景色）。
- **预览卡数据源**（新增 `conversation-turn-data.ts`）：卡片内容从「位置 + 标题 + 内容」
  增强为「位置 + 时间 + 状态 + 指标 + 两行摘要」，匹配参考插件——
  - 时间：从会话 DOM 回合 `timeStart` 标记按回合读取；
  - 状态：已完成/进行中；
  - 指标：`session.projections.faceOf('sessionStats')` 折算平均 TTFT + tok/s
    （与会话 footer 一致，如 "TTFT 3.4s · 292 tok/s"）。
- **hover 检测修复**：原生 mark 按钮 `pointer-events:none`，`pointerenter` 不触发，
  改为在 nav 上监听 `pointermove` + `elementFromPoint` 定位；tooltip 内容更新是
  characterData 变化，MutationObserver 加 `characterData:true` 才能捕获后续 hover 切换。
- **设置项**：新增「会话轨迹导航美化」开关（关闭恢复 DSH 原生轨迹导航）+ 位置选择
  （右侧/左侧，去掉「隐藏」选项）。

## 0.1.20（2026-09-01）

### P0 · 检查更新交互重构 + 排队消息横条修复

- **检查更新交互**（参考 dsh-bridge）：
  - 「插件版本与更新」块放回设置页底部（套件区）。
  - 新版本刚发布被 pnpm `minimumReleaseAge` 拦截时，新增**「强制一键安装最新版」**按钮
    （改用 npm 安装绕开发布冷却，刚发布即可更新）。
  - 更新完成后提供**「重启 DSH（使新版本生效）」**（宿主自重启：守护/PM2 退出拉起、
    常规模式派生子进程接管）与**「刷新页面」**两个按钮，不再只刷新浏览器。
  - 新增宿主重启能力 `restartDshProcess()` + 端点 `POST /api/agentlex-case/plugin-restart`。
- **排队消息横条（QueueDock）修复**：输入框上方带「编辑/删除/插话发送」按钮的排队横条，
  被「会话排版增强」的 `[class$="_body"] ul,ol{margin:20px 0;padding-left:1.5em}` 命中
  `<ul>` 列表，高度从 40px 撑到 80px（翻倍）；同时被两端对齐 `text-align:justify` +
  负字距拉宽文字。修复=QueueDock 排除里把 ul/ol 的 margin/padding 还原为 0、文字还原为
  左对齐 + 正常字距（均 `!important`）。验证：隔离测试 profile(3081) dockH 从 80px 恢复 40px。

## 0.1.19（2026-09-01）

### P0 · 备忘编号引用 + `#` 补全弹层重构 + 备忘录开关

- **备忘条目编号 + `#编号` 引用**：备忘 `ref` 改为稳定数字编号（1、2、3…，删除后空缺号复用，
  不因删除漂移），旧版正文 slug ref 自动迁移重编号。列表条目与 `#` 补全统一显示 `#N`，
  `#` 后输入编号即可选中/引用；新建备忘自动递增。
- **agent 自动解析 `#编号`**：新增 memo 系统提示（systemPrompt），明确指示模型在消息中出现
  `#数字` 时调用 `memo_read`（传 ref=该数字）取回备忘正文并据此应答，不再把 `#N` 当普通文本。
- **`#` 补全弹层重构**：改为与 DSH 原生 `/` 命令菜单同款——不透明实底（浅色 #fff / 深色 #1d1d20）、
  12px 圆角、原生投影；紧贴光标定位（视口内 clamp、下方空间不足自动翻到上方）。修复了弹层 div
  缺 `data-agentlex-memo-root` 属性导致样式从未生效、背景一直透明的根因。
- **点击外部关闭弹层**：弹层可见时点击其外部任意处即关闭（弹层内部点选 / composer 内部继续
  改 `#` 不误关），不再"弹了关不掉"。
- **备忘录开关**：AgentLex 设置页「功能模块」新增「备忘录」开关（默认开），关闭后 memo 浮动
  按钮、`#` 补全、面板全部停用，联动 AgentLex 总开关。
- **selectionchange 监听泄漏修复**：`subscribeComposer` 的 selectionchange 监听原为匿名函数
  无法移除，memo 关闭后仍泄漏触发 `#` 补全（表现为"关掉备忘开关 `#` 还乱"）。改为具名函数并
  in dispose 一并移除。

## 0.1.18（2026-09-01）

### P0 · 备忘交互与移动端适配 + settings 跨 API 兼容

- **纯拖动浮动按钮不再误打开备忘面板**：原实现用 `dragging` 标志，在 `pointerup`
  （早于 `click` 派发）就清掉，导致拖动结束的 `click` 仍触发 `togglePanel`。改为记录
  按下起点 + 位移阈值（`DRAG_THRESHOLD=6px`），仅位移超过阈值才算拖动，`click` 时
  位移未超阈才打开面板。Puppeteer 真实 Chrome 实测：拖动(移动 80,40px)后面板数=0
  （未误开），点击后=1（正常打开）。
- **移动端备忘输入框与条目文字过浅**：新增 `@media(max-width:640px)` 强制高对比
  （浅色下主文字 `#1a1a1c`、深色下 `#f2f2f4`），面板几乎全宽不溢出、放大输入框字号。
  390px iPhone 视口实测：输入框/条目/面板均为 `#1a1a1c`，panelWidth 366 < 390 无横向
  溢出。
- **AgentLex 设置页移动端适配**：根容器改 `width:100%` 防窄屏溢出。
- **settings 跨 API 兼容（防御性加固）**：新增 `src/shared/settings-adapter.ts` 的
  `installSettingsSection()`，按宿主实际 API 选 `register → installSection → 兜底 entry`，
  绝不抛出；5 域（诉讼/非诉/任务/备忘/皮肤）统一改用，杜绝 settings 注册失败中断路由
  注册（曾导致备忘/案件/非诉/任务路由 404）。兼容全局 alpha.2（`installSection` 存在，
  内部转发 `register`），不影响其现有行为。

## 0.1.17（2026-08-31）

### P1 · 新增「备忘录」域（随手记 / 标签 / 归档 / 会话 `#` 引用）

- **新业务域 `memo`**：集合进 `dsh-legal-suite`，提供桌面浮动按钮（可拖拽调位、默认
  透明 hover 显色）→ 居中弹窗创建/编辑备忘；每条可自定义标签并按标签筛选、可归档/
  恢复/删除/彻底删除；可一键「引用到输入框」插入 `#ref`。
- **会话 `#` 自动补全**：在会话输入框输入 `#` 弹出已有备忘供选择（鼠标或 ↑/↓ +
  Enter 均可），底部「＋ 新建备忘」；选中的 `#ref` 经 Lexical `beforeinput` 注入，
  可靠地被 composer 收敛（避免外部改 DOM 被 Lexical 回写覆盖）。
- **Agent 工具** `memo_read` / `memo_search`：让模型把会话里的 `#ref` 解析回备忘正文，
  或按关键字/标签搜索备忘。
- **存储**：host 用 `JsonFileStore` 持久化到 `~/.dsh/agentlex/memos/memos.json`，
  REST `/api/agentlex-memo/*`（CRUD + 归档 + 健康），client 经轻量轮询联动刷新（弃用
  EventSource SSE，规避其在 headless 等环境阻塞同源 fetch 写请求）。
- **UI 反馈**：保存/归档/删除/恢复/引用均有自动消失的 toast；保存支持 Cmd/Ctrl+Enter
  或「保存」按钮；点击空白遮罩关闭并自动保存未提交草稿；弹窗背景实色不透明、随主题
  深浅，680×720 扁平单列设计。

## 0.1.16（2026-08-31）

### P0 · 兼容修复：与 bridge / IM 等第三方插件共存

- **移动端导航边栏被 bridge 遮罩盖住、无法点击（与 @wenbin_wb/dsh-bridge 同开时）**：
  我们插件注入的两份全局 CSS（`original-styles.ts` / `generated-workspace-css.ts`）含
  `#root{z-index:1}`，在 `#root` 建 stacking context，把 bridge 移动端侧边栏(10000) 困在
  z:1 层内、被其 backdrop(9999) 盖住。修复：两处 `#root` 规则去掉 `z-index:1`。
- **远程登录设置页空白 / 加载中（bridge 远程）**：`AgentLexSettingsSection` 的 config 原依赖
  client-runtime settingsScope 服务（远程不可用）。修复：渲染改用本地 `useSkinConfig()`
  （恒有值），删除 `if(!scope||!config)` 阻塞；写入改走 `commitSetting`（scope 可用时
  `scope.set` + 恒 `setSkinConfig` 更新本地并驱动模块启停），远程下设置项点击也有即时反馈。
- **污染其它插件设置页/组件（如 @xmanrui/dsh-im 渠道选择条 dim-rail 横向化）**：
  `sidebar.css.ts` 的页面级规则 `[role="tablist"]`/`[role="tab"]`、`[class*="bubble"]`、
  `pre[class*="code"]`/`[class*="codeBlock"]`、`[class*="headlineText"/previewBadge]`、
  `[class*="headline"]` 用通用 ARIA 角色/类名子串全局匹配，篡改所有插件同名组件（IM 的
  dim-rail 被从 grid 覆盖成 flex→横向）。修复：全部收窄限定到会话区
  `[data-slot="conversation"]`，仅美化 harness 会话/hero/轨迹，不再影响设置页及其它插件。

## 未发布（0.1.15 预览）

### P0 · 修复 0.1.14 回归：会话排版（两端对齐 / 排版增强）失效

- **回归根因**：0.1.14 在修复 composer 输入框被撑宽时，把 `CONVERSATION_TYPOGRAPHY_CSS`
  与 `CONVERSATION_ENHANCE_CSS` 的所有正文规则选择器从 `[class$="_body"]` 收紧为
  `[class$="_body"] [class$="_markdown"]`。但 harness 的消息正文**并不存在
  `_markdown` 类名**（该锚点是错的），导致所有规则不再命中 → 两端对齐 / 排版增强
  全部失效。
- **修复**：还原为 `[class$="_body"]`（消息正文规则恢复命中），改为**显式排除
  composer**：composer 编辑区是会话内唯一的 `[data-lexical-editor]`（Lexical 富文本，
  消息正文不含它），新增同特异性、置于消息规则之后的 `[data-lexical-editor]`
  覆盖规则，把 `p/li/blockquote/dd` 的 `text-align`/`letter-spacing`/`margin`/
  `overflow-wrap` 乃至 `font-size`/`line-height` 全部还原，避免排版规则套到输入框
  内部 `<p>` 上（不再拉宽输入框 / placeholder 上浮）。
- **验证**：Playwright 注入真实构建 CSS 后，composer `<p>` 计算样式 margin=0、
  text-align=start、letter-spacing=normal，输入框不受影响；消息正文仍由 `[class$="_body"]`
  获得两端对齐与排版增强。

## 未发布（0.1.14 预览）

### P1 · 适配 alpha2 harness + 修复 composer 输入框撑宽 + 修复 skin 配置路由 404

- **alpha2 settings API 迁移**：host 半 5 处 `installSettingsSection` 静态调用改为
  `ctx.settings.installSection(owner, ns, schema, entry, hooks)`，`'settings'` 加入各域
  inject 与聚合根并集，`settingsNamespace('x')` 改 `as const` 字面量。编译基线保持
  rc.2 devDeps + 本地 `src/host-settings-alpha.d.ts` shim（alpha2 依赖图 pre-release
  无法干净整树升级），运行时由 alpha2 harness 提供 `installSection`；profile 不再需要
  固定 rc.2 host-half deps。
- **修复 composer 输入框被撑宽 / placeholder 上浮**：`conversation-typography` 的
  ENHANCE/TYPOGRAPHY CSS 原用 `[class$="_body"]` 选择器，会误匹配会话根 `.wSkVaW_body`
  与 hero `.pXSMma_body`（包裹 composer），把消息正文规则套到输入框内部 `<p>` 与
  占位符 `:after` 上。收紧为 `[class$="_body"] [class$="_markdown"] <elem>`，仅作用于
  真实 AI 消息正文；用户气泡 `_bubble` 规则保留。
- **修复 `/api/agentlex-skin/config` 404**：`suite.ts` 与 `skin/index.ts` 都 `installSection`
  同一命名空间 `'agentlex-legal-suite'`，alpha2 对重复注册 fail loud，skin 的 apply 中断
  导致路由未注册。suite 改为路由时用 `ctx.settings.get` 非注册读现取，skin 独占注册并
  try/catch 防御；同时删除 suite apply 末尾悬垂的 `sync()` 调用。
- **hero 欢迎块布局加固**：`alignSelf`/`width`/`overflow` 约束，避免参与父 flex 拉伸。
- `*.tgz` 加入 `.gitignore`。

## 未发布（0.1.13 预览）

### P1 · 诉讼状态阶梯按审级/程序分立

- **状态阶梯按审级分套**（用户需求：一审/二审/执行各有独立状态标签体系）：
  - `playbook/litigation.ts` 的 `STATUS_LADDERS` 定义三套：一审 8 档（不变）；**二审 6 档**（收案→上诉立案→审查中→待开庭→二审判决→已结案）；**执行 5 档**（收案→财产查控→处置中→分配发还→已结案）；再审/仲裁回退一审套
  - 校验与取值函数 `isLitigationStatus` / `getLitigationStatus` / `getStatusLadder` 增加 **level 感知**
- **适配层同步**：`case-status.ts` 导出多套阶梯 + `getStatusDef(statusId, level?)`；`tools` 状态参数说明按审级列出各套合法值；`health` / `stage-expansion` 按 `record.level` 取值
- **旧面板显示层（vendor）**：`caseStatus.ts` 同样三套阶梯；`StatusBadge` 徽章与可编辑下拉按案件 `level` 取阶梯（卡片列表/详情页均传入 level）；`normalizeStatus` 审级感知
- **数据与回归**：seed 执行参考案状态 `execution`→`investigation`（语义归位到执行阶梯）；verify-seed-sync / verify-case-health 改为按审级校验，四个回归脚本全过

## 未发布（0.1.12 预览）

### P1 · 面板体系收敛 + 老版 harness 兼容补丁

- **面板体系收敛为单一旧渲染层**：删除 src 新面板体系全部 23 个文件（`LitigationPanel`/`NonLitigationPanel`/`CaseBoard`/`CaseCard`/`ProjectBoard`/`ProjectCard`/`NewCaseModal`/`NewProjectModal`/`ImportModal`/`detail/CaseDetailPage`/`ProjectDetail`/`TaskTree`/`Timeline` 及对应 css、`use-mobile`）——中心面板与「案件详情页」tab 统一走 vendor 旧渲染层（`Original*Panel`+mount+case-detail-view），共享层（api/store/controller/launch-manager/session-bridge/locales 等）与 task/skills 域不受影响
- **老版 harness（rc.2/rc.8）兼容**：
  - `inject` 移除 `remote` 系列（`remote`/`remote.session`/`remote.workspace` 仅 v0.1.2-alpha.1 及以后存在，老版等待不存在的服务会挂起）——gateway remote 改由 session-bridge 运行时 root-first 解析
  - `slots.inject` 加老版存在性守卫：品牌/设置/skills 槽注册在无 inject 方法的旧 harness 上回退直接注册
  - 会话创建升级为三级降级：`remote.session.create`（新）→ `ctx.sessions.create`（新）→ `connection.api.sessions.create`（rc 世代老路径，已加回）
- **preset 同步全局串行化**：`syncShippedPreset` 内置模块级写队列，消除 suite 与各域并发同步同一预设目录的 `ENOTEMPTY: rmdir` 竞态（issue:「非诉管家 agent 预设提示错误」）

## 未发布（0.1.11 预览）

### P1 · 适配 harness v0.1.2-alpha.1 全量（品牌 / 管家会话 / 旧面板兼容）

0.1.2-alpha.1 对客户端契约做了大重构（RPC 模型、插槽声明、gateway remote、设置 scope、会话端点），以下逐项适配并在 0.1.2-alpha.1 全量回归：

- **品牌/欢迎词恢复（root cause：官方品牌占槽 + 槽声明机制）**：0.1.2-alpha.1 起官方 `dsh-client-ui-brand-official` 通过 `slots.inject` 占用 `sidebar.brand.mark/name` 与 `conversation.hero.brand.mark` 三个 single 槽（第三方直接注册会抛 `already has a registration`），且新 slots 机制要求「父条目 children 表已声明该槽」（直接注册抛 `not declared`）。修复：插件自带 bundle patch（`cordis.patch.yml`）禁用官方品牌插件（loader 条目 id 为短 id `ui-brand-official`；目标不存在时 applyEntryPatches 仅告警跳过，旧版 harness 安全）；品牌/设置/技能槽注册全部改走官方同款 `ctx.slots.inject`（延迟到槽渲染时注册，声明必就绪）
- **管家按钮恢复（root cause：客户端 RPC 模型重构）**：`connection.api.sessions/workspace`（旧 IApiClient）已移除，会话/工作区改走 typert gateway `remote` 命名空间（`RemoteResult { ok, value }`）；gateway `remote` 是严格代理，需 root ctx 解析（子 fiber 注入在打包合并后不生效，访问即抛 `cannot get property "..." without inject`）。修复：`session-bridge` 的 remote/sessions/workspaces 全部 **root-first 解析**（先 `ctx.root` 后回退当前 ctx），会话创建优先 `remote.session.create`（带管家 preset）、失败自动降级 `ctx.sessions.create`（保证按钮必可用），重命名/播种经 session face 降级
- **旧渲染层（vendor 面板）`/sessions 404` 治理**：旧面板 `getSessions()` 请求的 `GET /sessions` 端点在 0.1.2-alpha.1 已移除（影响「过期绑定会话清理」）。修复：插件挂 `window.__agentlexListSessions` 会话快照桥（从 `sessions.list` 快照读取，root-first），vendor `getSessions` 非 Tauri 时优先走桥，桥缺失回退原端点
- **inject 补齐**：诉讼/非诉域 inject 增加 `connection`、`remote`、`remote.session`、`remote.workspace`（官方 remote 使用方同样声明这些子命名空间）
- **面板维持旧版渲染层**：中心面板与「案件详情页」tab 保持 vendor 旧 UI（用户指定）；0.1.10 的新面板进度组件保留但不再默认挂载

### P0 · 适配 harness v0.1.2-alpha.1（升级回归修复，首发于 0.1.10）

- **修复前端 half 挂载崩溃**：harness 在 rc.8 → v0.1.2-alpha.1 之间移除了渲染端 `ctx.sessions.currentProvideInfo`（无兼容壳、未进 changelog），导致插件启动时 `WorkspacePanel` 挂载即 `Cannot read properties of undefined (reading 'subscribe')`、整插件加载失败。改为从当前契约读取：`ctx.sessions.list.current`（当前 staged 会话 id）+ `ctx.sessions.list.byId[id].cwd`（工作目录），订阅也只保留 `list.subscribe`。该读法在 rc.8 与 v0.1.2-alpha.1 两种契约下都不抛错（缺失时优雅降级为「无会话」视图，不再崩溃）
- **收敛会话作用域读取**：抽出 `src/domains/workspace-sidebar/client/session-scope.ts` 的 `readSessionScope()`，`mount.tsx` 与 `conversation-links.ts` 共用，统一对 `ctx.sessions` 做结构性 cast（`as unknown as { list?: {...} }`）+ 可选链守卫，杜绝未来 harness API 再变动导致的同类崩溃。`case-detail-view.tsx` 早已迁移到 `list.current`，本次补齐剩余两处

### P2 · 0.1.10 功能（已于 0.1.10 发行版包含）

- **新增共享实务 playbook**：`src/shared/playbook/litigation.ts` 与 `nonlitigation.ts` 成为术语与阶段任务的唯一事实源——管家 persona、工具参数说明、内置参考案例、界面状态徽章四处强制同源，从机制上消除「同一件事两种说法」
- **统一状态阶梯**：诉讼 5 档 → 8 档（收案/诉前/立案中/庭前准备/待开庭/庭后管理/执行中/已结案），新增 `tone-warning` 徽章；非诉统一为 5 档（已签约/进行中/已暂停/已完成/已归档）。修复两处静默漂移：诉讼 `status` 传枚举外的值（如「审理中」）会回落成「收案」；非诉工具文档写 `active/inactive/closed` 而界面渲染另外 5 个值
- **管家人格重写**：两个管家补齐各自领域的实务知识——诉讼侧含 8 档程序阶梯、6 个阶段的标准任务与阶段独有安排（诉前的时效与管辖核查、一审的举证期限、二审的不变期间、执行的财产线索与续查封）、11 条法定期限、四类锚点的排期提前量；非诉侧含常法/专项/咨询三类阶段模板、服务台账规范、响应时效与提醒提前量
- **表述一致性硬性规范**：任务名统一「写动作不写状态」（用「出庭参加庭审」而非「等待开庭」），附动词白名单、禁用词表、口语归一映射、关键日期规范标签与阶段命名格式；管家接到口语化输入先归一再落库
- **渐进式建案原则**：两个管家均明确禁止新案件一次铺满全流程——只建当前阶段，下一阶段至多 1–2 条占位预告；信息未产生即留空，不得编造
- **参考用例 1+1 → 3+3**：诉讼三组覆盖三种状态（诉前 / 待开庭 / 执行），非诉三组覆盖三种状态（已签约专项 / 进行中常法 / 已完成专项）。各组阶段任务完全不同，执行案演示财产线索、查控、执行谈话等阶段独有安排；常法案演示续约提醒主线；专项案演示「已完成 ≠ 已归档」
- **术语一致性机器校验**：`scripts/verify-seed-sync.mjs` 断言从 19 项扩到 32 项，新增「案件/项目状态必须取自规范阶梯」「任务名必须通过规范性检查」「关键日期标签必须取自规范词表」等断言——内置案例本身必须是用词规范的示范
- **工具参数同源**：`litigation`/`nonlitigation` 的 `status` 参数描述改为从 playbook 动态生成，工具 DESCRIPTION 注入写入纪律，杜绝文档与实现再次漂移

### P1 · 阶段模板能力与阶段推进自动化

- **`apply_stage_template`（诉讼/非诉各一套）**：把 playbook 的阶段模板实例化到具体案件或项目——`dryRun=true` 只出计划不落库（先预览再展开）、`only`/`skip` 按案情裁剪、`anchorDate` 按模板提前量自动推算 deadline、子任务与检查项一并创建。实现落在 `src/domains/litigation/stage-expansion.ts` 与 `src/domains/nonlitigation/stage-expansion.ts`
- **模板是骨架不是枷锁**：任务带 `templateTitle` 溯源字段，管家把「出庭参加庭审」改成「出庭参加第二次庭审」后，重复展开不会插入原名副本；模板只约束「标准动作怎么说」，不限制「模板之外还能加什么任务」——按案情增删改用一直被允许
- **`stage_suggestions` 只读检测**：当前阶段任务全部完成 → 建议展开下一阶段并给出目标状态；当前阶段无任务 → 建议展开当前阶段；立案后缺法院/案号/立案日期、待开庭缺「开庭」关键日期 → 提示补登记；常法另含服务期届满前 60 天续约提醒与台账超 30 天未登记提醒；结项任务完成 → 建议改为已归档
- **同回合钩子**：`update_case`/`update_project` 只要改了 `status`，响应里就内联返回 `stageSuggestions`，管家在同一轮对话里即可接着问用户是否展开，无需等待下一次体检
- **会话开场自检**：两个管家 persona 写入固定触发时机——会话开场、用户问「有什么要做的」时先跑一次 `stage_suggestions`。DSH 的 agent 是会话驱动、无常驻后台，因此「每次会话开场先体检」是平台上最接近自动巡检的机制；检测只提建议，落库仍由用户确认
- **修复任务 `detail` 被静默丢弃**：`upsertTask` 新建分支此前未透传 `detail`（诉讼侧），非诉侧连更新时也丢弃——建案/建项目时写的任务说明全部丢失，内置参考案例的任务详情因此为空。两处一并修复并补上 `templateTitle` 透传
- 新增回归脚本 `scripts/verify-stage-expansion.mjs`（32 项断言：dryRun 不落库、锚点推算 T-N、幂等、改名后不重建、only/skip 裁剪、五类建议触发时机、常法续约与台账断更）
- 产品方案文档 `docs/案件信息渐进式更新方案.md` 新增「在 DSH 上怎么做自动化」：四层触发（同回合钩子 / 确定性检测+会话开场自检 / 浏览器提示点 / 定时巡检）与「为何不做后台静默改数据」的取舍说明

### P2 · 信息完整度与缺口清单

- **`case_health` / `project_health`（诉讼/非诉各一套）**：只读体检，一次返回四项——信息完整度、缺口清单（含「为什么这个阶段需要它」）、阶段进度、阶段推进建议；非诉另含台账时效与服务期剩余天数。实现落在 `src/domains/litigation/health.ts` 与 `nonlitigation/health.ts`
- **完整度按阶段动态计算**：字段规则带起始状态次序，诉前案件不会因为还没案号被扣分，立案之后才计入。低分一定意味着「当下该有的信息缺了」，不会用尚未产生的信息制造噪音
- **关键日期规则是区间而非「从此往后」**：「开庭关键日期」只在待开庭要求，「裁判文书送达」只在庭后管理要求——案件进入执行后再要求待办的开庭日期纯属噪音（裁决执行等情形从未经开庭），此为第一版实现踩到并修掉的问题
- **非诉按类型分叉**：常法必查服务范围、服务期与「服务期届满」关键日期；专项必查交付物里程碑；两者都查负责人与合同金额；另含台账超 30 天未登记的 stale 标记与服务期剩余天数
- **会话开场自检统一到一次调用**：两个管家 persona 改为开场跑 `case_health` / `project_health`（不带 id 则扫描全部、按完整度升序），并给出对用户的展示格式；只有单独看阶段建议时才用 `stage_suggestions`
- 新增回归脚本 `scripts/verify-case-health.mjs`（28 项断言：阶段差异化的完整度、缺口随补齐消失、阶段进度、扫描排序与跳过已结案、内置参考案例不被「未立案」拖累、常法/专项缺口与台账时效）

## 0.1.9（2026-08-29）

诉讼管家 upsert 语义修复 + 内置参考用例 + 任务模块双向同步。

- **upsert 契约统一**：`upsert_group` / `upsert_task` / `upsert_subtask` / `upsert_check` 统一为「id 存在则更新，不存在（或省略 id）则新建——显式 id 按该 id 创建」。此前 `upsert_subtask` / `upsert_check` 传入不存在的 id 会**静默 no-op**（返回 `ok:true` 但数据未落盘），`upsert_task` 会抛 `TypeError`，`upsert_group` 会抛「task group not found」，均违背 upsert 语义
- **新建字段透传**：`upsert_subtask` / `upsert_check` 新建时补全 `detail` / `deadline` / `done` 字段透传（此前被丢弃）
- **工具参数说明修正**：`subtaskId` / `checklistId` 改为「可选——省略则自动生成 id（`sub-`/`chk-` 前缀）；delete/toggle 类仍必填已有 id」，消除「按文档用必错」陷阱
- **内置参考用例**：全新安装（空数据目录）时自动播种一份信息完整的诉讼参考案件（买卖合同纠纷：当事人/标的/法院/任务树/子任务/检查项/关键日期/时间轴/日程）与一份非诉参考项目（常法服务：任务树/关键日期/服务记录），新用户开箱即见完整演示；仅空 registry 播种一次，绝不覆盖已有数据
- **非诉项目编号规范化**：`register_project` 自动生成的 projectId 由随机串（`proj-…`）改为与诉讼一致的按年数字编号（`YYYY-NNN`，如 `2026-001`），导入/显式 id 仍保留原值
- **任务模块双向同步**：任务中心统一视图中的诉讼/非诉任务现在可**直接切换状态**，写回源案件/项目 store（`litigation`/`nonlitigation` 任务不再只读）；诉讼/非诉里处理的任务在任务中心实时同步，任务中心切换状态也同步回源
- **回归测试**：新增 `scripts/verify-upsert-fix.mjs`（14 项断言）与 `scripts/verify-seed-sync.mjs`（19 项断言，覆盖播种幂等与双向写回）

## 0.1.8（2026-08-29）

会话排版优化 + 移除「想法/备忘」模块。

- **会话排版**：行内代码按自然边界断行（`white-space: normal` + 断词），不再拉散整段文字；加大会话段间距
- **移除「想法/备忘」模块**：删除 `src/domains/ideas/` 全部代码（host + client + store + routes + tools）与相关注册/开关（`module-toggles`、skin 配置、设置页开关），侧边栏不再出现「想法」入口
- **内部文档移出公开仓库**：`docs/` 与 `issue-*.md` 不再跟踪，保留本地

## 0.1.7（2026-08-28）

UI 样式与主题优化 + 非诉工具能力补齐。

- **非诉管家工具层补齐**：工具 ACTIONS 5→23——任务树（11）＋关键日期（3）＋服务能力（3）＋导入（1），`update_project` 转发 `serviceScope/servicePeriod/summary`；store 新增 `upsertKeyDate/toggleKeyDate/deleteKeyDate`，路由新增 `/keydate /toggle-keydate /delete-keydate`，与诉讼管家对齐
- **卡片内容区改纯白**：诉讼/非诉卡片内容区与详情页模块背景统一白色（内联 `var(--biz-card-bg)`），新增深浅色自适应变量——浅色 `#ffffff`、深色模式自动变 `#242018`
- **详情页样式优化**：模块边框加深（`ink-subtle`）、模块标题加大加粗（`text-sm font-bold`）、标签文字加深一档；左右栏模块背景统一白色
- **状态/审级标签鲜亮化**：状态徽章用主题语义色（收案蓝/庭前绿/待开庭橙/庭后黄/已结绿）；审级标签用各自身份色（一审蓝/二审紫/再审粉/劳仲绿/商仲青…）
- **三模块页面布局**：区块间距与卡片间隙拉大（`space-y-6` / `gap-6`）；全屏下响应式宽度（`xl:max-w-6xl 2xl:max-w-7xl`）；诉讼标题区对齐下方模组
- **删除「靛青政务」主题**：从 `AGENTLEX_THEMES` 移除 INK，历史保存该主题自动回退暖陶
- **会话排版**：会话页标题字号 25→30px；行内代码支持跨行（`white-space: normal` + 断词），不再拉散整段文字
- **字体**：三模块页 `--lit-font` 字体栈 `'Microsoft YaHei'` 提到首位

## 0.1.6（2026-08-27）

预设挂载修复 + Windows 兼容 + 非诉写链路修复。

- **修复「诉讼管家/非诉管家」预设无法挂载**：`Cannot find package 'dsh-legal-suite'`。根因是 agent 预设加载器解析 `name:` 的基准是 App 安装树而非 profile 的 node_modules，裸包名在 Windows/桌面安装下解析不到。修复：预设同步（`src/shared/preset-sync.ts`）在把预设复制到 `$DSH_HOME/.agent-presets/` 时，把插件行 `name` 改写为本包自身的绝对入口 URL（`file://…/lib/index.js`），随包自动生效、每次同步自动修正
- **非诉管家写链路修复**：`register_project` / `update_project` / `delete_project` 全部空转（返回空 registry）——工具层 `execute()` 写入 `body.path` 而 `api()` 读取 `body.route`，所有写操作实际都打到 list 接口。键名统一为 `route` 后真实落库
- **Windows 文档读取修复**：预设补挂 `tool-pwsh`（Windows 下 PowerShell 提供 shell 提取能力，与 DSH standard 预设一致），persona 文档读取改为能力探测 + 降级（无 shell 时走 read_image/转存纯文本）
- **数据目录文案对齐**：`tool-fs` 注释与 persona 不再承诺「桌面在白名单」，如实描述沙箱白名单以宿主策略为准
- **边栏**：AGENTLEX 组三个子项行间距 2px → 5px，视觉更分明

## 0.1.5（2026-08-27）

- **工作区右边栏**：新用户首次进入时默认关闭（不再默认展开），避免新会话页面被面板占据；用户手动打开过或会话内点击文件/链接触发「在侧边栏打开」时仍正常打开

## 0.1.4（2026-08-27）

UI 精简与修复。

- **设置**：移除「桌面」设置项（Profile 切换 / 桌面通知），对应实现一并删除
- **会话页标题**：字号 16px → 25px 并加粗，更醒目
- **首页欢迎称呼**：修复设置「欢迎语称呼」后刷新回退为默认 user 的问题——品牌/欢迎称呼持久化到 localStorage，刷新时先本地恢复再同步服务器，避免 settings 水合竞态覆盖

## 0.1.3（2026-08-27）

UI 与交互修复 + client 源码纳入版本管理。

- **边栏**：AGENTLEX 组三个子项（诉讼/非诉/任务）缩进 15px、行间距 2px、行高/颜色与大类一致，仅字号小一档
- **会话排版**：含代码块/表格的段落回退左对齐，避免两端对齐把文字拉散
- **右边栏「切换目录」**：本地运行时优先弹系统原生目录选择框（macOS Finder），远程/不可用时自动退回应用内浏览框
- **输入框技能选项**：技能按分组折叠显示（默认折叠），找起来更方便
- **非诉管家**：修复点击后创建会话但不跳转新会话的问题（inject 补 `sessions`、等会话进列表再 open、启动后关闭面板）
- **目录选择**：workspaces 服务不可用时退回应用内浏览框，保证任何环境可用
- **工程**：修复 `.gitignore` 的 `client/` 误伤源码目录，client 源码（118 个文件）纳入 git 跟踪

## 0.1.2（2026-08-27）

Agent 预设升级：让「诉讼管家」「非诉管家」能读取 Word/PDF/Excel 等法律文书。

- 根因修复：`dsh-tool-fs` 的 `read` 只解码 UTF-8 文本，无法解析 .docx（ZIP 封装的 OOXML 二进制）
- 为两个 agent 预设挂载 `dsh-tool-bash`（shell），可执行 pandoc / unzip / python 等文本提取命令
- 为两个 agent 预设挂载 `dsh-skill-filesystem` + `dsh-tool-skill`，暴露 word-docx / pdf-image-text-extractor / excel-xlsx 等文档技能
- 更新 persona 系统提示，教 agent 按「加载技能 → bash 提取 → 登记案件 → 落盘文书」流程读取文档
- 更新 preset.yml 描述，标注文档读取能力

## 0.1.1（2026-08-27）

定位与介绍更新：明确本项目为 **AI 驱动的法律行业案件管理与 Agent 工具**。

- 项目介绍重写：突出 Agent 驱动办案（自然语言办案 / 期限智能盯防 / 文书自动落盘 / 技能与 MCP 扩展）
- 补充「诉讼管家」「非诉管家」Agent 预设说明
- `package.json` description 与 keywords 更新（新增 legal-tech / case-management / legal-agent / ai-agent / litigation 等标签）

## 0.1.0（2026-08-26）

开源起点版本，首个独立单包发布（原内部开发历史不再追溯）。

- 单包合一：诉讼 / 非诉 / 任务 / 皮肤 / 工作区右边栏 / 技能工具 六域随一个 entry 装配
- 自更新改为公共 npm registry 通道（移除私有源 token / 代理配置）
- 数据完全本地（`$DSH_HOME/agentlex/`）
- 随包发布 agent 预设（诉讼管家 / 非诉管家）