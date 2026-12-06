/**
 * check-yunxi-sync.mjs — 云犀增量同步台账的离线回归测试。
 *
 * 全程临时目录，不碰真实台账/录音库。重点覆盖三条硬规则：
 *   · 只做上次同步之后的增量（水位 + 回看窗口）
 *   · 曾经同步过、后来库里删掉的，不再下载
 *   · 失败可重试但有上限；水位不越过失败点
 *
 * 运行：pnpm build && node scripts/check-yunxi-sync.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  applyResult, appendRun, computeWatermark, emptyState, normalizeRemote, planSync,
  reconcileWithLibrary, summarize,
} from '../lib/domains/callrec/sync-plan.js'
import { loadSyncState, saveSyncState, syncStatePath } from '../lib/domains/callrec/sync-state.js'

const row = (t, extra = {}) => ({ startTime: t, callType: '呼入', numberMasked: '100****0010', duration: 10, ...extra })

test('normalizeRemote：过滤非法、按时间倒序、同秒去重', () => {
  const rows = normalizeRemote([
    row('2026-12-04 10:00:00'),
    row('2026-12-04 12:00:00'),
    row('2026-12-04 10:00:00'),
    { startTime: '2026/12/04 10:00:00' },
    null,
  ])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].startTime, '2026-12-04 12:00:00')
  assert.equal(rows[1].startTime, '2026-12-04 10:00:00')
})

test('首次同步：没有水位时按 lookbackDays 回看，更早的排除', () => {
  const rows = [
    row('2026-12-04 17:36:18'),
    row('2026-11-20 09:00:00'),
  ]
  const res = planSync(emptyState(), rows, { now: '2026-12-04 18:00:00', lookbackDays: 7 })
  assert.equal(res.mode, 'incremental')
  assert.deepEqual(res.items.map((i) => i.key), ['2026-12-04 17:36:18'])
  assert.equal(res.skipped[0].reason, 'before-since')
})

test('增量：只做水位之后；回看窗口内的旧条目由台账挡掉', () => {
  let state = { ...emptyState(), watermark: '2026-12-04 10:51:33' }
  state = applyResult(state, { startTime: '2026-12-04 10:51:33', status: 'ingested', callId: '2612known' })
  const rows = [
    row('2026-12-04 17:36:18'),
    row('2026-12-04 10:51:33'),
    row('2026-12-03 22:08:14'),
  ]
  const res = planSync(state, rows, { now: '2026-12-04 18:00:00' })
  assert.deepEqual(res.items.map((i) => i.key), ['2026-12-04 17:36:18'])
  assert.equal(res.skipped.find((s) => s.key === '2026-12-04 10:51:33').reason, 'processed-ingested')
  assert.equal(res.skipped.find((s) => s.key === '2026-12-03 22:08:14').reason, 'before-since')
})

test('台账优先：已入库的不再下（哪怕水位回看把它包进来）', () => {
  const base = applyResult(emptyState(), { startTime: '2026-12-04 10:51:33', status: 'ingested', callId: '2612aaaa' })
  const res = planSync({ ...base, watermark: '2026-12-04 10:51:33' }, [row('2026-12-04 10:51:33')], { now: '2026-12-04 18:00:00' })
  assert.equal(res.items.length, 0)
  assert.equal(res.skipped[0].reason, 'processed-ingested')
})

test('核心规则：同步过但库里已删（deleted）不再下载', () => {
  const base = applyResult(emptyState(), { startTime: '2026-12-04 10:51:33', status: 'deleted', callId: '2612bbbb' })
  const res = planSync({ ...base, watermark: '2026-12-04 10:00:00' }, [row('2026-12-04 10:51:33')], { now: '2026-12-04 18:00:00' })
  assert.equal(res.items.length, 0)
  assert.equal(res.skipped[0].reason, 'processed-deleted')
})

test('指定日期区间：含端点，区间外两侧都排除', () => {
  const rows = [
    row('2026-12-05 00:00:01'),
    row('2026-12-04 12:00:00'),
    row('2026-12-03 23:59:59'),
  ]
  const res = planSync(emptyState(), rows, { since: '2026-12-04 00:00:00', until: '2026-12-04 23:59:59', now: '2026-12-06 00:00:00' })
  assert.equal(res.mode, 'range')
  assert.deepEqual(res.items.map((i) => i.key), ['2026-12-04 12:00:00'])
  assert.equal(res.skipped.filter((s) => s.reason === 'after-until').length, 1)
  assert.equal(res.skipped.filter((s) => s.reason === 'before-since').length, 1)
})

test('失败重试：attempts 递增，超过上限后跳过', () => {
  let state = emptyState()
  for (let i = 1; i <= 3; i++) {
    state = applyResult(state, { startTime: '2026-12-04 09:00:00', status: 'failed' })
    const res = planSync(state, [row('2026-12-04 09:00:00')], { now: '2026-12-04 18:00:00' })
    if (i < 3) {
      assert.equal(res.items.length, 1, '第 ' + i + ' 次失败后应仍可重试')
      assert.equal(res.items[0].attempt, i + 1)
    } else {
      assert.equal(res.items.length, 0, '第 3 次失败后不再重试')
      assert.equal(res.skipped[0].reason, 'too-many-failures')
    }
  }
})

test('水位：遇失败不越过，失败修好后可继续推进', () => {
  const rows = [row('2026-12-04 09:00:00'), row('2026-12-04 12:00:00'), row('2026-12-04 17:00:00')]
  let state = applyResult(emptyState(), { startTime: '2026-12-04 09:00:00', status: 'ingested' })
  state = applyResult(state, { startTime: '2026-12-04 12:00:00', status: 'failed' })
  state = applyResult(state, { startTime: '2026-12-04 17:00:00', status: 'ingested' })
  assert.equal(computeWatermark(state, rows), '2026-12-04 09:00:00')
  state = applyResult(state, { startTime: '2026-12-04 12:00:00', status: 'ingested' })
  assert.equal(computeWatermark(state, rows), '2026-12-04 17:00:00')
})

test('对账：库里没了/被软删的标 deleted，还在的不动', () => {
  let state = emptyState()
  state = applyResult(state, { startTime: '2026-12-04 09:00:00', status: 'ingested', callId: 'id-keep' })
  state = applyResult(state, { startTime: '2026-12-04 10:00:00', status: 'ingested', callId: 'id-gone' })
  state = applyResult(state, { startTime: '2026-12-04 11:00:00', status: 'ingested', callId: 'id-soft' })
  const { state: next, changed } = reconcileWithLibrary(state, [
    { id: 'id-keep' },
    { id: 'id-soft', deleted: true },
  ])
  assert.equal(changed.length, 2)
  assert.equal(next.processed['2026-12-04 09:00:00'].status, 'ingested')
  assert.equal(next.processed['2026-12-04 10:00:00'].status, 'deleted')
  assert.equal(next.processed['2026-12-04 11:00:00'].status, 'deleted')
  // 再跑一次是幂等的
  const again = reconcileWithLibrary(next, [{ id: 'id-keep' }])
  assert.equal(again.changed.length, 0)
})

test('台账落盘：写入后可读回，损坏时不炸', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yunxi-sync-'))
  try {
    let state = emptyState()
    state = applyResult(state, { startTime: '2026-12-04 09:00:00', status: 'ingested', callId: 'x' })
    state = appendRun(state, { at: '2026-12-04 18:00:00', mode: 'incremental', since: null, until: null, planned: 1, ingested: 1, skipped: 0, failed: 0 })
    const path = saveSyncState(state, dir)
    assert.equal(path, syncStatePath(dir))
    const back = loadSyncState(dir)
    assert.equal(summarize(back).ingested, 1)
    assert.equal(back.runs.length, 1)
    writeFileSync(path, '{not json')
    assert.equal(loadSyncState(dir).watermark, null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端：计划 → 逐条记账 → 推水位 → 再计划为空', () => {
  const rows = [row('2026-12-04 17:36:18'), row('2026-12-04 11:08:56'), row('2026-12-03 22:00:00')]
  let state = { ...emptyState(), watermark: '2026-12-04 10:51:33' }
  const first = planSync(state, rows, { now: '2026-12-04 18:00:00' })
  assert.deepEqual(first.items.map((i) => i.key), ['2026-12-04 17:36:18', '2026-12-04 11:08:56'])
  for (const it of first.items) state = applyResult(state, { startTime: it.key, status: 'ingested', callId: 'id-' + it.key.slice(-2) })
  state = { ...state, watermark: computeWatermark(state, rows) }
  assert.equal(state.watermark, '2026-12-04 17:36:18')
  const second = planSync(state, rows, { now: '2026-12-04 19:00:00' })
  assert.equal(second.items.length, 0)
})
