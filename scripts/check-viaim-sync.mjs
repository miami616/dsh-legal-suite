/**
 * check-viaim-sync.mjs — viaim 录音同步的离线回归。
 *
 * 全程在临时目录里跑，**不连真实 viaim 账号、不碰真实录音库**：
 *   · 命名规则（时间前缀 / 非法字符 / 扩展名）
 *   · 类型映射（call → 通话，live → 会议）
 *   · 台账读写与「只增不减」
 *   · 端到端：假 CLI 列表 → 取直链 → 本地 HTTP 下载 → 走真实 ingest 入库 → 索引字段
 *   · 二次运行按台账跳过，不重复下载
 *   · 未登录 / dryRun 的明确行为
 *
 * 运行：pnpm build && node scripts/check-viaim-sync.mjs
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  kindFromViaim, loadViaimSyncState, pickViaimSummary, saveViaimSyncState, syncViaim, viaimSyncPath, viaimTempName,
} from '../lib/domains/callrec/viaim.js'
import { createCallRecStore } from '../lib/domains/callrec/store/callrec-store.js'

/* ─────────────── 素材 ─────────────── */

const root = mkdtempSync(join(tmpdir(), 'viaim-check-'))

/** 造一段真实可解析的 mp3；没有 ffmpeg 就返回 false（相关用例跳过）。 */
function makeMp3(path, freq) {
  const r = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=2`, '-ar', '16000', '-ac', '1', '-b:a', '24k', path], { encoding: 'utf8' })
  return r.status === 0 && existsSync(path)
}

// 通话与现场用不同频率 → 不同字节 → 不同内容哈希，避免被内容级去重判成同一条
const audioPath = join(root, 'call.mp3')
const audioPathLive = join(root, 'live.mp3')
const audioPathInterp = join(root, 'interp.mp3')
const hasAudio = makeMp3(audioPath, 440) && makeMp3(audioPathLive, 880) && makeMp3(audioPathInterp, 660)

/** 假 CLI：按 argv 响应 record list / record detail / auth status。 */
function makeFakeCli(dir, options) {
  const path = join(dir, 'fake-viaim-cli.mjs')
  const body = `#!/usr/bin/env node
const args = process.argv.slice(2)
const cmd = args.slice(0, 2).join(' ')
const flag = (name) => { const i = args.indexOf('--' + name); return i === -1 ? '' : (args[i + 1] ?? '') }
function out(o) { process.stdout.write(JSON.stringify(o)); process.exit(0) }
if (cmd === 'auth status') {
  out({ ok: true, data: { logged_in: ${options.loggedIn ? 'true' : 'false'}, userid: 'u1' } })
}
if (cmd === 'record list') {
  const type = flag('type')
  const tag = flag('page-tag')
  // 第二页返回空游标，结束翻页
  if (tag !== '') out({ ok: true, data: { batch: 0, page_tag: '', total: 0, data: [] } })
  const rows = type === 'live'
    ? [{ record_id: 'live0001abcdef', title: '现场录音/访谈:第一段', record_time: Date.parse('2026-04-02T15:48:00+08:00'), duration: 2000, file_size: 1234 }]
    : type === 'interpret'
      ? [{ record_id: 'interp0001abcdef', title: '同传记录', record_time: Date.parse('2026-04-20T10:00:00+08:00'), duration: 2000, file_size: 1234 }]
      : [{ record_id: 'call0001abcdef', title: '18678808161', record_time: Date.parse('2026-04-13T16:35:00+08:00'), duration: 2000, file_size: 1234 }]
  out({ ok: true, data: { batch: rows.length, page_tag: '', total: rows.length, data: rows } })
}
if (cmd === 'record detail') {
  const rid = flag('record-id')
  if (${options.emptyUrl === true ? 'true' : 'false'}) {
    out({ ok: true, data: { record_id: rid, title: 'x', duration: 2000, url: '', url_expire_time: 0 } })
  }
  out({ ok: true, data: {
    record_id: rid, title: 'x', duration: 2000,
    url: (() => { const base = ${JSON.stringify(options.audioUrl ?? '')}; return base === '' ? '' : base.replace(/\\/$/, '') + '/' + (rid.startsWith('live') ? 'live' : rid.startsWith('interp') ? 'interp' : 'call') + '.mp3' })(),
    url_expire_time: Date.now() + 3600000,
    // 讯飞云端已转好的逐字稿：本地不该再跑 ASR
    text_section_list: [
      { content: '喂，你好。', role_id: 'r1', role_name: '', start_time: 0, translation: 'Hello.' },
      { content: '我是李秘。', role_id: 'r2', role_name: '', start_time: 1500, translation: 'This is Li Mi.' },
      { content: '说正事。', role_id: 'r1', role_name: '', start_time: 3000 },
    ],
    summary: '', st: '### 核心概要\\n这是讯飞整理好的报告正文', mind: '# 思维导图纪要', overview: '一通测试通话', todo_list: [],
    muti_summary_list: [{ name: '实时摘要', summary_id: 'rt0001', type: 'realtime' }],
  } })
}
if (cmd === 'record summary') {
  const sub = args[2]
  if (sub === 'versions') out({ ok: true, data: { muti_summary_list: [{ name: '实时摘要', summary_id: 'rt0001', type: 'realtime' }] } })
  if (sub === 'version-detail') out({ ok: true, data: { summary_id: flag('summary-id'), name: '实时摘要', summary: JSON.stringify([
    { title: '议题一', content: '##### 要点\\n- 第一条', start_time: 1000, end_time: 60000 },
    { title: '议题二', content: '##### 要点\\n- 第二条', start_time: 60000, end_time: 120000 },
  ]) } })
}
out({ ok: false, message: 'unexpected command: ' + cmd })
`
  writeFileSync(path, body, 'utf8')
  chmodSync(path, 0o755)
  return path
}

/** 起一个本地音频服务，模拟 OSS 直链；按路径区分通话/现场两段不同音频。 */
function serveAudio() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      // 故意让 HEAD 403，复刻 OSS 预签名直链的行为
      if (req.method === 'HEAD') { res.writeHead(403); res.end(); return }
      const url = req.url ?? ''
      const file = url.includes('live') ? audioPathLive : url.includes('interp') ? audioPathInterp : audioPath
      res.writeHead(200, { 'content-type': 'audio/mpeg' })
      res.end(readFileSync(file))
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }))
  })
}

test.after(() => { try { rmSync(root, { recursive: true, force: true }) } catch { /* noop */ } })

/* ─────────────── 纯函数 ─────────────── */

test('命名：时间前缀 + 非法字符清洗 + 扩展名', () => {
  const rec = {
    recordId: 'r1', title: '现场录音/访谈:第一段', recordTime: Date.parse('2026-04-02T15:48:07+08:00'),
    durationMs: 2000, fileSize: 1, kind: 'live',
  }
  const name = viaimTempName(rec, 'https://x/y.mp3?sign=1')
  assert.match(name, /^2026-04-02_154807_/, '时间前缀必须是 YYYY-MM-DD_HHMMSS')
  assert.ok(!name.includes(':'), '文件名里不能有冒号')
  assert.ok(!name.includes('/'), '文件名里不能有斜杠')
  assert.ok(name.endsWith('.mp3'))
  // 扩展名从链接取；没有就默认 mp3
  assert.ok(viaimTempName(rec, 'https://x/y.m4a').endsWith('.m4a'))
  assert.ok(viaimTempName(rec, 'https://x/y').endsWith('.mp3'))
  // 空标题兜底
  assert.ok(viaimTempName({ ...rec, title: '' }, 'https://x/y.mp3').includes('录音'))
})

test('类型映射：call→通话，live/interpret→会议，media→其它', () => {
  const base = { recordId: 'r', title: '', recordTime: 0, durationMs: 0, fileSize: 0 }
  assert.equal(kindFromViaim({ ...base, kind: 'call' }), 'call')
  assert.equal(kindFromViaim({ ...base, kind: 'live' }), 'meeting')
  assert.equal(kindFromViaim({ ...base, kind: 'media' }), 'other')
})

test('纪要优先级：st 报告 > mind > summary > overview，空字段跳过', () => {
  assert.equal(pickViaimSummary({ report: '报告', mind: '导图', summary: '纯文本', overview: '一句话' }), '报告')
  assert.equal(pickViaimSummary({ mind: '导图', summary: '纯文本', overview: '一句话' }), '导图')
  assert.equal(pickViaimSummary({ summary: '纯文本', overview: '一句话' }), '纯文本')
  assert.equal(pickViaimSummary({ overview: '一句话' }), '一句话')
  assert.equal(pickViaimSummary({ report: '  ', overview: '' }), '', '全空白应返回空串')
  assert.equal(pickViaimSummary({}), '')
})

test('台账：写入→读回，损坏文件不炸', () => {
  const dir = mkdtempSync(join(root, 'state-'))
  const state = { version: 1, watermark: '2026-04-13 16:35:00', processed: { r1: { at: 'x', file: '/a/b.mp3' } }, runs: [] }
  saveViaimSyncState(state, dir)
  const back = loadViaimSyncState(dir)
  assert.equal(back.watermark, '2026-04-13 16:35:00')
  assert.equal(back.processed.r1.file, '/a/b.mp3')
  // 损坏 → 空台账，不抛
  writeFileSync(viaimSyncPath(dir), '{ not json', 'utf8')
  const broken = loadViaimSyncState(dir)
  assert.equal(broken.watermark, null)
  assert.deepEqual(broken.processed, {})
})

/* ─────────────── 端到端 ─────────────── */

test('未登录：明确失败，不假装成功', async () => {
  const dir = mkdtempSync(join(root, 'nologin-'))
  const cli = makeFakeCli(dir, { loggedIn: false })
  const store = createCallRecStore(join(dir, 'data'), join(dir, 'rec'))
  const r = await syncViaim(store, { store, recordingsDir: store.recordingsDir }, { cliPath: cli })
  assert.equal(r.ok, false)
  assert.match(r.error ?? '', /未登录/)
  assert.equal(r.ingested, 0)
})

test('dryRun：只列不下载，不落盘', async () => {
  const dir = mkdtempSync(join(root, 'dry-'))
  const cli = makeFakeCli(dir, { loggedIn: true, audioUrl: 'http://127.0.0.1:1/never' })
  const store = createCallRecStore(join(dir, 'data'), join(dir, 'rec'))
  const r = await syncViaim(store, { store, recordingsDir: store.recordingsDir }, { cliPath: cli, dryRun: true })
  assert.equal(r.ok, true)
  assert.ok(r.items.some((i) => i.action === 'planned'))
  const wavs = existsSync(join(dir, 'rec')) ? readdirSync(join(dir, 'rec')) : []
  assert.deepEqual(wavs.filter((n) => n.endsWith('.mp3')), [], 'dryRun 不该下载任何文件')
})

test('端到端：下载→入库→索引字段→台账→二次跳过', { skip: hasAudio ? false : '没有 ffmpeg，跳过下载用例' }, async () => {
  const dir = mkdtempSync(join(root, 'e2e-'))
  const { server, url } = await serveAudio()
  try {
    const cli = makeFakeCli(dir, { loggedIn: true, audioUrl: url })
    const store = createCallRecStore(join(dir, 'data'), join(dir, 'rec'))
    // 注入空通话记录：这条链路要隔离本机 CallHistory，否则真实通话会把开始时间修正几秒
    const deps = { store, recordingsDir: store.recordingsDir, callLog: () => [] }

    const r1 = await syncViaim(store, deps, { cliPath: cli })
    assert.equal(r1.ok, true, r1.error)
    assert.equal(r1.failed, 0, JSON.stringify(r1.items))
    assert.equal(r1.ingested, 3, `应入库 3 条（通话 + 现场 + 同传），实际 ${r1.ingested}`)

    const recs = store.list()
    assert.equal(recs.length, 3)

    const call = recs.find((x) => x.id === 'viaim:call0001abcdef')
    const live = recs.find((x) => x.id === 'viaim:live0001abcdef')
    assert.ok(call, '通话录音应按 viaim:<record_id> 建索引')
    assert.ok(live, '现场录音应按 viaim:<record_id> 建索引')
    assert.equal(call.source, 'viaim')
    assert.equal(live.source, 'viaim')
    assert.equal(call.kind, 'call')
    assert.equal(live.kind, 'meeting', '现场录音归 meeting，不冒充通话')
    assert.equal(call.startTime, '2026-04-13 16:35:00')
    assert.equal(live.startTime, '2026-04-02 15:48:00')
    assert.ok(existsSync(call.file), '文件应真的落盘')
    assert.ok(existsSync(live.file))
    // 落盘名保留时间前缀与语义
    assert.match(call.file, /2026-04-13_163500_未知_18678808161_2s_[0-9a-f]{8}\.mp3$/)
    assert.ok(call.duration >= 1, '时长应来自音频而不是 0')

    // 讯飞的逐字稿必须落进旁车，且状态直接是 done（本地不再识别）
    const det = store.detail(call.id)
    assert.ok((det.transcript ?? '').includes('说话人1'), `逐字稿应按 role_id 编号，实际: ${det.transcript}`)
    assert.ok((det.transcript ?? '').includes('我是李秘。'), '逐字稿正文不能丢')
    assert.ok((det.transcript ?? '').includes('00:01'), '逐字稿应带 mm:ss 时间戳')
    assert.equal(det.asrStatus, 'done')
    assert.equal(det.asrSource, 'viaim · 讯飞')
    assert.equal(call.asr, 'done', '索引状态要标成已转写，防止流水线重跑')

    // 讯飞整理好的报告（st）必须直接成为纪要，summary 字段为空也不能落到本地模型
    assert.equal(det.sumStatus, 'done', '有讯飞报告就该标记纪要已完成')
    assert.equal(det.summarySource, 'viaim · 讯飞')
    assert.ok((det.summary ?? '').includes('讯飞整理好的报告正文'), `纪要应取自 st 报告，实际: ${det.summary}`)
    assert.equal(call.hasSummary, true, '索引要标已有纪要，阻断本地重复提炼')

    // 同声传译：逐段译文要落成「译文」视图，且与原文同序
    assert.ok((det.views?.translation ?? '').includes('Hello.'), `译文应落库：${det.views?.translation}`)
    assert.ok((det.views?.translation ?? '').includes('This is Li Mi.'))
    assert.equal((det.views?.translation ?? '').split('\n').length, 2, '只有带 translation 的段落才进译文')

    // 多视图分别保存：报告 / 思维导图 / 实时摘要（带议题与时间）
    const views = det.views
    assert.ok(views, '应保存讯飞多视图')
    assert.equal(det.viewsSource, 'viaim', '多视图要标明来自讯飞云端')
    assert.ok((views.report ?? '').includes('报告正文'), '报告视图取自 st')
    assert.ok((views.mind ?? '').includes('思维导图'), '思维导图视图取自 mind')
    assert.equal((views.realtime ?? []).length, 2, '实时摘要应解析出 2 个议题')
    assert.equal(views.realtime[0].title, '议题一')
    assert.equal(views.realtime[0].startMs, 1000)
    assert.equal(views.realtime[1].endMs, 120000)

    // 台账
    const st = loadViaimSyncState(store.dataDir)
    assert.ok(st.processed.call0001abcdef, '处理过的 record_id 必须进台账')
    assert.ok(st.processed.live0001abcdef)
    assert.equal(st.runs.length, 1)
    assert.equal(st.watermark, '2026-04-20 10:00:00', '水位取本次见到的最新时间（这里同传最晚）')

    // 二次运行：全部跳过，不重复下载
    const r2 = await syncViaim(store, deps, { cliPath: cli })
    assert.equal(r2.ok, true)
    assert.equal(r2.ingested, 0, '第二次不该再入库')
    assert.equal(r2.skipped, 3)
    assert.equal(store.list().length, 3, '索引条数不能变多变少')
  } finally {
    server.close()
  }
})

test('链接为空：记为失败并写明原因，不写坏索引', { skip: hasAudio ? false : '没有 ffmpeg，跳过' }, async () => {
  const dir = mkdtempSync(join(root, 'nourl-'))
  const cli = makeFakeCli(dir, { loggedIn: true, emptyUrl: true })
  const store = createCallRecStore(join(dir, 'data'), join(dir, 'rec'))
  const r = await syncViaim(store, { store, recordingsDir: store.recordingsDir }, { cliPath: cli })
  assert.equal(r.ok, true)
  assert.equal(r.ingested, 0)
  assert.ok(r.failed >= 1)
  assert.match(r.items.find((i) => i.action === 'failed')?.error ?? '', /音频链接/)
  assert.equal(store.list().length, 0, '不能凭空建索引')
})
