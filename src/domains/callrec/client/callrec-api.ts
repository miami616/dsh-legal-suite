/**
 * callrec-api.ts — 通话录音域浏览器端 REST 客户端（纯本地）。
 */
import type { CallRecStatus, CallRecording, CallDetail } from '../store/types.ts'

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
    request<{ recordingsDir: string; cloudUrl: string; cloudModel: string; cloudKeyMasked: string; hasCloudKey: boolean }>(
      'api/agentlex-callrec/config',
    ),
  saveConfig: (body: Record<string, string>) =>
    request<{ saved: boolean; recordingsDir: string }>('api/agentlex-callrec/config', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  status: () => request<CallRecStatus>('api/agentlex-callrec/status'),
  search: (q: string) =>
    request<{ items: Array<{ id: string; field: string; startTime: string; who: string; snippet: string }>; total: number }>(
      `api/agentlex-callrec/search?q=${encodeURIComponent(q)}`,
    ),
  list: () => request<CallRecording[]>('api/agentlex-callrec/list'),
  rescan: () => request<{ added: number; total: number; queued?: number }>('api/agentlex-callrec/rescan', { method: 'POST', body: '{}' }),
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
  yunxiAsr: (id: string) =>
    request<{ segments: number; length: number }>('api/agentlex-callrec/yunxi-asr', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  cloudAsr: (id: string) =>
    request<{ length: number }>('api/agentlex-callrec/cloud-asr', { method: 'POST', body: JSON.stringify({ id }) }),
  toggleTodo: (id: string, index: number, done: boolean) =>
    request<{ todos: Array<{ text: string; done: boolean }> }>('api/agentlex-callrec/todo-toggle', {
      method: 'POST',
      body: JSON.stringify({ id, index, done }),
    }),
  detail: (id: string) => request<CallDetail>(`api/agentlex-callrec/detail?id=${encodeURIComponent(id)}`),
  summary: (id: string) =>
    request<{ running: boolean }>('api/agentlex-callrec/summary', { method: 'POST', body: JSON.stringify({ id }) }),
  todosToTask: (id: string, items?: string[]) =>
    request<{ created: string[] }>('api/agentlex-callrec/todos-to-task', {
      method: 'POST',
      body: JSON.stringify({ id, items }),
    }),
}
