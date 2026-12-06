/**
 * callrec/routes.ts — 通话录音域 REST 路由（纯本地）。
 *
 * 数据源只有一处：本地磁盘上已下载的录音文件（目录可配置）。是否登录过
 * 云犀、云犀是否可用，都不影响本域工作。
 *
 * 云犀的登录与下载**本插件完全不参与**：用户自己在浏览器里通过官方页面下载，
 * 插件只处理落盘后的本地文件——索引、播放、本地转写、本地提炼、待办转任务。
 *
 * 前缀 /api/agentlex-callrec：
 *   GET  status / list / detail / audio
 *   POST rescan / transcribe / summary / todos-to-task / viaim-sync / viaim-login
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { ApiResponse, CallDetail, CallRecStatus, CallRecording } from './store/types.ts'
import { buildRecordingName, formatDateTime, idTail, monthDir, type Direction } from './core.ts'
import type { CallRecStore } from './store/callrec-store.ts'
import { resolveViaimCli, sendViaimLoginSms, syncViaim, verifyViaimLoginCode, viaimAvailability, type ViaimKind } from './viaim.ts'

export interface RouteDeps {
  store: CallRecStore
  /** 本地语音识别：wav 文件 → 文本 */
  transcribe: (file: string, language: string) => Promise<string>
  /** 本地模型提炼：逐字稿 → 纪要 + 待办 */
  summarize: (transcript: string, meta: { who: string; callType: string; startTime: string }) => Promise<{ summary?: string; todos?: string[]; model?: string }>
  /** 任务中心内部调用 */
  taskApi?: (path: string, body: unknown) => Promise<unknown>
  /** 识别通道，仅用于页面展示 */
  asrProvider?: 'dsh' | 'whisper'
  /** 云端 ASR 配置 */
  cloudAsr?: { url: string; key: string; model: string }
  /** 首选识别来源 */
  asrPrefer?: 'local' | 'cloud'
  /** 本地识别通道名（funasr / whisper） */
  localAsrName?: string
}

/** 云端模型名（用于在界面上标注识别来源）。 */
function cloudModelName(): string {
  try {
    const p = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'agentlex', 'callrec', 'cloud-asr.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
      return String(j.model ?? '') || 'qwen-audio-3.1-asr-flash'
    }
  } catch { /* ignore */ }
  return 'qwen-audio-3.1-asr-flash'
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function sendJson(res: ServerResponse, status: number, body: ApiResponse): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function ok<T>(res: ServerResponse, data: T): void {
  sendJson(res, 200, { success: true, data })
}

function fail(res: ServerResponse, error: unknown, status = 400): void {
  sendJson(res, status, { success: false, error: error instanceof Error ? error.message : String(error) })
}

/** 送给云端 ASR 的场景提示：让它按通话录音处理，而不是通用音频。 */
const CALL_ASR_HINT =
  '这是一段律师的电话通话录音（运营商侧录制，双方在同一通电话中，可能含方言、口头语和抢话）。' +
  '请按通话场景转写：正确断句并加标点；保留法律术语、公司名、人名、金额和期限的原文写法，不要意译；' +
  '语气词可保留；听不清的字写「（听不清）」，不要编造。'

/** 待办归一化：兼容历史字符串数组。 */
function normTodos(raw: unknown): Array<{ text: string; done: boolean }> {
  if (!Array.isArray(raw)) return []
  return raw.map((x) => {
    if (typeof x === 'string') return { text: x, done: false }
    const o = x as { text?: unknown; done?: unknown }
    return { text: String(o.text ?? ''), done: o.done === true }
  }).filter((t) => t.text !== '')
}

/** 音频 MIME（会议录音是 m4a 等，不能一律 audio/wav）。 */
const AUDIO_MIME: Record<string, string> = {
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.aac': 'audio/aac',
  '.amr': 'audio/amr', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
}
const mimeOf = (file: string): string => AUDIO_MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'

/** 本地识别前统一转 16k 单声道 wav（m4a/mp3/amr 等先转码）。 */
function asrInput(file: string): { path: string; cleanup: () => void } {
  if (/\.wav$/i.test(file)) return { path: file, cleanup: () => { /* 原文件不动 */ } }
  const dir = mkdtempSync(join(tmpdir(), 'callrec-asr-'))
  const out = join(dir, 'a.wav')
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', out], { timeout: 5 * 60 * 1000 })
  if (r.status !== 0) {
    rmSync(dir, { recursive: true, force: true })
    throw new Error('音频转码失败（m4a/mp3 → wav）')
  }
  return { path: out, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

/** 读 wav 时长（秒），失败返回 0。 */
function wavDurationSeconds(file: string): number {
  try {
    const buf = readFileSync(file)
    if (buf.length < 44) return 0
    const byteRate = buf.readUInt32LE(28)
    return byteRate === 0 ? 0 : (buf.length - 44) / byteRate
  } catch { return 0 }
}

/** 进程级锁：必须跨 surface 共享，否则重挂载后同一录音会被跑第二遍（云端重复计费）。 */
const inflight = new Set<string>()
/** 进程级流水线锁，同上。 */
let pipelineRunning = false

export function makeRoutes(ctx: Context, deps: RouteDeps): () => void {
  const { store } = deps
  const disposers: Array<() => void> = []

  const route = (
    path: string,
    handler: (data: Record<string, unknown>, body: Record<string, unknown>, req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
  ): void => {
    disposers.push(ctx.webServer.register({
      kind: 'exact',
      path,
      handler: (async (req: IncomingMessage, res: ServerResponse) => {
        try {
          const body = req.method === 'POST' ? await readBody(req) : {}
          const data: Record<string, unknown> = {}
          const q = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams
          for (const [k, v] of q.entries()) data[k] = v
          await handler(data, body, req, res)
        } catch (e) {
          fail(res, e)
        }
      }) as never,
    }))
  }

  /* ---------------- 本地库 ---------------- */

  route('/api/agentlex-callrec/status', async (_d, _b, _r, res) => {
    const status: CallRecStatus = {
      logged: false,
      asrPrefer: currentPrefer(),
      cloudApiEnabled: (deps.cloudAsr?.url ?? '').trim() !== '',
      lastSyncAt: store.lastSyncAt(),
      count: store.list().length,
      missing: store.list().filter((r) => r.missing === true).length,
      recordingsDir: store.recordingsDir,
      asrProvider: deps.asrProvider,
    }
    ok(res, status)
  })

  route('/api/agentlex-callrec/list', async (_d, _b, _r, res) => {
    // 目录里新落盘的文件（手动收件、外部拷贝）自动收编，不用手点扫描
    try { store.rescan() } catch { /* 目录不可读时照常返回旧索引 */ }
    ok(res, store.list())
  })

  /** 全文检索：在逐字稿 / 纪要 / 待办里找，返回命中片段。 */
  route('/api/agentlex-callrec/search', async (d, b, _r, res) => {
    const q = String(d.q ?? b.q ?? '').trim()
    if (q === '') { ok(res, { items: [], total: 0 }); return }
    const needle = q.toLowerCase()
    const items: Array<Record<string, unknown>> = []
    for (const rec of store.list()) {
      const det = store.detail(rec.id)
      const fields: Array<[string, string]> = [
        ['逐字稿', String(det.transcript ?? '')],
        ['纪要', String(det.summary ?? '')],
        ['待办', (det.todos ?? []).join('\n')],
      ]
      for (const [label, text] of fields) {
        const i = text.toLowerCase().indexOf(needle)
        if (i < 0) continue
        const from = Math.max(0, i - 40)
        items.push({
          id: rec.id,
          field: label,
          startTime: rec.startTime,
          who: rec.contact ?? rec.fullNumber ?? rec.callerNo ?? '',
          snippet: `${from > 0 ? '…' : ''}${text.slice(from, i + 80)}…`,
        })
        break
      }
      if (items.length >= 60) break
    }
    ok(res, { items, total: items.length })
  })

  route('/api/agentlex-callrec/rescan', async (_d, _b, _r, res) => {
    const report = store.reconcile()
    store.markSync()
    // 新落盘的录音自动进流水线（转写 → 提炼），不需要人点
    const todo = pending()
    if (todo.length > 0) void pipeline(todo)
    ok(res, { added: report.added, total: store.list().length, queued: todo.length, report })
  })

  /**
   * 讯飞登录（短信验证码）。
   *
   * viaim-cli 没有 refresh 命令，token 几十分钟就会被服务端判过期并清空凭证，
   * 必须重新登录。把这一步放进界面，省得用户每半小时去开一次终端。
   *   step=sms    { phone }          发送验证码
   *   step=verify { phone, code }    用验证码完成登录
   *   step=status                    查当前登录态
   */
  route('/api/agentlex-callrec/viaim-login', async (d, b, _r, res) => {
    const cli = resolveViaimCli()
    if (cli === undefined) {
      fail(res, new Error('没找到 viaim-cli，无法登录（应装在 ~/.local/bin/viaim-cli）'))
      return
    }
    const step = String(b.step ?? d.step ?? '').trim()
    if (step === 'status' || step === '') {
      ok(res, await viaimAvailability())
      return
    }
    const phone = String(b.phone ?? d.phone ?? '').trim()
    if (!/^\d{6,15}$/.test(phone)) {
      fail(res, new Error('手机号格式不对'))
      return
    }
    if (step === 'sms') {
      const r = await sendViaimLoginSms(cli, phone)
      if (!r.ok) { fail(res, new Error(r.error ?? '验证码发送失败')); return }
      ok(res, { sent: true, phone })
      return
    }
    if (step === 'verify') {
      const code = String(b.code ?? d.code ?? '').trim()
      if (!/^\d{4,8}$/.test(code)) {
        fail(res, new Error('验证码格式不对'))
        return
      }
      const r = await verifyViaimLoginCode(cli, phone, code)
      if (!r.ok) { fail(res, new Error(r.error ?? '登录失败')); return }
      ok(res, { loggedIn: true, phone })
      return
    }
    fail(res, new Error('未知的登录步骤：' + step))
  })

  /**
   * 一键同步讯飞（viaim）耳机录音。
   *
   * 手动触发，不做定时轮询：viaim 的 CLI 没有 watch/webhook，拉取是唯一方式。
   * 逐字稿用讯飞云端已经生成的那份，本地不再跑 ASR。
   */
  route('/api/agentlex-callrec/viaim-sync', async (d, b, _r, res) => {
    const avail = await viaimAvailability()
    if (!avail.installed) {
      fail(res, new Error('没找到 viaim-cli。按官方方式安装后（装在 ~/.local/bin）再试。'))
      return
    }
    if (!avail.loggedIn) {
      fail(res, new Error('viaim-cli 未登录，先在终端执行 viaim-cli auth login 或 auth sms 登录。'))
      return
    }
    const limitRaw = Number(b.limit ?? d.limit ?? 20)
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 100) : 20
    const kindsRaw = String(b.kinds ?? d.kinds ?? '').trim()
    const kinds = kindsRaw === ''
      ? undefined
      : kindsRaw.split(',').map((x) => x.trim())
        .filter((x) => x === 'call' || x === 'live' || x === 'media') as ViaimKind[]
    const report = await syncViaim(store, { store, recordingsDir: store.recordingsDir }, {
      limit,
      force: b.force === true,
      kinds: kinds !== undefined && kinds.length > 0 ? kinds : undefined,
    })
    // 新入库的若有缺纪要的，交给既有流水线兜底
    const todo = pending()
    if (todo.length > 0) void pipeline(todo)
    ok(res, report)
  })

  /** 配置读写：GET 读（key 只回掩码），POST 存（写 cloud-asr.json + 目录）。 */
  route('/api/agentlex-callrec/config', async (d, b, req, res) => {
    const cfgPath = join(store.dataDir, 'cloud-asr.json')
    let file: Record<string, unknown> = {}
    try { if (existsSync(cfgPath)) file = JSON.parse(readFileSync(cfgPath, 'utf8')) as Record<string, unknown> } catch { file = {} }
    if (req.method !== 'POST') {
      const key = String(file.key ?? deps.cloudAsr?.key ?? '')
      ok(res, {
        recordingsDir: store.recordingsDir,
        cloudUrl: String(file.url ?? deps.cloudAsr?.url ?? ''),
        cloudModel: String(file.model ?? deps.cloudAsr?.model ?? ''),
        cloudKeyMasked: key === '' ? '' : `${key.slice(0, 4)}••••${key.slice(-4)}`,
        hasCloudKey: key !== '',
        asrPrefer: currentPrefer(),
      })
      return
    }
    const get = (k: string): string => String((b[k] ?? d[k] ?? '')).trim()
    if (get('url') !== '') file.url = get('url')
    if (get('model') !== '') file.model = get('model')
    if (get('key') !== '') file.key = get('key')
    if (get('prefer') !== '') file.prefer = get('prefer')
    writeFileSync(cfgPath, JSON.stringify(file, null, 2), { mode: 0o600 })
    if (get('dir') !== '' && get('dir') !== store.recordingsDir) store.setRecordingsDir(get('dir'))
    ok(res, { saved: true, recordingsDir: store.recordingsDir })
  })

  /** 切换录音目录（立即生效并持久化）。 */
  route('/api/agentlex-callrec/set-dir', async (d, b, _r, res) => {
    const dir = String(d.dir ?? b.dir ?? '').trim()
    if (dir === '') throw new Error('目录不能为空')
    store.setRecordingsDir(dir)
    const todo = pending()
    if (todo.length > 0) void pipeline(todo)
    ok(res, { recordingsDir: store.recordingsDir, total: store.list().length, queued: todo.length })
  })

  /** 手动触发一次自动流水线。 */
  route('/api/agentlex-callrec/auto', async (_d, _b, _r, res) => {
    const todo = pending()
    if (todo.length > 0) void pipeline(todo)
    ok(res, { queued: todo.length, total: store.list().length })
  })

  /* ---------------- 音频流（Range） ---------------- */

  route('/api/agentlex-callrec/audio', async (d, _b, req, res) => {
    const rec = store.get(String(d.id ?? ''))
    if (rec === undefined || !existsSync(rec.file)) {
      sendJson(res, 404, { success: false, error: rec === undefined ? '没有这条录音' : '录音文件已不在原位置（可在维护里恢复）' })
      return
    }
    const buf = readFileSync(rec.file)
    const total = buf.length
    const range = req.headers.range
    if (typeof range === 'string' && range.startsWith('bytes=')) {
      const [startStr, endStr] = range.replace('bytes=', '').split('-')
      const start = Number.parseInt(startStr ?? '0', 10) || 0
      const end = endStr !== undefined && endStr !== '' ? Number.parseInt(endStr, 10) : total - 1
      const safeEnd = Math.min(Number.isFinite(end) ? end : total - 1, total - 1)
      res.writeHead(206, {
        'content-type': mimeOf(rec.file),
        'content-length': String(safeEnd - start + 1),
        'content-range': `bytes ${start}-${safeEnd}/${total}`,
        'accept-ranges': 'bytes',
      })
      res.end(buf.subarray(start, safeEnd + 1))
      return
    }
    res.writeHead(200, { 'content-type': mimeOf(rec.file), 'content-length': String(total), 'accept-ranges': 'bytes' })
    res.end(buf)
  })

  /* ---------------- 本地转写 ---------------- */

  const doAsr = async (id: string): Promise<void> => {
    const key = `asr:${id}`
    if (inflight.has(key)) return
    const rec = store.get(id)
    if (rec === undefined) return
    inflight.add(key)
    store.saveDetail({ ...store.detail(id), id, asrStatus: 'running' })
    rec.asr = 'running'
    store.upsert(rec)
    const input = asrInput(rec.file)
    try {
      const text = await deps.transcribe(input.path, 'zh')
      store.saveDetail({
        ...store.detail(id), id, asrStatus: 'done', transcript: text, error: '',
        asrSource: `本地 · ${deps.localAsrName ?? 'funasr'}`,
      })
      rec.asr = 'done'
      store.upsert(rec)
    } catch (e) {
      store.saveDetail({ ...store.detail(id), id, asrStatus: 'failed', error: e instanceof Error ? e.message : String(e) })
      rec.asr = 'failed'
      store.upsert(rec)
      throw e
    } finally { input.cleanup(); inflight.delete(key) }
  }

  const runAsr = (id: string): void => { void doAsr(id).catch(() => {}) }

  route('/api/agentlex-callrec/transcribe', async (d, b, _r, res) => {
    const id = String(d.id ?? b.id ?? '')
    if (store.get(id) === undefined) throw new Error('没有这条录音')
    if (!inflight.has(`asr:${id}`)) runAsr(id)
    ok(res, { running: true })
  })

  /* ---------------- 本地提炼 ---------------- */

  const doSummary = async (id: string): Promise<void> => {
    const key = `sum:${id}`
    if (inflight.has(key)) return
    const rec = store.get(id)
    if (rec === undefined) return
    const detail = store.detail(id)
    if ((detail.transcript ?? '').trim() === '') return
    inflight.add(key)
    store.saveDetail({ ...detail, id, sumStatus: 'running' })
    {
      try {
        const who = rec.contact ?? rec.fullNumber ?? rec.callerNo ?? ''
        const got = await deps.summarize(detail.transcript ?? '', { who, callType: rec.callType, startTime: rec.startTime })
        store.saveDetail({
          ...store.detail(id), id, sumStatus: 'done', summary: got.summary,
          todos: normTodos(got.todos), error: '', summarySource: got.model,
        })
        rec.hasSummary = true
        rec.todoCount = (got.todos ?? []).length
        store.upsert(rec)
      } catch (e) {
        store.saveDetail({ ...store.detail(id), id, sumStatus: 'failed', error: e instanceof Error ? e.message : String(e) })
        throw e
      } finally { inflight.delete(key) }
    }
  }

  const runSummary = (id: string): void => { void doSummary(id).catch(() => {}) }

  /** 当前首选来源（现读文件，避免写完后读回旧值）。 */
  const currentPrefer = (): 'local' | 'cloud' => {
    try {
      const p2 = join(store.dataDir, 'cloud-asr.json')
      if (existsSync(p2)) {
        const j = JSON.parse(readFileSync(p2, 'utf8')) as Record<string, unknown>
        if (j.prefer === 'local' || j.prefer === 'cloud') return j.prefer
        if (String(j.url ?? '').trim() !== '') return 'cloud'
      }
    } catch { /* ignore */ }
    return deps.asrPrefer ?? 'local'
  }

  /** 每次现读首选来源：配置了云端就默认云端，显式 prefer=local 才走本地。 */
  const cloudPreferred = (): boolean => {
    try {
      const p2 = join(store.dataDir, 'cloud-asr.json')
      if (existsSync(p2)) {
        const j = JSON.parse(readFileSync(p2, 'utf8')) as Record<string, unknown>
        if (j.prefer === 'local') return false
        if (j.prefer === 'cloud') return true
        return String(j.url ?? '').trim() !== ''
      }
    } catch { /* ignore */ }
    return deps.asrPrefer === 'cloud'
  }

  /** 收集需要自动处理的录音：没转写、或转写完但还没纪要；文件缺失的跳过。 */
  const pending = (): string[] => store.list()
    .filter((r) => {
      if (r.missing === true) return false
      const d = store.detail(r.id)
      if (d.asrStatus === 'running' || d.sumStatus === 'running') return false
      if ((d.transcript ?? '').trim() === '') return true
      return (d.summary ?? '').trim() === ''
    })
    .map((r) => r.id)

  /** 串行自动流水线：转写 → 提炼。避免多条大音频同时抢 CPU。 */
  const pipeline = async (ids: string[]): Promise<void> => {
    if (pipelineRunning) return
    pipelineRunning = true
    try {
      for (const id of ids) {
        try {
          const rec0 = store.get(id)
          const d0 = store.detail(id)
          const fresh = (): boolean => {
            const at = d0.updatedAt === undefined ? 0 : new Date(d0.updatedAt).getTime()
            return Number.isFinite(at) && Date.now() - at < 30 * 60 * 1000
          }
          // 已经有逐字稿的（典型是讯飞耳机在云端转好的那份）绝不重跑 ASR：
          // 既白烧算力，又会把来源里质量更好的文本覆盖掉，还会改掉 asrSource。
          // 这里只补纪要。要强制重转请走「转写」按钮，那是显式动作。
          if ((d0.transcript ?? '').trim() !== '') {
            await doSummary(id)
            continue
          }
          const preferCloud = cloudPreferred() && rec0 !== undefined
            && !inflight.has(`cloud:${id}`)
            && !(d0.asrStatus === 'running' && fresh())
          if (preferCloud && rec0 !== undefined) {
            inflight.add(`cloud:${id}`)
            store.saveDetail({ ...d0, id, asrStatus: 'running', error: '' })
            try {
              const t = await cloudTranscript(rec0)
              store.saveDetail({ ...store.detail(id), id, asrStatus: 'done', transcript: t, asrSource: `云端 · ${cloudModelName()}`, error: '' })
              rec0.asr = 'done'
              store.upsert(rec0)
            } catch {
              await doAsr(id)   // 云端失败回退本地
            } finally {
              inflight.delete(`cloud:${id}`)
            }
          } else {
            await doAsr(id)
          }
          await doSummary(id)
        } catch { /* 单条失败不影响后续 */ }
      }
    } finally { pipelineRunning = false }
  }

  /** 云端识别一段录音，返回文本（千问 3.x 走原生接口，可开说话人分离）。 */
  const cloudTranscript = async (rec: CallRecording): Promise<string> => {
    let cfg = deps.cloudAsr ?? { url: '', key: '', model: '' }
    try {
      const p2 = join(store.dataDir, 'cloud-asr.json')
      if (existsSync(p2)) {
        const j2 = JSON.parse(readFileSync(p2, 'utf8')) as Record<string, unknown>
        cfg = { url: String(j2.url ?? ''), key: String(j2.key ?? ''), model: String(j2.model ?? '') }
      }
    } catch { /* 内存配置兜底 */ }
    if (cfg.url.trim() === '') throw new Error('未配置云端 ASR 地址')
    const tmp = mkdtempSync(join(tmpdir(), 'callrec-cloud-'))
    const mono = join(tmp, 'mono16k.wav')
    const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', rec.file, '-ac', '1', '-ar', '16000', mono], { timeout: 120000 })
    if (ff.status !== 0) { rmSync(tmp, { recursive: true, force: true }); throw new Error('音频转码失败') }
    try {
      const endpoint = /\/chat\/completions\/?$/.test(cfg.url)
        ? cfg.url
        : `${cfg.url.replace(/\/+$/, '')}/chat/completions`
      const model = cfg.model.trim() === '' ? 'qwen-audio-3.1-asr-flash' : cfg.model
      const total = wavDurationSeconds(mono)
      const pieces = Math.max(1, Math.ceil(total / 270))
      const texts: string[] = []
      let speakerOffset = 0   // 每片独立做说话人聚类，编号会从 1 重来，需累计错开
      for (let i = 0; i < pieces; i += 1) {
        const part = join(tmp, `p${i}.wav`)
        const args = ['-y', '-loglevel', 'error', '-i', mono]
        if (pieces > 1) args.push('-ss', String(i * 270), '-t', '270')
        args.push(part)
        if (spawnSync('ffmpeg', args, { timeout: 120000 }).status !== 0) throw new Error('音频切片失败')
        const dataUri = `data:audio/wav;base64,${readFileSync(part).toString('base64')}`
        const native = /^qwen-audio-3\./.test(model)
        const url = native ? `${new URL(cfg.url).origin}/api/v1/services/aigc/multimodal-generation/generation` : endpoint
        const payload = native
          ? {
              model,
              input: {
                messages: [{
                  role: 'user',
                  content: [
                    { type: 'text', text: CALL_ASR_HINT },
                    { type: 'input_audio', input_audio: { data: dataUri } },
                  ],
                }],
              },
              parameters: { format: 'wav', sample_rate: '16000', speaker_diarization_enabled: true },
            }
          : {
              model,
              messages: [{ role: 'user', content: [{ type: 'text', text: CALL_ASR_HINT }, { type: 'input_audio', input_audio: { data: dataUri, format: 'wav' } }] }],
            }
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.key}`,
            'Content-Type': 'application/json',
            ...(native ? { 'X-DashScope-SSE': 'disable' } : {}),
          },
          body: JSON.stringify(payload),
        })
        const raw = await resp.text()
        if (!resp.ok) throw new Error(`云端识别失败 HTTP ${resp.status}：${raw.slice(0, 200)}`)
        let out = ''
        let maxSpkInPiece = -1
        try {
          const j2 = JSON.parse(raw) as {
            choices?: Array<{ message?: { content?: string } }>
            output?: { text?: string; sentences?: Array<Record<string, unknown>> }
            sentences?: Array<Record<string, unknown>>
            text?: string
          }
          const sents = j2.output?.sentences ?? j2.sentences
          if (Array.isArray(sents) && sents.length > 0) {
            out = sents.map((x) => {
              const t = String(x.text ?? '').trim()
              const spkRaw = x.speaker_id
              const localSpk = spkRaw === undefined || spkRaw === null ? undefined : Number(spkRaw)
              const who = localSpk === undefined ? '' : `说话人${localSpk + 1 + speakerOffset}：`
              if (localSpk !== undefined) maxSpkInPiece = Math.max(maxSpkInPiece, localSpk)
              const bt = Number(x.begin_time ?? 0) + i * 270000  // 分片时间轴要加上偏移
              const mm = String(Math.floor(bt / 60000)).padStart(2, '0')
              const ss = String(Math.floor((bt % 60000) / 1000)).padStart(2, '0')
              return `[${mm}:${ss}] ${who}${t}`
            }).filter((l) => l.trim() !== '').join('\n')
          } else {
            out = String(j2.output?.text ?? j2.text ?? j2.choices?.[0]?.message?.content ?? '')
          }
        } catch { out = '' }
        if (out.trim() === '') throw new Error('云端返回空文本')
        texts.push(out.trim())
        speakerOffset += maxSpkInPiece + 1
      }
      return texts.join('\n')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  route('/api/agentlex-callrec/cloud-asr', async (d, b, _r, res) => {
    const id = String(d.id ?? b.id ?? '')
    const rec = store.get(id)
    if (rec === undefined) throw new Error('没有这条录音')
    // 幂等：同一条录音的云端识别在跑时，重复点击直接返回，不再发第二次请求
    if (inflight.has(`cloud:${id}`)) { ok(res, { running: true, length: 0 }); return }
    inflight.add(`cloud:${id}`)
    const before = store.detail(id)
    store.saveDetail({ ...before, id, asrStatus: 'running', error: '' })
    rec.asr = 'running'
    store.upsert(rec)
    try {
      const transcript = await cloudTranscript(rec)
      const detail = store.detail(id)
      store.saveDetail({ ...detail, id, asrStatus: 'done', transcript, asrSource: `云端 · ${cloudModelName()}`, error: '' })
      rec.asr = 'done'
      store.upsert(rec)
      ok(res, { length: transcript.length })
    } finally {
      inflight.delete(`cloud:${id}`)
    }
  })

  /** 全库维护：去重、补元数据、统一命名（只移动不删除）。 */
  route('/api/agentlex-callrec/repair', async (d, b, _r, res) => {
    const { repairLibrary } = await import('./ingest.ts')
    const dryRun = b.dryRun === true || d.dryRun === 'true'
    const report = repairLibrary(store, store.recordingsDir, { dryRun })
    ok(res, report)
  })

  /* ---------------- 库管理：删除 / 恢复 / 编辑 / 挂案件 / 导出 ---------------- */

  route('/api/agentlex-callrec/delete', async (d, b, _r, res) => {
    const { trashRecording } = await import('./manage.ts')
    ok(res, trashRecording(store, String(d.id ?? b.id ?? '')))
  })

  route('/api/agentlex-callrec/restore', async (d, b, _r, res) => {
    const { restoreRecording } = await import('./manage.ts')
    ok(res, restoreRecording(store, String(d.id ?? b.id ?? '')))
  })

  route('/api/agentlex-callrec/update', async (d, b, _r, res) => {
    const { updateRecording } = await import('./manage.ts')
    const pick = (k: string): string | undefined => {
      const v = b[k] ?? d[k]
      return typeof v === 'string' ? v : undefined
    }
    const rec = updateRecording(store, String(d.id ?? b.id ?? ''), {
      title: pick('title'), contact: pick('contact'), note: pick('note'),
      caseId: pick('caseId'), caseName: pick('caseName'),
    })
    ok(res, { updated: true, title: rec.title, contact: rec.contact, note: rec.note, caseId: rec.caseId, caseName: rec.caseName })
  })

  /** 可挂靠的案件 / 非诉项目清单。 */
  route('/api/agentlex-callrec/cases', async (_d, _b, _r, res) => {
    try {
      const port = ctx.webServer.port
      const r = await fetch(`http://127.0.0.1:${port}/api/agentlex/read`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      })
      const j = await r.json() as { data?: { cases?: Array<Record<string, unknown>>; projects?: Array<Record<string, unknown>> } }
      const cases = (j.data?.cases ?? [])
        .map((c) => ({ id: String(c.id ?? ''), name: String(c.name ?? c.title ?? ''), kind: 'case' }))
        .filter((x) => x.id !== '')
      const projects = (j.data?.projects ?? [])
        .map((p) => ({ id: String(p.id ?? ''), name: String(p.name ?? p.title ?? ''), kind: 'project' }))
        .filter((x) => x.id !== '')
      ok(res, [...cases, ...projects])
    } catch { ok(res, []) }
  })

  route('/api/agentlex-callrec/export', async (d, b, _r, res) => {
    const { exportRecordings } = await import('./manage.ts')
    const raw = Array.isArray(b.ids) ? b.ids : (typeof d.ids === 'string' && d.ids !== '' ? d.ids.split(',') : [])
    const ids = raw.map((x) => String(x)).filter((x) => x !== '')
    ok(res, exportRecordings(store, ids))
  })

  route('/api/agentlex-callrec/detail', async (d, _b, _r, res) => {
    const det = store.detail(String(d.id ?? ''))
    ok(res, { ...det, todos: normTodos(det.todos) })
  })

  /** 勾选/取消一条待办。 */
  route('/api/agentlex-callrec/todo-toggle', async (d, b, _r, res) => {
    const id = String(d.id ?? b.id ?? '')
    const index = Number(d.index ?? b.index ?? -1)
    const det = store.detail(id)
    const todos = normTodos(det.todos)
    if (index < 0 || index >= todos.length) throw new Error('待办不存在')
    const done = (b.done ?? d.done) === true || (b.done ?? d.done) === 'true'
    todos[index] = { ...todos[index], done }
    store.saveDetail({ ...det, id, todos })
    ok(res, { todos })
  })

  /* ---------------- 待办 → 任务中心 ---------------- */

  route('/api/agentlex-callrec/todos-to-task', async (d, b, _r, res) => {
    const id = String(d.id ?? b.id ?? '')
    const rec = store.get(id)
    if (rec === undefined) throw new Error('没有这条录音')
    if (deps.taskApi === undefined) throw new Error('任务中心未接入')
    const detail = store.detail(id)
    const all = normTodos(detail.todos)
    const items = Array.isArray(b.items)
      ? (b.items as unknown[]).map((x) => String(x)).filter((x) => x.trim() !== '')
      : all.filter((t) => !t.done).map((t) => t.text)
    if (items.length === 0) throw new Error('没有可转入的待办')
    const who = rec.contact ?? rec.fullNumber ?? rec.callerNo ?? ''
    const note = `通话录音 ${rec.startTime}${who === '' ? '' : ` · ${who}`}`
    const created: string[] = []
    for (const title of items) {
      await deps.taskApi('/api/agentlex-task/task', { title, status: 'todo', source: 'standalone', note })
      created.push(title)
    }
    ok(res, { created })
  })

  return () => {
    for (const d of disposers) {
      try { d() } catch { /* noop */ }
    }
  }
}
