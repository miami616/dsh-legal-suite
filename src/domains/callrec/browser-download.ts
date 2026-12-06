/**
 * callrec/browser-download.ts — 用本机 Chrome 打开云犀下载页完成下载。
 *
 * 为什么这么做：下载页是 H5 页面，「下载音频」按钮点击后由**页面自己**完成
 * 验证码加密并发请求。让真实浏览器执行，插件就不需要硬编码任何密钥、
 * 不需要伪造客户端请求头，页面改版也自动跟着走。
 *
 * 实现：Chrome headless + CDP（零依赖）
 *   1. 启动 headless Chrome（用户数据目录放临时目录，用完即删）
 *   2. 打开云犀链接，等页面渲染出「下载音频」按钮
 *   3. 点击按钮
 *   4. 用 Fetch 域在 Response 阶段截获 recording/download/wx 的响应体
 *   5. 保存字节，关掉浏览器
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
]

/** 本机可用的 Chromium 系浏览器。 */
export function findBrowser(): string | undefined {
  return CHROME_CANDIDATES.find((p) => existsSync(p))
}

/** 清掉超过 1 小时的残留临时 profile（进程被杀时 finally 可能没跑到）。 */
function cleanupStaleProfiles(): void {
  try {
    const base = tmpdir()
    for (const name of readdirSync(base)) {
      if (!name.startsWith('callrec-chrome-')) continue
      const dir = join(base, name)
      try {
        if (Date.now() - statSync(dir).mtimeMs > 60 * 60 * 1000) rmSync(dir, { recursive: true, force: true })
      } catch { /* 目录正在被使用就跳过 */ }
    }
  } catch { /* ignore */ }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0
      srv.close(() => (port > 0 ? resolve(port) : reject(new Error('拿不到空闲端口'))))
    })
  })
}

interface CdpMessage {
  id?: number
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { message?: string }
  sessionId?: string
}

/** 极简 CDP 客户端：只实现本文件用到的请求/事件模型。 */
class Cdp {
  private seq = 0
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>()
  private listeners: Array<(method: string, params: Record<string, unknown>, sessionId?: string) => void> = []
  private closed = false

  constructor(private readonly ws: WebSocket) {
    ws.addEventListener('message', (ev: MessageEvent) => {
      let msg: CdpMessage
      try { msg = JSON.parse(String(ev.data)) as CdpMessage } catch { return }
      if (typeof msg.id === 'number') {
        const p = this.pending.get(msg.id)
        if (p === undefined) return
        this.pending.delete(msg.id)
        if (msg.error !== undefined) p.reject(new Error(msg.error.message ?? 'CDP 调用失败'))
        else p.resolve(msg.result ?? {})
        return
      }
      if (typeof msg.method === 'string') {
        for (const fn of this.listeners) fn(msg.method, msg.params ?? {}, msg.sessionId)
      }
    })
    ws.addEventListener('close', () => {
      this.closed = true
      for (const p of this.pending.values()) p.reject(new Error('浏览器连接已断开'))
      this.pending.clear()
    })
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error('浏览器连接已断开'))
    this.seq += 1
    const id = this.seq
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId !== undefined) payload.sessionId = sessionId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      try { this.ws.send(JSON.stringify(payload)) } catch (e) { reject(e instanceof Error ? e : new Error(String(e))) }
    })
  }

  on(fn: (method: string, params: Record<string, unknown>, sessionId?: string) => void): void {
    this.listeners.push(fn)
  }

  close(): void { try { this.ws.close() } catch { /* ignore */ } }
}

async function openWs(url: string): Promise<WebSocket> {
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => { try { ws.close() } catch { /* ignore */ } ; reject(new Error('连接浏览器超时')) }, 10000)
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(ws) }, { once: true })
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('连接浏览器失败')) }, { once: true })
  })
}

async function waitDevtools(port: number, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) {
        const j = await res.json() as { webSocketDebuggerUrl?: string }
        if (typeof j.webSocketDebuggerUrl === 'string' && j.webSocketDebuggerUrl !== '') return j.webSocketDebuggerUrl
      }
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('Chrome 没有在预期时间内就绪')
}

export interface BrowserDownloadResult {
  bytes: Buffer
  /** 页面里实际点到的按钮文案，便于排查 */
  button?: string
}

/**
 * 打开云犀下载页并下载音频。
 *
 * @param url 云犀一次性下载链接（页面地址，含 downloadId/downloadType/downloadCode）
 */
export async function downloadViaBrowser(url: string, timeoutMs = 45000): Promise<Buffer> {
  const bin = findBrowser()
  if (bin === undefined) throw new Error('本机没有 Chrome/Edge/Chromium，无法用浏览器方式下载')
  cleanupStaleProfiles()
  const profile = mkdtempSync(join(tmpdir(), 'callrec-chrome-'))
  const port = await freePort()
  let child: ChildProcess | undefined
  let cdp: Cdp | undefined
  try {
    child = spawn(bin, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-features=Translate,MediaRouter',
      '--window-size=540,960',
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ], { stdio: 'ignore', detached: true })

    const wsUrl = await waitDevtools(port, 15000)
    cdp = new Cdp(await openWs(wsUrl))

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' }) as { targetId: string }
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true }) as { sessionId: string }

    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Runtime.enable', {}, sessionId)
    // 在 Response 阶段截获下载接口，拿到原始字节；随后中止请求，避免页面再存一份
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: '*recording/download/wx*', requestStage: 'Response' }],
    }, sessionId)

    const captured: { bytes?: Buffer; error?: string } = {}
    cdp.on((method, params) => {
      if (method !== 'Fetch.requestPaused') return
      const requestId = String(params.requestId ?? '')
      const status = Number(params.responseStatusCode ?? 0)
      const done = (bytes?: Buffer, error?: string): void => {
        captured.bytes = bytes
        captured.error = error
        void cdp?.send('Fetch.failRequest', { requestId, errorReason: 'Aborted' }, sessionId).catch(() => {})
      }
      if (status !== 0 && status >= 400) { done(undefined, `下载接口返回 HTTP ${status}`); return }
      void cdp?.send('Fetch.getResponseBody', { requestId }, sessionId)
        .then((r) => {
          const b64 = String(r.body ?? '')
          const bytes = Buffer.from(b64, 'base64')
          if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF') {
            done(undefined, `返回的不是 wav（${bytes.length} 字节）`)
            return
          }
          done(bytes)
        })
        .catch((e: unknown) => done(undefined, e instanceof Error ? e.message : String(e)))
    })

    await cdp.send('Page.navigate', { url }, sessionId)

    // 等页面渲染出「下载音频」按钮并点击（uni-app 渲染需要一点时间）
    const deadline = Date.now() + timeoutMs
    let clicked = false
    let lastPageText = ''
    while (Date.now() < deadline && !clicked && captured.bytes === undefined && captured.error === undefined) {
      await new Promise((r) => setTimeout(r, 700))
      try {
        const r = await cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const wanted = ['下载音频', '下载', '保存'];
            const nodes = Array.from(document.querySelectorAll('button, [role="button"], a, div, span'));
            for (const w of wanted) {
              const exact = nodes.filter((n) => (n.textContent || '').trim() === w);
              if (exact.length === 0) continue;
              // 页面常渲染成 <button><span>下载音频</span></button>：优先点真实按钮，
              // 其次点最内层元素（点击会冒泡到按钮），绝不因为「有子元素」就放弃。
              const el = exact.find((n) => n.tagName === 'BUTTON')
                ?? exact.find((n) => n.children.length === 0)
                ?? exact[0];
              if (el) { el.click(); return el.tagName; }
            }
            const text = (document.body && document.body.innerText || '').trim().slice(0, 120);
            return text === '' ? '' : 'NOTFOUND:' + text;
          })()`,
          returnByValue: true,
        }, sessionId) as { result?: { value?: unknown } }
        const hit = String(r.result?.value ?? '')
        if (hit !== '' && !hit.startsWith('NOTFOUND:')) clicked = true
        else if (hit.startsWith('NOTFOUND:')) lastPageText = hit.slice(9)
      } catch { /* 页面还在切换，重试 */ }
    }
    if (!clicked && captured.bytes === undefined) {
      throw new Error(`没在页面上找到「下载音频」按钮（可能链接已失效或页面已改版）${lastPageText === '' ? '' : `；页面显示：${lastPageText}`}`)
    }

    // 等响应体回来
    while (captured.bytes === undefined && captured.error === undefined && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 200))
    }
    if (captured.error !== undefined) throw new Error(captured.error)
    if (captured.bytes === undefined) throw new Error('点击后没有等到音频数据（链接可能已过期或已被使用）')
    return captured.bytes
  } finally {
    // 先让浏览器自己关（连带 renderer/gpu 子进程），再兜底杀进程组，最后删临时 profile。
    // 全程使用独立 user-data-dir 与独立端口，不碰用户前台浏览器的会话/配置。
    try { await cdp?.send('Browser.close') } catch { /* ignore */ }
    cdp?.close()
    if (child !== undefined && child.pid !== undefined) {
      try { process.kill(-child.pid, 'SIGKILL') } catch { /* 进程组已退出 */ }
      try { child.kill('SIGKILL') } catch { /* ignore */ }
      await sleep(300)
    }
    for (let i = 0; i < 5; i += 1) {
      try { rmSync(profile, { recursive: true, force: true }); break } catch { await sleep(200) }
    }
  }
}
