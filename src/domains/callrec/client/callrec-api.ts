/**
 * callrec-api.ts — 通话录音域浏览器端 REST 客户端（纯本地）。
 */
import type { CallRecStatus, CallRecording, CallDetail } from '../store/types.ts'
import type { CallRecSearchHit } from '../search.ts'

export interface ApiEnvelope<T = unknown> {
  success: boolean
  data?: T
  error?: string
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path.startsWith('/') ? path : `/${path}`, {
    headers: { 'content-type': 'application/json' },
    ...init,
  })
  const body = await res.json().catch(() => null) as ApiEnvelope<T> | null
  if (!res.ok || body === null || body.success === false || body.data === undefined) {
    throw new Error(body?.error ?? `请求失败 ${res.status}`)
  }
  return body.data
}

export const callrecApi = {
  getConfig: () =>
    request<{ recordingsDir: string; cloudUrl: string; cloudModel: string; cloudKeyMasked: string; hasCloudKey: boolean; asrPrefer?: 'local' | 'cloud' }>(
      'api/agentlex-callrec/config',
    ),
  saveConfig: (body: Record<string, string>) =>
    request<{ saved: boolean; recordingsDir: string }>('api/agentlex-callrec/config', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  status: () => request<CallRecStatus>('api/agentlex-callrec/status'),
  search: (q: string, signal?: AbortSignal) =>
    request<{ items: CallRecSearchHit[]; total: number }>(
      `api/agentlex-callrec/search?q=${encodeURIComponent(q)}`,
      { signal },
    ),
  list: () => request<CallRecording[]>('api/agentlex-callrec/list'),
  rescan: () => request<{ added: number; total: number; queued: number }>('api/agentlex-callrec/rescan', { method: 'POST', body: '{}' }),
  /** 讯飞登录：step=sms 发验证码 / verify 用验证码登录 / status 查状态。 */
  viaimLogin: (body: { step: 'sms' | 'verify' | 'status'; phone?: string; code?: string }) =>
    request<{ installed?: boolean; loggedIn?: boolean; cli?: string; sent?: boolean; phone?: string }>(
      'api/agentlex-callrec/viaim-login',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 一键同步讯飞（viaim）耳机录音：拉列表 → 下载 → 入库，逐字稿用讯飞已生成的。 */
  viaimSync: (opts?: { limit?: number; kinds?: string; force?: boolean }) =>
    request<{ ok: boolean; found: number; ingested: number; skipped: number; failed: number; watermark?: string; error?: string }>(
      'api/agentlex-callrec/viaim-sync',
      { method: 'POST', body: JSON.stringify(opts ?? {}) },
    ),
  /** 拉取讯飞云端已整理好的纪要（结构化报告/思维导图），替换本地模型那份。 */
  viaimRefresh: (id: string) =>
    request<{ updated?: boolean; running?: boolean; summarySource?: string; todoCount?: number }>(
      'api/agentlex-callrec/viaim-refresh',
      { method: 'POST', body: JSON.stringify({ id }) },
    ),
  /** 批量补全本地录音的多视图纪要（报告/思维导图/实时摘要）。 */
  summaryBackfill: (opts?: { limit?: number; force?: boolean }) =>
    request<{ running?: boolean; queued: number; started: number }>(
      'api/agentlex-callrec/summary-backfill',
      { method: 'POST', body: JSON.stringify(opts ?? {}) },
    ),
  /** 从纪要正文里用本地模型提取「我方待办」（讯飞 todo_list 为空时兜底）。 */
  todosExtract: (id: string, force = false) =>
    request<{ extracted?: number; running?: boolean }>(
      'api/agentlex-callrec/todos-extract',
      { method: 'POST', body: JSON.stringify({ id, force }) },
    ),
  repair: (dryRun = false) =>
    request<{ total: number; renamed: number; recovered: number; unmatched: number; unrecognized: number; duplicates: number; missing: number; dryRun: boolean }>(
      'api/agentlex-callrec/repair',
      { method: 'POST', body: JSON.stringify({ dryRun }) },
    ),
  setDir: (dir: string) =>
    request<{ recordingsDir: string; total: number; queued?: number }>('api/agentlex-callrec/set-dir', {
      method: 'POST',
      body: JSON.stringify({ dir }),
    }),
  localSync: () =>
    request<{ code: number | null; added: number; total: number; queued?: number; log?: string }>(
      'api/agentlex-callrec/local-sync',
      { method: 'POST', body: '{}' },
    ),
  audioUrl: (id: string) => `/api/agentlex-callrec/audio?id=${encodeURIComponent(id)}`,
  transcribe: (id: string) =>
    request<{ running: boolean }>('api/agentlex-callrec/transcribe', { method: 'POST', body: JSON.stringify({ id }) }),
  cloudAsr: (id: string) =>
    request<{ length: number }>('api/agentlex-callrec/cloud-asr', { method: 'POST', body: JSON.stringify({ id }) }),
  toggleTodo: (id: string, index: number, done: boolean) =>
    request<{ todos: Array<{ text: string; done: boolean }> }>('api/agentlex-callrec/todo-toggle', {
      method: 'POST',
      body: JSON.stringify({ id, index, done }),
    }),
  detail: (id: string) => request<CallDetail>(`api/agentlex-callrec/detail?id=${encodeURIComponent(id)}`),
  deleteOne: (id: string) =>
    request<{ trashed: boolean; path: string }>('api/agentlex-callrec/delete', { method: 'POST', body: JSON.stringify({ id }) }),
  restore: (id: string) =>
    request<{ restored: boolean; file: string }>('api/agentlex-callrec/restore', { method: 'POST', body: JSON.stringify({ id }) }),
  update: (id: string, patch: { title?: string; contact?: string; note?: string; caseId?: string; caseName?: string }) =>
    request<{ updated: boolean }>('api/agentlex-callrec/update', { method: 'POST', body: JSON.stringify({ id, ...patch }) }),
  cases: () =>
    request<Array<{ id: string; name: string; kind: 'case' | 'project' }>>('api/agentlex-callrec/cases'),
  exportIds: (ids: string[]) =>
    request<{ dir: string; count: number }>('api/agentlex-callrec/export', { method: 'POST', body: JSON.stringify({ ids }) }),
  summary: (id: string) =>
    request<{ running: boolean }>('api/agentlex-callrec/summary', { method: 'POST', body: JSON.stringify({ id }) }),
  todosToTask: (id: string, items?: string[]) =>
    request<{ created: string[] }>('api/agentlex-callrec/todos-to-task', {
      method: 'POST',
      body: JSON.stringify({ id, items }),
    }),
}
