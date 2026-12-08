import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { AlertCircle, ArchiveRestore, ArrowLeft, BriefcaseBusiness, Check, Clock3, Cloud, CloudDownload, Copy, Download, FileText, HardDrive, ListChecks, ListTodo, LoaderCircle, NotebookText, Pencil, Play, RotateCcw, Trash2 } from 'lucide-react'
import type { CallDetail, CallRecStatus, CallRecording } from '../store/types.ts'
import { AudioPlayer } from './AudioPlayer.tsx'
import { callrecApi } from './callrec-api.ts'
import { SourceBadge } from './CallRecList.tsx'
import { CallRecMindMap } from './CallRecMindMap.tsx'
import { formatBytes, formatDuration, formatFullTime, recordingKindLabel, whoOf } from './callrec-utils.ts'

export type DetailTab = 'summary' | 'transcript' | 'todos'

interface CallRecDetailProps {
  recording?: CallRecording
  detail: CallDetail
  detailLoading: boolean
  status: CallRecStatus | null
  activeTab: DetailTab
  manageMode: boolean
  busy: string
  onBack: () => void
  onTabChange: (tab: DetailTab) => void
  onTranscribe: (id: string) => void
  onCloudAsr: (id: string) => void
  onSummary: (id: string) => void
  onViaimRefresh: (id: string) => void
  onExtractTodos: (id: string) => void
  onToggleTodo: (id: string, index: number, done: boolean) => void
  onTodosToTask: (id: string) => void
  onCopy: (text: string, label: string) => void
  onEdit: (recording: CallRecording) => void
  onExport: (ids: string[]) => void
  onDelete: (recording: CallRecording) => void
  onRestore: (id: string) => void
}

function ProcessingState({ type, elapsed }: { type: 'transcript' | 'summary'; elapsed: string }): React.ReactElement {
  const transcript = type === 'transcript'
  return (
    <div className="cr-processing" role="status">
      <span className="cr-processing-icon"><LoaderCircle className="cr-spin" size={22} /></span>
      <div><h3>{transcript ? '正在转写录音' : '正在整理重点纪要'}</h3><p>{transcript ? '长录音需要一些时间，可离开本页，处理会在后台继续。' : '正在提取沟通结论与后续事项，请稍候。'}</p></div>
      {elapsed !== '' && <span className="cr-processing-time">{elapsed}</span>}
    </div>
  )
}

export function CallRecDetail(props: CallRecDetailProps): React.ReactElement {
  const {
    recording: current, detail, detailLoading, status, activeTab, manageMode, busy,
    onBack, onTabChange, onTranscribe, onCloudAsr, onSummary, onViaimRefresh, onExtractTodos, onToggleTodo, onTodosToTask,
    onCopy, onEdit, onExport, onDelete, onRestore,
  } = props
  const [, setClockTick] = React.useState(0)
  const [summaryView, setSummaryView] = React.useState<'report' | 'mind' | 'realtime'>('report')
  const [transcriptLang, setTranscriptLang] = React.useState<'source' | 'target'>('source')
  const fresh = current !== undefined && detail.id === current.id
  const asrRunning = current?.asr === 'running' || (fresh && detail.asrStatus === 'running')
  const sumRunning = fresh && detail.sumStatus === 'running'
  const transcript = fresh ? (detail.transcript ?? '') : ''
  const summary = fresh ? (detail.summary ?? '') : ''
  const todos = fresh ? (detail.todos ?? []) : []

  React.useEffect(() => {
    if (!asrRunning && !sumRunning) return
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [asrRunning, sumRunning])

  if (current === undefined) {
    return (
      <section className="cr-detail-panel" aria-label="录音详情">
        <div className="cr-detail-placeholder">
          <span className="cr-placeholder-visual" aria-hidden="true"><span /><span /><span /><span /><span /></span>
          <h2>选择一段录音</h2>
          <p>播放原始音频，查看逐字稿、重点纪要与后续待办。</p>
          <div className="cr-placeholder-features"><span><Play size={14} />流畅播放</span><span><FileText size={14} />内容检索</span><span><ListChecks size={14} />待办转任务</span></div>
        </div>
      </section>
    )
  }

  const startedAt = fresh && detail.updatedAt !== undefined ? new Date(detail.updatedAt).getTime() : Number.NaN
  const elapsed = asrRunning && Number.isFinite(startedAt) ? `已用 ${formatDuration((Date.now() - startedAt) / 1000)}` : ''
  const pendingTodos = todos.filter((todo) => todo.done !== true).length
  // 讯飞多视图：报告 / 思维导图 / 实时摘要，有几种就显示几种切换
  // 多视图：讯飞云端生成或本地模型生成，结构一致，同一套切换渲染
  const views = fresh ? (detail.views ?? detail.viaimViews) : undefined
  const viewOptions: Array<{ key: 'report' | 'mind' | 'realtime'; label: string }> = []
  if ((views?.report ?? '') !== '') viewOptions.push({ key: 'report', label: '报告' })
  if ((views?.mind ?? '') !== '') viewOptions.push({ key: 'mind', label: '思维导图' })
  if ((views?.realtime ?? []).length > 0) viewOptions.push({ key: 'realtime', label: '实时摘要' })
  const activeView = viewOptions.find((v) => v.key === summaryView)?.key ?? viewOptions[0]?.key
  const translation = (views?.translation ?? '').trim()
  const shownTranscript = transcriptLang === 'target' && translation !== '' ? translation : transcript
  const activeViewText = activeView === 'realtime'
    ? (views?.realtime ?? []).map((t) => `${t.title === '' ? '' : t.title + '\n'}${t.content}`).join('\n\n')
    : activeView === 'mind' ? (views?.mind ?? '') : activeView === 'report' ? (views?.report ?? '') : ''
  const tabs: Array<{ id: DetailTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'summary', label: '重点纪要', icon: <NotebookText size={16} /> },
    { id: 'transcript', label: '逐字稿', icon: <FileText size={16} /> },
    { id: 'todos', label: '待办事项', icon: <ListTodo size={16} />, count: todos.length },
  ]
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    onTabChange(tabs[next].id)
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    buttons?.[next]?.focus()
  }

  return (
    <section className="cr-detail-panel" aria-label={`${whoOf(current)}详情`}>
      <div className="cr-detail-scroll">
        <header className="cr-detail-head">
          <button type="button" className="cr-back-button" onClick={onBack}><ArrowLeft size={18} />返回录音列表</button>
          <div className="cr-detail-eyebrow">
            <span>{recordingKindLabel(current)}</span><SourceBadge source={current.source} />
            {current.callType !== '' && <span>{current.callType}</span>}
            {current.missing === true && <span className="cr-status is-warning">文件缺失</span>}
          </div>
          <div className="cr-detail-title-row">
            <div className="cr-detail-title-wrap">
              <h2>{whoOf(current)}</h2>
              <div className="cr-detail-meta">
                <span><Clock3 size={14} />{formatFullTime(current.startTime)}</span>
                <span>{formatDuration(current.duration)}</span><span>{formatBytes(current.size)}</span>
              </div>
            </div>
            <div className="cr-detail-actions">
              {current.deleted === true
                ? <button type="button" className="cr-button is-primary" onClick={() => onRestore(current.id)}><ArchiveRestore size={16} />恢复录音</button>
                : <>
                    <button type="button" className="cr-button is-quiet" onClick={() => onEdit(current)}><Pencil size={16} /><span>编辑</span></button>
                    <button type="button" className="cr-icon-button" onClick={() => onExport([current.id])} disabled={busy === 'export'} aria-label="导出本条录音" title="导出本条"><Download size={17} /></button>
                    {manageMode && <button type="button" className="cr-icon-button is-danger" onClick={() => onDelete(current)} aria-label="移入回收站" title="移入回收站"><Trash2 size={17} /></button>}
                  </>}
            </div>
          </div>
          {(current.caseName !== undefined && current.caseName !== '' || current.note !== undefined && current.note !== '') && (
            <div className="cr-detail-context">
              {current.caseName !== undefined && current.caseName !== '' && <span><BriefcaseBusiness size={14} />{current.caseName}</span>}
              {current.note !== undefined && current.note !== '' && <span>{current.note}</span>}
            </div>
          )}
        </header>

        <div className="cr-player-card">
          <AudioPlayer key={current.id} src={callrecApi.audioUrl(current.id)} duration={current.duration} disabled={current.missing === true} />
        </div>

        {(asrRunning || sumRunning) && (
          <div className="cr-pipeline-line" role="status">
            <LoaderCircle className="cr-spin" size={14} />
            <span>{asrRunning ? `正在转写${elapsed === '' ? '' : ` · ${elapsed}`}` : '正在提炼纪要'}</span>
            <span>后台处理，可继续浏览其他录音</span>
          </div>
        )}
        {fresh && (detail.asrStatus === 'failed' || detail.sumStatus === 'failed') && detail.error !== undefined && detail.error !== '' && (
          <div className="cr-inline-alert is-error" role="alert"><AlertCircle size={17} /><div><strong>处理未完成</strong><p>{detail.error}</p></div></div>
        )}

        <div className="cr-detail-tabs" role="tablist" aria-label="录音内容">
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`cr-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls="cr-content-panel"
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={activeTab === tab.id ? 'is-active' : ''}
              onClick={() => onTabChange(tab.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {tab.icon}<span>{tab.label}</span>{tab.count !== undefined && tab.count > 0 && <em>{tab.count}</em>}
            </button>
          ))}
          {detailLoading && <LoaderCircle className="cr-spin cr-tab-loading" size={15} aria-label="正在读取详情" />}
        </div>

        <div className="cr-tab-body" role="tabpanel" id="cr-content-panel" aria-labelledby={`cr-tab-${activeTab}`}>
          {!fresh ? (
            <div className="cr-content-loading"><LoaderCircle className="cr-spin" size={22} /><span>正在读取录音内容…</span></div>
          ) : activeTab === 'summary' ? (
            <>
              <div className="cr-content-toolbar">
                <div><h3>沟通要点</h3><p>{detail.summarySource !== undefined && detail.summarySource !== '' ? `由 ${detail.summarySource} 整理` : '结论、关键事实与后续安排'}</p></div>
                <div className="cr-content-actions">
                  {(activeViewText !== '' || summary !== '') && <button type="button" className="cr-button is-quiet" onClick={() => onCopy(activeViewText !== '' ? activeViewText : summary, '纪要')}><Copy size={15} />复制</button>}
                  {current.source === 'viaim' && (
                    <button type="button" className="cr-button" disabled={busy === 'viaim-refresh'} onClick={() => onViaimRefresh(current.id)} title="采用讯飞云端已整理好的报告/思维导图/实时摘要">
                      {busy === 'viaim-refresh' ? <LoaderCircle className="cr-spin" size={15} /> : <CloudDownload size={15} />}
                      {busy === 'viaim-refresh' ? '拉取中' : detail.summarySource === 'viaim · 讯飞' ? '更新讯飞纪要' : '拉取讯飞纪要'}
                    </button>
                  )}
                  <button type="button" className="cr-button" disabled={sumRunning || transcript.trim() === ''} onClick={() => onSummary(current.id)}><RotateCcw size={15} />{summary === '' ? '生成纪要' : '重新提炼'}</button>
                </div>
              </div>
              {viewOptions.length > 1 && (
                <div className="cr-view-switch" role="group" aria-label="纪要视图">
                  {viewOptions.map((v) => (
                    <button key={v.key} type="button" className={activeView === v.key ? 'is-active' : ''} aria-pressed={activeView === v.key} onClick={() => setSummaryView(v.key)}>{v.label}</button>
                  ))}
                </div>
              )}
              {sumRunning && summary === '' && viewOptions.length === 0 ? <ProcessingState type="summary" elapsed="" /> : viewOptions.length > 0 ? (
                activeView === 'realtime' ? (
                  <div className="cr-realtime">
                    {(views?.realtime ?? []).map((topic, i) => (
                      <section className={`cr-rt cr-rt-${i % 3}`} key={i}>
                        <span className="cr-rt-chip">{topic.title === '' ? `议题 ${i + 1}` : topic.title}</span>
                        {topic.startMs !== undefined && (
                          <span className="cr-rt-time">{formatDuration(topic.startMs / 1000)}{topic.endMs !== undefined ? ` – ${formatDuration(topic.endMs / 1000)}` : ''}</span>
                        )}
                        <div className="cr-rt-card">
                          <div className="cr-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>{topic.content}</ReactMarkdown></div>
                        </div>
                      </section>
                    ))}
                  </div>
                ) : activeView === 'mind' ? (
                  <CallRecMindMap markdown={views?.mind ?? ''} />
                ) : (
                  <article className="cr-document cr-summary-document cr-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>{activeViewText}</ReactMarkdown></article>
                )
              ) : summary !== '' ? (
                <article className="cr-document cr-summary-document cr-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>{summary}</ReactMarkdown></article>
              ) : (
                <div className="cr-content-empty"><NotebookText size={28} /><h3>{transcript.trim() === '' ? '还没有可提炼的内容' : '还没有重点纪要'}</h3><p>{transcript.trim() === '' ? '先完成逐字稿转写，再提炼沟通要点与待办。' : '从逐字稿中整理结论、关键事实和后续事项。'}</p>{transcript.trim() === '' ? <button type="button" className="cr-button" onClick={() => onTabChange('transcript')}>前往逐字稿</button> : <button type="button" className="cr-button is-primary" onClick={() => onSummary(current.id)}>生成重点纪要</button>}</div>
              )}
            </>
          ) : activeTab === 'transcript' ? (
            <>
              <div className="cr-content-toolbar">
                <div><h3>完整逐字稿</h3><p>{detail.asrSource !== undefined && detail.asrSource !== '' ? detail.asrSource : transcript !== '' ? `${transcript.length} 字` : '保留原始沟通内容'}</p></div>
                <div className="cr-content-actions">
                  {translation !== '' && (
                    <span className="cr-transcript-lang" role="group" aria-label="逐字稿语言">
                      <button type="button" className={transcriptLang === 'source' ? 'is-active' : ''} aria-pressed={transcriptLang === 'source'} onClick={() => setTranscriptLang('source')}>原文</button>
                      <button type="button" className={transcriptLang === 'target' ? 'is-active' : ''} aria-pressed={transcriptLang === 'target'} onClick={() => setTranscriptLang('target')}>译文</button>
                    </span>
                  )}
                  {(transcript !== '' || translation !== '') && <button type="button" className="cr-button is-quiet" onClick={() => onCopy(shownTranscript, transcriptLang === 'target' ? '译文' : '逐字稿')}><Copy size={15} />复制</button>}
                  <button type="button" className="cr-button" disabled={asrRunning || current.missing === true} onClick={() => onTranscribe(current.id)}><HardDrive size={15} />{asrRunning ? '本地转写中' : transcript === '' ? '本地转写' : '重新转写'}</button>
                  {status?.cloudApiEnabled === true && <button type="button" className="cr-button" disabled={busy === 'cloudapi' || asrRunning || current.missing === true} onClick={() => onCloudAsr(current.id)}><Cloud size={15} />{busy === 'cloudapi' ? '云端转写中' : '云端转写'}</button>}
                </div>
              </div>
              {asrRunning && transcript === '' ? <ProcessingState type="transcript" elapsed={elapsed} /> : shownTranscript !== '' ? (
                <article className="cr-document cr-transcript-document">{shownTranscript}</article>
              ) : (
                <div className="cr-content-empty"><FileText size={28} /><h3>还没有逐字稿</h3><p>本地转写不会上传音频；如已配置云端识别，也可选择云端转写。</p><button type="button" className="cr-button is-primary" disabled={current.missing === true} onClick={() => onTranscribe(current.id)}><HardDrive size={15} />开始本地转写</button></div>
              )}
            </>
          ) : (
            <>
              <div className="cr-content-toolbar">
                <div><h3>后续待办</h3><p>{todos.length === 0 ? '从纪要中提取需要跟进的事项' : `已完成 ${todos.length - pendingTodos} 项，待完成 ${pendingTodos} 项`}</p></div>
                {pendingTodos > 0 && <button type="button" className="cr-button is-primary" disabled={busy === 'task'} onClick={() => onTodosToTask(current.id)}><ListChecks size={15} />{busy === 'task' ? '正在写入' : `转入任务中心（${pendingTodos}）`}</button>}
              </div>
              {todos.length > 0 ? (
                <ul className="cr-todo-list">
                  {todos.map((todo, index) => (
                    <li key={`${index}-${todo.text}`} className={todo.done === true ? 'is-done' : ''}>
                      <button type="button" className="cr-todo-check" aria-label={todo.done === true ? `将“${todo.text}”标为未完成` : `完成“${todo.text}”`} aria-pressed={todo.done === true} onClick={() => onToggleTodo(current.id, index, todo.done !== true)}>{todo.done === true && <Check size={15} />}</button>
                      <span>{todo.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="cr-content-empty">
                  <ListTodo size={28} />
                  <h3>没有待办事项</h3>
                  <p>
                    {summary === '' && transcript.trim() === ''
                      ? '先完成转写与纪要，需要跟进的事项会自动汇总到这里。'
                      : detail.todosSource === 'viaim'
                        ? '讯飞这次没有给出待办。可以让我从纪要正文里再提取一遍。'
                        : '可以从纪要正文里提取「我方需要做的事」。'}
                  </p>
                  {(summary !== '' || activeViewText !== '') && (
                    <button type="button" className="cr-button is-primary" disabled={busy === 'todos'} onClick={() => onExtractTodos(current.id)}>
                      {busy === 'todos' ? <LoaderCircle className="cr-spin" size={15} /> : <ListTodo size={15} />}
                      {busy === 'todos' ? '正在提取' : '从纪要中提取待办'}
                    </button>
                  )}
                  {summary === '' && activeViewText === '' && (
                    <button type="button" className="cr-button" onClick={() => onTabChange('summary')}>前往生成纪要</button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <footer className="cr-detail-foot"><HardDrive size={13} />音频归档在本机；识别与纪要来源见各分区标注。</footer>
      </div>
    </section>
  )
}
