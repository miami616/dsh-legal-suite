/**
 * callrec/ingest.ts — 录音入库与库维护的唯一实现。
 *
 * 任何来源（云犀链接 / 本地文件）都走这里，保证：
 *   1. 按 callId 去重，重复入库直接返回 duplicate
 *   2. 时长从 wav 的 data chunk 算、时间从 callId 解，再用「时间±180s + 时长容差」
 *      去本机通话记录反查号码与方向
 *   3. 命名只走 core.buildRecordingName 一份规则：
 *      `YYYY-MM-DD_HHMMSS_方向_号码_时长s_id8.wav`
 *   4. 失败即返回原因，绝不假装成功
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  buildMeetingName, buildRecordingName, channelFolder, dateFromName, formatDateTime, idTail, isCallId, matchCallLog,
  monthDir, normalizeNumber, parseRecordingName, parseWavBuffer, readAudioMeta, isAudioFile, timeFromCallId,
  type CallLogRow, type Direction,
} from './core.ts'
import { loadContactBook, lookupContact } from './contacts.ts'
import { downloadRecording, parseDownloadLink, type ParsedLink } from './download.ts'
import {
  DUPLICATES_DIR, ORPHANS_DIR, buildId8Map, collectWavs, pathKey, readLegacyRows,
  readTranscriptIds, sha16File, sha256File, type CallRecStore, type LegacyRow,
} from './store/callrec-store.ts'
import type { CallRecording } from './store/types.ts'

export interface IngestResult {
  ok: boolean
  duplicate?: boolean
  id?: string
  file?: string
  startTime?: string
  callType?: string
  number?: string
  contact?: string
  duration?: number
  /** matched=已对上本机通话记录；unmatched=只按 callId 时间命名，方向/号码待补 */
  matchStatus?: 'matched' | 'unmatched'
  matchDelta?: number
  error?: string
}

export interface IngestDeps {
  store: CallRecStore
  /** 录音目录（唯一存放位置） */
  recordingsDir: string
  /** 通话记录来源；默认读本机 CallHistory，测试可注入 */
  callLog?: () => CallLogRow[]
  /** 下载实现；默认用本机浏览器打开页面下载，测试可注入 */
  download?: (link: ParsedLink, options?: { pageUrl?: string }) => Promise<Buffer>
}

export interface IngestFileOptions {
  /** 手动指定 callId（文件名里没有时用） */
  id?: string
  /** 手动指定通话时间 yyyy-MM-dd HH:mm:ss */
  time?: string
  /** 录音类型；缺省 call（通话） */
  kind?: 'call' | 'meeting' | 'other'
  /** 来源标记；缺省按 id 推断（云犀 callId → yunxi，其余 → local） */
  source?: 'yunxi' | 'viaim' | 'icloud' | 'auday' | 'local'
  /** 显示用标题（写索引，不改文件名） */
  title?: string
  /** 会议类录音的文件名标签（现场 / 音视频）；缺省按 kind 推导 */
  label?: string
}

/** bytes 的内容哈希（与 sha256File 同算法），供内容级去重使用。 */
function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

/* ─────────────────── 本机通话记录（CallHistoryDB） ─────────────────── */

const CALLHISTORY = join(homedir(), 'Library/Application Support/CallHistoryDB/CallHistory.storedata')
const FIELD_SEP = String.fromCharCode(31)

/**
 * 读本机通话记录。先复制数据库（含 -wal/-shm）再查，避免锁库。
 * ZDATE 是 2001-01-01 起的秒数，ZDURATION 秒，ZORIGINATED=1 为呼出。
 */
export function loadCallLog(): CallLogRow[] {
  if (!existsSync(CALLHISTORY)) return []
  let dir = ''
  try {
    dir = mkdtempSync(join(tmpdir(), 'callrec-ch-'))
    const db = join(dir, 'CallHistory.storedata')
    for (const suf of ['', '-wal', '-shm']) {
      if (existsSync(CALLHISTORY + suf)) copyFileSync(CALLHISTORY + suf, db + suf)
    }
    const bin = existsSync('/usr/bin/sqlite3') ? '/usr/bin/sqlite3' : 'sqlite3'
    const sql = 'SELECT ZDATE, ZDURATION, ZORIGINATED, ZADDRESS, ZNAME FROM ZCALLRECORD WHERE ZADDRESS IS NOT NULL AND ZDATE IS NOT NULL;'
    const r = spawnSync(bin, ['-separator', FIELD_SEP, db, sql], {
      encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024,
    })
    const book = loadContactBook()
    const rows: CallLogRow[] = []
    for (const line of String(r.stdout ?? '').split('\n')) {
      if (line.trim() === '') continue
      const p = line.split(FIELD_SEP)
      const z = Number(p[0])
      if (!Number.isFinite(z)) continue
      const ts = Math.round((z + 978307200) * 1000)
      const duration = Number(p[1])
      const number = normalizeNumber(String(p[3] ?? ''))
      if (number === '') continue
      // ZNAME 多数为空，真正的名字从通讯录反查
      const contact = String(p[4] ?? '').trim() || lookupContact(book, number) || ''
      rows.push({
        key: `${ts}|${number}`,
        ts,
        duration: Number.isFinite(duration) ? duration : 0,
        outgoing: String(p[2] ?? '') === '1',
        number,
        contact,
      })
    }
    return rows
  } catch {
    return []
  } finally {
    if (dir !== '') rmSync(dir, { recursive: true, force: true })
  }
}

/** 兼容旧导出名。 */
export const timeFromId = timeFromCallId

/* ───────────────────────── 入库 ───────────────────────── */

function moveFile(src: string, dest: string): void {
  try {
    renameSync(src, dest)
  } catch {
    copyFileSync(src, dest)
    unlinkSync(src)
  }
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

/**
 * 落盘 + 命名 + 索引：云犀链接入库与本地文件导入共用这一份实现。
 * 规则只在这里写一次，避免两条路径各拼一套文件名。
 */
function placeAndIndex(
  input: { id: string; bytes?: Buffer; sourceFile?: string; options?: IngestFileOptions; existing?: CallRecording },
  deps: IngestDeps,
): IngestResult {
  const { id, existing } = input
  const wav = input.bytes !== undefined ? parseWavBuffer(input.bytes) : readAudioMeta(input.sourceFile!)
  if (!wav.ok || wav.duration <= 0) return { ok: false, error: '读不出音频时长，可能不是完整 wav' }

  const parsedName = input.sourceFile === undefined ? undefined : parseRecordingName(input.sourceFile)
  const base = timeFromCallId(id)
    ?? parseStartTime(input.options?.time)
    ?? (parsedName === undefined ? undefined : dateFromName(parsedName))
    ?? (input.sourceFile !== undefined ? new Date(statSync(input.sourceFile).mtimeMs) : new Date())

  const duration = wav.duration
  const calls = (deps.callLog ?? loadCallLog)()
  const hit = duration > 0 ? matchCallLog(base.getTime(), duration, calls) : undefined
  const direction: Direction = hit !== undefined
    ? (hit.row.outgoing ? '呼出' : '呼入')
    : (parsedName?.direction ?? '未知')
  const number = hit !== undefined ? normalizeNumber(hit.row.number) : (parsedName?.number ?? '')
  const contact = hit?.row.contact || existing?.contact || ''
  const start = new Date(hit !== undefined ? hit.row.ts : base.getTime())

  /**
   * 内容级去重：同一段音频可能以不同主键进库两次——
   * 例如先用 file:<内容哈希> 收进本地，随后来源系统（viaim / 云犀）又按自己的 id 同步一次。
   * 主键不同，只按 id 去重拦不住，只能在落盘前比对内容哈希。
   */
  const srcSha = input.bytes !== undefined ? sha256Buffer(input.bytes) : sha256File(input.sourceFile!)
  if (srcSha !== '') {
    const twin = deps.store.list().find((x) =>
      x.id !== id && x.sha256 !== undefined && x.sha256 === srcSha && x.file !== '' && existsSync(x.file))
    if (twin !== undefined) {
      return {
        ok: true, duplicate: true, id: twin.id, file: twin.file, startTime: twin.startTime,
        callType: twin.callType, number: twin.fullNumber ?? twin.callerNo, contact: twin.contact,
        duration: twin.duration,
        matchStatus: twin.matchStatus === 'unmatched' ? 'unmatched' : 'matched',
      }
    }
  }

  const source = input.options?.source ?? existing?.source ?? (isCallId(id) ? 'yunxi' : 'local')
  // 按渠道再分一层：一个库里可能同时有运营商录音、耳机、语音备忘录，混在月份目录里分不清
  const destDir = join(deps.recordingsDir, channelFolder(source), monthDir(start))
  ensureDir(destDir)
  // 命名只走一条规则：有对方号码就是通话命名，没有就是会议命名。
  // 不再「非 wav 就原样保留原名」——那会让讯飞自动生成的「现场录音」「12-06 16-57」
  // 直接变成文件名，既没有时长也没有 id8，重名时只能靠猜。
  const ext = (extname(input.sourceFile ?? '') || '.wav').replace(/^\./, '').toLowerCase()
  // 耳机录音的号码常直接写在标题里（「18678808161」）；只认纯数字串，
  // 像「12-06 16-57」这种带分隔符的自动标题不能当号码。
  const titleRaw = String(input.options?.title ?? '').trim()
  const numFromTitle = /^\+?\d{5,15}$/.test(titleRaw) ? normalizeNumber(titleRaw) : ''
  const effectiveNumber = normalizeNumber(number) !== '' ? number : numFromTitle
  const hasNumber = effectiveNumber !== ''
  // wav 一律走通话命名（未知/未知 也是有效信息）；非 wav 只有拿到号码才当通话，否则当会议
  const callStyle = /\.wav$/i.test(input.sourceFile ?? '') || hasNumber
  const dest = join(destDir, callStyle
    ? buildRecordingName({ start, direction, number: effectiveNumber, duration, id8: idTail(id), ext })
    : buildMeetingName({
        start,
        title: input.options?.title ?? '',
        kind: input.options?.kind,
        label: input.options?.label,
        duration,
        id8: idTail(id),
        ext,
      }))

  if (input.bytes !== undefined) {
    // 幂等：同名同大小不重复写盘
    const already = existsSync(dest) && statSync(dest).size === input.bytes.length
    if (!already) {
      const tmp = `${dest}.part`
      writeFileSync(tmp, input.bytes)
      renameSync(tmp, dest)
    }
  } else if (input.sourceFile !== undefined && pathKey(dest) !== pathKey(input.sourceFile)) {
    if (existsSync(dest) && statSync(dest).size !== statSync(input.sourceFile).size) {
      return { ok: false, error: `目标文件已存在且内容不同：${dest}` }
    }
    if (!existsSync(dest)) moveFile(input.sourceFile, dest)
  }
  const size = statSync(dest).size

  // 旧记录指向别的文件：内容一致才清理，避免误删
  if (existing !== undefined && existing.file !== '' && pathKey(existing.file) !== pathKey(dest) && existsSync(existing.file)) {
    try {
      if (statSync(existing.file).size === size && sha256File(existing.file) === sha256File(dest)) unlinkSync(existing.file)
    } catch { /* 清理失败不影响入库 */ }
  }

  const rec: CallRecording = {
    id,
    startTime: formatDateTime(start),
    callType: direction === '未知' ? '' : direction,
    callerNo: number,
    calledNo: '',
    duration: Math.round(duration),
    file: dest,
    size,
    sha256: existing?.sha256 !== undefined && existing.sha256 !== '' && existing.size === size ? existing.sha256 : sha256File(dest),
    kind: input.options?.kind ?? existing?.kind ?? 'call',
    fullNumber: number,
    contact: contact === '' ? undefined : contact,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    asr: existing?.asr ?? 'none',
    title: input.options?.title ?? existing?.title,
    note: existing?.note,
    caseId: existing?.caseId,
    caseName: existing?.caseName,
    matchStatus: hit === undefined ? 'unmatched' : 'matched',
    matchDelta: hit?.deltaSec,
    source,
  }
  deps.store.upsert(rec)

  return {
    ok: true, duplicate: false, id, file: dest, startTime: rec.startTime,
    callType: direction, number, contact, duration: Math.round(duration),
    matchStatus: rec.matchStatus === 'unmatched' ? 'unmatched' : 'matched', matchDelta: rec.matchDelta,
  }
}

/** 云犀一次性链接 → 下载 → 匹配通话记录 → 统一命名 → 入库。 */
export async function ingestLink(url: string, deps: IngestDeps): Promise<IngestResult> {
  if (!/yunxi\.uniin\.cn/.test(url)) return { ok: false, error: '不是云犀下载链接（域名不符）' }
  const link = parseDownloadLink(url)
  if (link === undefined) return { ok: false, error: '链接里缺 downloadId 或 downloadCode' }
  const { id } = link
  if (!isCallId(id)) return { ok: false, error: `downloadId 不是标准 callId：${id}` }

  const existing = deps.store.get(id)
  if (existing !== undefined && existing.file !== '' && existsSync(existing.file)) {
    return {
      ok: true, duplicate: true, id, file: existing.file, startTime: existing.startTime,
      callType: existing.callType, number: existing.fullNumber ?? existing.callerNo,
      contact: existing.contact, duration: existing.duration,
      matchStatus: existing.matchStatus === 'unmatched' ? 'unmatched' : 'matched',
    }
  }

  let bytes: Buffer
  try {
    bytes = await (deps.download ?? downloadRecording)(link, { pageUrl: url })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  return placeAndIndex({ id, bytes, existing }, deps)
}

/** 本地 wav 导入（浏览器手动下载 / 其它来源）。 */
export async function ingestFile(file: string, deps: IngestDeps, options: IngestFileOptions = {}): Promise<IngestResult> {
  const src = resolve(String(file ?? ''))
  if (!existsSync(src)) return { ok: false, error: `文件不存在：${src}` }
  if (!isAudioFile(src)) return { ok: false, error: '只支持音频文件（wav/m4a/mp3/aac/amr/ogg/flac）' }

  const parsedName = parseRecordingName(src)
  const id8Map = buildId8Map({
    index: deps.store.list(),
    transcriptIds: readTranscriptIds(deps.recordingsDir),
    legacy: readLegacyRows(deps.recordingsDir),
  })

  let id = String(options.id ?? '').trim()
  if (id === '') {
    const m = /(\d{24}[0-9a-f]{8})/i.exec(basename(src))
    if (m !== null && isCallId(m[1]!)) id = m[1]!.toLowerCase()
  }
  if (id === '' && parsedName !== undefined) id = id8Map.get(parsedName.id8) ?? ''
  if (id === '') id = `file:${sha16File(src)}`

  const existing = deps.store.get(id)
  if (existing !== undefined && existing.file !== '' && existsSync(existing.file) && pathKey(existing.file) !== pathKey(src)) {
    return {
      ok: true, duplicate: true, id, file: existing.file, startTime: existing.startTime,
      callType: existing.callType, number: existing.fullNumber ?? existing.callerNo,
      contact: existing.contact, duration: existing.duration,
      matchStatus: existing.matchStatus === 'unmatched' ? 'unmatched' : 'matched',
    }
  }
  return placeAndIndex({ id, sourceFile: src, options, existing }, deps)
}

/* ───────────────────────── 库维护 ───────────────────────── */

export interface RepairItem {
  file: string
  id?: string
  action: 'kept' | 'renamed' | 'recovered' | 'duplicate' | 'unrecognized' | 'planned'
  from?: string
  to?: string
  startTime?: string
  callType?: string
  number?: string
  duration?: number
}

export interface RepairReport {
  /** 扫描到的 wav 总数 */
  total: number
  /** 改名/移动成功 */
  renamed: number
  /** 从 _orphans 恢复到正常目录 */
  recovered: number
  /** 改名成功但没对上通话记录（方向/号码沿用旧值） */
  unmatched: number
  /** 认不出 callId 的文件（原地保留，不移动） */
  unrecognized: number
  /** 内容重复、移入 _duplicates 的文件 */
  duplicates: number
  /** 索引里标记为文件缺失的条目 */
  missing: number
  dryRun: boolean
  items: RepairItem[]
}

export interface RepairDeps {
  /** 通话记录来源；默认读本机 CallHistory */
  callLog?: () => CallLogRow[]
  /** 只算不动盘（用于先看报告） */
  dryRun?: boolean
}

/** 文件名/索引里取时间（yyyy-MM-dd HH:mm:ss）。 */
function parseStartTime(s: string | undefined): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s ?? ''))
  if (m === null) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]))
  return Number.isNaN(d.getTime()) ? undefined : d
}

/**
 * 全库维护：补元数据、统一命名、恢复 _orphans、去重。
 * 只移动不删除：重复文件进 `_duplicates/`，认不出的原地保留。
 */
export function repairLibrary(store: CallRecStore, recordingsDir: string, deps: RepairDeps = {}): RepairReport {
  const dryRun = deps.dryRun === true
  const calls = (deps.callLog ?? loadCallLog)()
  const legacyRows = readLegacyRows(recordingsDir)
  const transcriptIds = readTranscriptIds(recordingsDir)
  const records = store.list()
  const id8Map = buildId8Map({ index: records, transcriptIds, legacy: legacyRows })
  const byPath = new Map<string, (typeof records)[number]>()
  const byId8 = new Map<string, (typeof records)[number]>()
  for (const r of records) {
    if (r.file) byPath.set(pathKey(r.file), r)
    if (isCallId(r.id)) byId8.set(r.id.slice(-8).toLowerCase(), r)
  }

  const files = collectWavs(recordingsDir)
  const used = new Set<string>()
  const claimedDest = new Set<string>()
  /** 同一 id 的多个文件副本：第一个决定目标，其余判重，绝不再改名 */
  const processed = new Map<string, string>()
  const report: RepairReport = {
    total: files.length, renamed: 0, recovered: 0, unmatched: 0,
    unrecognized: 0, duplicates: 0, missing: 0, dryRun, items: [],
  }
  const orphansDir = join(recordingsDir, ORPHANS_DIR)
  const duplicatesDir = join(recordingsDir, DUPLICATES_DIR)
  /** 给重复文件找一个不覆盖已有文件的落点 */
  const dupTarget = (file: string): string => {
    ensureDir(duplicatesDir)
    const base = basename(file)
    let p = join(duplicatesDir, base)
    let i = 1
    while (existsSync(p)) {
      p = join(duplicatesDir, base.replace(/(\.wav)$/i, `-${i}$1`))
      i += 1
    }
    return p
  }
  /** 重复文件被移走后，索引必须指向保留下来的那一份，不能悬空 */
  const pointIndexTo = (id: string, path: string): void => {
    if (dryRun) return
    const cur = store.get(id)
    if (cur === undefined) return
    if (pathKey(cur.file) === pathKey(path)) return
    store.upsert({ ...cur, file: path, size: existsSync(path) ? statSync(path).size : cur.size, missing: false })
  }

  for (const file of files) {
    const inOrphans = pathKey(dirname(file)) === pathKey(orphansDir)
    const parsed = parseRecordingName(file)
    // 先按文件名尾号认 id，才能识别「同一录音的两个副本」
    const parsedId = parsed === undefined ? '' : (id8Map.get(parsed.id8) ?? '')
    const priorTarget = parsedId === '' ? undefined : processed.get(parsedId)
    if (priorTarget !== undefined) {
      if (pathKey(priorTarget) === pathKey(file)) continue
      report.duplicates += 1
      if (!dryRun) moveFile(file, dupTarget(file))
      pointIndexTo(parsedId, priorTarget)
      report.items.push({ file, id: parsedId, action: 'duplicate', to: priorTarget })
      continue
    }

    const rec = byPath.get(pathKey(file))
      ?? (parsed === undefined ? undefined : byId8.get(parsed.id8))
    const legacy: LegacyRow | undefined = legacyRows.find((x) =>
      (rec !== undefined && x.id === rec.id) || (parsed !== undefined && x.id.slice(-8).toLowerCase() === parsed.id8))

    let id = ''
    if (rec !== undefined && rec.id !== '') id = rec.id
    else if (parsed !== undefined) id = id8Map.get(parsed.id8) ?? ''
    else if (legacy !== undefined) id = legacy.id
    // 认不出归属的文件（既没有 callId，也不是本库命名格式）：只收录索引，原地不动
    if (id === '' || (!isCallId(id) && parsed === undefined)) {
      report.unrecognized += 1
      report.items.push({ file, id: id === '' ? undefined : id, action: 'unrecognized' })
      continue
    }

    const wav = readAudioMeta(file)
    const duration = wav.duration > 0 ? wav.duration : (rec?.duration ?? parsed?.duration ?? 0)
    const baseDate = timeFromCallId(id)
      ?? parseStartTime(rec?.startTime)
      ?? (parsed === undefined ? undefined : dateFromName(parsed))
      ?? new Date(statSync(file).mtimeMs)
    const baseTs = baseDate.getTime()

    let ts = baseTs
    let direction: Direction = '未知'
    let number = ''
    let contact = ''
    let delta: number | undefined
    const hit = duration > 0 ? matchCallLog(baseTs, duration, calls, used) : undefined
    if (hit !== undefined) {
      ts = hit.row.ts
      direction = hit.row.outgoing ? '呼出' : '呼入'
      number = normalizeNumber(hit.row.number)
      contact = hit.row.contact || rec?.contact || legacy?.contact || ''
      delta = hit.deltaSec
      used.add(hit.row.key)
    } else {
      // 对不上通话记录时沿用已有信息，绝不清空成「未知」
      direction = rec?.callType === '呼入' || rec?.callType === '呼出'
        ? rec.callType
        : (parsed?.direction ?? (legacy?.callType === '呼入' || legacy?.callType === '呼出' ? legacy.callType : '未知'))
      number = rec?.fullNumber || rec?.callerNo || parsed?.number || legacy?.fullNumber || ''
      contact = rec?.contact ?? legacy?.contact ?? ''
      report.unmatched += 1
    }

    const start = new Date(ts)
    const destSource = rec?.source ?? (isCallId(id) ? 'yunxi' : 'local')
    const destDir = join(recordingsDir, channelFolder(destSource), monthDir(start))
    const dest = join(destDir, buildRecordingName({ start, direction, number, duration, id8: idTail(id) }))

    // 目标名已被本次处理占用 → 内容重复
    if (claimedDest.has(pathKey(dest)) && pathKey(dest) !== pathKey(file)) {
      report.duplicates += 1
      const dupDest = dupTarget(file)
      if (!dryRun) moveFile(file, dupDest)
      pointIndexTo(id, dest)
      report.items.push({ file, id, action: 'duplicate', to: dupDest })
      continue
    }
    claimedDest.add(pathKey(dest))

    processed.set(id, dest)
    const samePlace = pathKey(dest) === pathKey(file)
    if (!samePlace) {
      if (!dryRun) {
        ensureDir(destDir)
        if (existsSync(dest)) {
          // 目标已存在：同名不同大小才备份，否则算重复
          if (statSync(dest).size === statSync(file).size) {
            report.duplicates += 1
            const dupDest = dupTarget(file)
            moveFile(file, dupDest)
            pointIndexTo(id, dest)
            report.items.push({ file, id, action: 'duplicate', to: dupDest })
            continue
          }
          moveFile(dest, dupTarget(dest))
        }
        moveFile(file, dest)
      }
      report.renamed += 1
      if (inOrphans) report.recovered += 1
    }

    if (!dryRun) {
      store.upsert({
        id,
        startTime: formatDateTime(start),
        callType: direction === '未知' ? '' : direction,
        callerNo: number,
        calledNo: '',
        duration: Math.round(duration),
        file: dest,
        size: statSync(dest).size,
        sha256: rec?.sha256 !== undefined && rec.sha256 !== '' && rec.size === statSync(dest).size
          ? rec.sha256
          : sha256File(dest),
        kind: rec?.kind ?? 'call',
        fullNumber: number,
        contact: contact === '' ? undefined : contact,
        createdAt: rec?.createdAt ?? new Date().toISOString(),
        asr: rec?.asr ?? 'none',
        title: rec?.title,
        note: rec?.note,
        caseId: rec?.caseId,
        caseName: rec?.caseName,
        hasSummary: rec?.hasSummary,
        todoCount: rec?.todoCount,
        matchStatus: hit === undefined ? 'unmatched' : 'matched',
        matchDelta: delta,
        // 维护只补元数据，不改来源归属（viaim 同步进来的不能被打回 local）
        source: rec?.source ?? (isCallId(id) ? 'yunxi' : 'local'),
      })
    }

    report.items.push({
      file, id, action: dryRun ? 'planned' : (samePlace ? 'kept' : (inOrphans ? 'recovered' : 'renamed')),
      from: file, to: dest,
      startTime: formatDateTime(start),
      callType: direction,
      number,
      duration: Math.round(duration),
    })
  }

  report.missing = records.filter((r) => r.missing === true).length
  return report
}
