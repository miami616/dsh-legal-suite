/**
 * callrec/sync-plan.ts — 云犀小程序「增量同步」的纯逻辑层（不读盘、不联网）。
 *
 * 背景：小程序没有可用的公开接口，同步只能靠界面点击（见 docs/云犀小程序录音同步-经验与规则.md）。
 * 因此「哪些该下、哪些不该再下」必须由本地状态机决定，而不是靠界面。
 *
 * 三条硬规则（对应用户要求）：
 *   1. 只做上次同步之后的增量（watermark）；也支持 --since/--until 指定区间
 *   2. 曾经同步过、后来从库里删掉的，永不再下（processed 台账独立于录音索引，只增不减）
 *   3. 失败的可以重试，但最多 maxAttempts 次，超过就跳过并留痕
 *
 * 时间统一用 'yyyy-MM-dd HH:mm:ss' 定宽字符串，直接按字典序比较，天然免疫时区。
 */

/** 界面列表里能读到的一行（小程序只给打码号码 + 秒级时间）。 */
export interface RemoteRow {
  /** 通话开始时间 yyyy-MM-dd HH:mm:ss（秒级；列表里显示到秒） */
  startTime: string
  /** 呼入 / 呼出 */
  callType?: string
  /** 打码号码，如 400****5559 */
  numberMasked?: string
  /** 通话秒数 */
  duration?: number
}

export type ProcessedStatus = 'ingested' | 'deleted' | 'skipped' | 'failed'

export interface ProcessedEntry {
  startTime: string
  /** 下载落盘后从文件名解析出的云犀 callId */
  callId?: string
  status: ProcessedStatus
  file?: string
  note?: string
  attempts: number
  firstSeenAt: string
  lastAt: string
}

export type SyncMode = 'incremental' | 'range' | 'all'

export interface SyncRun {
  at: string
  mode: SyncMode
  since: string | null
  until: string | null
  planned: number
  ingested: number
  skipped: number
  failed: number
}

export interface SyncState {
  version: 1
  /** 已处理水位：不晚于它的通话不再纳入增量 */
  watermark: string | null
  /** 台账：key = startTime。只增不减，删了也不回补 */
  processed: Record<string, ProcessedEntry>
  runs: SyncRun[]
}

export interface PlanOptions {
  /** 起始（含）。省略则用 watermark，再没有就用 lookbackDays 前的零点 */
  since?: string | null
  /** 截止（含）。空表示到最新 */
  until?: string | null
  /** 忽略水位，把界面上的全部纳入（仍跳过台账，除非 force） */
  all?: boolean
  /** 连台账里的也重做（危险，仅排障用） */
  force?: boolean
  /** 回看窗口（分钟）：水位回退一点，防止边界漏条。台账保证不会重复入库 */
  overlapMinutes?: number
  /** 首次运行没有水位时，默认回看多少天 */
  lookbackDays?: number
  /** 失败条目最多重试几次 */
  maxAttempts?: number
  /** 当前时间（测试注入） */
  now?: string
}

export type SkipReason =
  | 'before-since'
  | 'after-until'
  | 'processed-ingested'
  | 'processed-deleted'
  | 'processed-skipped'
  | 'too-many-failures'

export interface PlanItem extends RemoteRow {
  key: string
  /** 这是第几次尝试（失败重试时 > 1） */
  attempt: number
}

export interface PlanSkipped {
  key: string
  startTime: string
  reason: SkipReason
  status?: ProcessedStatus
}

export interface PlanResult {
  mode: SyncMode
  /** 实际生效的起始（已含回看） */
  since: string | null
  /** 用户/水位指定的起始（不含回看），写台账用 */
  boundary: string | null
  until: string | null
  items: PlanItem[]
  skipped: PlanSkipped[]
  remoteCount: number
}

const STAMP_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/

export function isStamp(v: unknown): v is string {
  return typeof v === 'string' && STAMP_RE.test(v)
}

function pad2(n: number): string {
  return n < 10 ? '0' + String(n) : String(n)
}

export function dateToStamp(d: Date): string {
  return (
    String(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
  )
}

export function stampToDate(s: string): Date {
  const [datePart, timePart] = s.split(' ')
  const [y, m, d] = datePart.split('-').map(Number)
  const [hh, mm, ss] = timePart.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm, ss)
}

/** 时间平移（分钟），返回同格式字符串。 */
export function shiftStamp(stamp: string, minutes: number): string {
  if (!isStamp(stamp) || minutes === 0) return stamp
  const d = stampToDate(stamp)
  d.setMinutes(d.getMinutes() + minutes)
  return dateToStamp(d)
}

/** 相对某时刻往前推 N 天的零点。 */
export function startOfDay(stamp: string, daysAgo = 0): string {
  const d = stampToDate(stamp)
  d.setDate(d.getDate() - daysAgo)
  return dateToStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0))
}

export function emptyState(): SyncState {
  return { version: 1, watermark: null, processed: {}, runs: [] }
}

/** 把外部 JSON（数组或 {rows:[]}）规整成 RemoteRow[]，按时间倒序去重。 */
export function normalizeRemote(input: unknown): RemoteRow[] {
  const raw: unknown[] = Array.isArray(input)
    ? input
    : (input && typeof input === 'object' && Array.isArray((input as { rows?: unknown[] }).rows)
      ? (input as { rows: unknown[] }).rows
      : [])
  const seen = new Set<string>()
  const out: RemoteRow[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const startTime = typeof r.startTime === 'string' ? r.startTime.trim() : ''
    if (!isStamp(startTime) || seen.has(startTime)) continue
    seen.add(startTime)
    const row: RemoteRow = { startTime }
    if (typeof r.callType === 'string' && r.callType !== '') row.callType = r.callType
    if (typeof r.numberMasked === 'string' && r.numberMasked !== '') row.numberMasked = r.numberMasked
    if (typeof r.duration === 'number' && Number.isFinite(r.duration)) row.duration = r.duration
    out.push(row)
  }
  out.sort((a, b) => (a.startTime < b.startTime ? 1 : a.startTime > b.startTime ? -1 : 0))
  return out
}

/**
 * 核心：算出这一轮该下哪些。
 * 台账优先于一切——processed 里非 failed 的条目一律跳过，哪怕库里已经没有它了。
 */
export function planSync(state: SyncState, rows: RemoteRow[], opts: PlanOptions = {}): PlanResult {
  const overlap = opts.overlapMinutes ?? 10
  const maxAttempts = opts.maxAttempts ?? 3
  const now = opts.now ?? dateToStamp(new Date())
  const sorted = normalizeRemote(rows)
  const until = opts.until ?? null

  let mode: SyncMode
  let boundary: string | null
  if (opts.all) {
    mode = 'all'
    boundary = null
  } else if (opts.since) {
    mode = 'range'
    boundary = opts.since
  } else if (state.watermark) {
    mode = 'incremental'
    boundary = state.watermark
  } else {
    mode = 'incremental'
    boundary = startOfDay(now, opts.lookbackDays ?? 7)
  }

  // 回看只用于增量：显式给区间时，用户要的就是那个边界，不做外扩
  const since = boundary ? (mode === 'incremental' ? shiftStamp(boundary, -Math.abs(overlap)) : boundary) : null

  const items: PlanItem[] = []
  const skipped: PlanSkipped[] = []

  for (const row of sorted) {
    const key = row.startTime
    if (until && key > until) {
      skipped.push({ key, startTime: key, reason: 'after-until' })
      continue
    }
    if (since && key < since) {
      skipped.push({ key, startTime: key, reason: 'before-since' })
      continue
    }
    const prev = state.processed[key]
    if (prev && !opts.force) {
      if (prev.status === 'failed') {
        if (prev.attempts >= maxAttempts) {
          skipped.push({ key, startTime: key, reason: 'too-many-failures', status: 'failed' })
          continue
        }
        items.push({ ...row, key, attempt: prev.attempts + 1 })
        continue
      }
      const reason: SkipReason =
        prev.status === 'ingested' ? 'processed-ingested'
          : prev.status === 'deleted' ? 'processed-deleted'
            : 'processed-skipped'
      skipped.push({ key, startTime: key, reason, status: prev.status })
      continue
    }
    items.push({ ...row, key, attempt: 1 })
  }

  return { mode, since, boundary, until, items, skipped, remoteCount: sorted.length }
}

export interface MarkInput {
  startTime: string
  status: ProcessedStatus
  callId?: string
  file?: string
  note?: string
  at?: string
}

/** 记录一条处理结果（失败也记，用来计次）。返回新的 state。 */
export function applyResult(state: SyncState, input: MarkInput): SyncState {
  const at = input.at ?? dateToStamp(new Date())
  const prev = state.processed[input.startTime]
  const entry: ProcessedEntry = {
    startTime: input.startTime,
    status: input.status,
    attempts: (prev?.attempts ?? 0) + 1,
    firstSeenAt: prev?.firstSeenAt ?? at,
    lastAt: at,
  }
  if (input.callId) entry.callId = input.callId
  else if (prev?.callId) entry.callId = prev.callId
  if (input.file) entry.file = input.file
  else if (prev?.file) entry.file = prev.file
  if (input.note) entry.note = input.note
  return {
    ...state,
    processed: { ...state.processed, [input.startTime]: entry },
  }
}

/**
 * 推进水位：只看当前水位之后的条目，从旧到新扫，遇到第一条没处理（或失败）的就停。
 * 这样中间断了一条，水位不会跳过去把它漏掉；水位之前的历史也不会把水位往回拉。
 */
export function computeWatermark(state: SyncState, rows: RemoteRow[]): string | null {
  const base = state.watermark
  const ahead = normalizeRemote(rows)
    .filter((r) => !base || r.startTime > base)
    .sort((a, b) => (a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : 0))
  let wm = base
  for (const row of ahead) {
    const p = state.processed[row.startTime]
    if (!p || p.status === 'failed') break
    wm = row.startTime
  }
  return wm
}

export interface LibraryRow {
  id?: string
  deleted?: boolean
}

/**
 * 和录音索引对账：台账里 ingested 但库里已经没有（被删/被移走）的，标记 deleted。
 * 标记后不会再下第二次——这正是「删掉的不要重下」的落点。
 */
export function reconcileWithLibrary(
  state: SyncState,
  library: LibraryRow[],
  at?: string,
): { state: SyncState; changed: Array<{ key: string; callId: string }> } {
  const live = new Set<string>()
  for (const row of library) {
    if (row && typeof row.id === 'string' && row.id !== '' && row.deleted !== true) live.add(row.id)
  }
  const changed: Array<{ key: string; callId: string }> = []
  const processed = { ...state.processed }
  const stamp = at ?? dateToStamp(new Date())
  for (const [key, entry] of Object.entries(processed)) {
    if (entry.status !== 'ingested' || !entry.callId) continue
    if (live.has(entry.callId)) continue
    processed[key] = { ...entry, status: 'deleted', note: '库中已不存在（删除/移出），不再回补', lastAt: stamp }
    changed.push({ key, callId: entry.callId })
  }
  return { state: { ...state, processed }, changed }
}

/** 追加一次运行记录（只保留最近 50 次）。 */
export function appendRun(state: SyncState, run: SyncRun): SyncState {
  const runs = [...state.runs, run].slice(-50)
  return { ...state, runs }
}

export interface StateSummary {
  watermark: string | null
  total: number
  ingested: number
  deleted: number
  skipped: number
  failed: number
  lastRun: SyncRun | null
}

export function summarize(state: SyncState): StateSummary {
  let ingested = 0
  let deleted = 0
  let skipped = 0
  let failed = 0
  for (const e of Object.values(state.processed)) {
    if (e.status === 'ingested') ingested++
    else if (e.status === 'deleted') deleted++
    else if (e.status === 'skipped') skipped++
    else failed++
  }
  return {
    watermark: state.watermark,
    total: Object.keys(state.processed).length,
    ingested,
    deleted,
    skipped,
    failed,
    lastRun: state.runs.length > 0 ? state.runs[state.runs.length - 1] : null,
  }
}
