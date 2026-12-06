/**
 * callrec/download.ts — 云犀一次性下载链接 → 页面地址 → 浏览器下载。
 *
 * 插件**不持有任何密钥、不伪造请求头**：下载由本机 Chrome 打开云犀页面完成，
 * 验证码加密与请求都交给页面自己执行（见 browser-download.ts）。
 * 这里只负责解析链接参数、拼出下载页地址。
 */
import { downloadViaBrowser } from './browser-download.ts'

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

/** 没拿到原始 URL 时，按已知参数拼一个下载页地址。 */
export function buildPageUrl(link: ParsedLink): string {
  const q = new URLSearchParams({ downloadId: link.id, downloadType: link.type, downloadCode: link.code })
  return `https://yunxi.uniin.cn/ai-law-h5/#/page-one-package/audio-download/index?${q.toString()}`
}

/** 用本机浏览器打开下载页并取回 wav 字节。 */
export async function downloadRecording(link: ParsedLink, options: { pageUrl?: string } = {}): Promise<Buffer> {
  return await downloadViaBrowser(options.pageUrl ?? buildPageUrl(link))
}
