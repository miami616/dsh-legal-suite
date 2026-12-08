/**
 * check-callrec.mjs — 通话录音域的离线回归测试。
 *
 * 全程在临时目录里跑，不碰真实录音库、不碰本机 CallHistory：
 *   · wav 解析 / 命名规则 / 通话记录匹配（纯函数）
 *   · 入库命名、重复入库、匹配不上的兜底
 *   · 索引体检：local: 主键归一、路径自愈、缺失文件不丢条目
 *   · 库维护：_orphans 恢复、幂等、认不出的文件原地保留
 *
 * 运行：pnpm build && node scripts/check-callrec.mjs
 */
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  buildRecordingName, dateFromName, idTail, isCallId, matchCallLog, normalizeNumber,
  parseRecordingName, parseWavBuffer, readWavMeta, timeFromCallId,
} from '../lib/domains/callrec/core.js'
import { ingestFile, ingestLink, repairLibrary } from '../lib/domains/callrec/ingest.js'
import { buildContactBook, joinName, lookupContact } from '../lib/domains/callrec/contacts.js'
import { downloadViaBrowser, findBrowser } from '../lib/domains/callrec/browser-download.js'
import { exportRecordings, restoreRecording, trashRecording, updateRecording } from '../lib/domains/callrec/manage.js'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { createCallRecStore } from '../lib/domains/callrec/store/callrec-store.js'
import { searchCallRecordings } from '../lib/domains/callrec/search.js'
import { layoutMind, mindTextWidth, parseMind } from '../lib/domains/callrec/mind-layout.js'
import { assessReportQuality, formatWhisperJson, parseSummaryJson, parseTodoList } from '../lib/domains/callrec/index.js'
import { parseByteRange } from '../lib/domains/callrec/range.js'
import { inferSource } from '../lib/domains/callrec/core.js'

/* ---------------- 测试素材 ---------------- */

/** 生成一个真实结构的 wav（单声道 16kHz），时长精确。 */
function makeWav(seconds) {
  const sampleRate = 16000
  const dataSize = Math.round(seconds * sampleRate * 2)
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(dataSize, 40)
  return buf
}

const CALL_ID = '261203173225797700010247000b24bf'   // 2026-12-03 17:32:25
const TALK_TS = new Date(2026, 11, 3, 17, 32, 26).getTime()
const TALK = [{
  key: `${TALK_TS}|10010`,
  ts: TALK_TS,
  duration: 308.23,
  outgoing: true,
  number: '10010',
}]

function tmpRoot(tag) {
  const root = mkdtempSync(join(tmpdir(), `callrec-test-${tag}-`))
  const dataDir = join(root, '.dsh', 'agentlex', 'callrec')
  const recDir = join(root, '录音库')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(recDir, { recursive: true })
  writeFileSync(join(dataDir, 'meta.json'), JSON.stringify({ recordingsDir: recDir }))
  return { root, dataDir, recDir }
}

/** 写入一条规范命名的录音，返回路径。 */
function putWav(recDir, name, seconds) {
  const dir = join(recDir, name.slice(0, 7))
  mkdirSync(dir, { recursive: true })
  const p = join(dir, name)
  writeFileSync(p, makeWav(seconds))
  return p
}

const REC_NAME = '2026-12-03_173226_呼出_10010_308s_000b24bf.wav'

/* ---------------- 纯函数 ---------------- */

test('wav 头解析：时长按 data chunk 算，不受额外 chunk 影响', () => {
  const buf = makeWav(12)
  const meta = parseWavBuffer(buf)
  assert.equal(meta.ok, true)
  assert.equal(meta.channels, 1)
  assert.equal(meta.sampleRate, 16000)
  assert.ok(Math.abs(meta.duration - 12) < 0.01, `duration=${meta.duration}`)
})

test('callId 规则与时间解析', () => {
  assert.equal(isCallId(CALL_ID), true)
  assert.equal(isCallId('local:abc'), false)
  assert.equal(idTail(CALL_ID), '000b24bf')
  assert.equal(idTail('file:0123456789abcdef'), '01234567')
  const d = timeFromCallId(CALL_ID)
  assert.equal(d.getFullYear(), 2026)
  assert.equal(d.getMonth(), 11)
  assert.equal(d.getDate(), 3)
  assert.equal(d.getHours(), 17)
  assert.equal(d.getMinutes(), 32)
  assert.equal(d.getSeconds(), 25)
})

test('命名规则单一实现、可往返解析', () => {
  const start = new Date(2026, 11, 3, 17, 32, 26)
  const name = buildRecordingName({ start, direction: '呼出', number: '10010', duration: 308.2, id8: '000b24bf' })
  assert.equal(name, REC_NAME)
  const parsed = parseRecordingName(name)
  assert.deepEqual(parsed, {
    date: '2026-12-03', clock: '173226', direction: '呼出',
    number: '10010', duration: 308, id8: '000b24bf',
  })
  assert.equal(dateFromName(parsed).getTime(), start.getTime())
  // 号码未知时也必须是稳定文件名（不能再出现「通话_未知」和「未知_未知」两套）
  const unknown = buildRecordingName({ start, direction: '未知', number: '', duration: 0, id8: 'ab12cd34' })
  assert.equal(unknown, '2026-12-03_173226_未知_未知_0s_ab12cd34.wav')
  assert.equal(parseRecordingName(unknown).number, '')
})

test('号码归一化', () => {
  assert.equal(normalizeNumber('+86 138-0013-8000'), '13800138000')
  assert.equal(normalizeNumber('02131372117'), '02131372117')
  assert.equal(normalizeNumber(''), '')
})

test('通话记录匹配：时间窗内 + 时长容差内取最优', () => {
  const rows = [
    { key: 'a', ts: TALK_TS - 60_000, duration: 308, outgoing: true, number: '111' },
    { key: 'b', ts: TALK_TS + 2_000, duration: 307.5, outgoing: false, number: '222' },
    { key: 'c', ts: TALK_TS, duration: 12, outgoing: true, number: '333' },
  ]
  const hit = matchCallLog(new Date(2026, 11, 3, 17, 32, 25).getTime(), 308.2, rows)
  assert.equal(hit.row.number, '222')
  // 时长差太大（12s 的通话 vs 308s 录音）不能错配
  const none = matchCallLog(TALK_TS, 308.2, [{ key: 'c', ts: TALK_TS, duration: 12, outgoing: true, number: '333' }])
  assert.equal(none, undefined)
  // 已被其它录音占用的通话不再匹配
  const used = new Set([hit.row.key])
  assert.notEqual(matchCallLog(new Date(2026, 11, 3, 17, 32, 25).getTime(), 308.2, rows, used).row.number, '222')
})

test('通话记录匹配：iOS 把时长写成 0 时，靠时间窗兜底但排在可信记录之后', () => {
  const base = new Date(2026, 11, 3, 8, 39, 38).getTime()
  const zero = [{ key: 'z', ts: base + 26_000, duration: 0, outgoing: false, number: '02131372117' }]
  const hit = matchCallLog(base, 23, zero)
  assert.equal(hit.row.number, '02131372117')
  // 时间差超过 60 秒的 0 时长记录不接受，避免乱配
  assert.equal(matchCallLog(base, 23, [{ ...zero[0], ts: base + 120_000 }]), undefined)
  // 同一时间窗里有时长可信的记录时，0 时长记录排在后面
  const both = [{ ...zero[0] }, { key: 'ok', ts: base + 20_000, duration: 23, outgoing: false, number: '999' }]
  assert.equal(matchCallLog(base, 23, both).row.number, '999')
})

test('通讯录：姓名拼接与号码反查', () => {
  assert.equal(joinName('三', '张', '', ''), '张三')
  assert.equal(joinName('', '', '某某公司', ''), '某某公司')
  assert.equal(joinName('', '', '', '甲方'), '甲方')
  const book = buildContactBook([
    { name: '李妍', number: '+86 151-6506-0422' },
    { name: '刘青主任', number: '13953160090' },
    { name: '甲', number: '8613800000001' },
    { name: '乙', number: '8613800000001' },   // 同号不同名 → 后 8 位歧义，不用
  ])
  assert.equal(lookupContact(book, '15165060422'), '李妍')
  assert.equal(lookupContact(book, '13953160090'), '刘青主任')
  assert.equal(lookupContact(book, '8613800000001'), '甲')   // 完整号码仍可命中
  assert.equal(lookupContact(book, '3800000001'), undefined) // 后 8 位歧义不猜
  assert.equal(lookupContact(book, '10010'), undefined)
})

test('待办提取：兼容数组/对象/围栏/换行兜底，去重且不编造', () => {
  assert.deepEqual(parseTodoList('["下周一核实到账","周三前发方案"]'), ['下周一核实到账', '周三前发方案'])
  assert.deepEqual(parseTodoList('```json\n{"todos":["联系刘所"]}\n```'), ['联系刘所'])
  assert.deepEqual(parseTodoList('这里没有事项'), [], '纯文本且无列表时不该硬凑')
  assert.deepEqual(parseTodoList('[]'), [])
  // 模型偶尔直接列要点：按行兜底并剥掉序号/项目符号
  assert.deepEqual(parseTodoList('- 整理会议纪要\n2. 催仲裁材料\n3、发快递'), ['整理会议纪要', '催仲裁材料', '发快递'])
  // 重复项只留一条
  assert.deepEqual(parseTodoList('["同一件事","同一件事"]'), ['同一件事'])
})

/* ---------------- 纪要机械度判定 ---------------- */

test('纪要质量：空话、漏内容、短通话硬拆节要能识别，正常的不误伤', () => {
  const longTranscript = '说话人1：'.repeat(60) // 约 300+ 字
  // 正常：有具体事实、分节合理
  const good = '## 历城立案受阻\n- **现状**：历下法院称房屋在历城祝甸，要求改去历城立案。\n- **依据**：合同约定历下管辖，属协议管辖，历下以房屋所在地推脱缺乏直接依据。\n- **对方态度**：愿意配合换法院，但担心公司那边不好交代。\n## 下一步\n- 先向历城提交，看窗口是否接收；若以协议管辖退回，再请两地法院协调。'
  assert.equal(assessReportQuality(good, longTranscript, 132).ok, true, '具体事实不应被判机械')

  // 空话填充
  const filler = '## 沟通情况\n- 双方进行了沟通。\n- 就相关问题交换了意见。'
  const v1 = assessReportQuality(filler, longTranscript, 132)
  assert.equal(v1.ok, false)
  assert.ok(v1.reasons.some((r) => r.includes('空话')), v1.reasons.join('/'))

  // 漏内容：逐字稿很长、纪要极短
  const thin = '## 通话\n- 确认了一下。'
  assert.equal(assessReportQuality(thin, longTranscript, 132).ok, false)

  // 短通话被拆成多节
  const padded = '## A\n- x\n## B\n- y'
  const v2 = assessReportQuality(padded, '短', 11)
  assert.equal(v2.ok, false)
  assert.ok(v2.reasons.some((r) => r.includes('拆成')), v2.reasons.join('/'))

  // 短通话不拆节的短记：放行
  assert.equal(assessReportQuality('对方确认没做保全，我方不再跟进。', '短', 11).ok, true)

  // 空白
  assert.equal(assessReportQuality('   ', longTranscript, 100).ok, false)
})

/* ---------------- 来源推断 ---------------- */

test('来源推断：云犀同步的历史数据能从证据还原，不误标其它来源', () => {
  const base = { startTime: '', duration: 0, size: 0, sha256: '', createdAt: '', callerNo: '', calledNo: '', file: '' }
  // 云犀 H5 同步：主键退化成内容哈希，但有方向 + 云犀规范命名 → 应认回 yunxi
  assert.equal(inferSource({ ...base, id: 'file:cb6508cb70aee2d8', callType: '呼入',
    file: '/x/2026-12-07_161126_呼入_95588_17s_0036b933.wav' }), 'yunxi')
  // 有 callId 主键本身就是云犀
  assert.equal(inferSource({ ...base, id: '26120714530935150001016500369c0c' }), 'yunxi')
  // 已标注的来源不动
  assert.equal(inferSource({ ...base, id: 'viaim:abc', source: 'viaim' }), 'viaim')
  // 已存成 local 但证据指向云犀的（历史误标），应升级为 yunxi
  assert.equal(inferSource({ ...base, id: 'file:x', source: 'local', callType: '呼出',
    file: '/x/2026-12-07_180148_呼出_15098985373_40s_001a8f9d.wav' }), 'yunxi')
  // 真本地文件保持 local
  assert.equal(inferSource({ ...base, id: 'file:x', source: 'local', file: '/x/随便.wav' }), 'local')
  // 会议录音（无方向、命名也不是云犀通话式）仍是本地
  assert.equal(inferSource({ ...base, id: 'file:7e087e30e9fd5d7b',
    file: '/x/2026-12-04_093558_体育公司清算组会议1204_1836s_7e087e30.m4a' }), 'local')
  // 只有方向但命名不合规，宁可不猜
  assert.equal(inferSource({ ...base, id: 'file:abc', callType: '呼出', file: '/x/随便.wav' }), 'local')
})

/* ---------------- 音频 Range 解析 ---------------- */

test('音频 Range：整份/区间/后缀三种形式，越界给 416', () => {
  assert.equal(parseByteRange(undefined, 1000), null, '无 Range 头按整份处理')
  assert.equal(parseByteRange('', 1000), null)
  assert.deepEqual(parseByteRange('bytes=0-', 1000), { start: 0, end: 999 }, 'bytes=0- 要覆盖到末尾')
  assert.deepEqual(parseByteRange('bytes=0-1023', 100000), { start: 0, end: 1023 }, '浏览器起播常要 1KB 头')
  assert.deepEqual(parseByteRange('bytes=500-', 1000), { start: 500, end: 999 })
  assert.deepEqual(parseByteRange('bytes=200-400', 1000), { start: 200, end: 400 })
  assert.deepEqual(parseByteRange('bytes=-300', 1000), { start: 700, end: 999 }, '后缀形式取最后 300 字节')
  assert.deepEqual(parseByteRange('bytes=-5000', 1000), { start: 0, end: 999 }, '后缀大于文件时从头开始')
  // 拖动到文件末尾之后
  assert.equal(parseByteRange('bytes=1000-', 1000), 'unsatisfiable')
  assert.equal(parseByteRange('bytes=2000-3000', 1000), 'unsatisfiable')
  assert.equal(parseByteRange('bytes=400-200', 1000), 'unsatisfiable', '起点大于终点')
  // 无法识别的头不当成错误，退回整份
  assert.equal(parseByteRange('items=0-10', 1000), null)
  assert.equal(parseByteRange('bytes=abc', 1000), null)
  // 多段只取第一段
  assert.deepEqual(parseByteRange('bytes=0-10,20-30', 1000), { start: 0, end: 10 })
  // 空文件
  assert.equal(parseByteRange('bytes=0-', 0), null)
})

/* ---------------- 本地模型多视图与时间戳 ---------------- */

test('本地纪要：解析出报告/思维导图/实时摘要，并兼容只有 summary 的老输出', () => {
  const raw = JSON.stringify({
    overview: '一通关于付款的通话',
    report: '## 结论\n- 下周付款',
    mind: '# 通话纪要\n## 付款\n### 时间\n#### 下周三前',
    topics: [
      { title: '确认付款', start: '00:12', end: '01:20', content: '##### 要点\n- 下周付' },
      { title: '开票', start: '01:20', end: '02:05', content: '- 抬头不变' },
    ],
    todos: ['下周一核实到账'],
  })
  const got = parseSummaryJson(raw)
  assert.ok(got.views, '应解析出多视图')
  assert.equal(got.views.report, '## 结论\n- 下周付款')
  assert.ok(got.views.mind.includes('## 付款'))
  assert.equal(got.views.overview, '一通关于付款的通话')
  assert.equal(got.views.realtime.length, 2)
  assert.equal(got.views.realtime[0].startMs, 12000, 'mm:ss 应转成毫秒')
  assert.equal(got.views.realtime[0].endMs, 80000)
  assert.equal(got.views.realtime[1].title, '开票')
  assert.equal(got.summary, '## 结论\n- 下周付款', '报告要同时作为主纪要供搜索/导出使用')
  assert.deepEqual(got.todos, ['下周一核实到账'])

  // 老格式：只有 summary + todos，不应丢
  const legacy = parseSummaryJson('{"summary": "旧的要点纪要", "todos": ["回电"]}')
  assert.equal(legacy.summary, '旧的要点纪要')
  assert.deepEqual(legacy.todos, ['回电'])
  assert.equal(legacy.views, undefined)

  // 模型没给时间时不能凭空造时间
  const noClock = parseSummaryJson(JSON.stringify({ topics: [{ title: 'A', content: '- x' }] }))
  assert.equal(noClock.views.realtime[0].startMs, undefined)

  // 围栏与前后废话都要容忍
  const fenced = parseSummaryJson('好的，结果如下：\n```json\n{"summary":"x"}\n```\n以上。')
  assert.equal(fenced.summary, 'x')
})

test('本地识别：whisper 分段带出 [mm:ss]，与云端逐字稿格式一致', () => {
  const json = JSON.stringify({ segments: [
    { start: 0, text: '喂，你好。' },
    { start: 75, text: ' 说正事。 ' },
    { start: 130, text: '' },
  ] })
  const text = formatWhisperJson(json)
  assert.equal(text, '[00:00] 喂，你好。\n[01:15] 说正事。')
  assert.equal(formatWhisperJson(JSON.stringify({ text: '纯文本' })), '纯文本', '无分段时回退全文')
  assert.equal(formatWhisperJson('不是 JSON'), '')
})

/* ---------------- 思维导图布局（纯函数） ---------------- */

const MIND_SAMPLE = `# 公司清算工作调度会议纪要

## 资产评估与报告出具
### 搬迁进度确认
#### 大部分资产已完成搬运（约90%）
#### 剩余未搬物品包括赵总办公室电子设备
### 评估报告安排
#### 黄总负责明日出具正式资产评估报告

## 审计报告调整事宜
### 社保补缴对报表的影响
#### 员工五险一金补缴将导致货币资金减少

## 后续工作安排
### 资产清算方案制定
#### 待资产评估报告和审计报告正式出具后启动`

test('思维导图：Markdown 层级解析成树，单顶层标题提为根', () => {
  const root = parseMind(MIND_SAMPLE)
  assert.ok(root)
  assert.equal(root.text, '公司清算工作调度会议纪要')
  assert.equal(root.children.length, 3, '应有 3 个一级分支')
  assert.deepEqual(root.children.map((c) => c.text), ['资产评估与报告出具', '审计报告调整事宜', '后续工作安排'])
  assert.equal(root.children[0].children.length, 2, '第一个分支下应有 2 个子节点')
  assert.equal(parseMind('没有标题的纯文本'), null, '无标题应返回 null')
})

test('思维导图：布局出节点与连线，分层渲染、深层转要点', () => {
  const laid = layoutMind(MIND_SAMPLE)
  assert.ok(laid)
  // 根 + 3 分支 + 4 个子节点 = 8 个可见节点；#### 层级不渲染，转成 points
  assert.equal(laid.nodes.length, 8, `可见节点数 ${laid.nodes.length}`)
  assert.equal(laid.edges.length, 7, '除根以外每个节点一条连线')
  assert.equal(laid.renderDepth, 2, '渲染到第 3 层（根+两级）')

  const root = laid.nodes.find((n) => n.depth === 0)
  assert.equal(root.text, '公司清算工作调度会议纪要')
  const branches = laid.nodes.filter((n) => n.depth === 1)
  assert.equal(branches.length, 3)
  // 同层分支颜色互不相同，便于分辨
  assert.equal(new Set(branches.map((n) => n.color)).size, 3)

  // 深层要点不丢：点开子节点能看到 #### 内容
  const sub = laid.nodes.find((n) => n.full === '搬迁进度确认')
  assert.ok(sub)
  assert.equal(sub.hasChildren, true, '有更深层级时应可展开')
  assert.ok(sub.details.some((t) => t.includes('约90%')), `深层要点应进入 details：${sub.details}`)

  // 列坐标递增、行坐标不重叠
  const cols = [...new Set(laid.nodes.map((n) => n.x))].sort((a, b) => a - b)
  assert.equal(cols.length, 3, '三级各占一列')
  const leafYs = laid.nodes.filter((n) => n.depth === 2).map((n) => n.y).sort((a, b) => a - b)
  for (let i = 1; i < leafYs.length; i += 1) assert.ok(leafYs[i] - leafYs[i - 1] >= 40, '叶子行距不应挤在一起')
  assert.ok(laid.width > 0 && laid.height > 0)
})

test('思维导图：长标题截断但保留全文，宽度按截断后计算', () => {
  const long = '## ' + '很长的议题标题'.repeat(6)
  const laid = layoutMind(`# 根\n${long}\n### 子`)
  assert.ok(laid)
  const node = laid.nodes.find((n) => n.depth === 1)
  assert.ok(node.text.length <= 20, `显示文本应截断：${node.text.length}`)
  assert.ok(node.text.endsWith('…'))
  assert.equal(node.full, '很长的议题标题'.repeat(6), '完整文本要留住给 title 与详情')
  assert.ok(node.w <= mindTextWidth(node.text) + 1)
})

/* ---------------- 全库统一搜索 ---------------- */

test('搜索：联系人、号码、备注、案件与内容使用同一入口', () => {
  const records = [
    { id: 'a', title: '合同履行沟通', contact: '测试联系人', fullNumber: '13800000000', callerNo: '', calledNo: '', startTime: '2026-12-06 10:00:00', note: '确认付款安排', caseName: '测试合同纠纷', duration: 10, file: '', size: 0, sha256: '', createdAt: '' },
    { id: 'b', title: '', contact: '', fullNumber: '', callerNo: '10010', calledNo: '', startTime: '2026-12-05 10:00:00', duration: 20, file: '', size: 0, sha256: '', createdAt: '' },
  ]
  const details = {
    a: { id: 'a', transcript: '双方确认下周三前付款', summary: '付款时间已经明确', todos: [{ text: '周五发送凭证', done: false }] },
    b: { id: 'b', transcript: '线路测试', summary: '', todos: [] },
  }
  const search = (q) => searchCallRecordings(records, (id) => details[id], q)
  assert.equal(search('测试联系人')[0].field, '联系人')
  assert.equal(search('13800000000')[0].field, '号码')
  assert.equal(search('付款安排')[0].field, '备注')
  assert.equal(search('测试合同纠纷')[0].field, '关联案件')
  assert.equal(search('下周三')[0].field, '逐字稿')
  assert.equal(search('已经明确')[0].field, '纪要')
  assert.equal(search('发送凭证')[0].field, '待办')
  assert.equal(search('线路测试')[0].who, '10010', '没有联系人时用号码作为结果标题')
})

test('搜索：空格关键词按 AND 匹配，每条录音只出现一次', () => {
  const records = [{ id: 'a', title: '案件沟通', contact: '', fullNumber: '', callerNo: '', calledNo: '', startTime: '', duration: 0, file: '', size: 0, sha256: '', createdAt: '' }]
  const detail = () => ({ id: 'a', transcript: '下周三前支付合同尾款', todos: [] })
  assert.equal(searchCallRecordings(records, detail, '下周三 尾款').length, 1)
  assert.equal(searchCallRecordings(records, detail, '下周三 不存在').length, 0)
  assert.equal(searchCallRecordings(records, detail, '   ').length, 0)
})

/* ---------------- 入库 ---------------- */

test('入库：本地 wav 按 callId 时间 + 通话记录命名，重复导入不产生第二个文件', async () => {
  const { root, dataDir, recDir } = tmpRoot('ingest')
  const store = createCallRecStore(dataDir, recDir)
  const deps = { store, recordingsDir: recDir, callLog: () => TALK }

  // 模拟浏览器下载得到的两份同名文件
  const down1 = join(root, `${CALL_ID}.wav`)
  writeFileSync(down1, makeWav(308.2))
  const first = await ingestFile(down1, deps)
  assert.equal(first.ok, true)
  assert.equal(first.matchStatus, 'matched')
  assert.equal(first.callType, '呼出')
  assert.equal(first.number, '10010')
  assert.equal(first.duration, 308)
  assert.equal(first.startTime, '2026-12-03 17:32:26')
  assert.equal(first.file, join(recDir, '云犀', '2026-12', REC_NAME))
  assert.equal(existsSync(first.file), true)
  assert.equal(existsSync(down1), false, '导入后源文件应被移走，不留副本')

  const down2 = join(root, `${CALL_ID}.wav`)
  writeFileSync(down2, makeWav(308.2))
  const second = await ingestFile(down2, deps)
  assert.equal(second.ok, true)
  assert.equal(second.duplicate, true)
  const rec = store.get(CALL_ID)
  assert.equal(rec.fullNumber, '10010')
  assert.equal(rec.matchStatus, 'matched')
})

test('入库：文件名里没有 callId 时用内容哈希做主键，改名也不变', async () => {
  const { root, dataDir, recDir } = tmpRoot('hash')
  const store = createCallRecStore(dataDir, recDir)
  const a = join(root, '录音 001.wav')
  writeFileSync(a, makeWav(9))
  const r = await ingestFile(a, { store, recordingsDir: recDir, callLog: () => [] })
  assert.equal(r.ok, true)
  assert.match(r.id, /^file:[0-9a-f]{16}$/)
  assert.match(r.file, /\d{4}-\d{2}-\d{2}_\d{6}_未知_未知_9s_[0-9a-f]{8}\.wav$/)
  assert.equal(store.list().length, 1)
})

test('入库：匹配不到通话记录也不崩，命名稳定为「未知_未知」', async () => {
  const { root, dataDir, recDir } = tmpRoot('unmatched')
  const store = createCallRecStore(dataDir, recDir)
  const id = '261203090000000000000123abcd1234'
  const src = join(root, `${id}.wav`)
  writeFileSync(src, makeWav(9))
  const r = await ingestFile(src, { store, recordingsDir: recDir, callLog: () => [] })
  assert.equal(r.ok, true)
  assert.equal(r.matchStatus, 'unmatched')
  assert.equal(r.callType, '未知')
  assert.equal(r.number, '')
  assert.match(r.file, /2026-12-03_090000_未知_未知_9s_abcd1234\.wav$/)
  assert.equal(store.get(id).matchStatus, 'unmatched')
})

test('入库：传云犀链接时下载并按 callId 命名，重复入库不重复下载', async () => {
  const { dataDir, recDir } = tmpRoot('link')
  const store = createCallRecStore(dataDir, recDir)
  let downloads = 0
  const link = `https://yunxi.uniin.cn/ai-law-h5/#/page-one-package/audio-download/index?downloadId=${CALL_ID}&downloadType=call&downloadCode=abcd12`
  const deps = {
    store, recordingsDir: recDir, callLog: () => TALK,
    download: async () => { downloads += 1; return makeWav(308.2) },
  }
  const first = await ingestLink(link, deps)
  assert.equal(first.ok, true)
  assert.equal(first.matchStatus, 'matched')
  assert.equal(first.callType, '呼出')
  assert.equal(first.number, '10010')
  assert.equal(first.file, join(recDir, '云犀', '2026-12', REC_NAME))
  assert.equal(existsSync(first.file), true)

  const second = await ingestLink(link, deps)
  assert.equal(second.ok, true)
  assert.equal(second.duplicate, true)
  assert.equal(downloads, 1, '重复入库不应该再下载')
  assert.equal(store.list().length, 1)
})

test('入库：非云犀链接直接拒绝，不发请求', async () => {
  const { dataDir, recDir } = tmpRoot('badlink')
  const store = createCallRecStore(dataDir, recDir)
  let called = 0
  const r = await ingestLink('https://example.com/x?downloadId=1', {
    store, recordingsDir: recDir, download: async () => { called += 1; return makeWav(1) },
  })
  assert.equal(r.ok, false)
  assert.equal(called, 0)
  assert.equal(store.list().length, 0)
})

/* ---------------- 索引体检 ---------------- */

test('体检：local: 主键归一为 callId，转写/纪要一并迁移', () => {
  const { dataDir, recDir } = tmpRoot('reconcile')
  const file = putWav(recDir, REC_NAME, 308)
  mkdirSync(join(recDir, '_transcripts'), { recursive: true })
  writeFileSync(join(recDir, '_transcripts', `${CALL_ID}.json`), JSON.stringify({ id: CALL_ID, transcript: '正式转写' }))
  const localId = 'local:2026-12-2026-12-03_173226_呼出_10010_308s_000b24bf'
  writeFileSync(join(recDir, '_transcripts', `${localId}.json`), JSON.stringify({ id: localId, transcript: '', summary: '旧纪要', todos: [{ text: '回电', done: false }] }))
  writeFileSync(join(recDir, 'recordings.json'), JSON.stringify([{
    id: localId, startTime: '2026-12-03 17:32:26', callType: '呼出', callerNo: '10010', calledNo: '',
    duration: 308, file, size: statSync(file).size, sha256: '', createdAt: '2026-12-03T00:00:00.000Z', asr: 'none',
  }]))

  const store = createCallRecStore(dataDir, recDir)
  const rec = store.get(CALL_ID)
  assert.ok(rec, 'local: 主键应被归一为 callId')
  assert.equal(store.get(localId), undefined)
  const detail = store.detail(CALL_ID)
  assert.equal(detail.transcript, '正式转写')
  assert.equal(detail.summary, '旧纪要')
  assert.equal(detail.todos.length, 1)
  assert.equal(existsSync(join(recDir, '_transcripts', `${localId}.json.migrated`)), true)
})

test('体检：文件被外部改名后按文件名找回路径', () => {
  const { dataDir, recDir } = tmpRoot('pathfix')
  const file = putWav(recDir, REC_NAME, 308)
  writeFileSync(join(recDir, 'recordings.json'), JSON.stringify([{
    id: CALL_ID, startTime: '2026-12-03 17:32:26', callType: '呼出', callerNo: '10010', calledNo: '',
    duration: 308, file: join(recDir, '云犀', '2026-12', 'old-name.wav'), size: 0, sha256: '',
    createdAt: '2026-12-03T00:00:00.000Z', asr: 'none',
  }]))
  const store = createCallRecStore(dataDir, recDir)
  assert.equal(store.get(CALL_ID).file, file)
  assert.equal(store.get(CALL_ID).missing, false)
})

test('体检：文件真的没了也保留条目并标 missing，不静默删除', () => {
  const { dataDir, recDir } = tmpRoot('missing')
  const file = putWav(recDir, REC_NAME, 308)
  writeFileSync(join(recDir, 'recordings.json'), JSON.stringify([{
    id: CALL_ID, startTime: '2026-12-03 17:32:26', callType: '呼出', callerNo: '10010', calledNo: '',
    duration: 308, file, size: statSync(file).size, sha256: '', createdAt: '2026-12-03T00:00:00.000Z', asr: 'none',
  }]))
  const store = createCallRecStore(dataDir, recDir)
  rmSync(file)
  store.reconcile()
  const rec = store.get(CALL_ID)
  assert.ok(rec, '缺失文件的条目不能被丢弃')
  assert.equal(rec.missing, true)
  assert.equal(store.list().length, 1)
})

/* ---------------- 库维护 ---------------- */

test('维护：_orphans 里的文件能按 id8 认回 callId 并恢复原位，且幂等', () => {
  const { dataDir, recDir } = tmpRoot('repair')
  const orphanDir = join(recDir, '_orphans')
  mkdirSync(orphanDir, { recursive: true })
  mkdirSync(join(recDir, '_transcripts'), { recursive: true })
  writeFileSync(join(recDir, '_transcripts', `${CALL_ID}.json`), JSON.stringify({ id: CALL_ID, transcript: 'x' }))
  writeFileSync(join(orphanDir, REC_NAME), makeWav(308.2))
  // 认不出的文件：必须原地保留
  writeFileSync(join(orphanDir, 'random-voice.wav'), makeWav(3))

  const store = createCallRecStore(dataDir, recDir)
  const dry = repairLibrary(store, recDir, { dryRun: true, callLog: () => TALK })
  assert.equal(dry.dryRun, true)
  assert.equal(dry.renamed, 1)
  assert.equal(dry.recovered, 1)
  assert.equal(dry.unrecognized, 1)
  assert.equal(existsSync(join(orphanDir, REC_NAME)), true, 'dryRun 不能移动文件')

  // 通话记录里没有名字（ZNAME 空）时，必须保留索引里已有的联系人
  const withContact = { ...store.get(CALL_ID), contact: '李妍' }
  store.upsert(withContact)
  const done = repairLibrary(store, recDir, { callLog: () => TALK })
  assert.equal(store.get(CALL_ID).contact, '李妍', 'repair 不能把已有联系人清空')
  assert.equal(done.recovered, 1)
  assert.equal(done.renamed, 1)
  const restored = join(recDir, '云犀', '2026-12', REC_NAME)
  assert.equal(existsSync(restored), true)
  assert.equal(existsSync(join(orphanDir, REC_NAME)), false)
  assert.equal(store.get(CALL_ID).file, restored)
  assert.equal(store.get(CALL_ID).matchStatus, 'matched')

  // 认不出的仍在原地
  assert.equal(existsSync(join(orphanDir, 'random-voice.wav')), true)

  const again = repairLibrary(store, recDir, { callLog: () => TALK })
  assert.equal(again.renamed, 0, '第二次维护不应再改名')
  assert.equal(again.recovered, 0)
})

test('维护：同一份录音重复落盘时，第二份进 _duplicates，不覆盖', () => {
  const { dataDir, recDir } = tmpRoot('dup')
  mkdirSync(join(recDir, '_transcripts'), { recursive: true })
  writeFileSync(join(recDir, '_transcripts', `${CALL_ID}.json`), JSON.stringify({ id: CALL_ID, transcript: 'x' }))
  const first = putWav(recDir, REC_NAME, 308.2)
  // 同一条录音的副本被放进了另一个月份目录
  const dupDir = join(recDir, '2026-11')
  mkdirSync(dupDir, { recursive: true })
  writeFileSync(join(dupDir, REC_NAME), readFileSync(first))

  const store = createCallRecStore(dataDir, recDir)
  const report = repairLibrary(store, recDir, { callLog: () => TALK })
  assert.ok(report.duplicates >= 1, `duplicates=${report.duplicates}`)
  assert.equal(existsSync(join(recDir, '_duplicates')), true)
  // 归位后文件会进渠道目录（云犀/2026-12），原位置不再保留
  assert.equal(existsSync(join(recDir, '云犀', '2026-12', REC_NAME)), true, '原有文件不能被覆盖/删除')
})

test('真实库形态：索引与文件同名不同路径时不会产生 local: 重复条目', () => {
  const { dataDir, recDir } = tmpRoot('nodup')
  const file = putWav(recDir, REC_NAME, 308)
  mkdirSync(join(recDir, '_transcripts'), { recursive: true })
  writeFileSync(join(recDir, '_transcripts', `${CALL_ID}.json`), JSON.stringify({ id: CALL_ID }))
  writeFileSync(join(recDir, 'recordings.json'), JSON.stringify([{
    id: CALL_ID, startTime: '2026-12-03 17:32:26', callType: '呼出', callerNo: '10010', calledNo: '',
    duration: 308, file, size: statSync(file).size, sha256: '', createdAt: '2026-12-03T00:00:00.000Z', asr: 'none',
  }]))
  const store = createCallRecStore(dataDir, recDir)
  store.reconcile()
  store.reconcile()
  assert.equal(store.list().length, 1)
  assert.equal(store.list()[0].id, CALL_ID)
})

/* ---------------- 浏览器下载（本地 mock，不碰云犀） ---------------- */

test('浏览器下载：打开页面 → 点「下载音频」→ 拦截响应拿到 wav', { skip: findBrowser() === undefined }, async () => {
  const wav = makeWav(3)
  const server = http.createServer((req, res) => {
    if ((req.url ?? '').startsWith('/page')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><meta charset="utf-8"><button><span>下载音频</span></button>
<script>
document.querySelector('button').onclick = async () => {
  const r = await fetch('/recording/download/wx', { method: 'POST', body: '{}' });
  const b = await r.arrayBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([b]));
  a.download = 'x.wav';
  a.click();
};
</script>`)
      return
    }
    if ((req.url ?? '').startsWith('/recording/download/wx')) {
      res.writeHead(200, { 'content-type': 'audio/wav' })
      res.end(wav)
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const got = await downloadViaBrowser(`http://127.0.0.1:${port}/page`, 30000)
    assert.equal(got.toString('ascii', 0, 4), 'RIFF')
    assert.ok(Math.abs(got.length - wav.length) <= 8, `bytes=${got.length} vs ${wav.length}`)
  } finally {
    server.close()
  }
})

/* ---------------- 库管理：删除/恢复/编辑/导出 ---------------- */

test('管理：删除进回收站、恢复回来，编辑与导出都生效', async () => {
  const { root, dataDir, recDir } = tmpRoot('manage')
  const store = createCallRecStore(dataDir, recDir)
  const src = join(root, `${CALL_ID}.wav`)
  writeFileSync(src, makeWav(308.2))
  const ing = await ingestFile(src, { store, recordingsDir: recDir, callLog: () => TALK })
  assert.equal(ing.ok, true)

  updateRecording(store, CALL_ID, { title: '清算组沟通', contact: '李妍', note: '问合同', caseId: 'case-1', caseName: '张三诉李四' })
  assert.equal(store.get(CALL_ID).title, '清算组沟通')
  assert.equal(store.get(CALL_ID).contact, '李妍')
  assert.equal(store.get(CALL_ID).note, '问合同')
  assert.equal(store.get(CALL_ID).caseName, '张三诉李四')

  const trashed = trashRecording(store, CALL_ID)
  assert.ok(trashed.path.includes('/_trash/'))
  assert.equal(existsSync(trashed.path), true)
  assert.equal(store.get(CALL_ID).deleted, true)
  assert.equal(existsSync(join(recDir, '_transcripts', `${CALL_ID}.json`)), false)

  const back = restoreRecording(store, CALL_ID)
  assert.equal(store.get(CALL_ID).deleted, false)
  assert.equal(existsSync(back.file), true)
  assert.ok(back.file.includes('/2026-'))
  assert.equal(store.get(CALL_ID).note, '问合同', '恢复后编辑内容不能丢')

  const exp = exportRecordings(store, [CALL_ID], join(root, '导出'))
  assert.equal(exp.count, 1)
  assert.equal(existsSync(join(exp.dir, '清单.md')), true)
  const files = readdirSync(exp.dir)
  assert.ok(files.some((f) => f.endsWith('.wav')))
  assert.ok(files.some((f) => f.endsWith('.txt')))
})

/* ---------------- 多格式音频（会议录音） ---------------- */

test('扫描：会议录音 m4a 能收录，保留原名、不移动', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, () => {
  const { dataDir, recDir } = tmpRoot('m4a')
  const dir = join(recDir, '会议录音')
  mkdirSync(dir, { recursive: true })
  const f = join(dir, '清算组会议1204.m4a')
  const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '3', '-c:a', 'aac', f])
  assert.equal(made.status, 0, 'ffmpeg 生成 m4a 失败')

  const store = createCallRecStore(dataDir, recDir)
  const rec = store.list().find((x) => x.file === f)
  assert.ok(rec, 'm4a 应被扫描收录')
  assert.equal(rec.kind, 'meeting')
  assert.ok(rec.duration >= 2 && rec.duration <= 4, `duration=${rec.duration}`)
  assert.match(rec.id, /^file:[0-9a-f]{16}$/)

  store.reconcile()
  assert.equal(store.list().filter((x) => x.file === f).length, 1, '重复体检不能产生第二条')
})

test('内容级去重：同一段音频换主键再入库，判重复而不是新增两条', async () => {
  const { root, dataDir, recDir } = tmpRoot('contentdup')
  const store = createCallRecStore(dataDir, recDir)
  const deps = { store, recordingsDir: recDir, callLog: () => [] }
  const src = putWav(recDir, '2026-12-03_100000_未知_未知_9s_aaaaaaaa.wav', 9)
  const r1 = await ingestFile(src, deps, { id: 'firstid0000000000000000000aaaa' })
  assert.equal(r1.ok, true, r1.error)
  // 同一段音频复制一份，换成另一个主键（模拟「本地收过一次、来源系统又同步一次」）
  const copy = join(root, 'copy.wav')
  copyFileSync(r1.file, copy)
  const r2 = await ingestFile(copy, deps, { id: 'secondid0000000000000000bbbb' })
  assert.equal(r2.duplicate, true, '内容相同必须判重复')
  assert.equal(r2.id, r1.id, '应指向已有那条记录')
  assert.equal(store.list().length, 1, '库里不能多出一条')
})
