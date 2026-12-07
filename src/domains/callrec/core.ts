/**
 * callrec/core.ts — 录音库的「单一规则」实现。
 *
 * 这里只放纯函数：wav 头解析、callId 规则、文件命名、通话记录匹配。
 * ingest（入库）与 store（索引/扫描）与 repair（维护）全部调用同一份实现，
 * 避免三个地方各自拼文件名、各自算时长——那正是以前文件名和索引对不上、
 * 每次刷新数据都变的根源。
 */
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

/* ─────────────────────────── wav ─────────────────────────── */

export interface WavMeta {
  ok: boolean
  /** 实际音频秒数（按 data chunk / byteRate 算，不按文件大小硬减 44） */
  duration: number
  channels: number
  sampleRate: number
  byteRate: number
  bitsPerSample: number
  /** data chunk 起始偏移，用于回退计算 */
  dataOffset: number
  fileSize: number
}

const EMPTY_WAV: WavMeta = {
  ok: false, duration: 0, channels: 1, sampleRate: 0, byteRate: 0,
  bitsPerSample: 0, dataOffset: 44, fileSize: 0,
}

/**
 * 解析 wav 头。只读文件前 64KB，绝不整文件读入内存（大录音库里
 * 每次扫描都 readFile 整个 7MB 文件会让列表刷新卡死）。
 */
export function readWavMeta(file: string): WavMeta {
  let fd = -1
  try {
    const size = statSync(file).size
    const headLen = Math.min(size, 64 * 1024)
    if (headLen < 12) return { ...EMPTY_WAV, fileSize: size }
    const buf = Buffer.alloc(headLen)
    fd = openSync(file, 'r')
    readSync(fd, buf, 0, headLen, 0)
    return parseWavHead(buf, size)
  } catch {
    return EMPTY_WAV
  } finally {
    if (fd >= 0) { try { closeSync(fd) } catch { /* ignore */ } }
  }
}

/** 解析内存里的 wav（下载后落盘前用，避免再读一次盘）。 */
export function parseWavBuffer(bytes: Buffer): WavMeta {
  return parseWavHead(bytes, bytes.length)
}

function parseWavHead(buf: Buffer, size: number): WavMeta {
  try {
    if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return { ...EMPTY_WAV, fileSize: size }
    }
    let off = 12
    let channels = 1
    let sampleRate = 0
    let byteRate = 0
    let bitsPerSample = 0
    let dataOffset = -1
    let dataSize = -1

    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4)
      const chunkSize = buf.readUInt32LE(off + 4)
      const body = off + 8
      if (id === 'fmt ' && body + 16 <= buf.length) {
        channels = buf.readUInt16LE(body + 2) || 1
        sampleRate = buf.readUInt32LE(body + 4)
        byteRate = buf.readUInt32LE(body + 8)
        bitsPerSample = buf.readUInt16LE(body + 14)
      } else if (id === 'data') {
        dataOffset = body
        // 有些工具把 data size 写成 0 或写错：以文件实际大小为准，取较小值
        const declared = chunkSize > 0 ? chunkSize : size - body
        dataSize = Math.max(0, Math.min(declared, size - body))
        break
      }
      // chunk 按偶数字节对齐
      off = body + chunkSize + (chunkSize % 2)
      if (chunkSize === 0) break
    }

    if (dataOffset < 0) {
      // 没有 data chunk（损坏/截断）：退回 44 字节头假设
      const br = byteRate > 0 ? byteRate : 0
      return {
        ok: br > 0, duration: br > 0 ? Math.max(0, (size - 44) / br) : 0,
        channels, sampleRate, byteRate: br, bitsPerSample, dataOffset: 44, fileSize: size,
      }
    }
    if (byteRate <= 0) byteRate = channels * sampleRate * (bitsPerSample || 16) / 8
    const duration = byteRate > 0 ? dataSize / byteRate : 0
    return {
      ok: byteRate > 0, duration: Math.max(0, duration), channels, sampleRate,
      byteRate, bitsPerSample, dataOffset, fileSize: size,
    }
  } catch {
    return { ...EMPTY_WAV, fileSize: size }
  }
}

/** 支持的音频扩展名（会议录音常见 m4a/mp3）。 */
export const AUDIO_EXTS = ['.wav', '.m4a', '.mp3', '.aac', '.amr', '.ogg', '.flac'] as const

export function isAudioFile(p: string): boolean {
  const lower = String(p ?? '').toLowerCase()
  return AUDIO_EXTS.some((e) => lower.endsWith(e))
}

/** wav 读头；其它格式用 ffprobe 取时长（读不到返回 ok:false）。 */
export function readAudioMeta(file: string): WavMeta {
  if (/\.wav$/i.test(file)) return readWavMeta(file)
  try {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
      encoding: 'utf8', timeout: 15000,
    })
    const dur = Number(String(r.stdout ?? '').trim())
    if (Number.isFinite(dur) && dur > 0) {
      return {
        ok: true, duration: dur, channels: 1, sampleRate: 0, byteRate: 0,
        bitsPerSample: 0, dataOffset: 0, fileSize: statSync(file).size,
      }
    }
  } catch { /* ffprobe 不可用或文件损坏 */ }
  return { ...EMPTY_WAV }
}

/* ─────────────────────── callId / 时间 ─────────────────────── */

/** 云犀 callId：前 24 位十进制（YYMMDDHHMMSS + 序号），后 8 位十六进制。 */
const CALL_ID_RE = /^\d{24}[0-9a-f]{8}$/i

export function isCallId(id: string): boolean {
  return CALL_ID_RE.test(String(id ?? ''))
}

/**
 * 推断一条录音的来源渠道。
 *
 * 入库时若能拿到 callId 或显式 source，本来就有正确标签；历史数据里有一批是
 * 云犀 H5 同步下来的（有呼入/呼出方向、名字也是云犀那套规范命名），但入库时
 * 详情页 URL 没带 id，主键退化成 file:<sha16>，于是被标成「本地」。这里按
 * 可核实的证据补回：有方向的通话 + 规范命名里的 id8，就认定为云犀。
 */
export function inferSource(rec: {
  id?: string
  source?: 'yunxi' | 'viaim' | 'icloud' | 'auday' | 'local'
  callType?: string
  file?: string
}): 'yunxi' | 'viaim' | 'icloud' | 'auday' | 'local' {
  // local 是入库时的兜底默认值，不等于「用户明确说是本地文件」，允许按证据升级；
  // 其它来源（viaim/icloud/auday/yunxi）是明确声明的，一律尊重。
  if (rec.source !== undefined && rec.source !== 'local') return rec.source
  if (isCallId(String(rec.id ?? ''))) return 'yunxi'
  // 只有云犀那条链路会填「呼入/呼出」；文件名带 id8 说明是它那套规范命名
  const direction = String(rec.callType ?? '').trim()
  if (direction === '呼入' || direction === '呼出') {
    const name = String(rec.file ?? '').split('/').pop() ?? ''
    if (/^\d{4}-\d{2}-\d{2}_\d{6}_(?:呼入|呼出)_.+_\d+s_[0-9a-z]{8}\.[a-z0-9]+$/i.test(name)) return 'yunxi'
  }
  return 'local'
}

/**
 * 外部录音来源的稳定主键前缀（viaim: / icloud: / auday: …）。
 *
 * 这类 id 由来源系统确定，**索引体检不得把它们归一成 file:<sha16>**：
 * 那样会让按原 id 存落的逐字稿旁车（_transcripts/<id>.json）全部失联。
 * 新增渠道时只往这里加前缀。
 */
export const EXTERNAL_ID_PREFIXES: readonly string[] = ['viaim:', 'icloud:', 'auday:']

export function isExternalRecordId(id: string): boolean {
  const s = String(id ?? '').toLowerCase()
  return EXTERNAL_ID_PREFIXES.some((p) => s.startsWith(p) && s.length > p.length)
}

/** 文件名里作为稳定标识的后 8 位（callId 取尾 8 位，内容哈希取前 8 位）。 */
export function idTail(id: string): string {
  if (isCallId(id)) return id.slice(-8).toLowerCase()
  const f = /^file:([0-9a-f]+)$/i.exec(String(id ?? ''))
  if (f !== null) return f[1]!.slice(0, 8).toLowerCase()
  const m = /([0-9a-z]{8})$/i.exec(String(id ?? ''))
  return m === null ? '' : m[1]!.toLowerCase()
}

/** 从 callId 前 12 位解出通话开始时间（YYMMDDHHMMSS，本地时区）。 */
export function timeFromCallId(id: string): Date | undefined {
  if (!isCallId(id)) return undefined
  const y = 2000 + Number(id.slice(0, 2))
  const mo = Number(id.slice(2, 4))
  const d = Number(id.slice(4, 6))
  const hh = Number(id.slice(6, 8))
  const mi = Number(id.slice(8, 10))
  const ss = Number(id.slice(10, 12))
  const t = new Date(y, mo - 1, d, hh, mi, ss)
  if (Number.isNaN(t.getTime())) return undefined
  // 拒绝明显非法的日期（如 13 月被 Date 自动进位）
  if (t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d) return undefined
  return t
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function formatClock(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function formatDateTime(d: Date): string {
  return `${formatDate(d)} ${formatClock(d)}`
}

/** 月份目录名 YYYY-MM。 */
export function monthDir(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
}

/**
 * 渠道 → 录音库里的子文件夹名。
 *
 * 一个库同时装多个来源（运营商云录音、耳机、语音备忘录、录音设备），
 * 混在同一个月份目录里根本分不清谁是谁，所以按渠道再分一层。
 * 新增渠道时**只加这里**，入库与「修复命名与归位」共用同一份映射。
 */
export const CHANNEL_FOLDER: Record<string, string> = {
  yunxi: '云犀',
  viaim: '耳机',
  icloud: '语音备忘录',
  auday: 'Auday',
  local: '其他',
}

/** 拿不到来源时归到「其他」，绝不把文件丢在库根上。 */
export function channelFolder(source?: string): string {
  const key = String(source ?? '').trim()
  return CHANNEL_FOLDER[key] ?? CHANNEL_FOLDER.local!
}

/* ───────────────────────── 号码 ───────────────────────── */

/** 只保留数字；13 位且 86 开头的去掉国家码。 */
export function normalizeNumber(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.length === 13 && digits.startsWith('86')) return digits.slice(2)
  if (digits.length === 15 && digits.startsWith('0086')) return digits.slice(4)
  return digits
}

/* ───────────────────────── 命名 ───────────────────────── */

export type Direction = '呼入' | '呼出' | '未知'

export interface NameMeta {
  start: Date
  direction: Direction
  number: string
  duration: number
  /** callId 尾 8 位；本地文件用内容哈希前 8 位 */
  id8: string
  /** 扩展名，默认 wav */
  ext?: string
}

export const UNKNOWN_NUMBER = '未知'

/**
 * 唯一命名规则：`YYYY-MM-DD_HHMMSS_方向_号码_时长s_id8.wav`
 * ingest 与 repair 共用，任何人不得另写一套。
 */
export function buildRecordingName(meta: NameMeta): string {
  const stamp = formatDate(meta.start)
  const clock = `${pad2(meta.start.getHours())}${pad2(meta.start.getMinutes())}${pad2(meta.start.getSeconds())}`
  const dir = meta.direction === '呼入' || meta.direction === '呼出' ? meta.direction : '未知'
  const num = normalizeNumber(meta.number) || UNKNOWN_NUMBER
  const dur = Math.max(0, Math.round(meta.duration))
  const tail = (meta.id8 || '').toLowerCase() || '00000000'
  const ext = (meta.ext ?? 'wav').replace(/^\./, '')
  return `${stamp}_${clock}_${dir}_${num}_${dur}s_${tail}.${ext}`
}

/**
 * 讯飞（以及不少录音设备）自动生成的「标题」，本身不携带任何信息：
 *   「现场录音」「现场录音_01」「12-06 16-57」「12月03日 12时38分」「2026-12-06 16:57」
 * 这类标题落进文件名只会让文件名变长、变乱，一律换成类型名。
 */
const GENERIC_TITLE_RES: RegExp[] = [
  /^现场录音(_\d+)?$/,
  /^通话录音(_\d+)?$/,
  /^音视频录音(_\d+)?$/,
  /^\d{2}-\d{2}\s+\d{2}[-:]\d{2}$/,
  /^\d{2}月\d{2}日\s*\d{2}时\d{2}分(_\d+)?$/,
  /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/,
  /^\d{8}_\d{6}$/,
]

export function isGenericTitle(title: string): boolean {
  const t = String(title ?? '').trim()
  if (t === '') return true
  return GENERIC_TITLE_RES.some((re) => re.test(t))
}

/** 录音类型 → 文件名里的类型字。 */
export function kindLabel(kind?: string): string {
  if (kind === 'meeting') return '会议'
  if (kind === 'call') return '通话'
  return '录音'
}

export interface MeetingNameMeta {
  start: Date
  /** 原始标题：有语义就用它，无意义（现场录音 / 12-06 16-57 之类）就换成类型名 */
  title: string
  /** 录音类型，决定标题无意义时用「会议 / 通话 / 录音」中的哪个 */
  kind?: string
  /** 显式标签（现场 / 音视频 等），优先于 kind 推导 */
  label?: string
  duration: number
  id8: string
  ext?: string
}

/**
 * 会议/现场/音视频类录音的唯一命名规则：
 *   `YYYY-MM-DD_HHMMSS_<标签>_<时长>s_<id8>.<ext>`
 *
 * 与通话命名（方向+号码）结构一致，只是把「方向+号码」换成「标签」。
 * 文件名必须自带时长与 id8：时长便于扫一眼，id8 是去重与回填的锚点，
 * 缺了它一旦重名就只能靠猜。
 */
export function buildMeetingName(meta: MeetingNameMeta): string {
  const stamp = formatDate(meta.start)
  const clock = `${pad2(meta.start.getHours())}${pad2(meta.start.getMinutes())}${pad2(meta.start.getSeconds())}`
  const raw = String(meta.title ?? '').trim()
  const fallback = (meta.label ?? '').trim() || kindLabel(meta.kind)
  const label = (isGenericTitle(raw) ? fallback : raw).replace(/[\\/:*?"<>|]/g, '-').slice(0, 60)
  const dur = Math.max(0, Math.round(meta.duration))
  const tail = (meta.id8 || '').toLowerCase() || '00000000'
  const ext = (meta.ext ?? 'mp3').replace(/^\./, '')
  return `${stamp}_${clock}_${label}_${dur}s_${tail}.${ext}`
}

export interface ParsedName {
  date: string
  clock: string
  direction: Direction
  number: string
  duration: number
  id8: string
}

const NAME_RE = /^(\d{4}-\d{2}-\d{2})_(\d{6})_([^_]+)_([^_]+)_(\d+)s_([0-9a-z]{8})\.wav$/i

/** 解析已按规范命名的文件；不匹配返回 undefined（绝不猜测）。 */
export function parseRecordingName(file: string): ParsedName | undefined {
  const base = file.split('/').pop() ?? ''
  const m = NAME_RE.exec(base)
  if (m === null) return undefined
  const direction = m[3] === '呼入' || m[3] === '呼出' ? m[3] as Direction : '未知'
  return {
    date: m[1]!,
    clock: m[2]!,
    direction,
    number: m[4] === UNKNOWN_NUMBER ? '' : normalizeNumber(m[4]!),
    duration: Number(m[5]) || 0,
    id8: m[6]!.toLowerCase(),
  }
}

/** 文件名里的时间 → Date（本地时区）。 */
export function dateFromName(p: ParsedName): Date | undefined {
  const d = new Date(
    Number(p.date.slice(0, 4)), Number(p.date.slice(5, 7)) - 1, Number(p.date.slice(8, 10)),
    Number(p.clock.slice(0, 2)), Number(p.clock.slice(2, 4)), Number(p.clock.slice(4, 6)),
  )
  return Number.isNaN(d.getTime()) ? undefined : d
}

/* ─────────────────── 本机通话记录匹配 ─────────────────── */

export interface CallLogRow {
  /** 唯一键：时间戳+号码，用于「一通电话只能绑一条录音」 */
  key: string
  /** 通话开始时间（毫秒） */
  ts: number
  /** 通话秒数（可能是小数） */
  duration: number
  outgoing: boolean
  number: string
  contact?: string
}

export interface MatchOptions {
  /** 时间窗（秒），默认 180 —— 云犀 callId 时间与接通时间最长见过差 24 秒 */
  windowSec?: number
  /** 时长容差（秒），默认 max(5, 6%) */
  toleranceSec?: number
}

export interface CallMatch {
  row: CallLogRow
  /** 时间差（秒） */
  deltaSec: number
  /** 时长差（秒） */
  durationDeltaSec: number
}

/**
 * 匹配本机通话记录。
 * 先按时间窗 + 时长容差筛，再按「时间差 + 3×时长差」排序取最优。
 * used 里的 key 不会被再次匹配，避免两条录音抢同一通电话。
 *
 * iOS 有时会把已接通电话的 ZDURATION 写成 0（实测 02131372117 那通 23 秒
 * 录音对应记录是 0）。这类「时长未知」记录不参与时长筛，但只在时间差
 * ≤60 秒且没有任何时长可信的候选时才使用，且固定加惩罚分排后面。
 */
export function matchCallLog(
  ts: number,
  duration: number,
  rows: readonly CallLogRow[],
  used: ReadonlySet<string> = new Set(),
  options: MatchOptions = {},
): CallMatch | undefined {
  if (!Number.isFinite(ts)) return undefined
  const windowSec = options.windowSec ?? 180
  const tolerance = options.toleranceSec ?? Math.max(5, duration * 0.06)
  const scored: Array<CallMatch & { score: number }> = []
  for (const row of rows) {
    if (used.has(row.key)) continue
    const deltaSec = Math.abs(row.ts - ts) / 1000
    if (deltaSec > windowSec) continue
    const known = row.duration > 0
    if (!known && deltaSec > 60) continue
    const durationDeltaSec = known ? Math.abs(row.duration - duration) : 0
    if (known && durationDeltaSec > tolerance) continue
    scored.push({ row, deltaSec, durationDeltaSec, score: deltaSec + durationDeltaSec * 3 + (known ? 0 : 30) })
  }
  scored.sort((a, b) => a.score - b.score)
  const best = scored[0]
  return best === undefined ? undefined : { row: best.row, deltaSec: best.deltaSec, durationDeltaSec: best.durationDeltaSec }
}

/** 统一格式化匹配结果里的电话号码（联系人名优先在外面处理）。 */
export function matchNumber(row: CallLogRow): string {
  return normalizeNumber(row.number)
}
