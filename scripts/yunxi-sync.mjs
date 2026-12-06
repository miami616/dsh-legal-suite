#!/usr/bin/env node
/**
 * yunxi-sync.mjs — 云犀小程序录音「增量同步」的台账命令。
 *
 * 它只做确定性的事：算该下哪些、记账、对账、推水位。界面点击由 agent 按
 * docs/云犀小程序录音同步-经验与规则.md 里的动作序列执行，两边用同一个台账。
 *
 * 用法：
 *   node scripts/yunxi-sync.mjs status
 *   node scripts/yunxi-sync.mjs plan --remote /tmp/yunxi-remote.json          # 增量（默认回看 10 分钟）
 *   node scripts/yunxi-sync.mjs plan --remote - --since 2026-12-01 --until 2026-12-05
 *   node scripts/yunxi-sync.mjs plan --remote - --all                         # 忽略水位，仍跳过台账
 *   node scripts/yunxi-sync.mjs mark --start "2026-12-04 17:36:18" --status ingested --id 2612... --file /path/x.wav
 *   node scripts/yunxi-sync.mjs reconcile                                      # 库里已删的标记 deleted
 *   node scripts/yunxi-sync.mjs finish --remote - --ingested 3 --failed 0      # 推水位 + 记一次运行
 *
 * 约定：--remote 读 JSON：数组 或 {rows:[{startTime,callType,numberMasked,duration}]}，
 * startTime 必须 yyyy-MM-dd HH:mm:ss。传 - 表示 stdin。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  appendRun, applyResult, computeWatermark, dateToStamp, isStamp, normalizeRemote,
  planSync, reconcileWithLibrary, summarize,
} from '../lib/domains/callrec/sync-plan.js'
import { loadSyncState, resolveRecordingsDir, saveSyncState, syncStatePath } from '../lib/domains/callrec/sync-state.js'

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) out[key] = true
      else { out[key] = next; i++ }
    } else out._.push(a)
  }
  return out
}

function readRemote(spec) {
  if (!spec || spec === true) throw new Error('缺少 --remote <file|->')
  const text = spec === '-' ? readFileSync(0, 'utf8') : readFileSync(String(spec), 'utf8')
  return normalizeRemote(JSON.parse(text))
}

function readLibrary(dataDir) {
  const dir = resolveRecordingsDir(dataDir)
  const path = join(dir, 'recordings.json')
  if (!existsSync(path)) return { dir, path, rows: [] }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    const rows = Array.isArray(raw) ? raw : (Array.isArray(raw?.recordings) ? raw.recordings : [])
    return { dir, path, rows }
  } catch {
    return { dir, path, rows: [] }
  }
}

/** 允许只写日期：起始补 00:00:00，截止补 23:59:59。 */
function normStamp(v, endOfDay = false) {
  if (typeof v !== 'string' || v === '') return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v + (endOfDay ? ' 23:59:59' : ' 00:00:00')
  return v
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const cmd = args._[0]
  const dataDir = typeof args['data-dir'] === 'string' ? args['data-dir'] : undefined
  const asJson = args.json === true
  const state = loadSyncState(dataDir)

  if (!cmd || cmd === 'status') {
    const s = summarize(state)
    const lib = readLibrary(dataDir)
    const out = { statePath: syncStatePath(dataDir), recordingsDir: lib.dir, indexExists: existsSync(lib.path), libraryCount: lib.rows.length, ...s }
    if (asJson) console.log(JSON.stringify(out, null, 2))
    else {
      console.log('台账：' + out.statePath)
      console.log('录音库：' + out.recordingsDir + '（索引 ' + out.libraryCount + ' 条）')
      console.log('水位：' + (s.watermark ?? '（无，首次同步会回看若干天）'))
      console.log('台账条目：' + s.total + '（已入库 ' + s.ingested + ' / 已删除 ' + s.deleted + ' / 跳过 ' + s.skipped + ' / 失败 ' + s.failed + '）')
      if (s.lastRun) console.log('上次运行：' + s.lastRun.at + ' ' + s.lastRun.mode + ' 计划 ' + s.lastRun.planned + ' 条，入库 ' + s.lastRun.ingested + '，失败 ' + s.lastRun.failed)
    }
    return
  }

  if (cmd === 'plan') {
    const rows = readRemote(args.remote)
    const until = normStamp(args.until, true)
    const since = normStamp(args.since, false)
    if (since && !isStamp(since)) throw new Error('--since 需要 yyyy-MM-dd 或 yyyy-MM-dd HH:mm:ss')
    if (until && !isStamp(until)) throw new Error('--until 需要 yyyy-MM-dd 或 yyyy-MM-dd HH:mm:ss')
    const res = planSync(state, rows, {
      since: since ?? null,
      until,
      all: args.all === true,
      force: args.force === true,
      overlapMinutes: args.overlap !== undefined ? Number(args.overlap) : undefined,
      lookbackDays: args['lookback-days'] !== undefined ? Number(args['lookback-days']) : undefined,
      maxAttempts: args['max-attempts'] !== undefined ? Number(args['max-attempts']) : undefined,
    })
    if (asJson) { console.log(JSON.stringify(res, null, 2)); return }
    console.log('模式：' + res.mode + '　界面共 ' + res.remoteCount + ' 条')
    console.log('区间：' + (res.since ?? '不限') + ' → ' + (res.until ?? '最新'))
    console.log('待同步：' + res.items.length + ' 条')
    for (const it of res.items) {
      console.log('  · ' + it.startTime + '  ' + (it.callType ?? '') + '  ' + (it.numberMasked ?? '') + '  ' + (it.duration ?? '?') + 's' + (it.attempt > 1 ? '  (第 ' + it.attempt + ' 次重试)' : ''))
    }
    const bucket = {}
    for (const s of res.skipped) bucket[s.reason] = (bucket[s.reason] ?? 0) + 1
    const keys = Object.keys(bucket)
    if (keys.length > 0) console.log('跳过：' + keys.map((k) => k + '=' + bucket[k]).join('，'))
    return
  }

  if (cmd === 'mark') {
    const start = String(args.start ?? '')
    if (!isStamp(start)) throw new Error('--start 需要 yyyy-MM-dd HH:mm:ss')
    const status = String(args.status ?? '')
    if (!['ingested', 'deleted', 'skipped', 'failed'].includes(status)) throw new Error('--status 需为 ingested|deleted|skipped|failed')
    const next = applyResult(state, {
      startTime: start,
      status,
      callId: typeof args.id === 'string' ? args.id : undefined,
      file: typeof args.file === 'string' ? args.file : undefined,
      note: typeof args.note === 'string' ? args.note : undefined,
    })
    const path = saveSyncState(next, dataDir)
    const entry = next.processed[start]
    console.log('已记录 ' + start + ' → ' + status + (entry.callId ? '（' + entry.callId + '）' : '') + '　台账：' + path)
    return
  }

  if (cmd === 'reconcile') {
    const lib = readLibrary(dataDir)
    const { state: next, changed } = reconcileWithLibrary(state, lib.rows)
    const path = saveSyncState(next, dataDir)
    if (changed.length === 0) console.log('对账完成：没有「已入库但库里已删」的条目。台账：' + path)
    else {
      console.log('对账完成：' + changed.length + ' 条已在库里消失，标记为 deleted（以后不再下载）：')
      for (const c of changed) console.log('  · ' + c.key + '  ' + c.callId)
      console.log('台账：' + path)
    }
    return
  }

  if (cmd === 'bootstrap') {
    // 首次接管：把库里已有的全部记成 ingested，水位设为最新一条。
    // 没有这一步，第一次跑会按「回看若干天」把历史重新下一遍。
    const lib = readLibrary(dataDir)
    let next = state
    let added = 0
    for (const row of lib.rows) {
      if (!row || typeof row.startTime !== 'string' || !isStamp(row.startTime)) continue
      if (next.processed[row.startTime]) continue
      next = applyResult(next, {
        startTime: row.startTime,
        status: row.deleted === true ? 'deleted' : 'ingested',
        callId: typeof row.id === 'string' ? row.id : undefined,
        file: typeof row.file === 'string' ? row.file : undefined,
        note: 'bootstrap：接管前已在库',
      })
      added++
    }
    const wm = lib.rows.reduce((acc, r) => (typeof r?.startTime === 'string' && isStamp(r.startTime) && (!acc || r.startTime > acc) ? r.startTime : acc), next.watermark)
    next = { ...next, watermark: wm }
    const path = saveSyncState(next, dataDir)
    console.log('接管完成：收录 ' + added + ' 条历史（库中共 ' + lib.rows.length + ' 条），水位 = ' + (wm ?? '（无）'))
    console.log('台账：' + path)
    return
  }

  if (cmd === 'finish') {
    const rows = readRemote(args.remote)
    const wm = computeWatermark(state, rows)
    const next = appendRun({ ...state, watermark: wm }, {
      at: dateToStamp(new Date()),
      mode: String(args.mode ?? 'incremental'),
      since: typeof args.since === 'string' ? args.since : null,
      until: typeof args.until === 'string' ? args.until : null,
      planned: Number(args.planned ?? 0),
      ingested: Number(args.ingested ?? 0),
      skipped: Number(args.skipped ?? 0),
      failed: Number(args.failed ?? 0),
    })
    const path = saveSyncState(next, dataDir)
    console.log('水位推进到：' + (wm ?? '（无）') + '　台账：' + path)
    return
  }

  console.error('未知命令：' + cmd)
  process.exit(2)
}

try { main() } catch (e) {
  console.error('yunxi-sync: ' + (e && e.message ? e.message : String(e)))
  process.exit(1)
}
