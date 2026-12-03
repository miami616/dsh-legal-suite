/**
 * callrec-store.ts — 通话录音域的本地持久化。
 *
 * 目录布局：
 *   <dataDir>/session.json      云犀会话（token / refreshToken / clientId）
 *   <dataDir>/recordings.json   录音索引（CallRecording[]）
 *   <dataDir>/detail/<id>.json  单条录音的逐字稿 / 纪要 / 待办
 *
 * 录音文件本身放在 <recordingsDir>（默认 ~/Documents/通话录音），与
 * 独立脚本 yunxi-dl.py 共用同一批 wav，避免重复下载。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CallDetail, CallRecSession, CallRecording } from './types.ts'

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

/** 从 wav 头推算时长（秒）；算不出就返回 0。 */
function wavSeconds(file: string): number {
  try {
    const buf = readFileSync(file)
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return 0
    const byteRate = buf.readUInt32LE(28)
    if (byteRate === 0) return 0
    return Math.max(0, Math.round((buf.length - 44) / byteRate))
  } catch { return 0 }
}

export interface CallRecStore {
  readonly dataDir: string
  get recordingsDir(): string
  /** 切换录音目录（立即生效，并把选择写进 meta.json）。 */
  setRecordingsDir(dir: string): void
  getSession: () => CallRecSession
  setSession: (patch: Partial<CallRecSession>) => CallRecSession
  list: () => CallRecording[]
  get: (id: string) => CallRecording | undefined
  upsert: (rec: CallRecording) => void
  remove: (id: string) => void
  detail: (id: string) => CallDetail
  saveDetail: (d: CallDetail) => void
  /** 首次使用时把历史归档（_index.jsonl 或目录里的 wav）收编进索引。 */
  seed: () => number
  /** 重新扫描目录，收录新落盘的文件（已索引的跳过）。 */
  rescan: () => number
  lastSyncAt: () => string | undefined
  markSync: () => void
}

export function createCallRecStore(dataDir: string, recordingsDir: string, inboxDir = ''): CallRecStore {
  const sessionPath = join(dataDir, 'session.json')
  const indexPath = join(dataDir, 'recordings.json')
  // 转写/纪要跟录音放一起（录音目录在群晖同步盘里，转写也就自动备份到 NAS）
  let currentDir = recordingsDir
  const transcriptsDir = (): string => join(currentDir, '_transcripts')
  const detailDir = join(recordingsDir, '_transcripts')
  // 兼容旧位置：$DSH_HOME/agentlex/callrec/detail
  const legacyDetailDir = join(dataDir, 'detail')
  const metaPath = join(dataDir, 'meta.json')

  mkdirSync(dataDir, { recursive: true })
  mkdirSync(detailDir, { recursive: true })
  mkdirSync(recordingsDir, { recursive: true })
  try {
    if (existsSync(legacyDetailDir)) {
      for (const name of readdirSync(legacyDetailDir)) {
        if (!name.endsWith('.json')) continue
        const to = join(detailDir, name)
        if (!existsSync(to)) writeFileSync(to, readFileSync(join(legacyDetailDir, name)))
      }
    }
  } catch { /* 迁移失败不阻塞 */ }

  let session = readJson<CallRecSession>(sessionPath, {})
  let index = readJson<CallRecording[]>(indexPath, [])
  // 自愈：丢弃文件已不存在的幽灵条目、按 id 去重（外部整理/改名后不会残留旧记录）
  {
    const byId = new Map<string, CallRecording>()
    for (const r of index) {
      if (!r?.file || !existsSync(r.file)) continue
      const prev = byId.get(r.id)
      if (prev === undefined || (prev.startTime ?? '') < (r.startTime ?? '')) byId.set(r.id, r)
    }
    if (byId.size !== index.length) {
      index = [...byId.values()]
      writeJson(indexPath, index)
    }
  }
  let meta = readJson<{ lastSyncAt?: string; recordingsDir?: string }>(metaPath, {})
  if (typeof meta.recordingsDir === 'string' && meta.recordingsDir !== '') {
    currentDir = meta.recordingsDir
    mkdirSync(currentDir, { recursive: true })
  }

  const persistIndex = (): void => writeJson(indexPath, index)

  const store: CallRecStore = {
    dataDir,
    get recordingsDir() { return currentDir },
    setRecordingsDir(dir) {
      const next = String(dir ?? '').trim()
      if (next === '') throw new Error('目录不能为空')
      mkdirSync(next, { recursive: true })
      mkdirSync(join(next, '_transcripts'), { recursive: true })
      currentDir = next
      meta = { ...meta, ...{ recordingsDir: next } } as typeof meta
      writeJson(metaPath, meta)
      index = index.filter((r) => existsSync(r.file))
      store.rescan()
    },
    getSession: () => session,
    setSession(patch) {
      session = { ...session, ...patch }
      writeJson(sessionPath, session)
      return session
    },
    list: () => [...index].sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? '')),
    get: (id) => index.find((r) => r.id === id),
    upsert(rec) {
      const i = index.findIndex((r) => r.id === rec.id)
      if (i >= 0) index[i] = { ...index[i], ...rec }
      else index.push(rec)
      persistIndex()
    },
    remove(id) {
      index = index.filter((r) => r.id !== id)
      persistIndex()
    },
    detail(id) {
      return readJson<CallDetail>(join(transcriptsDir(), `${id}.json`), { id })
    },
    saveDetail(d) {
      writeJson(join(transcriptsDir(), `${d.id}.json`), { ...d, updatedAt: new Date().toISOString() })
    },
    lastSyncAt: () => meta.lastSyncAt,
    markSync() {
      meta = { ...meta, lastSyncAt: new Date().toISOString() }
      writeJson(metaPath, meta)
    },
    seed() {
      if (index.length > 0) return 0
      return store.rescan()
    },
    rescan() {
      // 每次扫描前先去重/清扫幽灵条目（多实例共用同一索引时尤其必要）
      {
        const byId = new Map<string, CallRecording>()
        for (const r of index) {
          if (!r?.file || !existsSync(r.file)) continue
          const prev = byId.get(r.id)
          const better = prev === undefined
            || (prev.callType === '' && r.callType !== '')
            || (prev.callType === r.callType && (prev.startTime ?? '') < (r.startTime ?? ''))
          if (better) byId.set(r.id, r)
        }
        if (byId.size !== index.length) { index = [...byId.values()]; persistIndex() }
      }
      const known = new Set<string>(index.map((r) => r.id))
      let added = 0
      // 老索引补 kind
      let kindFixed = 0
      for (const r of index) {
        if (r.kind === undefined) { r.kind = inferKind(r.file); kindFixed += 1 }
      }
      // 1) 独立脚本留下的 _index.jsonl
      const legacy = join(currentDir, '_index.jsonl')
      if (existsSync(legacy)) {
        for (const line of readFileSync(legacy, 'utf8').split('\n')) {
          const t = line.trim()
          if (t === '') continue
          try {
            const j = JSON.parse(t) as Record<string, unknown>
            const file = typeof j.file === 'string' ? j.file : ''
            if (file === '' || !existsSync(file)) continue
            const id = String(j.downloadId ?? '')
            if (id === '' || known.has(id)) continue
            known.add(id)
            index.push({
              id,
              startTime: String(j.startTime ?? j.matchedAt ?? ''),
              callType: String(j.callType ?? ''),
              callerNo: String(j.from ?? ''),
              calledNo: String(j.to ?? ''),
              duration: Number(j.duration ?? 0) || wavSeconds(file),
              file,
              size: Number(j.size ?? statSync(file).size),
              sha256: String(j.sha256 ?? ''),
              fullNumber: typeof j.fullNumber === 'string' ? j.fullNumber : undefined,
              contact: typeof j.contact === 'string' ? j.contact : undefined,
              kind: inferKind(file),
              createdAt: String(j.received_at ?? new Date().toISOString()),
              asr: 'none',
            })
            added += 1
          } catch { /* 跳过坏行 */ }
        }
      }
      // 1.5) 收件目录：浏览器/微信下载下来的音频，自动搬进录音目录
      if (inboxDir !== '' && inboxDir !== currentDir) {
        try {
          const cutoff = Date.now() - 3 * 24 * 3600 * 1000
          for (const ent of readdirSync(inboxDir, { withFileTypes: true })) {
            if (!ent.isFile()) continue
            if (!/\.(wav|mp3|m4a|aac|amr|ogg)$/i.test(ent.name)) continue
            const src = join(inboxDir, ent.name)
            const st = statSync(src)
            if (st.mtimeMs < cutoff) continue
            const d = new Date(st.mtimeMs)
            const outDir = join(currentDir, d.toISOString().slice(0, 7))
            mkdirSync(outDir, { recursive: true })
            let dest = join(outDir, ent.name)
            let n = 1
            while (existsSync(dest)) { dest = join(outDir, ent.name.replace(/(\.[^.]+)$/, `_${n}$1`)); n += 1 }
            renameSync(src, dest)
            added += 1
          }
        } catch { /* 收件目录不可读就跳过 */ }
      }

      // 2) 目录（含 YYYY-MM 子目录）里未被索引覆盖的 wav
      try {
        const walk: string[] = []
        const collect = (dir: string): void => {
          for (const ent of readdirSync(dir, { withFileTypes: true })) {
            const p = join(dir, ent.name)
            if (ent.isDirectory()) collect(p)
            else if (ent.name.toLowerCase().endsWith('.wav')) walk.push(p)
          }
        }
        collect(currentDir)
        for (const file of walk) {
          const name = file.slice(currentDir.length + 1)
          const id = `local:${name.replace(/\.wav$/i, '').replace(/\//g, '-')}`
          // 路径比较要归一化：macOS 上同一路径可能以不同 Unicode 形式出现，
          // 直接 === 会让同一文件被当成新文件再加一条 local: 记录。
          const key = (x: string): string => x.normalize('NFC')
          const dupPath = index.some((r) => key(r.file) === key(file))
            || index.some((r) => key(r.file).endsWith('/' + key(name)))
          if (known.has(id) || dupPath) continue
          const st = statSync(file)
          index.push({
            id,
            startTime: st.mtime.toISOString().slice(0, 19).replace('T', ' '),
            callType: '',
            callerNo: '',
            calledNo: '',
            duration: wavSeconds(file),
            file,
            size: st.size,
            sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
            kind: inferKind(file),
            createdAt: new Date().toISOString(),
            asr: 'none',
          })
          added += 1
        }
      } catch { /* 目录不可读就跳过 */ }
      if (added > 0 || kindFixed > 0) persistIndex()
      return added
    },
  }
  return store
}
