/**
 * callrec/manage.ts — 录音库的日常管理：删除（回收站）/ 恢复 / 编辑 / 导出。
 *
 * 与 repair 的区别：repair 是「修复历史脏数据」，这里是用户主动管理。
 * 删除一律进 `_trash/`，不硬删；恢复按规范名重排。
 */
import { copyFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { buildRecordingName, formatDateTime, idTail, monthDir, type Direction } from './core.ts'
import type { CallRecStore } from './store/callrec-store.ts'
import type { CallRecording } from './store/types.ts'

function parseStart(s: string | undefined): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(s ?? ''))
  if (m === null) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]))
  return Number.isNaN(d.getTime()) ? undefined : d
}

/** 删除：录音与旁车一起移入 `_trash/`，索引标记 deleted。 */
export function trashRecording(store: CallRecStore, id: string): { path: string; already?: boolean } {
  const rec = store.get(id)
  if (rec === undefined) throw new Error('没有这条录音')
  if (rec.deleted === true) return { path: rec.file, already: true }
  const root = store.recordingsDir
  const rel = rec.file.startsWith(root + '/') ? rec.file.slice(root.length + 1) : basename(rec.file)
  const target = join(root, '_trash', rel)
  mkdirSync(dirname(target), { recursive: true })
  if (existsSync(rec.file)) renameSync(rec.file, target)
  const detFrom = join(root, '_transcripts', `${id}.json`)
  if (existsSync(detFrom)) {
    const detTo = join(root, '_trash', '_transcripts', `${id}.json`)
    mkdirSync(dirname(detTo), { recursive: true })
    renameSync(detFrom, detTo)
  }
  store.upsert({ ...rec, file: existsSync(target) ? target : rec.file, deleted: true, deletedAt: new Date().toISOString(), missing: false })
  return { path: target }
}

/** 恢复：从 `_trash/` 移回月份目录，按规范名重排。 */
export function restoreRecording(store: CallRecStore, id: string): { file: string; already?: boolean } {
  const rec = store.get(id)
  if (rec === undefined) throw new Error('没有这条录音')
  if (rec.deleted !== true) return { file: rec.file, already: true }
  const root = store.recordingsDir
  const start = parseStart(rec.startTime) ?? new Date()
  const direction: Direction = rec.callType === '呼入' || rec.callType === '呼出' ? rec.callType : '未知'
  const destDir = join(root, monthDir(start))
  mkdirSync(destDir, { recursive: true })
  const dest = join(destDir, buildRecordingName({
    start, direction, number: rec.fullNumber ?? rec.callerNo ?? '', duration: rec.duration, id8: idTail(rec.id),
  }))
  if (existsSync(rec.file) && !existsSync(dest)) renameSync(rec.file, dest)
  const detFrom = join(root, '_trash', '_transcripts', `${id}.json`)
  const detTo = join(root, '_transcripts', `${id}.json`)
  if (existsSync(detFrom) && !existsSync(detTo)) {
    mkdirSync(dirname(detTo), { recursive: true })
    renameSync(detFrom, detTo)
  }
  const finalFile = existsSync(dest) ? dest : rec.file
  store.upsert({ ...rec, file: finalFile, deleted: false, deletedAt: undefined, missing: !existsSync(finalFile) })
  return { file: finalFile }
}

export interface RecordingPatch {
  title?: string
  contact?: string
  note?: string
  caseId?: string
  caseName?: string
}

/** 编辑：联系人 / 备注 / 关联案件。只改索引，不动文件名。 */
export function updateRecording(store: CallRecStore, id: string, patch: RecordingPatch): CallRecording {
  const rec = store.get(id)
  if (rec === undefined) throw new Error('没有这条录音')
  const clean = (v: string | undefined): string | undefined => (v === undefined ? undefined : v.trim())
  const title = clean(patch.title)
  const contact = clean(patch.contact)
  const note = clean(patch.note)
  const caseId = clean(patch.caseId)
  const caseName = clean(patch.caseName)
  store.upsert({
    ...rec,
    title: title === undefined ? rec.title : (title === '' ? undefined : title),
    contact: contact === undefined ? rec.contact : (contact === '' ? undefined : contact),
    note: note === undefined ? rec.note : (note === '' ? undefined : note),
    caseId: caseId === undefined ? rec.caseId : (caseId === '' ? undefined : caseId),
    caseName: caseName === undefined ? rec.caseName : (caseId === '' ? undefined : caseName),
  })
  return store.get(id) as CallRecording
}

/** 导出：wav + 逐字稿/纪要/待办 + 清单，默认落到 ~/Downloads。 */
export function exportRecordings(store: CallRecStore, ids: string[], destRoot = join(homedir(), 'Downloads')): { dir: string; count: number } {
  const rows = ids.length > 0
    ? ids.map((id) => store.get(id)).filter((r): r is CallRecording => r !== undefined && r.deleted !== true)
    : store.list().filter((r) => r.deleted !== true)
  if (rows.length === 0) throw new Error('没有可导出的录音')
  const now = new Date()
  const p2 = (n: number): string => String(n).padStart(2, '0')
  const tag = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`
  const dir = join(destRoot, `通话录音导出-${tag}`)
  mkdirSync(dir, { recursive: true })
  const lines: string[] = [`# 通话录音导出 ${formatDateTime(now)}`, '']
  for (const r of rows) {
    if (r.file !== '' && existsSync(r.file)) copyFileSync(r.file, join(dir, basename(r.file)))
    const det = store.detail(r.id)
    const body = [
      `时间：${r.startTime}`, `方向：${r.callType || '未知'}`,
      r.title === undefined ? '' : `名称：${r.title}`,
      `号码：${r.fullNumber ?? r.callerNo ?? ''}`, `联系人：${r.contact ?? ''}`,
      r.caseName === undefined ? '' : `关联：${r.caseName}`,
      r.note === undefined ? '' : `备注：${r.note}`,
      '', '## 逐字稿', det.transcript === undefined || det.transcript === '' ? '（无）' : det.transcript,
      '', '## 纪要', det.summary === undefined || det.summary === '' ? '（无）' : det.summary,
      '', '## 待办', ...(det.todos ?? []).map((t) => `- [${t.done === true ? 'x' : ' '}] ${t.text}`),
    ].filter((x) => x !== '').join('\n')
    const base = basename(r.file).replace(/\.wav$/i, '') || r.id
    writeFileSync(join(dir, `${base}.txt`), body, 'utf8')
    lines.push(`- ${r.startTime} ${r.callType || '未知'} ${r.title ?? r.contact ?? r.fullNumber ?? ''} ${r.duration}s${r.caseName === undefined ? '' : `（${r.caseName}）`}`)
  }
  writeFileSync(join(dir, '清单.md'), lines.join('\n'), 'utf8')
  return { dir, count: rows.length }
}
