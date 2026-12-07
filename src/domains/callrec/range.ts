/**
 * range.ts — HTTP Range 头解析（纯函数，便于单测）。
 *
 * 音频流必须支持按字节范围响应：浏览器打开录音时先要头部元数据、拖动进度时再要中间段。
 * 整份读进内存再切片在录音库落到网络卷时会拖慢首字节，也会占住事件循环。
 */

export type ByteRange = { start: number; end: number }

/**
 * 解析 `Range` 头。
 *   返回 null               → 不带范围请求（或头不合法但可忽略），按整份响应 200
 *   返回 'unsatisfiable'    → 范围超出文件，应答 416
 *   返回 {start,end}        → 应答 206
 */
export function parseByteRange(header: string | undefined, total: number): ByteRange | 'unsatisfiable' | null {
  if (typeof header !== 'string' || header.trim() === '') return null
  if (!/^bytes=/i.test(header.trim())) return null
  if (!Number.isFinite(total) || total <= 0) return null

  // 多段请求只取第一段（浏览器播放音频不会真的用多段，别为它增加复杂度）
  const spec = header.trim().slice('bytes='.length).split(',')[0].trim()
  const match = /^(\d*)-(\d*)$/.exec(spec)
  if (match === null) return null
  const [, startRaw, endRaw] = match
  if (startRaw === '' && endRaw === '') return null

  // 后缀形式 bytes=-500：最后 500 字节
  if (startRaw === '') {
    const suffix = Number.parseInt(endRaw, 10)
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable'
    const start = Math.max(0, total - suffix)
    return { start, end: total - 1 }
  }

  const start = Number.parseInt(startRaw, 10)
  if (!Number.isFinite(start) || start < 0) return null
  if (start >= total) return 'unsatisfiable'
  const end = endRaw === '' ? total - 1 : Number.parseInt(endRaw, 10)
  if (!Number.isFinite(end)) return { start, end: total - 1 }
  if (end < start) return 'unsatisfiable'
  return { start, end: Math.min(end, total - 1) }
}
