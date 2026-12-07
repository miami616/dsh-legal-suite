/**
 * callrec-store.ts — 通话录音域的本地持久化（单一事实来源）。
 *
 * 目录布局（**录音目录是唯一的数据位置**）：
 *   <recordingsDir>/recordings.json      录音索引（CallRecording[]）—— 唯一索引
 *   <recordingsDir>/_transcripts/<id>.json  单条录音的逐字稿 / 纪要 / 待办
 *   <recordingsDir>/YYYY-MM/*.wav        录音本体
 *   <recordingsDir>/_orphans/            认不出归属的历史文件（只暂存，不删除）
 *   <dataDir>/meta.json                  目录指针 + 最近同步时间
 *   <dataDir>/cloud-asr.json             云端识别配置
 *
 * 主键规则（稳定性是「数据不要变来变去」的关键）：
 *   · 云犀录音：callId（32 位），永不随文件名/路径变化
 *   · 其它本地音频：`file:<sha256 前 16 位>`（内容寻址，改名/移动后仍是同一条）
 *   · 历史遗留的 `local:<文件名>` 会在启动时自动归一到上面两种，转写/纪要一并迁移
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  dateFromName, formatDateTime, inferSource, isAudioFile, isCallId, isExternalRecordId, normalizeNumber,
  parseRecordingName, readAudioMeta,
} from '../core.ts'
import { loadContactBook, lookupContact } from '../contacts.ts'
import type { CallDetail, CallRecSession, CallRecording } from './types.ts'

export const INDEX_FILE = 'recordings.json'
export const TRANSCRIPTS_DIR = '_transcripts'
export const ORPHANS_DIR = '_orphans'
export const DUPLICATES_DIR = '_duplicates'
export const TRASH_DIR = '_trash'

export function resolveDataDir(configured?: string): string {
  if (configured !== undefined && configured !== '') return configured
  const home = process.env.DSH_HOME ?? ''
  if (home !== '') return join(home, 'agentlex', 'callrec')
  return join(homedir(), '.dsh', 'agentlex', 'callrec')
}

export function resolveRecordingsDir(configured?: string): string {
  if (configured !== undefined && configured !== '') return configured
  return join(homedir(), 'Documents', '录音')
}

function readJson<T>(path: string, fallback: T): T {
  try {
    if (!existsSync(path)) return fallback
    const raw = readFileSync(path, 'utf8')
    if (raw.trim() === '') return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  renameSync(tmp, path)
}

/** 从路径/文件名推断录音类型：会议 / 通话。 */
export function inferKind(path: string): 'call' | 'meeting' | 'other' {
  const p = path.toLowerCase()
  if (/会议|meeting|培训|访谈|座谈|研讨/.test(p)) return 'meeting'
  if (/通话|电话|call|录音/.test(p)) return 'call'
  return 'other'
}

/** 路径归一化：macOS 上同一路径可能以不同 Unicode 形式出现。 */
export function pathKey(p: string): string {
  return String(p ?? '').normalize('NFC')
}

export function sha256File(file: string): string {
  try { return createHash('sha256').update(readFileSync(file)).digest('hex') } catch { return '' }
}

export function sha16File(file: string): string {
  return sha256File(file).slice(0, 16)
}

/** 递归收集音频（wav/m4a/mp3…；含 _orphans，跳过 _transcripts/_duplicates/_trash）。 */
export function collectAudio(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    let ents
    try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const ent of ents) {
      const p = join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name === TRANSCRIPTS_DIR || ent.name === DUPLICATES_DIR || ent.name === TRASH_DIR) continue
        walk(p)
        continue
      }
      if (isAudioFile(ent.name)) out.push(p)
    }
  }
  walk(root)
  return out
}

/** 兼容旧调用名。 */
export const collectWavs = collectAudio

/** 旧版 `_index.jsonl`（独立脚本留下的元数据），按 callId 建立映射。 */
export interface LegacyRow {
  id: string
  file: string
  startTime?: string
  duration?: number
  callType?: string
  fullNumber?: string
  contact?: string
  sha256?: string
  size?: number
}

export function readLegacyRows(recordingsDir: string): LegacyRow[] {
  const p = join(recordingsDir, '_index.jsonl')
  if (!existsSync(p)) return []
  const rows: LegacyRow[] = []
  try {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const t = line.trim()
      if (t === '') continue
      try {
        const j = JSON.parse(t) as Record<string, unknown>
        const id = String(j.downloadId ?? '')
        if (!isCallId(id)) continue
        rows.push({
          id,
          file: String(j.file ?? ''),
          startTime: typeof j.startTime === 'string' ? j.startTime : undefined,
          duration: Number(j.duration ?? 0) || undefined,
          callType: typeof j.callType === 'string' ? j.callType : undefined,
          fullNumber: typeof j.fullNumber === 'string' ? j.fullNumber : undefined,
          contact: typeof j.contact === 'string' && j.contact !== '' ? j.contact : undefined,
          sha256: typeof j.sha256 === 'string' ? j.sha256 : undefined,
          size: Number(j.size ?? 0) || undefined,
        })
      } catch { /* 跳过坏行 */ }
    }
  } catch { /* 文件不可读 */ }
  return rows
}

/** `_transcripts` 里以 callId 命名的旁车文件 → callId 清单。 */
export function readTranscriptIds(recordingsDir: string): string[] {
  try {
    return readdirSync(join(recordingsDir, TRANSCRIPTS_DIR))
      .map((n) => n.replace(/\.json$/, ''))
      .filter((n) => isCallId(n))
  } catch { return [] }
}

/** 建立「文件名后 8 位 → callId」的映射（索引 / 旁车 / _index.jsonl 三处）。 */
export function buildId8Map(sources: {
  index?: readonly CallRecording[]
  transcriptIds?: readonly string[]
  legacy?: readonly LegacyRow[]
}): Map<string, string> {
  const map = new Map<string, string>()
  const add = (id: string): void => {
    if (!isCallId(id)) return
    const k = id.slice(-8).toLowerCase()
    if (!map.has(k)) map.set(k, id)
  }
  for (const r of sources.index ?? []) add(String(r.id))
  for (const id of sources.transcriptIds ?? []) add(id)
  for (const r of sources.legacy ?? []) add(r.id)
  return map
}

function mergeEntry(keep: CallRecording, extra: CallRecording): CallRecording {
  const merged: CallRecording = { ...extra, ...keep }
  for (const key of ['contact', 'fullNumber', 'sha256', 'callType', 'startTime'] as const) {
    if ((merged[key] ?? '') === '' && (extra[key] ?? '') !== '') {
      (merged as unknown as Record<string, unknown>)[key] = extra[key]
    }
  }
  if (!merged.duration && extra.duration) merged.duration = extra.duration
  if (!merged.size && extra.size) merged.size = extra.size
  merged.missing = existsSync(merged.file) ? false : (keep.missing ?? extra.missing ?? true)
  return merged
}

export interface ReconcileReport {
  total: number
  /** 文件缺失但仍保留的条目（不再静默丢弃） */
  missing: number
  /** 主键被归一（local: → callId / file:hash） */
  idFixed: number
  /** 路径被修正 */
  pathFixed: number
  /** 合并掉的重复条目 */
  merged: number
  /** 磁盘上新增收录 */
  added: number
  /** 新增里无法识别 callId 的（改用内容哈希） */
  untracked: number
}

export interface CallRecStore {
  readonly dataDir: string
  get recordingsDir(): string
  get indexPath(): string
  setRecordingsDir(dir: string): void
  getSession: () => CallRecSession
  setSession: (patch: Partial<CallRecSession>) => CallRecSession
  list: () => CallRecording[]
  get: (id: string) => CallRecording | undefined
  upsert: (rec: CallRecording) => void
  remove: (id: string) => void
  detail: (id: string) => CallDetail
  saveDetail: (d: CallDetail) => void
  /** 把 fromId 的旁车合并到 toId（主键归一后转写/纪要/待办不丢）。 */
  migrateDetail: (fromId: string, toId: string) => void
  seed: () => number
  /** 重新扫描目录（默认 8 秒节流；force 用于显式「扫描」按钮与启动）。 */
  rescan: (force?: boolean) => number
  /** 索引体检：修主键 / 修路径 / 去重，不移动文件。 */
  reconcile: () => ReconcileReport
  lastSyncAt: () => string | undefined
  markSync: () => void
  /** 已完成的一次性维护版本（避免每次启动都移动文件） */
  maintenanceVersion: () => string | undefined
  markMaintenance: (version: string) => void
}

export function createCallRecStore(dataDir: string, recordingsDir: string, inboxDir = ''): CallRecStore {
  const sessionPath = join(dataDir, 'session.json')
  const metaPath = join(dataDir, 'meta.json')
  let currentDir = recordingsDir
  const indexPathOf = (dir: string): string => join(dir, INDEX_FILE)
  const transcriptsDirOf = (dir: string): string => join(dir, TRANSCRIPTS_DIR)
  const transcriptsDir = (): string => transcriptsDirOf(currentDir)

  mkdirSync(dataDir, { recursive: true })
  mkdirSync(currentDir, { recursive: true })
  mkdirSync(transcriptsDir(), { recursive: true })

  let session = readJson<CallRecSession>(sessionPath, {})
  let meta = readJson<{ lastSyncAt?: string; recordingsDir?: string; maintenanceVersion?: string }>(metaPath, {})

  /* 目录指针：meta.json 里记住的位置优先（唯一事实来源）。 */
  if (typeof meta.recordingsDir === 'string' && meta.recordingsDir !== '') {
    currentDir = meta.recordingsDir
    mkdirSync(currentDir, { recursive: true })
    mkdirSync(transcriptsDir(), { recursive: true })
  }

  /* ── 一次性迁移：旧位置（dataDir）的旁车 / meta ── */
  const migrateLegacy = (): void => {
    const legacyDetail = join(dataDir, 'detail')
    if (existsSync(legacyDetail) && pathKey(legacyDetail) !== pathKey(transcriptsDir())) {
      try {
        for (const name of readdirSync(legacyDetail)) {
          if (!name.endsWith('.json')) continue
          const to = join(transcriptsDir(), name)
          if (!existsSync(to)) writeFileSync(to, readFileSync(join(legacyDetail, name)))
        }
        renameSync(legacyDetail, `${legacyDetail}.migrated-${Date.now()}`)
      } catch { /* 迁移失败不阻塞 */ }
    }
    const legacyMeta = join(currentDir, 'meta.json')
    if (pathKey(legacyMeta) !== pathKey(metaPath) && existsSync(legacyMeta)) {
      try {
        const m = JSON.parse(readFileSync(legacyMeta, 'utf8')) as { lastSyncAt?: string; recordingsDir?: string }
        if (typeof m.lastSyncAt === 'string' && m.lastSyncAt !== '' && (meta.lastSyncAt ?? '') < m.lastSyncAt) {
          meta = { ...meta, lastSyncAt: m.lastSyncAt }
        }
        writeJson(metaPath, { ...meta, recordingsDir: currentDir })
        renameSync(legacyMeta, `${legacyMeta}.migrated-${Date.now()}`)
      } catch { /* ignore */ }
    }
  }

  /** 读索引：主索引（录音目录）优先；旧位置索引合并后归档。 */
  const readIndex = (): CallRecording[] => {
    const main = readJson<CallRecording[]>(indexPathOf(currentDir), [])
    const legacyPath = indexPathOf(dataDir)
    if (pathKey(legacyPath) === pathKey(indexPathOf(currentDir)) || !existsSync(legacyPath)) return main
    const legacy = readJson<CallRecording[]>(legacyPath, [])
    if (legacy.length === 0) return main
    const byId = new Map<string, CallRecording>()
    for (const r of legacy) if (r?.id) byId.set(r.id, r)
    const out: CallRecording[] = []
    const seen = new Set<string>()
    for (const r of main) {
      if (!r?.id) continue
      seen.add(r.id)
      out.push(mergeEntry(r, byId.get(r.id) ?? r))
    }
    for (const r of legacy) {
      if (!r?.id || seen.has(r.id)) continue
      // 旧索引里只在文件仍存在时保留，避免把已删除的文件带回来
      if (r.file !== '' && existsSync(r.file)) out.push(r)
    }
    try { renameSync(legacyPath, `${legacyPath}.migrated-${Date.now()}`) } catch { /* ignore */ }
    return out
  }

  migrateLegacy()
  let index: CallRecording[] = readIndex()

  /**
   * 幂等写索引：内容没变就不落盘。
   *
   * 录音库常常放在云同步目录里（Synology Drive / iCloud 等），这些客户端按 mtime/inode
   * 判断改动。启动时 reconcile 即使一条都没改，旧实现也会整份重写一遍，云端就当成新版本
   * 反复上传 200KB+ 的索引——用户看到的就是「每次启动群晖疯狂同步」。
   */
  const persistIndex = (): void => {
    const path = indexPathOf(currentDir)
    const next = JSON.stringify(index, null, 2)
    try {
      if (existsSync(path) && readFileSync(path, 'utf8') === next) return
    } catch { /* 读不到就照常写 */ }
    writeJson(path, index)
  }

  const detailPathOf = (dir: string, id: string): string => join(transcriptsDirOf(dir), `${id}.json`)

  const migrateDetail = (fromId: string, toId: string): void => {
    if (fromId === toId || fromId === '' || toId === '') return
    const from = join(transcriptsDir(), `${fromId}.json`)
    if (!existsSync(from)) return
    const to = join(transcriptsDir(), `${toId}.json`)
    try {
      const a = readJson<CallDetail>(to, { id: toId })
      const b = readJson<CallDetail>(from, { id: fromId })
      const longer = (x?: string, y?: string): string | undefined =>
        (x ?? '').length >= (y ?? '').length ? x : y
      const merged: CallDetail = {
        ...b, ...a, id: toId,
        transcript: longer(a.transcript, b.transcript) ?? b.transcript ?? a.transcript,
        summary: longer(a.summary, b.summary) ?? b.summary ?? a.summary,
        todos: (a.todos ?? []).length >= (b.todos ?? []).length ? a.todos : b.todos,
        asrStatus: a.asrStatus === 'done' ? a.asrStatus : b.asrStatus,
        sumStatus: a.sumStatus === 'done' ? a.sumStatus : b.sumStatus,
      }
      writeJson(to, merged)
      renameSync(from, `${from}.migrated`)
    } catch { /* 迁移失败保留原文件 */ }
  }

  /**
   * 索引体检：只读磁盘、只修索引字段，不移动任何文件。
   * 修历史遗留：`local:` 主键、文件被外部改名后的失效路径、重复条目、缺失文件。
   */
  const reconcileIndex = (): ReconcileReport => {
    const files = collectAudio(currentDir)
    const byBase = new Map<string, string>()
    const pathId8 = new Map<string, string>()
    for (const f of files) {
      byBase.set(pathKey(basename(f)), f)
      const parsed = parseRecordingName(f)
      if (parsed !== undefined && !pathId8.has(parsed.id8)) pathId8.set(parsed.id8, f)
    }
    const legacyRows = readLegacyRows(currentDir)
    // 通讯录反查（读不到就是空表，不影响索引体检）
    const contactBook = loadContactBook()
    const id8Map = buildId8Map({
      index, transcriptIds: readTranscriptIds(currentDir), legacy: legacyRows,
    })

    let missing = 0; let idFixed = 0; let pathFixed = 0; let merged = 0
    let dirty = false
    const byId = new Map<string, CallRecording>()
    const claimed = new Set<string>()

    for (const original of index) {
      if (original === undefined || !original.id) continue
      const r: CallRecording = { ...original }

      /* 1) 修路径：文件不在原位置时按文件名 / callId 尾号找回 */
      if (r.file === '' || !existsSync(r.file)) {
        const tail = isCallId(r.id) ? r.id.slice(-8).toLowerCase() : (parseRecordingName(r.file)?.id8 ?? '')
        const target = byBase.get(pathKey(basename(String(r.file ?? '')))) ?? pathId8.get(tail)
        if (target !== undefined && !claimed.has(pathKey(target))) {
          r.file = target
          pathFixed += 1
          dirty = true
        }
      }
      if (r.file !== '' && existsSync(r.file)) {
        const size = statSync(r.file).size
        if (r.missing === true) { r.missing = false; dirty = true }
        if (r.size !== size) { r.size = size; dirty = true }
      } else {
        if (r.missing !== true) { r.missing = true; dirty = true }
        missing += 1
      }

      /* 2) 主键归一：local: → callId（文件名 id8）→ file:<sha16>
       *    外部来源主键（viaim:/icloud:/auday:）由来源系统确定，绝不能归一——
       *    一旦改成 file:<sha16>，按原 id 存的逐字稿旁车会全部失联。 */
      if (!isCallId(r.id) && !isExternalRecordId(r.id)) {
        const parsed = parseRecordingName(r.file)
        const mapped = parsed === undefined ? undefined : id8Map.get(parsed.id8)
        if (mapped !== undefined) {
          migrateDetail(r.id, mapped)
          r.id = mapped
          idFixed += 1
          dirty = true
        } else if (existsSync(r.file)) {
          const sha = sha256File(r.file)
          if (sha !== '') {
            r.id = `file:${sha.slice(0, 16)}`
            r.sha256 = sha
            idFixed += 1
            dirty = true
          }
        }
      }
      if (existsSync(r.file)) r.missing = false

      /* 2.5) 联系人：索引里没有就用本机通讯录补（ZNAME 多数为空） */
      if ((r.contact ?? '') === '') {
        const num = normalizeNumber(r.fullNumber ?? r.callerNo ?? '')
        const name = num === '' ? undefined : lookupContact(contactBook, num)
        if (name !== undefined && name !== '') { r.contact = name; dirty = true }
      }

      /* 3) 同一路径被两条记录指向：合并而不是丢弃（缺文件的条目保留） */
      if (r.file !== '' && claimed.has(pathKey(r.file))) {
        const keep = byId.get(r.id)
        if (keep !== undefined) {
          byId.set(r.id, mergeEntry(keep, r))
          merged += 1
          dirty = true
        }
        continue
      }
      if (r.file !== '') claimed.add(pathKey(r.file))
      const prev = byId.get(r.id)
      if (prev === undefined) {
        byId.set(r.id, r)
      } else {
        byId.set(r.id, mergeEntry(prev, r))
        merged += 1
        dirty = true
      }
    }

    /* 4) 磁盘上已有、索引里没有的：收录（id 能映射到 callId 就用 callId） */
    let added = 0
    let untracked = 0
    const knownPaths = new Set([...byId.values()].map((r) => pathKey(r.file)))
    for (const f of files) {
      const key = pathKey(f)
      if (knownPaths.has(key)) continue
      const parsed = parseRecordingName(f)
      const mapped = parsed === undefined ? undefined : id8Map.get(parsed.id8)
      const legacy = mapped === undefined ? undefined : legacyRows.find((x) => x.id === mapped)
      const sha = sha256File(f)
      const id = mapped ?? `file:${sha.slice(0, 16)}`
      const existing = byId.get(id)
      if (existing !== undefined) {
        existing.file = f
        existing.size = statSync(f).size
        existing.missing = false
        knownPaths.add(key)
        dirty = true
        continue
      }
      const when = parsed === undefined ? undefined : dateFromName(parsed)
      const wav = readAudioMeta(f)
      byId.set(id, {
        id,
        startTime: legacy?.startTime ?? formatDateTime(when ?? new Date(statSync(f).mtimeMs)),
        callType: legacy?.callType ?? (parsed?.direction === '未知' ? '' : (parsed?.direction ?? '')),
        callerNo: legacy?.fullNumber ?? parsed?.number ?? '',
        calledNo: '',
        duration: legacy?.duration ?? Math.round(parsed?.duration ?? wav.duration),
        file: f,
        size: statSync(f).size,
        sha256: legacy?.sha256 ?? sha,
        fullNumber: legacy?.fullNumber ?? parsed?.number ?? '',
        contact: legacy?.contact,
        kind: inferKind(f),
        createdAt: new Date().toISOString(),
        asr: 'none',
        matchStatus: (legacy?.callType ?? parsed?.direction ?? '') === '' ? 'unmatched' : 'matched',
        source: mapped !== undefined ? 'yunxi' : 'local',
      })
      knownPaths.add(key)
      added += 1
      dirty = true
      if (mapped === undefined) untracked += 1
    }

    index = [...byId.values()]
    const report: ReconcileReport = { total: index.length, missing, idFixed, pathFixed, merged, added, untracked }
    if (dirty) persistIndex()
    return report
  }

  let lastScanAt = 0

  const store: CallRecStore = {
    dataDir,
    get recordingsDir() { return currentDir },
    get indexPath() { return indexPathOf(currentDir) },
    setRecordingsDir(dir) {
      const next = String(dir ?? '').trim()
      if (next === '') throw new Error('目录不能为空')
      mkdirSync(next, { recursive: true })
      mkdirSync(transcriptsDirOf(next), { recursive: true })
      currentDir = next
      meta = { ...meta, recordingsDir: next }
      writeJson(metaPath, meta)
      // 索引属于目录：切换后以新目录为准重新收录
      index = []
      lastScanAt = 0
      persistIndex()
      store.rescan(true)
    },
    getSession: () => session,
    setSession(patch) {
      session = { ...session, ...patch }
      writeJson(sessionPath, session)
      return session
    },
    // 读取时补齐来源标签：历史数据里云犀同步下来的那批被标成了 local，
    // 这里按 inferSource 的证据还原，不动物理文件、不写盘。
    list: () => [...index]
      .map((rec) => ({ ...rec, source: inferSource(rec) }))
      .sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? '')),
    get: (id) => index.find((r) => r.id === id),
    upsert(rec) {
      const i = index.findIndex((r) => r.id === rec.id)
      if (i >= 0) index[i] = { ...index[i], ...rec, missing: false }
      else index.push({ ...rec, missing: false })
      persistIndex()
    },
    remove(id) {
      index = index.filter((r) => r.id !== id)
      persistIndex()
    },
    detail(id) {
      return readJson<CallDetail>(detailPathOf(currentDir, id), { id })
    },
    saveDetail(d) {
      writeJson(detailPathOf(currentDir, d.id), { ...d, updatedAt: new Date().toISOString() })
    },
    migrateDetail,
    seed() {
      return store.rescan(true)
    },
    rescan(force = false) {
      const now = Date.now()
      if (!force && now - lastScanAt < 30000) return 0
      lastScanAt = now
      return reconcileIndex().added
    },
    reconcile() {
      lastScanAt = Date.now()
      return reconcileIndex()
    },
    lastSyncAt: () => meta.lastSyncAt,
    markSync() {
      meta = { ...meta, lastSyncAt: new Date().toISOString() }
      writeJson(metaPath, meta)
    },
    maintenanceVersion: () => meta.maintenanceVersion,
    markMaintenance(version) {
      meta = { ...meta, maintenanceVersion: version }
      writeJson(metaPath, meta)
    },
  }

  // 首次挂载：体检 + 收录，把历史遗留的 local: 主键与失效路径一次修好
  try {
    store.reconcile()
  } catch { /* 目录不可读时保留旧索引 */ }

  return store
}
