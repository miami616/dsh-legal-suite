import React from 'react'
import { AudioLines, Check, ChevronRight, FileText, FolderSearch, Inbox, ListTodo, LoaderCircle, Phone, RotateCcw, SearchX, Trash2, UsersRound } from 'lucide-react'
import type { CallRecording } from '../store/types.ts'
import type { CallRecSearchHit } from '../search.ts'
import { SOURCE_LABEL, formatDuration, formatListTime, groupLabelOf, recordingKindLabel, whoOf } from './callrec-utils.ts'

export function SourceBadge({ source }: { source?: CallRecording['source'] }): React.ReactElement | null {
  if (source === undefined || SOURCE_LABEL[source] === undefined) return null
  return <span className={`cr-source cr-source-${source}`}>{SOURCE_LABEL[source]}</span>
}

interface RecordingRowProps {
  recording: CallRecording
  selected: boolean
  manageMode: boolean
  checked: boolean
  onToggleSelect: (id: string) => void
  onOpen: (id: string) => void
  hit?: CallRecSearchHit
}

function RecordingRow({ recording, selected, manageMode, checked, onToggleSelect, onOpen, hit }: RecordingRowProps): React.ReactElement {
  const name = whoOf(recording)
  const secondary = recording.note?.trim() || recording.caseName?.trim() || ''
  return (
    <article className={`cr-row${selected ? ' is-selected' : ''}${recording.deleted === true ? ' is-deleted' : ''}`}>
      {manageMode && (
        <label className="cr-row-check" title={checked ? '取消选择' : '选择录音'}>
          <input type="checkbox" checked={checked} onChange={() => onToggleSelect(recording.id)} aria-label={`选择 ${name}`} />
          <span aria-hidden="true">{checked && <Check size={13} />}</span>
        </label>
      )}
      <button type="button" className="cr-row-open" onClick={() => onOpen(recording.id)} aria-current={selected ? 'true' : undefined} aria-label={`打开${name}，${formatDuration(recording.duration)}`}>
        <span className={`cr-row-symbol${recording.kind === 'meeting' ? ' is-meeting' : ''}`} aria-hidden="true">
          {recording.kind === 'meeting' ? <UsersRound size={18} /> : recording.kind === 'other' ? <AudioLines size={18} /> : <Phone size={18} />}
        </span>
        <span className="cr-row-content">
          <span className="cr-row-title-line">
            <strong>{name}</strong>
            <SourceBadge source={recording.source} />
          </span>
          <span className="cr-row-meta">
            <span>{formatListTime(recording.startTime)}</span>
            {recording.callType !== '' && <span>{recording.callType}</span>}
            <span>{recordingKindLabel(recording)}</span>
          </span>
          {hit !== undefined
            ? <span className="cr-row-snippet"><em>{hit.field}</em>{hit.snippet}</span>
            : secondary !== '' && <span className="cr-row-note">{secondary}</span>}
          <span className="cr-row-flags">
            {recording.missing === true && <span className="cr-status is-warning">文件缺失</span>}
            {recording.asr === 'running' && <span className="cr-status is-running"><LoaderCircle className="cr-spin" size={11} />识别中</span>}
            {recording.asr === 'failed' && <span className="cr-status is-warning">转写失败</span>}
            {recording.hasSummary === true && <span className="cr-status is-done"><FileText size={11} />纪要</span>}
            {(recording.todoCount ?? 0) > 0 && <span className="cr-status"><ListTodo size={11} />{recording.todoCount} 项待办</span>}
          </span>
        </span>
        <span className="cr-row-tail"><time>{formatDuration(recording.duration)}</time><ChevronRight size={15} aria-hidden="true" /></span>
      </button>
    </article>
  )
}

interface CallRecListProps {
  records: CallRecording[]
  libraryEmpty: boolean
  selectedId: string
  manageMode: boolean
  selectedIds: string[]
  shownCount: number
  query: string
  hits: CallRecSearchHit[]
  searching: boolean
  trashMode: boolean
  onToggleSelect: (id: string) => void
  onOpen: (id: string) => void
  onMore: () => void
  onSync: () => void
  onScan: () => void
  onClearFilters: () => void
  onLeaveTrash: () => void
}

export function CallRecList(props: CallRecListProps): React.ReactElement {
  const {
    records, libraryEmpty, selectedId, manageMode, selectedIds, shownCount, query, hits, searching,
    trashMode, onToggleSelect, onOpen, onMore, onSync, onScan, onClearFilters, onLeaveTrash,
  } = props
  const byId = React.useMemo(() => new Map(records.map((record) => [record.id, record])), [records])
  const pageRows = records.slice(0, shownCount)
  const groups: Array<{ label: string; rows: CallRecording[] }> = []
  for (const record of pageRows) {
    const label = groupLabelOf(record.startTime)
    const last = groups[groups.length - 1]
    if (last?.label === label) last.rows.push(record)
    else groups.push({ label, rows: [record] })
  }
  const searchHits = hits.filter((hit) => byId.has(hit.id))

  if (query.trim() !== '') {
    return (
      <div className="cr-list-scroll" aria-busy={searching}>
        <div className="cr-result-summary">{searching ? '正在搜索全部录音…' : `找到 ${searchHits.length} 条相关录音`}</div>
        {searching && <div className="cr-list-skeleton" aria-label="搜索中"><span /><span /><span /></div>}
        {!searching && searchHits.map((hit) => {
          const record = byId.get(hit.id)
          return record === undefined ? null : <RecordingRow key={hit.id} recording={record} selected={hit.id === selectedId} manageMode={manageMode} checked={selectedIds.includes(hit.id)} onToggleSelect={onToggleSelect} onOpen={onOpen} hit={hit} />
        })}
        {!searching && searchHits.length === 0 && (
          <div className="cr-empty-state"><SearchX size={30} /><h3>没有找到相关录音</h3><p>可搜索联系人、号码、备注、案件、逐字稿、纪要与待办。</p></div>
        )}
      </div>
    )
  }

  if (records.length === 0) {
    return (
      <div className="cr-list-scroll">
        <div className="cr-empty-state">
          {trashMode ? <Trash2 size={30} /> : libraryEmpty ? <Inbox size={30} /> : <FolderSearch size={30} />}
          <h3>{trashMode ? '回收站是空的' : libraryEmpty ? '开始整理第一段录音' : '当前筛选下没有录音'}</h3>
          <p>{trashMode ? '移入回收站的录音会保留在这里，可随时恢复。' : libraryEmpty ? '同步讯飞耳机，或扫描已保存到本机的音频文件。' : '试试清除来源与状态筛选，或换一个录音类型。'}</p>
          <div className="cr-empty-actions">
            {trashMode
              ? <button type="button" className="cr-button" onClick={onLeaveTrash}><RotateCcw size={16} />返回录音库</button>
              : libraryEmpty
                ? <><button type="button" className="cr-button is-primary" onClick={onSync}>同步讯飞</button><button type="button" className="cr-button" onClick={onScan}>扫描本地目录</button></>
                : <button type="button" className="cr-button" onClick={onClearFilters}>清除筛选</button>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cr-list-scroll">
      {groups.map((group) => (
        <section className="cr-list-group" key={group.label} aria-label={group.label}>
          <header className="cr-group-head"><span>{group.label}</span><span>{group.rows.length}</span></header>
          {group.rows.map((record) => (
            <RecordingRow key={record.id} recording={record} selected={record.id === selectedId} manageMode={manageMode} checked={selectedIds.includes(record.id)} onToggleSelect={onToggleSelect} onOpen={onOpen} />
          ))}
        </section>
      ))}
      {records.length > shownCount && (
        <div className="cr-more-wrap"><button type="button" className="cr-more" onClick={onMore}>再显示 60 条<span>还有 {records.length - shownCount} 条</span></button></div>
      )}
    </div>
  )
}
