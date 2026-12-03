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
 * ⚠ 云犀的登录与下载**不随本插件分发**：它依赖非公开接口与逆向得到的
 * 客户端加密参数，公开发布会放大法律与合规风险。采集留在本机脚本里。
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
import { ingestLink } from './ingest.ts'
import { createCallRecStore, resolveDataDir, resolveRecordingsDir } from './store/callrec-store.ts'
import { makeRoutes, type RouteDeps } from './routes.ts'
import { installSettingsSection } from '../../shared/settings-adapter.ts'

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
  /** 本地云犀转写命令，{id} 会被替换成 callId；留空则隐藏「云犀转写」 */
  asrCommand?: string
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
  asrCommand: z.string().required(false),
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

function disposeSurface(owner: object): void {
  if (activeSurface !== undefined && activeSurface.token === owner) {
    activeSurface.dispose()
    activeSurface = undefined
  }
}

/** 从模型输出里抠出 JSON（容忍 ```json 围栏与前后废话）。 */
export function parseSummaryJson(raw: string): { summary?: string; todos?: string[] } {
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
      if (summary !== undefined || todos !== undefined) return { summary, todos }
    } catch { /* 落到下面的兜底 */ }
  }
  return { summary: text === '' ? undefined : text, todos: [] }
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
    asrCommand: (current().asrCommand ?? '').trim(),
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
    const store = createCallRecStore(
      recDir,   // 索引/元数据/转写与录音同处一个目录
      recDir,
      '',  // 收件目录已取消：只认录音目录，不再从下载夹搬文件
    )
    store.seed()
    store.rescan()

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
      meta: { who: string; callType: string; startTime: string },
    ): Promise<{ summary?: string; todos?: string[]; model?: string }> => {
      if (llm === undefined) throw new Error('宿主的模型服务不可用（llm）')
      const sel = defaultModel?.currentSelection()
      if (sel === undefined) throw new Error('没有可用的默认模型')
      const provider = (value.summaryProvider ?? '').trim() || sel.provider
      const modelId = (value.summaryModel ?? '').trim() || sel.model
      const system = [
        '你是律师的通话整理助手。用户会给你一段电话通话的逐字稿（语音识别结果，可能有错别字）。',
        '请输出严格的 JSON，不要任何解释文字，格式：',
        '{"summary": "要点纪要", "todos": ["待办1", "待办2"]}',
        '要求：',
        '1. summary 用 3-6 条分行要点，保留双方的关键事实、金额、期限、人名、地点、结论；',
        '2. todos 只提取「我方需要做的事」，每条一句、可执行、带时间/对象等要素；没有就给空数组；',
        '3. 不要编造逐字稿里没有的信息；识别明显存疑的地方标注「（待核）」；',
        '4. 如果下面给了「案源目录」，且某条待办明显归属某个案件/非诉项目，就在该条待办末尾用「（关联：名称）」标出；归属不明就不要标，绝不硬凑。',
        '5. 逐字稿若已带「说话人1/说话人2」标记，summary 里请用「对方」「我方」这类角色表述，并在不确定时写「对方（待核）」。',
      ].join('\n')
      const cat = await catalog()
      const user = [
        `通话时间：${meta.startTime}`,
        `方向：${meta.callType}`,
        `对方：${meta.who}`,
        cat === '' ? '' : `\n案源目录：\n${cat}`,
        `\n逐字稿：\n${transcript}`,
      ].join('\n')
      let out = ''
      const stream = llm.stream({
        provider,
        model: modelId,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
        maxTokens: 1600,
        temperature: 0.2,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') out += chunk.text
      }
      return { ...parseSummaryJson(out), model: `${provider}/${modelId}` }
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

    // 挂载后延迟跑一次：把目录里已有的、还没转写/提炼的录音自动补上。
    // 必须自己 try/catch 并随 surface 清理——fiber 卸载后再碰 ctx.webServer 会抛
    // 「cannot get required service in inactive context」把整个宿主带崩。
    let autoTimer: ReturnType<typeof setTimeout> | undefined
    try {
      autoTimer = setTimeout(() => {
        try {
          const port = ctx.webServer.port
          void fetch(`http://127.0.0.1:${port}/api/agentlex-callrec/auto`, { method: 'POST' }).catch(() => {})
        } catch { /* fiber 已卸载，忽略 */ }
      }, 8000)
      autoTimer.unref?.()
    } catch { autoTimer = undefined }

    const deps: RouteDeps = {
      store,
      transcribe,
      summarize,
      taskApi,
      asrProvider: speech !== undefined ? 'dsh' : 'whisper',
      localAsrName: funasrReady ? 'funasr-sensevoice' : (speech !== undefined ? 'DSH 本地模型' : 'whisper'),
      asrPrefer: resolvePrefer(value),
      asrCommand: value.asrCommand,
      cloudAsr: resolveCloudAsr(value),
    }
    const disposeRoutes = makeRoutes(ctx, deps)
    const disposeTools = registerCallRecTools(ctx, store, store.recordingsDir)
    const disposePrompt = ctx.systemPrompt.section({
      name: 'plugin:agentlex-callrec',
      order: 172,
      text: CALLREC_GUIDANCE,
    })
    activeSurface = {
      token,
      dispose: () => {
        if (autoTimer !== undefined) clearTimeout(autoTimer)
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
      '--output_format', 'txt',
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
        const base = join(outDir, `${String(file).split('/').pop() ?? ''}`.replace(/\.wav$/i, '') + '.txt')
        if (existsSync(base)) {
          const text = readFileSync(base, 'utf8').trim()
          resolve(text)
          return
        }
        reject(new Error(`whisper 退出码 ${String(code)}：${err.slice(-300)}`))
      } finally {
        rmSync(outDir, { recursive: true, force: true })
      }
    })
  })
}

/** agent 侧工具：查录音列表 / 读单条录音的逐字稿与纪要。 */
export function registerCallRecTools(
  ctx: Context,
  store: ReturnType<typeof createCallRecStore>,
  recordingsDir?: string,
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
          asr: r.asr ?? 'none',
          hasSummary: r.hasSummary === true,
        }))
      return { total: store.list().length, returned: hits.length, items: hits }
    },
  })))

  disposers.push(ctx.tools.register(defineTool({
    name: 'recording_ingest',
    description: '把云犀一次性下载链接入库：下载 wav → 按 callId 去重 → 用本机通话记录补全号码与方向 → 统一命名 → 写入录音索引。链接只能使用一次，失败会返回明确原因。',
    parameters: {
      url: { type: 'string', description: '云犀下载页链接（含 downloadId 与 downloadCode）' },
    },
    output: { schema: { type: 'json' }, render: renderJson },
    async execute(args: { url?: string }): Promise<JsonValue> {
      const url = String(args?.url ?? '').trim()
      if (url === '') return { ok: false, error: '缺少 url' }
      const r = await ingestLink(url, {
        store,
        recordingsDir: recordingsDir ?? store.recordingsDir,
      })
      return r as unknown as JsonValue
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
