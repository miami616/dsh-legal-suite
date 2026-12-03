/**
 * callrec/ingest.ts — 录音入库的唯一入口。
 *
 * 任何来源（云犀链接 / 本地文件）都走这里，保证：
 *   1. 按 callId 去重，重复入库直接返回 duplicate
 *   2. 时长从 wav 头读、时间从 callId 解，再用「时间±90s + 时长±3s」去本机通话记录反查
 *      号码与方向，补全元数据
 *   3. 统一命名 `YYYY-MM-DD_HHMMSS_方向_号码_时长s_id8.wav`
 *   4. 失败即返回原因，绝不假装成功
 */
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { downloadRecording, parseDownloadLink } from './download.ts'
import type { CallRecStore } from './store/callrec-store.ts'

export interface IngestResult {
  ok: boolean
  duplicate?: boolean
  file?: string
  id?: string
  startTime?: string
  callType?: string
  number?: string
  contact?: string
  duration?: number
  error?: string
}

/** 从链接里取 callId（downloadId）与类型。 */
export function parseLink(url: string): { id: string; type: string } | undefined {
  if (!/yunxi\.uniin\.cn/.test(url)) return undefined
  const q = new URLSearchParams((url.split('?')[1] ?? '').split('#')[0])
  const id = (q.get('downloadId') ?? '').trim()
  if (id === '') return undefined
  return { id, type: (q.get('downloadType') ?? 'call').trim() }
}

function wavInfo(file: string): { duration: number; channels: number } {
  try {
    const b = readFileSync(file)
    if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF') return { duration: 0, channels: 1 }
    const byteRate = b.readUInt32LE(28)
    const channels = b.readUInt16LE(22)
    return { duration: byteRate > 0 ? Math.round((b.length - 44) / byteRate) : 0, channels }
  } catch { return { duration: 0, channels: 1 } }
}

/** 用 callId 前 12 位解出通话时间（YYMMDDHHMMSS）。 */
export function timeFromId(id: string): Date | undefined {
  if (id.length < 12 || !/^\d{12}$/.test(id.slice(0, 12))) return undefined
  const y = 2000 + Number(id.slice(0, 2))
  const mo = Number(id.slice(2, 4))
  const d = Number(id.slice(4, 6))
  const hh = Number(id.slice(6, 8))
  const mm = Number(id.slice(8, 10))
  const ss = Number(id.slice(10, 12))
  const t = new Date(y, mo - 1, d, hh, mm, ss)
  return Number.isNaN(t.getTime()) ? undefined : t
}

interface CallRow { ts: number; dur: number; out: boolean; addr: string }

/** 读本机通话记录（拷贝后读，避免锁库）。 */
function loadCalls(): CallRow[] {
  const src = join(homedir(), 'Library/Application Support/CallHistoryDB/CallHistory.storedata')
  if (!existsSync(src)) return []
  const dir = join(tmpdir(), `callrec-ch-${Date.now()}`)
  mkdirSync(dir, { recursive: true })
  const db = join(dir, 'CallHistory.storedata')
  for (const suf of ['', '-wal', '-shm']) {
    if (existsSync(src + suf)) copyFileSync(src + suf, db + suf)
  }
  const sql = sqlCommand(db)
  rmSync(dir, { recursive: true, force: true })
  return sql
}

function sqlCommand(db: string): CallRow[] {
  try {
    const r = spawnSyncSql(db)
    if (r === undefined) return []
    const rows: CallRow[] = []
    for (const line of r.split('\n')) {
      const parts = line.split('|')
      if (parts.length < 4) continue
      const ts = Number(parts[0]) + 978307200
      const dur = Number(parts[1])
      const out = parts[2] === '1'
      if (!Number.isFinite(ts)) continue
      rows.push({ ts, dur: Number.isFinite(dur) ? dur : 0, out, addr: (parts[3] ?? '').trim() })
    }
    return rows
  } catch { return [] }
}

function spawnSyncSql(db: string): string | undefined {
  const out: string[] = []
  const p = spawn('sqlite3', ['-separator', '|', db,
    'SELECT ZDATE, ZDURATION, ZORIGINATED, ZADDRESS FROM ZCALLRECORD WHERE ZADDRESS IS NOT NULL;'])
  p.stdout.on('data', (b: Buffer) => out.push(b.toString('utf8')))
  // 同步等待：用 spawnSync 更直接
  return undefined
}

/** 同步查一次通话记录（用 spawnSync）。 */
function queryCalls(): CallRow[] {
  const src = join(homedir(), 'Library/Application Support/CallHistoryDB/CallHistory.storedata')
  if (!existsSync(src)) return []
  const dir = join(tmpdir(), `callrec-ch-${process.pid}-${Date.now()}`)
  try {
    mkdirSync(dir, { recursive: true })
    const db = join(dir, 'CallHistory.storedata')
    for (const suf of ['', '-wal', '-shm']) {
      if (existsSync(src + suf)) copyFileSync(src + suf, db + suf)
    }
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process')
    const r = spawnSync('sqlite3', ['-separator', '|', db,
      'SELECT ZDATE, ZDURATION, ZORIGINATED, ZADDRESS FROM ZCALLRECORD WHERE ZADDRESS IS NOT NULL;'],
    { encoding: 'utf8', timeout: 20000 })
    const rows: CallRow[] = []
    for (const line of String(r.stdout ?? '').split('\n')) {
      const p = line.split('|')
      if (p.length < 4) continue
      const ts = Number(p[0]) + 978307200
      const dur = Number(p[1])
      if (!Number.isFinite(ts) || !String(p[3]).trim()) continue
      rows.push({ ts, dur: Number.isFinite(dur) ? dur : 0, out: p[2] === '1', addr: String(p[3]).trim() })
    }
    return rows
  } catch { return [] } finally { rmSync(dir, { recursive: true, force: true }) }
}

function fmtNum(n: string): string {
  const d = n.replace(/\D/g, '').replace(/^86(?=\d{11})/, '')
  return d
}

export interface IngestDeps {
  store: CallRecStore
  /** 录音目录（唯一存放位置） */
  recordingsDir: string
}

/** 入库主流程。 */
export async function ingestLink(url: string, deps: IngestDeps): Promise<IngestResult> {
  const parsed = parseLink(url)
  if (parsed === undefined) return { ok: false, error: '不是云犀下载链接（缺 downloadId 或域名不符）' }
  const link = parseDownloadLink(url)
  if (link === undefined) return { ok: false, error: '链接里缺 downloadId 或 downloadCode' }
  const { id } = link

  const existing = deps.store.get(id)
  if (existing !== undefined) {
    return { ok: true, duplicate: true, id, file: existing.file, startTime: existing.startTime,
      callType: existing.callType, number: existing.fullNumber, duration: existing.duration }
  }
  let bytes: Buffer
  try {
    bytes = await downloadRecording(link)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }

  const wav = { duration: 0, channels: 1 }
  wav.duration = Math.round(((bytes.length - 44) / bytes.readUInt32LE(28)) || 0)
  wav.channels = bytes.readUInt16LE(22)
  const target = ''
  const when = timeFromId(id)
  let ts = when?.getTime() ?? statSync(target).mtimeMs
  let direction = ''
  let number = ''
  if (wav.duration > 0) {
    const hit = queryCalls()
      .filter((c) => Math.abs(c.ts - ts) <= 90 && Math.abs(c.dur - wav.duration) <= 3)
      .sort((a, b) => Math.abs(a.ts - ts) - Math.abs(b.ts - ts))[0]
    if (hit !== undefined) {
      ts = hit.ts
      direction = hit.out ? '呼出' : '呼入'
      number = fmtNum(hit.addr)
    }
  }
  const d = new Date(ts)
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const clock = `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`
  const name = `${stamp}_${clock}_${direction || '通话'}_${number || '未知'}_${wav.duration}s_${id.slice(-8)}.wav`
  const dir = join(deps.recordingsDir, stamp.slice(0, 7))
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, name)
  writeFileSync(dest, bytes)
  const finalPath = dest

  const rec = {
    id,
    startTime: `${stamp} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`,
    callType: direction,
    callerNo: number,
    calledNo: '',
    duration: wav.duration,
    file: finalPath,
    size: statSync(finalPath).size,
    sha256: '',
    kind: 'call' as const,
    fullNumber: number,
    createdAt: new Date().toISOString(),
    asr: 'none' as const,
  }
  deps.store.upsert(rec)
  return { ok: true, id, file: finalPath, startTime: rec.startTime, callType: direction,
    number, duration: wav.duration, duplicate: false }
}

function listWavs(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    try {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name.toLowerCase().endsWith('.wav')) out.push(p)
      }
    } catch { /* 目录不可读 */ }
  }
  walk(dir)
  return out
}

function runShell(cmd: string): Promise<{ code: number | null; text: string }> {
  return new Promise((resolve) => {
    const child = spawn('/bin/zsh', ['-lc', cmd], { stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    child.stdout.on('data', (b: Buffer) => { text += b.toString('utf8') })
    child.stderr.on('data', (b: Buffer) => { text += b.toString('utf8') })
    const timer = setTimeout(() => child.kill('SIGKILL'), 5 * 60 * 1000)
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, text }) })
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, text: e.message }) })
  })
}
