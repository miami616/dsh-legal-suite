/**
 * callrec/download.ts — 云犀一次性下载链接 → wav 字节。
 * 插件内部完成，不再依赖任何外部脚本。
 */
import { createCipheriv } from 'node:crypto'

const AES_KEY = Buffer.from('fqjpiegphepagiaf', 'utf8')
const AES_IV = Buffer.from('asldfjaksdjfoihw', 'utf8')

/** 前端同款：downloadCode 小写 → AES-128-CBC ZeroPadding → 大写 hex。 */
function encryptField(value: string): string {
  const raw = Buffer.from(String(value).toLowerCase(), 'utf8')
  const pad = (16 - (raw.length % 16)) % 16
  const buf = Buffer.concat([raw, Buffer.alloc(pad, 0)])
  const cipher = createCipheriv('aes-128-cbc', AES_KEY, AES_IV)
  cipher.setAutoPadding(false)
  return Buffer.concat([cipher.update(buf), cipher.final()]).toString('hex').toUpperCase()
}

export interface ParsedLink { id: string; type: string; code: string }

export function parseDownloadLink(url: string): ParsedLink | undefined {
  if (!/yunxi\.uniin\.cn/.test(url)) return undefined
  const qs = url.includes('?') ? url.split('?')[1].split('#')[0] : ''
  const q = new URLSearchParams(qs)
  const id = (q.get('downloadId') ?? '').trim()
  const code = (q.get('downloadCode') ?? '').trim()
  if (id === '' || code === '') return undefined
  return { id, type: (q.get('downloadType') ?? 'call').trim(), code }
}

/** 下载一条录音，返回 wav 字节；失败抛错（错误文案直接面向用户）。 */
export async function downloadRecording(link: ParsedLink): Promise<Buffer> {
  const isCall = link.type === 'call'
  const path = isCall ? 'recording/download/wx' : 'audio/download/wx'
  const body = isCall
    ? { callId: link.id, verifyCode: encryptField(link.code) }
    : { audioId: link.id, verifyCode: encryptField(link.code) }
  const res = await fetch(`https://yunxi.uniin.cn/new_api/cop-cloud-legal-api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Client-Type': 'h5' },
    body: JSON.stringify(body),
  })
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf[0] === 0x7b) { // '{' → JSON 错误
    let msg = buf.toString('utf8').slice(0, 200)
    try { msg = (JSON.parse(msg) as { msg?: string }).msg ?? msg } catch { /* 原样 */ }
    const hint = /超限/.test(msg) ? '（验证码已被多次错误尝试锁死，重新取链接）'
      : /过期|错误/.test(msg) ? '（链接一次性，可能已使用或过期）' : ''
    throw new Error(msg + hint)
  }
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
    throw new Error(`返回的不是音频（${res.status}，${buf.length} 字节）`)
  }
  return buf
}
