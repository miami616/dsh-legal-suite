/**
 * callrec/viaim.ts — 科大讯飞 by 耳机录音（viaim）同步。
 *
 * 数据源是本机已登录的官方 CLI `viaim-cli`（viaim 明确发布给人和 AI agent 用的命令行工具，
 * 装在 ~/.local/bin，**不需要**它那套常驻 daemon / LaunchAgent）：
 *
 *   viaim-cli record list --type call|live|media --page-size 50 --page-tag <cursor>
 *   viaim-cli record detail --record-id <id>   →  data.url + data.url_expire_time
 *
 * 只读：本模块只用 list / detail 两条查询命令，不调 share、不改标题、不删记录。
 *
 * 三条硬约束（踩过的坑，别再改回去）：
 *   1. `data.url` 是阿里云 OSS 预签名直链，**会过期**（默认 7 天）。所以必须「列出即下载」，
 *      不能先记台账再慢慢下。
 *   2. 同一个 OSS 直链 **HEAD 返回 403**，只有 GET 可用。探测一律用 GET。
 *   3. 按类型分别 list（call / live / media）来归类，不靠 record_type 数字猜——
 *      数字编码没有公开文档，实测 0=通话、3=现场，其余不可靠。
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { formatDateTime } from './core.ts'
import { ingestFile, type IngestDeps, type IngestResult } from './ingest.ts'
import { resolveDataDir } from './sync-state.ts'
import type { CallRecStore } from './store/callrec-store.ts'
import type { CallSummaryViews, ViaimRealtimeTopic } from './store/types.ts'

const run = promisify(execFile)

export const VIAIM_SYNC_FILE = 'viaim-sync.json'

/** CLI 能拉的三类录音；listen（倾听）默认不要。 */
export type ViaimKind = 'call' | 'live' | 'media' | 'interpret'

export interface ViaimRecord {
  recordId: string
  title: string
  /** 录音开始时间（毫秒） */
  recordTime: number
  /** 时长（毫秒，列表里就是毫秒） */
  durationMs: number
  fileSize: number
  /** 来源类型（本模块按 list 的 --type 归类，不看 record_type 数字） */
  kind: ViaimKind
}

export interface ViaimSyncOptions {
  /** 只处理这些类型，默认 call + live（用户说的「现场录音和通话录音」） */
  kinds?: ViaimKind[]
  /** 起始时间（毫秒）；缺省按台账水位，首次回看 lookbackDays */
  sinceMs?: number
  /** 首次同步没有水位时回看多少天 */
  lookbackDays?: number
  /** 本次最多入库多少条（防止一次把几百条全拉下来） */
  limit?: number
  /** 连台账里的也重做 */
  force?: boolean
  /** 只列不下载（先看会拉哪些、有多少条） */
  dryRun?: boolean
  /** CLI 绝对路径，缺省自动找 */
  cliPath?: string
}

export interface ViaimSyncReport {
  ok: boolean
  /** CLI 是否可用 */
  cli?: string
  /** 本次列到的候选条数 */
  found: number
  /** 成功入库 */
  ingested: number
  /** 库里已有 / 台账里做过（跳过） */
  skipped: number
  /** 失败条数 */
  failed: number
  /** 台账水位（ISO） */
  watermark?: string
  /** 逐条明细 */
  items: Array<{
    recordId: string
    title: string
    startTime?: string
    kind: ViaimKind
    action: 'ingested' | 'skipped' | 'failed' | 'planned'
    file?: string
    error?: string
  }>
  error?: string
}

/* ───────────────────────── CLI ───────────────────────── */

/** 按安装规则找 CLI：~/.local/bin/viaim-cli（官方安装器的落地位置），再看 PATH。 */
export function resolveViaimCli(override?: string): string | undefined {
  const name = process.platform === 'win32' ? 'viaim-cli.exe' : 'viaim-cli'
  const explicit = String(override ?? '').trim()
  if (explicit !== '') return existsSync(explicit) ? explicit : undefined
  const candidates = [join(homedir(), '.local', 'bin', name)]
  for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')) {
    if (dir !== '' && dir.startsWith('/')) candidates.push(join(dir, name))
  }
  return candidates.find((p) => existsSync(p))
}

/** 两次 CLI 调用之间的最小间隔：短时间高频调用会被服务端判定异常并终止会话。 */
const CLI_MIN_GAP_MS = 120
let lastCliAt = 0
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 调一次 CLI 并解析它的 `{ ok, data }` 信封；非 ok 一律当失败，绝不静默降级。
 *
 * 刻意串行 + 节流：viaim 的 CLI 没有 refresh 能力，一旦服务端把会话判为异常，
 * 凭证会被直接清掉，用户就要重新发短信登录。宁可慢一点也不能把它打挂。
 */
async function callCli(cli: string, args: string[]): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const wait = CLI_MIN_GAP_MS - (Date.now() - lastCliAt)
  if (wait > 0) await sleep(wait)
  lastCliAt = Date.now()
  try {
    const { stdout } = await run(cli, [...args, '--output-mode', 'json'], {
      timeout: 60000, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
    })
    const parsed = JSON.parse(String(stdout ?? '')) as { ok?: boolean; data?: unknown; message?: string }
    if (parsed.ok !== true) return { ok: false, error: parsed.message ?? 'CLI 返回 ok=false' }
    return { ok: true, data: parsed.data }
  } catch (e) {
    const err = e as { stderr?: string; message?: string }
    const msg = String(err.stderr ?? '').trim() || String(err.message ?? '')
    return { ok: false, error: msg === '' ? 'CLI 执行失败' : msg }
  }
}

export async function isViaimCliLoggedIn(cli: string): Promise<boolean> {
  const r = await callCli(cli, ['auth', 'status'])
  if (!r.ok) return false
  const d = r.data as { logged_in?: boolean } | undefined
  return d?.logged_in === true
}

/**
 * 列一类录音，自己翻页。
 * 返回结果按 record_time 倒序（CLI 的排序），调用方不必再排。
 */
export async function listViaimRecords(
  cli: string,
  kind: ViaimKind,
  options: { sinceMs?: number; maxRecords?: number } = {},
): Promise<{ records: ViaimRecord[]; error?: string }> {
  const out: ViaimRecord[] = []
  const max = options.maxRecords ?? 200
  let pageTag = ''
  for (let page = 0; page < 20; page += 1) {
    const args = ['record', 'list', '--type', kind, '--page-size', '50']
    // 游标里已经编码了首查的查询参数，翻页时再传 start-ts 会冲突
    if (pageTag === '') {
      if (options.sinceMs !== undefined && options.sinceMs > 0) args.push('--start-ts', String(Math.floor(options.sinceMs / 1000)))
    } else {
      args.push('--page-tag', pageTag)
    }
    const r = await callCli(cli, args)
    if (!r.ok) return { records: out, error: r.error }
    const d = r.data as { data?: unknown[]; page_tag?: string } | undefined
    const items = Array.isArray(d?.data) ? d.data : []
    for (const raw of items) {
      const it = raw as Record<string, unknown>
      const recordId = String(it.record_id ?? '')
      if (recordId === '') continue
      out.push({
        recordId,
        title: String(it.title ?? ''),
        recordTime: Number(it.record_time ?? 0),
        durationMs: Number(it.duration ?? 0),
        fileSize: Number(it.file_size ?? 0),
        kind,
      })
      if (out.length >= max) return { records: out }
    }
    const next = String(d?.page_tag ?? '')
    if (next === '' || items.length === 0) break
    pageTag = next
  }
  return { records: out }
}

/** 毫秒 → mm:ss（逐字稿里的时间戳）。 */
function clockOf(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  const total = Math.floor(ms / 1000)
  const m = Math.floor(total / 60)
  const sec = total % 60
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

export interface ViaimDetail {
  url?: string
  expireAt?: number
  title?: string
  durationMs?: number
  /** 讯飞云端已经转好的逐字稿（拼成纯文本，UI 直接渲染） */
  transcript?: string
  /** 讯飞整理好的结构化报告（detail.st，Markdown，含各议题与后续安排）——纪要首选 */
  report?: string
  /** 思维导图版纪要（detail.mind，Markdown 层级） */
  mind?: string
  /** 纯文本纪要（detail.summary，会议/通话常为空） */
  summary?: string
  /** 一句话摘要 */
  overview?: string
  /** 实时摘要等额外版本（muti_summary_list → version-detail，按议题分段带时间） */
  realtime?: ViaimRealtimeTopic[]
  /** 同声传译的译文逐字稿（与原文同序、同时间轴） */
  translation?: string
  /** 待办 */
  todos?: string[]
  error?: string
}

/**
 * 从讯飞详情里挑出最完整的一份纪要。
 *
 * 讯飞的 `summary` 字段对会议/通话经常是空的，真正整理好的正文在 `st`（结构化报告）
 * 与 `mind`（思维导图）里。优先级：结构化报告 > 思维导图 > 纯文本纪要 > 一句话摘要。
 * 只要讯飞给了任何一份，就直接用，不再让本地模型重复提炼。
 */
export function pickViaimSummary(detail: ViaimDetail): string {
  for (const candidate of [detail.report, detail.mind, detail.summary, detail.overview]) {
    const text = (candidate ?? '').trim()
    if (text !== '') return text
  }
  return ''
}

/**
 * 取单条录音的详情：音频直链 + 讯飞已生成的逐字稿/纪要/待办。
 *
 * 注意：转写是 viaim 在云端做的，本模块只做搬运——**导入后本地不再跑 ASR**，
 * 免得白烧一份算力还把已有的高质量逐字稿覆盖掉。
 */
export async function getViaimDetail(cli: string, recordId: string): Promise<ViaimDetail> {
  const r = await callCli(cli, ['record', 'detail', '--record-id', recordId])
  if (!r.ok) return { error: r.error }
  const d = r.data as Record<string, unknown> | undefined
  if (d === undefined) return { error: 'CLI 未返回详情' }

  // 逐字稿：段落带说话人与起始毫秒；role_name 为空时按 role_id 依次编号
  const sections = Array.isArray(d.text_section_list) ? (d.text_section_list as Array<Record<string, unknown>>) : []
  // 只有真的存在多个说话人时才标「说话人N」，否则单人口述每行都挂前缀纯属噪音
  const distinctRoles = new Set(sections.map((s) => String(s.role_id ?? '')).filter((x) => x !== ''))
  const multiSpeaker = distinctRoles.size > 1
  const roleNo = new Map<string, number>()
  const lines: string[] = []
  const translated: string[] = []
  for (const sec of sections) {
    const content = String(sec.content ?? '').trim()
    if (content === '') continue
    const roleId = String(sec.role_id ?? '')
    let who = String(sec.role_name ?? '').trim()
    if (who === '' && roleId !== '' && multiSpeaker) {
      if (!roleNo.has(roleId)) roleNo.set(roleId, roleNo.size + 1)
      who = `说话人${roleNo.get(roleId)}`
    }
    const stamp = clockOf(Number(sec.start_time ?? 0))
    lines.push([who, stamp, content].filter((x) => x !== '').join('  '))
    // 同声传译：每段自带 translation（原文在 content、译文在 translation）
    const trans = String(sec.translation ?? '').trim()
    if (trans !== '') translated.push([who, stamp, trans].filter((x) => x !== '').join('  '))
  }

  const todos = Array.isArray(d.todo_list)
    ? (d.todo_list as Array<Record<string, unknown>>)
      .map((t) => String(t.content ?? t.text ?? t.todo ?? t.title ?? '').trim())
      .filter((x) => x !== '')
    : []

  // 额外摘要版本（实时摘要等）：目录在 muti_summary_list，正文要逐版取 version-detail。
  // 尽力而为——取不到不影响报告/思维导图/逐字稿这些主内容。
  const realtime = await fetchViaimRealtime(cli, recordId, d.muti_summary_list)

  const url = String(d.url ?? '').trim()
  return {
    url: url === '' ? undefined : url,
    expireAt: Number(d.url_expire_time ?? 0),
    title: String(d.title ?? ''),
    durationMs: Number(d.duration ?? 0),
    transcript: lines.length > 0 ? lines.join('\n') : undefined,
    report: String(d.st ?? '').trim() || undefined,
    mind: String(d.mind ?? '').trim() || undefined,
    summary: String(d.summary ?? '').trim() || undefined,
    overview: String(d.overview ?? '').trim() || undefined,
    realtime,
    translation: translated.length > 0 ? translated.join('\n') : undefined,
    todos: todos.length > 0 ? todos : undefined,
    error: url === '' ? '该条暂无音频链接（可能仍在转写或只有文本）' : undefined,
  }
}

/**
 * 取额外摘要版本正文（实时摘要）。version-detail 的 summary 是一段 JSON 字符串，
 * 解析后为议题数组 {title, content, start_time, end_time}。只取 realtime 类版本，
 * 最多 3 版，避免对单条录音发起过多 CLI 调用。失败静默跳过。
 */
async function fetchViaimRealtime(cli: string, recordId: string, mutiRaw: unknown): Promise<ViaimRealtimeTopic[] | undefined> {
  if (!Array.isArray(mutiRaw)) return undefined
  const entries = (mutiRaw as Array<Record<string, unknown>>)
    .filter((x) => String(x.summary_id ?? '') !== '')
    .slice(0, 3)
  const topics: ViaimRealtimeTopic[] = []
  for (const entry of entries) {
    const summaryId = String(entry.summary_id ?? '')
    const r = await callCli(cli, ['record', 'summary', 'version-detail', '--record-id', recordId, '--summary-id', summaryId])
    if (!r.ok) continue
    const vd = r.data as Record<string, unknown> | undefined
    const rawSummary = vd?.summary
    let parsed: unknown = rawSummary
    if (typeof rawSummary === 'string') {
      try { parsed = JSON.parse(rawSummary) } catch { continue }
    }
    if (!Array.isArray(parsed)) continue
    for (const t of parsed as Array<Record<string, unknown>>) {
      const content = String(t.content ?? '').trim()
      if (content === '') continue
      topics.push({
        title: String(t.title ?? '').trim(),
        content,
        startMs: Number(t.start_time ?? 0) || undefined,
        endMs: Number(t.end_time ?? 0) || undefined,
      })
    }
  }
  return topics.length > 0 ? topics : undefined
}

/* ───────────────────────── 台账 ───────────────────────── */

export interface ViaimSyncState {
  version: 1
  /** 已处理的最大 record_time（ISO），只用于缩小下次列表范围 */
  watermark: string | null
  /** 台账：key = record_id，只增不减（库里删了也不回补） */
  processed: Record<string, { at: string; file?: string; skipped?: string }>
  runs: Array<{ at: string; found: number; ingested: number; skipped: number; failed: number }>
}

export function viaimSyncPath(dataDir?: string): string {
  return join(resolveDataDir(dataDir), VIAIM_SYNC_FILE)
}

export function loadViaimSyncState(dataDir?: string): ViaimSyncState {
  const path = viaimSyncPath(dataDir)
  if (!existsSync(path)) return { version: 1, watermark: null, processed: {}, runs: [] }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<ViaimSyncState>
    return {
      version: 1,
      watermark: typeof raw.watermark === 'string' && raw.watermark !== '' ? raw.watermark : null,
      processed: raw.processed !== null && typeof raw.processed === 'object' ? (raw.processed as ViaimSyncState['processed']) : {},
      runs: Array.isArray(raw.runs) ? raw.runs : [],
    }
  } catch {
    // 损坏时保底空台账：宁可多下一次（入库按 id 去重），也不要静默丢历史
    return { version: 1, watermark: null, processed: {}, runs: [] }
  }
}

export function saveViaimSyncState(state: ViaimSyncState, dataDir?: string): void {
  const path = viaimSyncPath(dataDir)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  renameSync(tmp, path)
}

/* ───────────────────────── 命名 ───────────────────────── */

/** 文件名里不能有的字符换成 -，并压掉连续空白。 */
function cleanTitle(title: string): string {
  const s = String(title ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  return s === '' ? '录音' : s.slice(0, 80)
}

/**
 * 下载用的临时文件名：`<YYYY-MM-DD_HHMMSS>_<标题>.<ext>`。
 * ingest 的 placeAndIndex 对非 .wav 走 keepName 分支，会原样保留这个名字——
 * 所以这里就是它最终的落盘名（月份目录 + 时间前缀 + 原语义）。
 */
export function viaimTempName(record: ViaimRecord, url: string): string {
  const start = new Date(record.recordTime)
  // "2026-04-13 16:35:00" → "2026-04-13_163500"（文件名里绝不能留冒号）
  const stamp = formatDateTime(start).replace(' ', '_').replace(/:/g, '')
  const m = /\.(mp3|m4a|aac|wav|ogg|amr|flac)(?:\?|$)/i.exec(url)
  const ext = (m?.[1] ?? 'mp3').toLowerCase()
  return `${stamp}_${cleanTitle(record.title)}.${ext}`
}

/** record_type → 本地 kind。没有公开文档，只固化实测确认的映射，其余归 other。 */
export function kindFromViaim(record: ViaimRecord): 'call' | 'meeting' | 'other' {
  if (record.kind === 'call') return 'call'
  // 现场录音 / 会议录音都归 meeting：本地库用「未知方向 + 未知号码」表示没有对方号码的录音
  if (record.kind === 'live') return 'meeting'
  // 同声传译是会议/现场性质，归 meeting；不要冒充通话
  if (record.kind === 'interpret') return 'meeting'
  return 'other'
}

/* ───────────────────────── 主流程 ───────────────────────── */

function downloadTo(url: string, dest: string): Promise<void> {
  return (async () => {
    // OSS 预签名直链：HEAD 403，只能 GET
    const res = await fetch(url, { method: 'GET' })
    if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0) throw new Error('下载到 0 字节')
    writeFileSync(dest, buf)
  })()
}

/**
 * 把 viaim 云端已经生成的文本写进本地旁车，并把索引状态标成「已完成」，
 * 这样本地 ASR / 纪要流水线不会再对这条录音重跑一遍。
 *
 * 纪要首选讯飞整理好的结构化报告（st），其次思维导图（mind）——`summary` 字段
 * 对会议/通话经常为空，不能只看它。合并式写入：保留已有逐字稿与待办勾选状态，
 * 覆盖本地模型纪要时把旧的一份留作备份。同步入库与「拉取讯飞纪要」共用此函数。
 */
export function saveViaimDetail(store: CallRecStore, id: string, detail: ViaimDetail): void {
  const before = store.detail(id)
  const transcript = (detail.transcript ?? '').trim() !== '' ? (detail.transcript ?? '') : (before.transcript ?? '')
  const summary = pickViaimSummary(detail)
  const finalSummary = summary !== '' ? summary : (before.summary ?? '')
  const incomingTodos = dedupeTodos(detail.todos, detail.overview)
  const oldTodos = before.todos ?? []
  const todos = incomingTodos === undefined
    ? oldTodos
    : incomingTodos.map((text) => ({ text, done: oldTodos.find((t) => t.text === text)?.done === true }))
  if (transcript === '' && finalSummary === '' && todos.length === 0) return

  const replacedLocal = summary !== '' && (before.summary ?? '') !== '' && before.summarySource !== 'viaim · 讯飞'
  // 多视图分别保存：报告/思维导图/实时摘要/一句话。本次没取到的视图沿用旧的，避免刷新丢内容。
  const prevViews = before.views ?? before.viaimViews ?? {}
  const views: CallSummaryViews = {
    report: (detail.report ?? '').trim() !== '' ? detail.report : prevViews.report,
    mind: (detail.mind ?? '').trim() !== '' ? detail.mind : prevViews.mind,
    realtime: detail.realtime !== undefined && detail.realtime.length > 0 ? detail.realtime : prevViews.realtime,
    overview: (detail.overview ?? '').trim() !== '' ? detail.overview : prevViews.overview,
    translation: (detail.translation ?? '').trim() !== '' ? detail.translation : prevViews.translation,
  }
  const hasViews = views.report !== undefined || views.mind !== undefined
    || views.realtime !== undefined || views.overview !== undefined || views.translation !== undefined
  store.saveDetail({
    ...before,
    id,
    asrStatus: transcript === '' ? (before.asrStatus ?? 'idle') : 'done',
    transcript: transcript === '' ? undefined : transcript,
    sumStatus: finalSummary === '' ? 'idle' : 'done',
    summary: finalSummary === '' ? undefined : finalSummary,
    todos: todos.length === 0 ? undefined : todos,
    ...(incomingTodos !== undefined && incomingTodos.length > 0 ? { todosSource: 'viaim' as const } : {}),
    // 明确标注来源，免得以后看到「已转写/已提炼」以为是本机做的
    asrSource: transcript === '' ? before.asrSource : 'viaim · 讯飞',
    summarySource: summary !== '' ? 'viaim · 讯飞' : before.summarySource,
    ...(replacedLocal ? { localSummaryBackup: before.summary } : {}),
    views: hasViews ? views : undefined,
    viewsSource: hasViews ? 'viaim' : before.viewsSource,
    error: '',
    updatedAt: new Date().toISOString(),
  })

  const rec = store.get(id)
  if (rec !== undefined) {
    store.upsert({
      ...rec,
      asr: transcript === '' ? rec.asr : 'done',
      hasSummary: finalSummary !== '' || rec.hasSummary === true,
      todoCount: todos.length === 0 ? rec.todoCount : todos.length,
    })
  }
}

/** 去重并去掉空条目；没有待办时返回 undefined（而不是空数组）。 */
function dedupeTodos(todos: string[] | undefined, overview: string | undefined): string[] | undefined {
  const flat = (todos ?? []).map((t) => t.trim()).filter((t) => t !== '')
  if (flat.length === 0) {
    // 没有结构化待办时，不把摘要硬塞成待办
    return undefined
  }
  void overview
  return [...new Set(flat)]
}

/**
 * 增量同步 viaim 录音进本地库。
 *
 * 顺序刻意如此：list → 逐条 detail 拿链接 → 立刻下载入库 → 记台账。
 * 链接会过期，所以不允许「先全部 detail 再慢慢下」。
 */
export async function syncViaim(
  store: CallRecStore,
  deps: IngestDeps,
  options: ViaimSyncOptions = {},
): Promise<ViaimSyncReport> {
  const cli = resolveViaimCli(options.cliPath)
  if (cli === undefined) {
    return {
      ok: false, found: 0, ingested: 0, skipped: 0, failed: 0, items: [],
      error: '找不到 viaim-cli（应装在 ~/.local/bin/viaim-cli）。先按官方方式安装并登录。',
    }
  }
  if (!(await isViaimCliLoggedIn(cli))) {
    return {
      ok: false, cli, found: 0, ingested: 0, skipped: 0, failed: 0, items: [],
      error: 'viaim-cli 未登录（viaim-cli auth status 的 logged_in 不是 true）',
    }
  }

  // 同声传译（interpret）也是一等录音：带实时翻译译文，一并同步
  const kinds = options.kinds ?? (['call', 'live', 'interpret'] as ViaimKind[])
  const limit = Math.max(0, options.limit ?? 30)
  const state = loadViaimSyncState(store.dataDir)
  const watermarkMs = state.watermark === null ? 0 : Date.parse(state.watermark)
  const lookbackMs = (options.lookbackDays ?? 30) * 86400_000
  const sinceMs = options.sinceMs ?? (watermarkMs > 0 ? watermarkMs - 86400_000 : Date.now() - lookbackMs)

  const report: ViaimSyncReport = {
    ok: true, cli, found: 0, ingested: 0, skipped: 0, failed: 0, items: [],
  }

  // 1. 列（按类型分别列，避免猜 record_type 数字）
  const candidates: ViaimRecord[] = []
  for (const kind of kinds) {
    // 翻页要能覆盖到更早的记录：只取最新几页会让历史录音永远轮不到
    const listed = await listViaimRecords(cli, kind, { sinceMs, maxRecords: Math.max(limit * 10, 500) })
    if (listed.error !== undefined) {
      report.ok = false
      report.error = `列 ${kind} 失败：${listed.error}`
      return report
    }
    candidates.push(...listed.records)
  }
  // 新的先处理
  candidates.sort((a, b) => b.recordTime - a.recordTime)
  report.found = candidates.length

  const tmpRoot = mkdtempSync(join(tmpdir(), 'viaim-sync-'))
  let touched = 0

  // 只列不下载：用于先看清楚有多少条待拉
  if (options.dryRun === true) {
    for (const rec of candidates) {
      if (touched >= limit) break
      const done = state.processed[rec.recordId] !== undefined
      const existing = store.get(`viaim:${rec.recordId}`)
      if (!options.force && (done || (existing !== undefined && existing.file !== '' && existsSync(existing.file)))) {
        report.skipped += 1
        continue
      }
      touched += 1
      report.items.push({
        recordId: rec.recordId, title: rec.title,
        startTime: formatDateTime(new Date(rec.recordTime)), kind: rec.kind, action: 'planned',
      })
    }
    return report
  }
  try {
    for (const rec of candidates) {
      if (touched >= limit) break
      const id = `viaim:${rec.recordId}`
      const startTime = formatDateTime(new Date(rec.recordTime))

      // 台账命中 → 跳过（只增不减：库里删掉的不回补）
      if (!options.force && state.processed[rec.recordId] !== undefined) {
        report.skipped += 1
        report.items.push({ recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind, action: 'skipped' })
        continue
      }
      // 索引里已有且文件还在 → 跳过
      const existing = store.get(id)
      if (!options.force && existing !== undefined && existing.file !== '' && existsSync(existing.file)) {
        state.processed[rec.recordId] = { at: new Date().toISOString(), file: existing.file, skipped: 'already-indexed' }
        report.skipped += 1
        report.items.push({ recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind, action: 'skipped', file: existing.file })
        continue
      }

      touched += 1
      // 2. 立刻取链接（会过期，拿到就下）
      const detail = await getViaimDetail(cli, rec.recordId)
      if (detail.url === undefined) {
        state.processed[rec.recordId] = { at: new Date().toISOString(), skipped: detail.error ?? 'no-audio' }
        report.failed += 1
        report.items.push({ recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind, action: 'failed', error: detail.error })
        continue
      }

      // 3. 下载 → 4. 走既有入库（命名/去重/索引一体）
      const tmp = join(tmpRoot, viaimTempName(rec, detail.url))
      try {
        await downloadTo(detail.url, tmp)
      } catch (e) {
        report.failed += 1
        report.items.push({
          recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind,
          action: 'failed', error: `下载失败：${e instanceof Error ? e.message : String(e)}`,
        })
        continue
      }

      const ingested: IngestResult = await ingestFile(tmp, deps, {
        id,
        time: startTime,
        kind: kindFromViaim(rec),
        source: 'viaim',
        title: rec.title === '' ? undefined : rec.title,
        // 现场/音视频要落到文件名上，别都叫「会议」
        label: rec.kind === 'live' ? '现场' : rec.kind === 'media' ? '音视频' : rec.kind === 'interpret' ? '同传' : undefined,
      })
      if (ingested.ok !== true) {
        report.failed += 1
        report.items.push({
          recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind,
          action: 'failed', error: ingested.error ?? '入库失败',
        })
        continue
      }
      // 5. 讯飞的逐字稿/纪要/待办直接落旁车：本地不再跑一次 ASR，也不重复提炼
      saveViaimDetail(store, id, detail)

      state.processed[rec.recordId] = { at: new Date().toISOString(), file: ingested.file }
      report.ingested += 1
      report.items.push({
        recordId: rec.recordId, title: rec.title, startTime, kind: rec.kind,
        action: 'ingested', file: ingested.file,
      })
    }
  } finally {
    try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响结果 */ }
  }

  // 水位取本次见到的最新时间，但只前进不后退
  const newest = candidates.reduce((m, r) => Math.max(m, r.recordTime), 0)
  if (newest > 0) {
    const iso = formatDateTime(new Date(newest))
    if (state.watermark === null || iso > state.watermark) state.watermark = iso
  }
  state.runs.push({
    at: new Date().toISOString(),
    found: report.found, ingested: report.ingested, skipped: report.skipped, failed: report.failed,
  })
  state.runs = state.runs.slice(-50)
  saveViaimSyncState(state, store.dataDir)
  report.watermark = state.watermark ?? undefined
  return report
}

/**
 * 向手机号发送登录验证码。
 *
 * 之所以要在插件里做这个：viaim-cli 没有 refresh 能力，token 几十分钟就会被服务端
 * 判过期并清空凭证，用户只能重新走一次短信登录。让它必须开终端，等于每半小时
 * 打断一次工作，所以把这一步收进界面。
 */
export async function sendViaimLoginSms(cli: string, phone: string): Promise<{ ok: boolean; error?: string }> {
  const r = await callCli(cli, ['auth', 'sms', '--phone', phone])
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** 用短信验证码完成登录；只有 status 明确 logged_in 才算成功。 */
export async function verifyViaimLoginCode(
  cli: string, phone: string, code: string,
): Promise<{ ok: boolean; error?: string }> {
  const r = await callCli(cli, ['auth', 'verify', '--phone', phone, '--code', code])
  if (!r.ok) return { ok: false, error: r.error }
  const d = r.data as { logged_in?: boolean } | undefined
  if (d?.logged_in !== true) return { ok: false, error: '验证码未通过，请确认后再试' }
  return { ok: true }
}

/** 给工具描述用：CLI 装没装、登没登录。 */
export async function viaimAvailability(cliPath?: string): Promise<{
  installed: boolean; cli?: string; loggedIn: boolean; error?: string
}> {
  const cli = resolveViaimCli(cliPath)
  if (cli === undefined) return { installed: false, loggedIn: false }
  try {
    const loggedIn = await isViaimCliLoggedIn(cli)
    return { installed: true, cli, loggedIn }
  } catch (e) {
    return { installed: true, cli, loggedIn: false, error: e instanceof Error ? e.message : String(e) }
  }
}
