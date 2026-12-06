import type { CallDetail, CallRecording } from './store/types.ts'

export interface CallRecSearchHit {
  id: string
  field: string
  startTime: string
  who: string
  snippet: string
}

function snippetOf(text: string, needle: string): string {
  const index = text.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return text.slice(0, 120)
  const from = Math.max(0, index - 36)
  const to = Math.min(text.length, index + needle.length + 84)
  return `${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? '…' : ''}`
}

/**
 * 全库统一搜索：元数据与内容使用同一入口，每条录音只返回最相关的一处命中。
 * 多个空格分隔的关键词在同一段内容里按 AND 匹配。
 */
export function searchCallRecordings(
  recordings: CallRecording[],
  detailOf: (id: string) => CallDetail,
  query: string,
  limit = 60,
): CallRecSearchHit[] {
  const q = query.trim().toLowerCase()
  if (q === '') return []
  const terms = q.split(/\s+/).filter(Boolean)
  const items: CallRecSearchHit[] = []
  for (const recording of recordings) {
    const detail = detailOf(recording.id)
    const who = [recording.title, recording.contact, recording.fullNumber, recording.callerNo]
      .map((value) => typeof value === 'string' ? value.trim() : '')
      .find((value) => value !== '') ?? ''
    const fields: Array<[string, string]> = [
      ['名称', String(recording.title ?? '')],
      ['联系人', String(recording.contact ?? '')],
      ['号码', [recording.fullNumber, recording.callerNo, recording.calledNo].filter(Boolean).join(' ')],
      ['备注', String(recording.note ?? '')],
      ['关联案件', String(recording.caseName ?? '')],
      ['逐字稿', String(detail.transcript ?? '')],
      ['纪要', String(detail.summary ?? '')],
      ['待办', (detail.todos ?? []).map((todo) => todo.text).join('\n')],
    ]
    for (const [field, text] of fields) {
      const normalized = text.toLowerCase()
      if (normalized === '' || !terms.every((term) => normalized.includes(term))) continue
      items.push({ id: recording.id, field, startTime: recording.startTime, who, snippet: snippetOf(text, terms[0]) })
      break
    }
    if (items.length >= limit) break
  }
  return items
}
