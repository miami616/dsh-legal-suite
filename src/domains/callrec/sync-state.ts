/**
 * callrec/sync-state.ts — 增量同步台账的落盘（同步状态唯一的持久化点）。
 *
 * 位置与 callrec 域其它状态同级：$DSH_HOME/agentlex/callrec/yunxi-sync.json
 * 注意：这个文件是「已同步过」的唯一证据。录音索引（recordings.json）可以被用户删条目，
 * 台账只增不减，所以删掉的那些不会因为库里消失而被重新下载。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { emptyState, type SyncState } from './sync-plan.ts'

export const SYNC_STATE_FILE = 'yunxi-sync.json'

/** 与 store/callrec-store.ts 的 resolveDataDir 保持一致。 */
export function resolveDataDir(override?: string): string {
  if (override && override !== '') return override
  const home = process.env.DSH_HOME ?? ''
  if (home !== '') return join(home, 'agentlex', 'callrec')
  return join(homedir(), '.dsh', 'agentlex', 'callrec')
}

export function syncStatePath(dataDir?: string): string {
  return join(resolveDataDir(dataDir), SYNC_STATE_FILE)
}

export function loadSyncState(dataDir?: string): SyncState {
  const path = syncStatePath(dataDir)
  if (!existsSync(path)) return emptyState()
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<SyncState>
    return {
      version: 1,
      watermark: typeof raw.watermark === 'string' && raw.watermark !== '' ? raw.watermark : null,
      processed: raw.processed && typeof raw.processed === 'object' ? raw.processed : {},
      runs: Array.isArray(raw.runs) ? raw.runs : [],
    }
  } catch {
    // 损坏时保底空台账：宁可多下一次（入库有 callId 去重），也不要静默丢历史
    return emptyState()
  }
}

/** 原子写：先写 .tmp 再 rename，避免中途崩溃留下半个 JSON。 */
export function saveSyncState(state: SyncState, dataDir?: string): string {
  const path = syncStatePath(dataDir)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8')
  renameSync(tmp, path)
  return path
}

/** 读 meta.json 里记住的录音目录（唯一事实来源）；没配置时退回 dataDir。 */
export function resolveRecordingsDir(dataDir?: string): string {
  const dir = resolveDataDir(dataDir)
  const metaPath = join(dir, 'meta.json')
  if (existsSync(metaPath)) {
    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { recordingsDir?: string }
      if (typeof meta.recordingsDir === 'string' && meta.recordingsDir !== '') return meta.recordingsDir
    } catch { /* 损坏时退回默认 */ }
  }
  return dir
}
