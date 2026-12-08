/**
 * dsh-legal-suite/callrec — 通话录音域（host 半）。
 *
 * 职责分工（2026-12 按用户要求调整）：
 *   · 数据源只有本地已下载的录音文件——不依赖是否登录过云犀
 *   · 语音识别用本地 DSH 的 speechToText 服务，缺省回退本机 whisper（音频不出机器）
 *   · 纪要/待办用本地 DSH 的 llm 服务（当前默认模型）提炼
 *   · 待办可一键写入任务中心
 *   · 暴露 agent 工具 callrec_list / callrec_read
 *
 * ⚠ 本插件**不访问云犀接口**：不登录、不下发下载请求、不复刻其前端加密。
 * 录音由用户在浏览器里通过官方页面下载，插件只导入本地 wav 并做索引/转写/提炼。
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import z from '@deepseek-ai/schemastery'
import { ingestFile, ingestLink } from './ingest.ts'
import { syncViaim, viaimAvailability, type ViaimKind } from './viaim.ts'
import { createCallRecStore, resolveDataDir, resolveRecordingsDir } from './store/callrec-store.ts'
import { makeRoutes, type RouteDeps } from './routes.ts'
import { installSettingsSection } from '../../shared/settings-adapter.ts'
import type { CallSummaryViews } from './store/types.ts'

export const name = 'dsh-legal-suite/callrec'

export const inject = ['webServer', 'settings', 'systemPrompt', 'tools']

export const CALLREC_SETTINGS_NAMESPACE = 'agentlex-callrec' as const

const CALLREC_GUIDANCE =
  '本机已安装 dsh-legal-suite 通话录音域：用户 iPhone 上的通话由联通云犀在运营商网侧录音，' +
  '本插件把录音同步到本地，并用【本地】语音识别与本地模型做逐字稿、纪要和待办（不调用云犀的转写/纪要接口）。' +
  '涉及「通话录音 / 电话录音 / 通话记录 / 通话纪要 / 刚才那个电话」时，用 callrec_list 查本地录音、' +
  'callrec_read 读逐字稿与待办，再据此作答。'

export interface Config {
  enabled?: boolean
  dataDir?: string
  recordingsDir?: string
  /** 语音识别语言，默认 zh */
  asrLanguage?: string
  /** 回退 whisper CLI 用的模型，默认 large-v3 */
  whisperModel?: string
  /** 收件目录：浏览器/微信下载的音频自动搬进录音目录（默认系统下载夹） */
  inboxDir?: string
  /** 云端 ASR（OpenAI 兼容 /audio/transcriptions），三项齐全才启用 */
  cloudAsrUrl?: string
  cloudAsrKey?: string
  cloudAsrModel?: string
  /** 首选识别来源：local 先本地，cloud 先云端（失败回退本地） */
  asrPrefer?: 'local' | 'cloud'
  /** 纪要/待办用哪个模型，留空=用 DSH 当前默认模型 */
  summaryProvider?: string
  summaryModel?: string
}

export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  dataDir: z.string().required(false),
  recordingsDir: z.string().required(false),
  asrLanguage: z.string().default('zh'),
  whisperModel: z.string().default('large-v3'),
  cloudAsrUrl: z.string().required(false),
  cloudAsrKey: z.string().required(false),
  cloudAsrModel: z.string().required(false),
  asrPrefer: z.union(['local', 'cloud']).default('local'),
  inboxDir: z.string().required(false),
  summaryProvider: z.string().required(false),
  summaryModel: z.string().required(false),
})

interface HostSurface {
  token: object
  dispose: () => void
}

/** speechToText 服务的最小契约（避免硬依赖宿主类型包）。 */
interface SpeechLike {
  resolve(request: { audio: Uint8Array; language?: string }): unknown
  transcribe(spec: unknown, signal: AbortSignal): Promise<{ text: string }>
}

interface LlmLike {
  stream(options: Record<string, unknown>): AsyncIterable<{ type: string; text?: string }>
}

interface DefaultModelLike {
  currentSelection(): { provider: string; model: string }
}

let activeSurface: HostSurface | undefined
/** 进程内只清理一次「上次被杀留下的 running」，避免设置变化时误伤正在跑的任务 */
let bootRunningCleaned = false

function disposeSurface(owner: object): void {
  if (activeSurface !== undefined && activeSurface.token === owner) {
    activeSurface.dispose()
    activeSurface = undefined
  }
}

/** 解析「提取待办」的模型输出：兼容纯数组、{todos:[]} 与代码围栏。 */
export function parseTodoList(raw: string): string[] {
  const text = String(raw ?? '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const slice = (open: string, close: string): string | undefined => {
    const a = text.indexOf(open)
    const b = text.lastIndexOf(close)
    return a >= 0 && b > a ? text.slice(a, b + 1) : undefined
  }
  const arr = slice('[', ']')
  if (arr !== undefined) {
    try {
      const parsed: unknown = JSON.parse(arr)
      if (Array.isArray(parsed)) {
        return [...new Set(parsed
          .map((x) => typeof x === 'string' ? x : String((x as { text?: unknown })?.text ?? ''))
          .map((x) => x.trim())
          .filter((x) => x !== ''))]
      }
    } catch { /* 继续尝试对象形式 */ }
  }
  const obj = slice('{', '}')
  if (obj !== undefined) {
    try {
      const parsed = JSON.parse(obj) as { todos?: unknown }
      if (Array.isArray(parsed.todos)) {
        return [...new Set(parsed.todos.map((x) => String(x).trim()).filter((x) => x !== ''))]
      }
    } catch { /* 落到下面 */ }
  }
  // 既没有数组也没有对象：只有确实带列表标记时才按行兜底，
  // 否则模型的一句解释（「没有需要跟进的事项」）会被当成待办，属于编造。
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '')
  const marked = lines.filter((line) => /^(?:[-*•]|\d+[.、)])\s*/.test(line))
  if (marked.length === 0) return []
  return [...new Set(marked
    .map((line) => line.replace(/^(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter((line) => line !== '' && line !== '[]'))]
}

/** 一眼就能看出是「凑结构」的空话；出现即视为机械填充。 */
const FILLER_PHRASES = [
  '进行了沟通', '交换了意见', '相关情况', '具体情况', '未再展开', '已对齐',
  '双方进行了', '就相关', '进一步沟通', '保持沟通', '后续再议',
]

/**
 * 判断一份纪要是不是「太机械/太空」。
 *
 * 只做可判定的部分，不猜文风：
 *   · 逐字稿够长、纪要却极短 —— 明显漏了内容
 *   · 出现凑数空话 —— 模板填充
 *   · 短通话被硬拆成多节 —— 为结构造节
 * 逐字稿本身很短（不到 30 秒）时一律放行：短记本来就应该短。
 */
export function assessReportQuality(
  report: string,
  transcript: string,
  durationSec: number,
): { ok: boolean; reasons: string[] } {
  const text = String(report ?? '').trim()
  const source = String(transcript ?? '').trim()
  const reasons: string[] = []
  if (text === '') return { ok: false, reasons: ['纪要为空白'] }

  const filler = FILLER_PHRASES.filter((p) => text.includes(p))
  if (filler.length > 0) reasons.push(`出现空话：${filler.join('、')}`)

  // 信息密度：逐字稿 300 字以上，纪要不足 120 字，基本是漏内容
  if (source.length >= 300 && text.length < 120) {
    reasons.push(`纪要仅 ${text.length} 字，与逐字稿 ${source.length} 字不匹配`)
  }

  // 不足 30 秒的通话最多 1 节；硬拆多节就是为结构造节
  const sections = (text.match(/^#{1,3}\s+/gm) ?? []).length
  if (durationSec > 0 && durationSec < 30 && sections > 1) {
    reasons.push(`${Math.round(durationSec)} 秒的通话被拆成 ${sections} 节`)
  }

  return { ok: reasons.length === 0, reasons }
}

/** 从模型输出里抠出 JSON（容忍 ```json 围栏与前后废话）。 */
export function parseSummaryJson(raw: string): {
  summary?: string
  todos?: string[]
  views?: CallSummaryViews
} {
  const text = String(raw ?? '').trim()
  const fenced = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const j = JSON.parse(fenced.slice(start, end + 1)) as Record<string, unknown>
      const summary = typeof j.summary === 'string' ? j.summary : undefined
      const todosRaw = j.todos
      const todos = Array.isArray(todosRaw)
        ? todosRaw.map((x) => String(x)).filter((x) => x.trim() !== '')
        : undefined
      const views = parseSummaryViews(j)
      if (summary !== undefined || todos !== undefined || views !== undefined) {
        // 有报告就把它当主纪要，兼容只认 summary 的老路径（搜索/导出/列表）
        return { summary: summary ?? views?.report, todos, views }
      }
    } catch { /* 落到下面的兜底 */ }
  }
  return { summary: text === '' ? undefined : text, todos: [] }
}

/** `mm:ss` / `1:02:03` → 毫秒；纯数字按秒。失败返回 undefined。 */
function clockToMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value * 1000)
  const text = String(value ?? '').trim()
  if (text === '') return undefined
  const parts = text.split(':').map((x) => Number(x))
  if (parts.some((x) => !Number.isFinite(x))) return undefined
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000)
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000)
  return undefined
}

/** 把模型给的 report / mind / overview / topics 归一成多视图；一项都没有时返回 undefined。 */
function parseSummaryViews(j: Record<string, unknown>): CallSummaryViews | undefined {
  const str = (v: unknown): string => typeof v === 'string' ? v.trim() : ''
  // 只认显式的多视图字段；不能拿老格式的 summary 冒充 report，
  // 否则「补全多视图」的筛选会以为老录音已经有视图而跳过。
  const report = str(j.report)
  const mind = str(j.mind) || str(j.mindmap)
  const overview = str(j.overview)
  const topicsRaw = Array.isArray(j.topics) ? j.topics : (Array.isArray(j.realtime) ? j.realtime : [])
  const realtime = topicsRaw
    .map((t) => {
      const o = (t ?? {}) as Record<string, unknown>
      const content = str(o.content)
      if (content === '') return null
      const startMs = clockToMs(o.start ?? o.startMs)
      const endMs = clockToMs(o.end ?? o.endMs)
      return { title: str(o.title), content, ...(startMs !== undefined ? { startMs } : {}), ...(endMs !== undefined ? { endMs } : {}) }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
  const views: CallSummaryViews = {}
  if (report !== '') views.report = report
  if (mind !== '') views.mind = mind
  if (overview !== '') views.overview = overview
  if (realtime.length > 0) views.realtime = realtime
  return Object.keys(views).length === 0 ? undefined : views
}

/** 下载命令：settings → meta.json 的 downloadCommand（本机自定义，不进包）。 {url} 占位。 */
function resolveDownloadCommand(configured: string | undefined, dataDir: string): string {
  const v = (configured ?? '').trim()
  if (v !== '') return v
  try {
    const p = join(dataDir, 'meta.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
      return String(j.downloadCommand ?? '').trim()
    }
  } catch { /* ignore */ }
  return ''
}

/** 首选识别来源：settings → cloud-asr.json 的 prefer → local。 */
function resolvePrefer(value: Config): 'local' | 'cloud' {
  const v = (value.asrPrefer ?? '').trim()
  if (v === 'cloud' || v === 'local') return v
  try {
    const p = join(resolveDataDir(value.dataDir), 'cloud-asr.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
      if (j.prefer === 'cloud' || j.prefer === 'local') return j.prefer
      if (String(j.url ?? '').trim() !== '') return 'cloud'
    }
  } catch { /* ignore */ }
  return 'local'
}

/** 云端 ASR 配置：settings 优先，其次读 <dataDir>/cloud-asr.json（免重启改文件）。 */
function resolveCloudAsr(value: Config): { url: string; key: string; model: string } {
  const fromCfg = {
    url: (value.cloudAsrUrl ?? '').trim(),
    key: (value.cloudAsrKey ?? '').trim(),
    model: (value.cloudAsrModel ?? '').trim(),
  }
  if (fromCfg.url !== '' && fromCfg.model !== '') return fromCfg
  try {
    const p = join(resolveDataDir(value.dataDir), 'cloud-asr.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
      return {
        url: String(j.url ?? '').trim(),
        key: String(j.key ?? '').trim(),
        model: String(j.model ?? '').trim(),
      }
    }
  } catch { /* 读不到就用空配置 */ }
  return { url: '', key: '', model: '' }
}

export function apply(ctx: Context, config: Config = {}): void {
  try {
    applyInner(ctx, config)
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[callrec] apply failed:', e)
    throw e
  }
}

function applyInner(ctx: Context, config: Config = {}): void {
  let current: () => Config = () => config
  const resolve = (): Config => ({
    enabled: current().enabled ?? true,
    dataDir: current().dataDir,
    recordingsDir: current().recordingsDir,
    asrLanguage: current().asrLanguage ?? 'zh',
    whisperModel: current().whisperModel ?? 'large-v3',
    cloudAsrUrl: current().cloudAsrUrl,
    cloudAsrKey: current().cloudAsrKey,
    cloudAsrModel: current().cloudAsrModel,
    asrPrefer: current().asrPrefer ?? 'local',
    inboxDir: current().inboxDir,
    summaryProvider: current().summaryProvider,
    summaryModel: current().summaryModel,
  })
  const token = {}

  const sync = (): void => {
    if (activeSurface !== undefined) { activeSurface.dispose(); activeSurface = undefined }
    const value = resolve()
    if (!value.enabled) return
    // 录音目录以 meta.json 里记住的为准（那是唯一的事实来源），
    // 索引 / 转写 / 元数据全部落在该目录内，不再有第二个存放点。
    let recDir = resolveRecordingsDir(value.recordingsDir)
    try {
      const metaPath = join(resolveDataDir(value.dataDir), 'meta.json')
      if (existsSync(metaPath)) {
        const m = JSON.parse(readFileSync(metaPath, 'utf8')) as { recordingsDir?: string }
        if (typeof m.recordingsDir === 'string' && m.recordingsDir !== '') recDir = m.recordingsDir
      }
    } catch { /* 用默认值 */ }
    // 索引/转写跟录音同目录（唯一数据位置）；dataDir 只放目录指针与云端识别配置
    const store = createCallRecStore(resolveDataDir(value.dataDir), recDir, '')
    // 构造时已做过一次索引体检（修主键/修路径/收录新文件），这里不再重复扫盘
    // 上次进程被杀留下的 running 不会自己结束，启动时清掉，否则自动流水线永远跳过它
    if (!bootRunningCleaned) {
      bootRunningCleaned = true
      try {
        for (const r of store.list()) {
          const d = store.detail(r.id)
          if (d.asrStatus === 'running') {
            store.saveDetail({ ...d, asrStatus: 'failed', error: '上次识别被中断（DSH 重启），请重新点转写' })
          }
          if (d.sumStatus === 'running') {
            store.saveDetail({ ...d, sumStatus: 'failed', error: '上次提炼被中断（DSH 重启）' })
          }
        }
      } catch { /* 单条失败不影响挂载 */ }
    }

    const speech = ctx.get('speechToText') as SpeechLike | undefined
    const llm = ctx.get('llm') as LlmLike | undefined
    const defaultModel = ctx.get('agentDefaultModel') as DefaultModelLike | undefined

    const transcribe = async (file: string, language: string): Promise<string> => {
      // 0) 云犀录音是真·左右分轨：按声道分别识别再按时间合并，说话人天然准确
      if (funasrReady && isSplitTrack(file)) {
        const { left, right } = splitChannels(file)
        try {
          const [ls, rs] = await Promise.all([
            funasrSegments(left, language),
            funasrSegments(right, language),
          ])
          const merged = [
            ...ls.map((x) => ({ ...x, who: 1 })),
            ...rs.map((x) => ({ ...x, who: 2 })),
          ].sort((a, b) => a.start - b.start)
          const text = merged.map((x) => {
            const sec = x.start / 1000
            return `[${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}] 说话人${x.who}：${x.text}`
          }).join('\n')
          if (text.trim() !== '') return text
        } catch (e) {
          ctx.logger?.warn?.(`callrec: 分轨识别失败，回退整轨：${e instanceof Error ? e.message : String(e)}`)
        } finally {
          rmSync(join(left, '..'), { recursive: true, force: true })
        }
      }
      // 1) funasr：本地 SenseVoice + 说话人分离（CAM++），输出带时间轴
      if (funasrReady) {
        try {
          const out = await runFunasr(file, language)
          if (out.trim() !== '') return out
        } catch (e) {
          ctx.logger?.warn?.(`callrec: funasr 失败，回退：${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // 2) 宿主自带的本地语音识别服务（音频不出本机）
      if (speech !== undefined) {
        try {
          const audio = new Uint8Array(readFileSync(file))
          const spec = speech.resolve({ audio, language })
          const t = await speech.transcribe(spec, AbortSignal.timeout(30 * 60 * 1000))
          const text = String(t?.text ?? '').trim()
          if (text !== '') return text
        } catch (e) {
          ctx.logger?.warn?.(`callrec: speechToText 识别失败，回退 whisper：${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // 2) 回退：本机 whisper CLI（openai-whisper，模型已缓存）
      return await runWhisper(file, language, value.whisperModel ?? 'large-v3')
    }

    const catalog = async (): Promise<string> => {
      try {
        const res = await fetch(`http://127.0.0.1:${ctx.webServer.port}/api/agentlex/read`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
        })
        const j = await res.json() as { success?: boolean; data?: { cases?: Array<Record<string, unknown>>; projects?: Array<Record<string, unknown>> } }
        const cases = (j.data?.cases ?? []).slice(0, 80).map((c) => `案件 ${String(c.id ?? '')}|${String(c.name ?? c.title ?? '')}`)
        const projects = (j.data?.projects ?? []).slice(0, 40).map((p) => `非诉 ${String(p.id ?? '')}|${String(p.name ?? p.title ?? '')}`)
        return [...cases, ...projects].join('\n')
      } catch { return '' }
    }

    const summarize = async (
      transcript: string,
      meta: { who: string; callType: string; startTime: string; durationSec?: number },
    ): Promise<{ summary?: string; todos?: string[]; model?: string; views?: CallSummaryViews }> => {
      const durationSec = Number(meta.durationSec ?? 0) || 0
      if (llm === undefined) throw new Error('宿主的模型服务不可用（llm）')
      const sel = defaultModel?.currentSelection()
      if (sel === undefined) throw new Error('没有可用的默认模型')
      const provider = (value.summaryProvider ?? '').trim() || sel.provider
      const modelId = (value.summaryModel ?? '').trim() || sel.model
      // 逐字稿若带 [mm:ss]，议题才能落到时间轴上；没有就当纯文本处理，不要编时间
      const hasClock = /\[\d{2}:\d{2}\]/.test(transcript)
      const system = [
        '你是律师的通话/会议整理助手。用户给你一段逐字稿（语音识别，可能有错字）。',
        '按「讯飞会议纪要」的写法整理：短标题 + 要点列表，不要写成大段散文。',
        '',
        '只输出 JSON，不要解释、不要代码围栏：',
        '{"overview":"一句话","report":"Markdown 报告","mind":"层级 Markdown","topics":[{"title":"","start":"mm:ss","end":"mm:ss","content":""}],"todos":["…"]}',
        '',
        '写法要求（务必照做）：',
        '1. overview：一句话说清这通电话/会议办了什么、结果如何，不超过 45 字；不要「本次通话中」这类开头。',
        '2. report：详略跟着信息量走，绝不为凑结构造节。',
        '   · 逐字稿很短（不到 30 秒、只有一句结论）的：不分节，直接写 2-4 行短记，把谁、什么事、结果说清即可。',
        '   · 30 秒到 3 分钟：2-3 节；更长或议题多：3-5 节。',
        '   · 小节标题取自这段沟通里的具体话题（「历城立案受阻」「二期款审批」），不要「沟通结论」「基本面」这类模板名。',
        '   · 每条要点以「- 」开头，写具体事实：谁、做了什么、什么条件、什么数字或期限。',
        '     禁止「双方进行了沟通」「就相关问题交换意见」这类空话；也不要把「已对齐」「未再展开」当成内容凑数。',
        '   · 复杂的一节允许用缩进子项展开因果，例如：',
        '     - **管辖分歧**：历下称房屋在历城，要求改去历城立案。',
        '       - 合同写的是历下，属协议管辖，历下以房屋所在地推脱缺乏直接依据。',
        '   · 对方的关键原话可以短引，用「」包住、不超过 12 字，用来体现真实态度。',
        '   · 通话类要回答：这通电话因何打来、对方什么态度或条件、谈成了什么、卡在哪、我方下一步。',
        '     会议类要回答：几个议题、各自结论、谁负责什么、还有什么没定。',
        '   · 属于你的推断而非原话直述的结论，句末标「（判断）」，全文最多 2 处。',
        '   · 不要复述逐字稿；不要写「未提及……」「需补充确认……」这类元陈述。',
        '3. mind：与 report 同结构的层级标题，只用 # ## ### ####，不要列表符号。',
        '   # 一句话主题 / ## 大议题 / ### 具体事项 / #### 关键事实（每条不超过 20 字）',
        '4. topics：按推进顺序切 3-6 段；title 不超过 10 字；content 用「##### 小节名」加「- 要点」。',
        hasClock
          ? '   逐字稿每行开头有 [mm:ss]，start/end 填该议题实际出现的起止时间，写成 "mm:ss"。'
          : '   逐字稿没有时间信息，topics 里不要写 start/end。',
        '5. todos：只提取我方要做的事，一句一条、带时间或对象；没有就给 []。',
        '6. 「（待核）」只用于人名/金额/期限确实听不清处，全文最多 2 处；正常信息不要标。',
        '7. 不编造。给了「案源目录」且待办明显归属某案时，在该条末尾标「（关联：名称）」。',
        '',
        'report 的写法示例（只示范详略与层次，不要照抄内容）：',
        '## 历城立案受阻',
        '- **现状**：历下法院称房屋在历城祝甸，要求改去历城立案。',
        '- **依据**：合同约定历下管辖，属协议管辖。',
        '  - 历下以房屋所在地推脱，缺乏直接法条支撑（判断）。',
        '- **对方态度**：愿意配合换法院，但担心公司那边不好交代。',
        '## 下一步',
        '- 先向历城提交，看窗口是否接收。',
        '- 若历城以协议管辖退回，再请两地法院协调。',
      ].join('\n')
      const cat = await catalog()
      const user = [
        `通话时间：${meta.startTime}`,
        `方向：${meta.callType}`,
        `对方：${meta.who}`,
        cat === '' ? '' : `\n案源目录：\n${cat}`,
        `\n逐字稿：\n${transcript}`,
      ].join('\n')
      const runOnce = async (systemPrompt: string): Promise<string> => {
        let out = ''
        const stream = llm.stream({
          provider,
          model: modelId,
          system: systemPrompt,
          messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
          // 报告 + 思维导图 + 分议题要点比原来的一份纪要长得多，给足预算
          maxTokens: 3200,
          temperature: 0.2,
        })
        for await (const chunk of stream) {
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text
        }
        return out
      }

      const out = await runOnce(system)
      const first = parseSummaryJson(out)
      const report = first.views?.report ?? first.summary ?? ''
      const verdict = assessReportQuality(report, transcript, durationSec)
      if (verdict.ok) return { ...first, model: `${provider}/${modelId}` }

      // 不合格：把问题原样告诉模型，再跑一次（只重跑一次，避免无限循环）
      const retryHint = [
        '',
        '【上一次的输出不合格，请重写】',
        `问题：${verdict.reasons.join('；')}`,
        '要求：删掉所有凑数空话；短通话不要分节；每条要点必须是具体事实；',
        '允许用缩进子项写清因果；对方原话可短引；你的推断标「（判断）」。',
      ].join('\n')
      const second = parseSummaryJson(await runOnce(system + retryHint))
      const secondReport = second.views?.report ?? second.summary ?? ''
      // 仍然不合格就用第二版（它至少被明确指出过问题），不阻塞流程
      return { ...(secondReport === '' ? first : second), model: `${provider}/${modelId}` }
    }

    /**
     * 从已有纪要正文里提取「我方待办」。
     *
     * 讯飞的 todo_list 对很多会议/通话是空的，但报告与分议题里往往写了「后续安排」。
     * 这一步只读文本、只跑本地模型，不碰音频，也不重新转写。
     */
    const extractTodos = async (
      text: string,
      meta: { who: string; callType: string; startTime: string },
    ): Promise<{ todos: string[]; model?: string }> => {
      if (llm === undefined) throw new Error('宿主的模型服务不可用（llm）')
      const sel = defaultModel?.currentSelection()
      if (sel === undefined) throw new Error('没有可用的默认模型')
      const provider = (value.summaryProvider ?? '').trim() || sel.provider
      const modelId = (value.summaryModel ?? '').trim() || sel.model
      const system = [
        '你是律师助理。给你一份通话/会议纪要，请提取「我方需要做的事」，输出严格 JSON 数组，例如 ["下周一核实款项到账"]。',
        '规则：',
        '1. 只提取需要我方（律师或委托人）去执行的动作；对方要做的事、纯信息陈述、结论判断都不要。',
        '2. 每条一句话，尽量带时间与对象，例如「周三前把方案发给对方代理人」。',
        '3. 只依据给定内容，不补充、不推测、不重复；同一件事只出现一次。',
        '4. 一条都没有就输出 []，不要为了凑数编造。',
        '5. 不要输出任何解释文字或代码围栏。',
      ].join('\n')
      const user = [
        `通话时间：${meta.startTime}`,
        `方向：${meta.callType}`,
        `对方：${meta.who}`,
        `\n纪要正文：\n${text}`,
      ].join('\n')
      let out = ''
      const stream = llm.stream({
        provider,
        model: modelId,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
        maxTokens: 800,
        temperature: 0.1,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text
      }
      // 空输出说明模型没跑起来（或没有可用凭据），要和「确实没有待办」区分开，
      // 否则界面会误报「没有需要跟进的事项」。
      if (String(out).trim() === '') throw new Error(`模型没有返回内容（${provider}/${modelId}），检查默认模型是否可用`)
      return { todos: parseTodoList(out), model: `${provider}/${modelId}` }
    }

    const taskApi = async (path: string, body: unknown): Promise<unknown> => {
      const res = await fetch(`http://127.0.0.1:${ctx.webServer.port}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({})) as { success?: boolean; error?: string }
      if (!res.ok || json.success === false) throw new Error(json.error ?? `任务中心返回 ${res.status}`)
      return json
    }

    // 一次性库维护：新版本接管后跑一次「统一命名 + 恢复 _orphans + 去重」。
    // 用 meta.json 里的 maintenanceVersion 记住已完成，之后每次启动不再动文件。
    const MAINTENANCE_VERSION = 'callrec-naming-v2-contacts'
    let repairTimer: ReturnType<typeof setTimeout> | undefined
    let autoTimer: ReturnType<typeof setTimeout> | undefined
    try {
      if (store.maintenanceVersion() !== MAINTENANCE_VERSION) {
        repairTimer = setTimeout(() => {
          try {
            const port = ctx.webServer.port
            void fetch(`http://127.0.0.1:${port}/api/agentlex-callrec/repair`, {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ dryRun: false }),
            }).then(async (r) => {
              const j = await r.json().catch(() => null) as { success?: boolean } | null
              if (j?.success === true) store.markMaintenance(MAINTENANCE_VERSION)
            }).catch(() => { /* 下次启动再试 */ })
          } catch { /* fiber 已卸载，忽略 */ }
        }, 6000)
        repairTimer.unref?.()
      }
    } catch { repairTimer = undefined }

    // 维护之后再跑自动流水线：把还没转写/提炼的录音自动补上。
    // 必须自己 try/catch 并随 surface 清理——fiber 卸载后再碰 ctx.webServer 会抛
    // 「cannot get required service in inactive context」把整个宿主带崩。
    try {
      autoTimer = setTimeout(() => {
        try {
          const port = ctx.webServer.port
          void fetch(`http://127.0.0.1:${port}/api/agentlex-callrec/auto`, { method: 'POST' }).catch(() => {})
        } catch { /* fiber 已卸载，忽略 */ }
      }, 25000)
      autoTimer.unref?.()
    } catch { autoTimer = undefined }

    const deps: RouteDeps = {
      store,
      transcribe,
      summarize,
      extractTodos,
      taskApi,
      asrProvider: speech !== undefined ? 'dsh' : 'whisper',
      localAsrName: funasrReady ? 'funasr-sensevoice' : (speech !== undefined ? 'DSH 本地模型' : 'whisper'),
      asrPrefer: resolvePrefer(value),
      cloudAsr: resolveCloudAsr(value),
    }
    const disposeRoutes = makeRoutes(ctx, deps)
    const disposeTools = registerCallRecTools(ctx, store)
    const disposePrompt = ctx.systemPrompt.section({
      name: 'plugin:agentlex-callrec',
      order: 172,
      text: CALLREC_GUIDANCE,
    })
    activeSurface = {
      token,
      dispose: () => {
        if (autoTimer !== undefined) clearTimeout(autoTimer)
        if (repairTimer !== undefined) clearTimeout(repairTimer)
        disposePrompt()
        disposeTools()
        disposeRoutes()
      },
    }
  }

  const disposeSettings = installSettingsSection(ctx, CALLREC_SETTINGS_NAMESPACE, Config, config, {
    setSource: (source) => { current = source; sync() },
    onChange: sync,
  })

  ctx.effect(() => () => { disposeSettings(); disposeSurface(token) }, 'dsh-legal-suite/callrec: teardown')
  sync()
}

/** funasr 是否可用（本地 SenseVoice + CAM++ 说话人分离）。 */
let funasrReady = false
try {
  funasrReady = spawnSync('funasr', ['--version'], { timeout: 15000 }).status === 0
} catch { funasrReady = false }

/** 把 funasr 的分段结果格式化成带说话人与时间轴的文本。 */
export function formatSegments(segments: Array<Record<string, unknown>>): string {
  const lines: string[] = []
  for (const seg of segments) {
    const text = String(seg.text ?? seg.sentence ?? '').trim()
    if (text === '') continue
    const spkRaw = seg.speaker ?? seg.spk ?? seg.spk_id
    let who = ''
    if (spkRaw !== undefined && spkRaw !== null) {
      const n = Number(spkRaw)
      // funasr 的 speaker 从 1 起；其它来源可能从 0 起
      who = `说话人${Number.isFinite(n) ? (n >= 1 ? n : n + 1) : 1}：`
    }
    let start = Number(seg.start ?? seg.begin ?? 0)
    if (!Number.isFinite(start)) start = 0
    if (start > 600) start = start / 1000   // funasr 输出毫秒
    const ts = `[${String(Math.floor(start / 60)).padStart(2, '0')}:${String(Math.floor(start % 60)).padStart(2, '0')}] `
    lines.push(`${ts}${who}${text}`)
  }
  return lines.join('\n')
}

/** 读 wav 声道数。 */
export function wavChannels(file: string): number {
  try {
    const fd = readFileSync(file)
    if (fd.length < 24 || fd.toString('ascii', 0, 4) !== 'RIFF') return 1
    return fd.readUInt16LE(22)
  } catch { return 1 }
}

/** 左右声道是否承载不同内容（真分轨）。 */
export function isSplitTrack(file: string): boolean {
  try {
    const p = probeTrack(file)
    return p.channels === 2 && p.ratio > 0.15
  } catch { return false }
}

/** 诊断：返回声道数与左右差异比例。 */
export function probeTrack(file: string): { channels: number; ratio: number } {
  const buf = readFileSync(file)
  const channels = wavChannels(file)
  let diff = 0
  let n = 0
  for (let i = 44; i + 3 < buf.length && n < 800000; i += 4, n += 1) {
    if (Math.abs(buf.readInt16LE(i) - buf.readInt16LE(i + 2)) > 64) diff += 1
  }
  return { channels, ratio: n === 0 ? 0 : diff / n }
}

/** 用 ffmpeg 把立体声拆成两个单声道文件。 */
function splitChannels(file: string): { left: string; right: string } {
  const dir = mkdtempSync(join(tmpdir(), 'callrec-split-'))
  const left = join(dir, 'L.wav')
  const right = join(dir, 'R.wav')
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file,
    '-filter_complex', 'channelsplit=channel_layout=stereo[L][R]',
    '-map', '[L]', left, '-map', '[R]', right], { timeout: 120000 })
  if (r.status !== 0) throw new Error('拆声道失败')
  return { left, right }
}

/** 用 funasr 取分段（不排版），返回 [{start,end,text}]。 */
function funasrSegments(file: string, language: string): Promise<Array<{ start: number; end: number; text: string }>> {
  return new Promise((resolve, reject) => {
    const outDir = mkdtempSync(join(tmpdir(), 'callrec-funasr-'))
    const child = spawn('funasr', [
      '--model', process.env.CALLREC_FUNASR_MODEL ?? 'sensevoice',
      '--spk', // 不带 --spk 时 funasr 只给整段 text、不给 segments，分轨合并会拿到空数组
      '-f', 'json', '-l', language, '-o', outDir, file,
    ], { env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr?.on('data', (b: Buffer) => { err += b.toString('utf8') })
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('funasr 超时')) }, 30 * 60 * 1000)
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`funasr 启动失败：${e.message}`)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      try {
        const files = readdirSync(outDir).filter((f) => f.endsWith('.json'))
        if (files.length === 0) { reject(new Error(`funasr 退出码 ${String(code)}：${err.slice(-300)}`)); return }
        const raw = JSON.parse(readFileSync(join(outDir, files[0]!), 'utf8')) as Record<string, unknown>
        const segs = (Array.isArray(raw) ? raw : (raw.segments ?? raw.sentences ?? [])) as Array<Record<string, unknown>>
        resolve(segs.map((g) => ({
          start: Number(g.start ?? g.begin ?? 0) || 0,
          end: Number(g.end ?? 0) || 0,
          text: String(g.text ?? '').trim(),
        })).filter((g) => g.text !== ''))
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
      } finally {
        rmSync(outDir, { recursive: true, force: true })
      }
    })
  })
}

/** 用本机 funasr CLI 转写（带说话人分离）。 */
function runFunasr(file: string, language: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const outDir = mkdtempSync(join(tmpdir(), 'callrec-funasr-'))
    const child = spawn('funasr', [
      '--model', process.env.CALLREC_FUNASR_MODEL ?? 'sensevoice',
      '--spk',
      '-f', 'json',
      '-l', language,
      '-o', outDir,
      file,
    ], { env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr?.on('data', (b: Buffer) => { err += b.toString('utf8') })
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('funasr 超时')) }, 30 * 60 * 1000)
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`funasr 启动失败：${e.message}`)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      try {
        const files = readdirSync(outDir).filter((f) => f.endsWith('.json'))
        if (files.length === 0) { reject(new Error(`funasr 退出码 ${String(code)}：${err.slice(-300)}`)); return }
        const raw = JSON.parse(readFileSync(join(outDir, files[0]!), 'utf8')) as unknown
        const segs = Array.isArray(raw)
          ? raw as Array<Record<string, unknown>>
          : ((raw as Record<string, unknown>).segments ?? (raw as Record<string, unknown>).sentences ?? (raw as Record<string, unknown>).result ?? []) as Array<Record<string, unknown>>
        if (!Array.isArray(segs) || segs.length === 0) {
          const text = String((raw as Record<string, unknown>).text ?? '')
          resolve(text)
          return
        }
        resolve(formatSegments(segs))
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
      } finally {
        rmSync(outDir, { recursive: true, force: true })
      }
    })
  })
}

/** 用本机 whisper CLI 转写一个 wav，返回文本。 */
function runWhisper(file: string, language: string, model: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const outDir = mkdtempSync(join(tmpdir(), 'callrec-asr-'))
    const args = [
      file,
      '--model', process.env.CALLREC_WHISPER_MODEL ?? model,
      '--language', language,
      // json 而不是 txt：要拿分段起止时间，才能像云端识别那样给逐字稿打 [mm:ss]，
      // 「实时摘要」的议题时间轴也依赖它；纯 txt 没有任何时间信息。
      '--output_format', 'json',
      '--output_dir', outDir,
      '--verbose', 'False',
      '--fp16', 'False',
    ]
    const child = spawn(process.env.CALLREC_WHISPER_BIN ?? 'whisper', args, {
      env: { ...process.env },
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let err = ''
    child.stderr?.on('data', (b: Buffer) => { err += b.toString('utf8') })
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('whisper 超时（30 分钟）')) }, 30 * 60 * 1000)
    child.on('error', (e) => { clearTimeout(timer); rmSync(outDir, { recursive: true, force: true }); reject(new Error(`whisper 启动失败：${e.message}`)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      try {
        const base = join(outDir, `${String(file).split('/').pop() ?? ''}`.replace(/\.wav$/i, ''))
        const jsonPath = `${base}.json`
        if (existsSync(jsonPath)) {
          resolve(formatWhisperJson(readFileSync(jsonPath, 'utf8')))
          return
        }
        const txtPath = `${base}.txt`
        if (existsSync(txtPath)) {
          resolve(readFileSync(txtPath, 'utf8').trim())
          return
        }
        reject(new Error(`whisper 退出码 ${String(code)}：${err.slice(-300)}`))
      } finally {
        rmSync(outDir, { recursive: true, force: true })
      }
    })
  })
}

/** whisper 的 json 分段 → `[mm:ss] 文本` 逐行，与云端识别的逐字稿格式对齐。 */
export function formatWhisperJson(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { segments?: Array<{ start?: number; text?: string }>; text?: string }
    const segs = Array.isArray(parsed.segments) ? parsed.segments : []
    const lines = segs
      .map((s) => {
        const text = String(s.text ?? '').trim()
        if (text === '') return ''
        const total = Math.max(0, Math.floor(Number(s.start ?? 0)))
        return `[${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}] ${text}`
      })
      .filter((x) => x !== '')
    if (lines.length > 0) return lines.join('\n')
    return String(parsed.text ?? '').trim()
  } catch {
    return ''
  }
}

/** agent 侧工具：查录音列表 / 读单条录音的逐字稿与纪要。 */
export function registerCallRecTools(
  ctx: Context,
  store: ReturnType<typeof createCallRecStore>,
): () => void {
  const disposers: Array<() => void> = []
  const renderJson = (_args: unknown, value: unknown): Array<{ type: 'text'; text: string }> => [
    { type: 'text', text: JSON.stringify(value, null, 2) },
  ]

  disposers.push(ctx.tools.register(defineTool({
    name: 'callrec_list',
    description: '列出本地已归档的通话录音（来自联通云犀）。可按联系人/号码/关键词/日期过滤，返回通话时间、方向、对方、时长、转写状态。',
    parameters: {
      query: { type: 'string', description: '按联系人、号码或文件名模糊匹配' },
      date: { type: 'string', description: '只看某天，格式 yyyy-MM-dd' },
      limit: { type: 'number', description: '返回条数上限，默认 20' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: { query?: string; date?: string; limit?: number }): Promise<JsonValue> {
      const q = String(args?.query ?? '').trim().toLowerCase()
      const date = String(args?.date ?? '').trim()
      const limit = Math.max(1, Math.min(Number(args?.limit ?? 20) || 20, 100))
      const hits = store.list()
        .filter((r) => {
          if (r.deleted === true) return false
          if (date !== '' && !String(r.startTime).startsWith(date)) return false
          if (q === '') return true
          const hay = `${r.contact ?? ''} ${r.fullNumber ?? ''} ${r.callerNo} ${r.calledNo} ${r.file}`.toLowerCase()
          return hay.includes(q)
        })
        .slice(0, limit)
        .map((r) => ({
          id: r.id,
          startTime: r.startTime,
          callType: r.callType,
          who: r.contact ?? r.fullNumber ?? r.callerNo,
          duration: r.duration,
          matchStatus: r.matchStatus ?? (r.missing === true ? 'missing' : 'matched'),
          missing: r.missing === true,
          asr: r.asr ?? 'none',
          hasSummary: r.hasSummary === true,
        }))
      return {
        total: store.list().filter((r) => r.deleted !== true).length,
        missing: store.list().filter((r) => r.missing === true).length,
        returned: hits.length,
        items: hits,
      }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'recording_ingest',
    description: '把云犀录音入库：传 url（云犀一次性下载链接）→ 插件下载 wav → 按 callId 去重 → 用本机通话记录（时间±180s + 时长容差）补全号码与呼入/呼出 → 统一命名 YYYY-MM-DD_HHMMSS_方向_号码_时长s_id8.wav → 写入唯一索引。也可传 file（本地已下载的 wav 路径）走同一套命名/匹配。返回 matchStatus：matched=已对上通话记录，unmatched=只按时间命名（号码/方向待补，可再跑 callrec_repair）。链接一次性，失败会返回明确原因。',
    parameters: {
      url: { type: 'string', description: '云犀下载页链接（含 downloadId 与 downloadCode）' },
      file: { type: 'string', description: '可选：本地 wav 绝对路径（不用链接时）' },
      id: { type: 'string', description: '可选：文件名里没有 callId 时手动指定 32 位 callId' },
      time: { type: 'string', description: '可选：没有 callId 时手动指定通话时间 yyyy-MM-dd HH:mm:ss' },
      source: { type: 'string', description: '可选：来源渠道 yunxi/viaim/icloud/auday/local。传 url 时默认 yunxi；不传时按主键与命名推断' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: { url?: string; file?: string; id?: string; time?: string; source?: string }): Promise<JsonValue> {
      const pickSource = (): 'yunxi' | 'viaim' | 'icloud' | 'auday' | 'local' | undefined => {
        const v = String(args?.source ?? '').trim()
        return v === 'yunxi' || v === 'viaim' || v === 'icloud' || v === 'auday' || v === 'local' ? v : undefined
      }
      const url = String(args?.url ?? '').trim()
      const file = String(args?.file ?? '').trim()
      if (url !== '') {
        const r = await ingestLink(url, { store, recordingsDir: store.recordingsDir })
        return r as unknown as JsonValue
      }
      if (file !== '') {
        const r = await ingestFile(file, { store, recordingsDir: store.recordingsDir }, {
          id: String(args?.id ?? '').trim() || undefined,
          time: String(args?.time ?? '').trim() || undefined,
          source: pickSource(),
        })
        return r as unknown as JsonValue
      }
      return { ok: false, error: '缺少 url（云犀链接）或 file（本地 wav 路径）' }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'viaim_sync',
    description: '把科大讯飞 viaim 耳机录的现场录音/通话录音自动同步进本地录音库：调本机已登录的官方 viaim-cli 列录音 → 逐条取音频直链 → 立即下载 → 走同一套命名/去重/索引（source=viaim，kind=meeting/call）。直链是阿里云 OSS 预签名、会过期，所以只能「列出即下载」。台账 viaim-sync.json 只增不减，跟云犀同步互不影响。想先看有多少条待拉就传 dryRun=true。传 status=true 只查 viaim-cli 装没装/登没登录。',
    parameters: {
      status: { type: 'boolean', description: '只查 viaim-cli 是否安装与登录' },
      dryRun: { type: 'boolean', description: '只列不下载，看本次会拉哪些' },
      limit: { type: 'number', description: '本次最多处理条数，默认 30' },
      since: { type: 'string', description: '起始时间 yyyy-MM-dd HH:mm:ss；缺省按台账水位，首次回看 30 天' },
      kinds: { type: 'string', description: '录音类型，逗号分隔：call 通话 / live 现场 / media 音视频；默认 call,live' },
      force: { type: 'boolean', description: '连台账里做过的也重做（仅排障）' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: {
      status?: boolean; dryRun?: boolean; limit?: number; since?: string; kinds?: string; force?: boolean
    }): Promise<JsonValue> {
      if (args?.status === true) {
        return (await viaimAvailability()) as unknown as JsonValue
      }
      const sinceRaw = String(args?.since ?? '').trim()
      const sinceMs = sinceRaw === '' ? undefined : Date.parse(sinceRaw.replace(' ', 'T'))
      const kindsRaw = String(args?.kinds ?? '').trim()
      const kinds = kindsRaw === ''
        ? undefined
        : kindsRaw.split(',').map((s) => s.trim()).filter((s) => s === 'call' || s === 'live' || s === 'media') as ViaimKind[]
      const report = await syncViaim(store, { store, recordingsDir: store.recordingsDir }, {
        dryRun: args?.dryRun === true,
        limit: typeof args?.limit === 'number' && Number.isFinite(args.limit) ? args.limit : undefined,
        sinceMs: sinceMs !== undefined && Number.isFinite(sinceMs) ? sinceMs : undefined,
        kinds: kinds !== undefined && kinds.length > 0 ? kinds : undefined,
        force: args?.force === true,
      })
      return report as unknown as JsonValue
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'callrec_repair',
    description: '维护录音库：按唯一命名规则统一改名、按本机通话记录补全号码与方向、把 _orphans 里能认回 callId 的文件恢复、内容重复的移入 _duplicates。只移动不删除；认不出 callId 的文件原地保留并在报告里列出。建议先 dryRun=true 看报告。',
    parameters: {
      dryRun: { type: 'boolean', description: '只计算不移动文件，默认 false' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: { dryRun?: boolean }): Promise<JsonValue> {
      const { repairLibrary } = await import('./ingest.ts')
      return repairLibrary(store, store.recordingsDir, { dryRun: args?.dryRun === true }) as unknown as JsonValue
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'callrec_read',
    description: '读取一条通话录音的逐字稿与本地模型生成的纪要/待办。传 callrec_list 返回的 id。',
    parameters: {
      id: { type: 'string', description: '录音 id（callrec_list 返回的 id）' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: { id?: string }): Promise<JsonValue> {
      const id = String(args?.id ?? '')
      const rec = store.get(id)
      if (rec === undefined) return { found: false, message: `未找到录音 ${id}` }
      const detail = store.detail(id)
      const out: Record<string, JsonValue> = {
        found: true,
        id,
        startTime: rec.startTime,
        callType: rec.callType,
        who: rec.contact ?? rec.fullNumber ?? rec.callerNo ?? '',
        duration: rec.duration,
        asrStatus: detail.asrStatus ?? 'idle',
      }
      if (detail.transcript !== undefined) out.transcript = detail.transcript
      if (detail.summary !== undefined) out.summary = detail.summary
      if (detail.todos !== undefined) out.todos = detail.todos.map((t) => ({ text: t.text, done: t.done === true }))
      return out
    },
  })))

  return () => {
    for (const d of disposers) {
      try { d() } catch { /* noop */ }
    }
  }
}
