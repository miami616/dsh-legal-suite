/**
 * CallRecPage.tsx — 通话录音页（「技能与工具」里与小工具并列的一个 tab）。
 *
 * 数据完全来自本地已下载的录音文件：不登录、不联网也能看、能听、能转写、
 * 能提炼。云犀只作为「录音从哪来」的采集渠道，不参与本页运行。
 *
 * 新落盘的录音会自动进流水线（转写 → 提炼），页面只负责展示与兜底重跑。
 */
import React from 'react'
import { callrecApi } from './callrec-api.ts'
import type { CallDetail, CallRecording, CallRecStatus } from '../store/types.ts'

const POLL_MS = 3000
const LIST_REFRESH_MS = 6000

function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `${r} 秒`
}

/** 从可用字段里挑第一个非空的名字。 */
function whoOf(r: { contact?: string; fullNumber?: string; callerNo?: string }): string {
  for (const v of [r.contact, r.fullNumber, r.callerNo]) {
    if (typeof v === 'string' && v.trim() !== '') return v.trim()
  }
  return '未命名录音'
}

function fmtTime(t: string): string {
  const s = String(t ?? '')
  return s.length >= 16 ? s.slice(5, 16).replace('T', ' ') : s
}

/** 自绘音频播放器（原生控件太丑，且尺寸不可控）。 */
function AudioBar({ src, duration }: { src: string; duration: number }): React.ReactElement {
  const ref = React.useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = React.useState(false)
  const [cur, setCur] = React.useState(0)
  const [dur, setDur] = React.useState(duration || 0)

  React.useEffect(() => { setPlaying(false); setCur(0); setDur(duration || 0) }, [src, duration])

  const toggle = (): void => {
    const el = ref.current
    if (el === null) return
    if (el.paused) { void el.play(); setPlaying(true) } else { el.pause(); setPlaying(false) }
  }
  const [dragging, setDragging] = React.useState(false)
  const seekTo = (clientX: number, track: HTMLDivElement): void => {
    const el = ref.current
    if (el === null || !Number.isFinite(el.duration) || el.duration <= 0) return
    const rect = track.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    el.currentTime = ratio * el.duration
    setCur(el.currentTime)
  }
  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const track = e.currentTarget
    track.setPointerCapture(e.pointerId)
    setDragging(true)
    seekTo(e.clientX, track)
  }
  const onTrackMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    seekTo(e.clientX, e.currentTarget)
  }
  const onTrackUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    setDragging(false)
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* noop */ }
    // 拖完继续播放（原本在播或用户刚按下都续播）
    const el = ref.current
    if (el !== null) { void el.play().then(() => setPlaying(true)).catch(() => {}) }
  }
  const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0
  return (
    <div className="cr-player">
      <audio
        ref={ref}
        className="cr-audio"
        preload="metadata"
        src={src}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d) }}
        onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
        onEnded={() => setPlaying(false)}
      />
      <button className="cr-play" type="button" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
        {playing ? '❚❚' : '▶'}
      </button>
      <div
        className={`cr-track${dragging ? ' is-drag' : ''}`}
        onPointerDown={onTrackDown}
        onPointerMove={onTrackMove}
        onPointerUp={onTrackUp}
        onPointerCancel={onTrackUp}
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(cur)}
        tabIndex={0}
        onKeyDown={(e) => {
          const el = ref.current
          if (el === null) return
          if (e.key === 'ArrowRight') el.currentTime = Math.min(el.duration || dur, el.currentTime + 5)
          if (e.key === 'ArrowLeft') el.currentTime = Math.max(0, el.currentTime - 5)
        }}
      >
        <div className="cr-fill" style={{ width: `${pct}%` }} />
        <div className="cr-thumb" style={{ left: `${pct}%` }} />
      </div>
      <span className="cr-time">{fmtDuration(cur)} / {fmtDuration(dur)}</span>
    </div>
  )
}

export function CallRecPage(): React.ReactElement {
  const [status, setStatus] = React.useState<CallRecStatus | null>(null)
  const [list, setList] = React.useState<CallRecording[]>([])
  const [selected, setSelected] = React.useState('')
  const [detail, setDetail] = React.useState<CallDetail>({ id: '' })
  const [kindFilter, setKindFilter] = React.useState<'all' | 'call' | 'meeting'>('all')
  const [query, setQuery] = React.useState('')
  const [hits, setHits] = React.useState<Array<{ id: string; field: string; startTime: string; who: string; snippet: string }>>([])
  const [showCfg, setShowCfg] = React.useState(false)
  const [cfg, setCfg] = React.useState({ dir: '', url: '', model: '', key: '', keyMasked: '', prefer: 'local' })
  const [busy, setBusy] = React.useState('')
  const [error, setError] = React.useState('')
  const [note, setNote] = React.useState('')

  const flash = (t: string): void => {
    setNote(t)
    window.setTimeout(() => setNote(''), 2800)
  }

  const refresh = React.useCallback(async () => {
    try {
      const [s, l] = await Promise.all([callrecApi.status(), callrecApi.list()])
      setStatus(s)
      setList(l)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  React.useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { void refresh() }, LIST_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [refresh])

  // 详情随流水线推进自动刷新
  const poll = (id: string): void => {
    let n = 0
    const timer = window.setInterval(() => {
      n += 1
      void (async () => {
        try {
          const d = await callrecApi.detail(id)
          setDetail(d)
          if (d.asrStatus !== 'running' && d.sumStatus !== 'running') {
            window.clearInterval(timer)
            void refresh()
          }
        } catch { /* 继续轮询 */ }
        if (n > 200) window.clearInterval(timer)
      })()
    }, POLL_MS)
  }

  const openOne = async (id: string): Promise<void> => {
    setSelected(id)
    setError('')
    try {
      const d = await callrecApi.detail(id)
      setDetail(d)
      if (d.asrStatus === 'running' || d.sumStatus === 'running') poll(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const openCfg = async (): Promise<void> => {
    setError('')
    try {
      const c = await callrecApi.getConfig()
      setCfg({
        dir: c.recordingsDir, url: c.cloudUrl, model: c.cloudModel, key: '',
        keyMasked: c.cloudKeyMasked, prefer: c.asrPrefer ?? 'local',
      })
      setShowCfg(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const saveCfg = async (): Promise<void> => {
    setError('')
    try {
      await callrecApi.saveConfig({
        dir: cfg.dir, url: cfg.url, model: cfg.model, key: cfg.key, prefer: cfg.prefer,
      })
      setShowCfg(false)
      await refresh()
      flash('配置已保存')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const doRescan = async (): Promise<void> => {
    setError('')
    setBusy('scan')
    try {
      const r = await callrecApi.rescan()
      await refresh()
      flash(r.queued > 0 ? `扫描到 ${r.added} 条新录音，已自动开始识别` : `扫描完成，新增 ${r.added} 条`)
      if (r.queued > 0 && selected !== '') poll(selected)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const doTranscribe = async (id: string): Promise<void> => {
    setError('')
    setBusy('asr')
    try {
      await callrecApi.transcribe(id)
      flash('本地识别中（音频不出本机）')
      setDetail((prev) => ({ ...prev, asrStatus: 'running' }))
      poll(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const doYunxiAsr = async (id: string): Promise<void> => {
    setError('')
    setBusy('casr')
    try {
      await callrecApi.yunxiAsr(id)
      setDetail(await callrecApi.detail(id))
      await refresh()
      flash('云端转写完成（消耗云转写额度）')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const doCloudApiAsr = async (id: string): Promise<void> => {
    setError('')
    setBusy('cloudapi')
    try {
      await callrecApi.cloudAsr(id)
      setDetail(await callrecApi.detail(id))
      await refresh()
      flash('云端 API 转写完成')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const doSummary = async (id: string): Promise<void> => {
    setError('')
    setBusy('sum')
    try {
      await callrecApi.summary(id)
      flash('本地模型提炼中')
      setDetail((prev) => ({ ...prev, sumStatus: 'running' }))
      poll(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const toggleTodo = async (id: string, index: number, done: boolean): Promise<void> => {
    try {
      const r = await callrecApi.toggleTodo(id, index, done)
      setDetail((prev) => ({ ...prev, todos: r.todos }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const doTodosToTask = async (id: string): Promise<void> => {
    setError('')
    setBusy('task')
    try {
      const r = await callrecApi.todosToTask(id)
      flash(`已写入任务中心 ${r.created.length} 条`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const visible = React.useMemo(
    () => list.filter((r) => kindFilter === 'all' || (r.kind ?? 'other') === kindFilter),
    [list, kindFilter],
  )
  const cur = list.find((r) => r.id === selected)
  const asrRunning = detail.asrStatus === 'running'
  const sumRunning = detail.sumStatus === 'running'
  const pending = list.filter((r) => r.asr !== 'done').length

  return (
    <div className="cr-page" data-agentlex-callrec-root="1">
      <div className="cr-toolbar">
        <input
          className="cr-search"
          value={query}
          placeholder="搜索通话内容（逐字稿 / 纪要 / 待办）"
          onChange={(e) => {
            const q = e.target.value
            setQuery(q)
            if (q.trim() === '') { setHits([]); return }
            window.setTimeout(() => {
              void callrecApi.search(q.trim()).then((r) => setHits(r.items)).catch(() => {})
            }, 250)
          }}
        />
        <div className="cr-kinds">
          {([['all', '全部'], ['call', '通话'], ['meeting', '会议']] as const).map(([k, label]) => (
            <button
              key={k}
              className={`cr-kind${kindFilter === k ? ' is-on' : ''}`}
              onClick={() => setKindFilter(k)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        <span className="cr-stat">
          本地 <b>{visible.length}</b> 条{pending > 0 ? <> · 待识别 <b>{pending}</b> 条</> : null}
        </span>
        <span className="cr-grow" />
        <span className="cr-stat">
          {status?.asrProvider === 'dsh' ? 'DSH 本地识别' : '本机语音识别'}
        </span>
        <button className="cr-btn" onClick={() => void openCfg()}>设置</button>
        <button className="cr-btn" disabled={busy === 'scan'} onClick={() => void doRescan()}>
          {busy === 'scan' ? '扫描中…' : '扫描本地目录'}
        </button>
      </div>

      {showCfg && (
        <div className="cr-cfg">
          <div className="cr-cfg-grid">
            <label>录音目录</label>
            <input value={cfg.dir} onChange={(e) => setCfg({ ...cfg, dir: e.target.value })} placeholder="wav 所在文件夹" />
            <label>云端 ASR 地址</label>
            <input value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value })} placeholder="https://…/v1/audio/transcriptions" />
            <label>模型</label>
            <input value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })} placeholder="qwen3-asr-flash / whisper-1" />
            <label>首选来源</label>
            <select
              value={cfg.prefer}
              onChange={(e) => setCfg({ ...cfg, prefer: e.target.value })}
              style={{ height: 32, borderRadius: 8, border: '1px solid var(--cr-border)', background: 'var(--cr-bg-soft)', color: 'var(--cr-fg)', fontSize: 12.5, padding: '0 8px' }}
            >
              <option value="local">本地识别（免费、离线）</option>
              <option value="cloud">云端识别（更准、计费）</option>
            </select>
            <label>API Key</label>
            <input
              type="password"
              value={cfg.key}
              onChange={(e) => setCfg({ ...cfg, key: e.target.value })}
              placeholder={cfg.keyMasked === '' ? 'sk-…' : `已保存 ${cfg.keyMasked}（留空不改）`}
            />
          </div>
          <div className="cr-cfg-foot">
            <span className="cr-hint">Key 明文存在本机 cloud-asr.json（权限 600）</span>
            <span className="cr-grow" />
            <button className="cr-btn" onClick={() => setShowCfg(false)}>取消</button>
            <button className="cr-btn primary" onClick={() => void saveCfg()}>保存</button>
          </div>
        </div>
      )}

      {error !== '' && <div className="cr-err">{error}</div>}
      {note !== '' && <div className="cr-hint">{note}</div>}

      <div className="cr-cols">
        <div className="cr-list">
          {query.trim() !== '' && hits.map((h, i) => (
            <div key={`${h.id}-${i}`} className={`cr-row${h.id === selected ? ' is-on' : ''}`} onClick={() => void openOne(h.id)}>
              <div className="cr-row-main">
                <span className="cr-who">{h.who || '本地录音'}</span>
                <span className="cr-tag">{h.field}</span>
              </div>
              <div className="cr-row-sub"><span>{fmtTime(h.startTime)}</span></div>
              <div className="cr-snippet">{h.snippet}</div>
            </div>
          ))}
          {query.trim() !== '' && hits.length === 0 && <div className="cr-empty">没有命中「{query}」</div>}
          {query.trim() === '' && list.length === 0 && (
            <div className="cr-empty">
              本地还没有录音
              <br />
              采集脚本把 wav 落到目录后，点右上角「扫描本地目录」
            </div>
          )}
          {query.trim() === '' && visible.map((r) => (
            <div
              key={r.id}
              className={`cr-row${r.id === selected ? ' is-on' : ''}`}
              onClick={() => void openOne(r.id)}
            >
              <div className="cr-row-main">
                <span className="cr-who">{whoOf(r)}</span>
                {r.kind === 'meeting' && <span className="cr-tag">会议</span>}
                {r.callType !== '' && <span className="cr-tag">{r.callType}</span>}
                {r.asr === 'running' && <span className="cr-tag busy">识别中</span>}
                {r.asr === 'done' && r.hasSummary !== true && <span className="cr-tag ok">已转写</span>}
                {r.hasSummary === true && <span className="cr-tag ok">纪要</span>}
              </div>
              <div className="cr-row-sub">
                <span>{fmtTime(r.startTime)}</span>
                <span>{fmtDuration(r.duration)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="cr-detail">
          {cur === undefined
            ? <div className="cr-empty">左侧选一条录音<br />识别与纪要在本地完成，音频不会上传</div>
            : (
              <>
                <div className="cr-detail-head">
                  <div className="cr-detail-title">
                    <span className="cr-detail-name">{whoOf(cur)}</span>
                    {cur.callType !== '' && <span className="cr-tag">{cur.callType}</span>}
                  </div>
                  <div className="cr-detail-meta">
                    {cur.startTime} · {fmtDuration(cur.duration)} · {Math.round(cur.size / 1024)} KB
                  </div>
                </div>

                <div className="cr-player-box">
                  <AudioBar key={cur.id} src={callrecApi.audioUrl(cur.id)} duration={cur.duration} />
                </div>

                <div className="cr-actions">
                  <button className="cr-btn" disabled={asrRunning} onClick={() => void doTranscribe(cur.id)}>
                    {asrRunning ? '识别中…' : cur.asr === 'done' ? '重新转写' : '转写（本地）'}
                  </button>
                  {status?.cloudApiEnabled === true && (
                    <button className="cr-btn" disabled={busy === 'cloudapi' || asrRunning} onClick={() => void doCloudApiAsr(cur.id)}>
                      {busy === 'cloudapi' ? '识别中…' : '云端转写'}
                    </button>
                  )}
                  <button
                    className="cr-btn"
                    disabled={sumRunning || (detail.transcript ?? '') === ''}
                    onClick={() => void doSummary(cur.id)}
                  >
                    {sumRunning ? '提炼中…' : '重新提炼'}
                  </button>
                  {(detail.todos ?? []).some((t) => t.done !== true) && (
                    <button className="cr-btn" disabled={busy === 'task'} onClick={() => void doTodosToTask(cur.id)}>
                      待办转任务（{(detail.todos ?? []).filter((t) => t.done !== true).length}）
                    </button>
                  )}
                </div>

                {(detail.asrStatus === 'failed' || detail.sumStatus === 'failed') && detail.error !== undefined && detail.error !== '' && (
                  <div className="cr-err">{detail.error}</div>
                )}

                {(detail.summary ?? '') !== '' && (
                  <>
                    <div className="cr-sec-title">
                      重点纪要{detail.summarySource !== undefined && <span className="cr-src">{detail.summarySource}</span>}
                    </div>
                    <div className="cr-text">{detail.summary}</div>
                  </>
                )}
                {(detail.todos ?? []).length > 0 && (
                  <>
                    <div className="cr-sec-title">
                      待办
                      <span className="cr-src">
                        {(detail.todos ?? []).filter((t) => t.done === true).length}/{(detail.todos ?? []).length}
                      </span>
                    </div>
                    <ul className="cr-todos">
                      {(detail.todos ?? []).map((t, i) => (
                        <li key={i} className={t.done === true ? 'is-done' : ''}>
                          <button
                            type="button"
                            className={`cr-check${t.done === true ? ' is-done' : ''}`}
                            aria-label={t.done === true ? '标记为未完成' : '标记为已完成'}
                            aria-pressed={t.done === true}
                            onClick={() => void toggleTodo(cur.id, i, t.done !== true)}
                          >
                            {t.done === true ? '✓' : ''}
                          </button>
                          <span className="cr-todo-text">{t.text}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {(detail.transcript ?? '') !== '' && (
                  <>
                    <div className="cr-sec-title">
                      逐字稿{detail.asrSource !== undefined && <span className="cr-src">{detail.asrSource}</span>}
                    </div>
                    <div className="cr-text">{detail.transcript}</div>
                  </>
                )}
                {asrRunning && <div className="cr-hint" style={{ marginTop: 10 }}>本地语音识别中，长录音需要几分钟…</div>}
                {sumRunning && <div className="cr-hint" style={{ marginTop: 10 }}>本地模型提炼中…</div>}
              </>
            )}
        </div>
      </div>
    </div>
  )
}
