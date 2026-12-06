import type { CallRecording } from '../store/types.ts'

export const SOURCE_LABEL: Record<string, string> = {
  yunxi: '云犀',
  viaim: '讯飞耳机',
  icloud: '语音备忘录',
  auday: 'Auday',
  local: '本地',
}

export type KindFilter = 'all' | 'call' | 'meeting'
export type SourceFilter = 'all' | NonNullable<CallRecording['source']>
export type StatusFilter = 'all' | 'pending' | 'running' | 'failed' | 'summary' | 'todo'

export function whoOf(r: Pick<CallRecording, 'title' | 'contact' | 'fullNumber' | 'callerNo'>): string {
  for (const value of [r.title, r.contact, r.fullNumber, r.callerNo]) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return '未命名录音'
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

export function parseRecordingTime(value: string): Date | null {
  const date = new Date(String(value ?? '').replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatFullTime(value: string): string {
  const date = parseRecordingTime(value)
  if (date === null) return value || '时间未知'
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function formatListTime(value: string): string {
  const date = parseRecordingTime(value)
  if (date === null) return value || '时间未知'
  const now = new Date()
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (sameDay) return clock
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}`
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${clock}`
}

export function groupLabelOf(value: string): string {
  const date = parseRecordingTime(value)
  if (date === null) return '时间未知'
  const startOfDay = (input: Date): number => new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime()
  const days = Math.floor((startOfDay(new Date()) - startOfDay(date)) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return '近 7 天'
  if (date.getFullYear() === new Date().getFullYear()) return `${date.getMonth() + 1} 月`
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function recordingKindLabel(recording: CallRecording): string {
  if (recording.kind === 'meeting') return '会议 / 现场'
  if (recording.kind === 'other') return '其他录音'
  return '通话录音'
}

export function matchesStatus(recording: CallRecording, filter: StatusFilter): boolean {
  switch (filter) {
    case 'pending': return recording.asr !== 'done' && recording.asr !== 'running' && recording.asr !== 'failed' && recording.hasSummary !== true
    case 'running': return recording.asr === 'running'
    case 'failed': return recording.asr === 'failed' || recording.missing === true
    case 'summary': return recording.hasSummary === true
    case 'todo': return (recording.todoCount ?? 0) > 0
    default: return true
  }
}
