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
function whoOf(r: { title?: string; contact?: string; fullNumber?: string; callerNo?: string }): string {
  for (const v of [r.title, r.contact, r.fullNumber, r.callerNo]) {
    if (typeof v === 'string' && v.trim() !== '') return v.trim()
  }
  return '未命名录音'
}

/**
 * 录音来源 → 中文徽章。新增渠道时在这里补一行即可，UI 其它地方不用动。
 * 渠道可能重叠：同一条通话既可能是云犀网侧录的，也可能是耳机自己录的。
 */
const SOURCE_LABEL: Record<string, string> = {
  yunxi: '云犀',
  viaim: '耳机',
  icloud: '语音备忘录',
  auday: 'Auday',
  local: '本地',
}

function SourceBadge({ source }: { source?: string }): React.ReactElement | null {
  const label = source === undefined ? undefined : SOURCE_LABEL[source]
  if (label === undefined) return null
  return <span className={`cr-src cr-src-${source}`}>{label}</span>
}

function fmtTime(t: string): string {
  const s = String(t ?? '')
  return s.length >= 16 ? s.slice(5, 16).replace('T', ' ') : s
}

/**
 * 列表分组标签：今天 / 昨天 / 本周 / 年月。
 * 几百条录音平铺着看没法定位，按时间分堆才扫得动。
 */
function groupLabelOf(startTime: string): string {
  const d = new Date(String(startTime ?? '').replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return '未知时间'
  const midnight = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((midnight(new Date()) - midnight(d)) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return '本周'
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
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
  /** 列表分批渲染：几百条一次性铺出来会卡，先给 60 条。 */
  const [shownCount, setShownCount] = React.useState(60)
  /** 讯飞登录：CLI 无 refresh，token 几十分钟就失效，登录入口必须放在界面里 */
  const [viaimLoggedIn, setViaimLoggedIn] = React.useState<boolean | null>(null)
  const [loginPhone, setLoginPhone] = React.useState<string>(() => {
    try { return window.localStorage.getItem('viaim-login-phone') ?? '' } catch { return '' }
  })
  const [loginCode, setLoginCode] = React.useState('')
  const [loginBusy, setLoginBusy] = React.useState<'' | 'sms' | 'verify'>('')
  const [error, setError] = React.useState('')
  const [note, setNote] = React.useState('')
  const [manageMode, setManageMode] = React.useState(false)
  const [trashMode, setTrashMode] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [edit, setEdit] = React.useState<{ id: string; title: string; contact: string; note: string; caseId: string; caseName: string } | null>(null)
  const [caseOptions, setCaseOptions] = React.useState<Array<{ id: string; name: string; kind: string }>>([])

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

  /** 查一次讯飞登录态；失败就当未登录，不要停在「不知道」。 */
  const refreshViaimLogin = async (): Promise<void> => {
    try {
      const r = await callrecApi.viaimLogin({ step: 'status' })
      setViaimLoggedIn(r.loggedIn === true)
    } catch {
      setViaimLoggedIn(false)
    }
  }

  const doSendLoginSms = async (): Promise<void> => {
    setError('')
    setLoginBusy('sms')
    try {
      await callrecApi.viaimLogin({ step: 'sms', phone: loginPhone.trim() })
      try { window.localStorage.setItem('viaim-login-phone', loginPhone.trim()) } catch { /* 隐私模式下写不了 */ }
      flash('验证码已发出，收到后填进来')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setLoginBusy('') }
  }

  const doVerifyLogin = async (): Promise<void> => {
    setError('')
    setLoginBusy('verify')
    try {
      await callrecApi.viaimLogin({ step: 'verify', phone: loginPhone.trim(), code: loginCode.trim() })
      setLoginCode('')
      setViaimLoggedIn(true)
      flash('讯飞已登录')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setLoginBusy('') }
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

  /** 一键同步讯飞耳机录音。不做定时轮询，用户想拉就点一下。 */
  const doViaimSync = async (): Promise<void> => {
    setError('')
    setBusy('viaim')
    try {
      const r = await callrecApi.viaimSync({ limit: 20 })
      await refresh()
      if (r.ok !== true) {
        setError(r.error ?? '同步失败')
        if ((r.error ?? '').includes('未登录')) {
          setShowCfg(true)
          void refreshViaimLogin()
        }
        return
      }
      const parts = [`新增 ${r.ingested} 条`]
      if (r.skipped > 0) parts.push(`已存在 ${r.skipped}`)
      if (r.failed > 0) parts.push(`失败 ${r.failed}`)
      flash(`讯飞同步完成：${parts.join('，')}`)
      if (r.ingested > 0) void poll(selected)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy('') }
  }

  const toggleSelect = (id: string): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const openEdit = async (r: CallRecording): Promise<void> => {
    setEdit({ id: r.id, title: r.title ?? '', contact: r.contact ?? '', note: r.note ?? '', caseId: r.caseId ?? '', caseName: r.caseName ?? '' })
    if (caseOptions.length === 0) {
      try { setCaseOptions(await callrecApi.cases()) } catch { /* 案件列表取不到就先不选 */ }
    }
  }

  const saveEdit = async (): Promise<void> => {
    if (edit === null) return
    const picked = caseOptions.find((c) => c.id === edit.caseId)
    try {
      await callrecApi.update(edit.id, {
        title: edit.title, contact: edit.contact, note: edit.note, caseId: edit.caseId,
        caseName: edit.caseId === '' ? '' : (picked?.name ?? edit.caseName),
      })
      setEdit(null)
      await refresh()
      flash('已保存')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const doDelete = async (id: string): Promise<void> => {
    setError('')
    try {
      await callrecApi.deleteOne(id)
      setSelectedIds((prev) => prev.filter((x) => x !== id))
      setEdit(null)
      await refresh()
      flash('已移入回收站（可随时恢复）')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  const doRestore = async (id: string): Promise<void> => {
    setError('')
    try {
      await callrecApi.restore(id)
      await refresh()
      flash('已恢复到录音库')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  const doExport = async (ids: string[]): Promise<void> => {
    setError('')
    if (ids.length === 0) { flash('先勾选要导出的录音'); return }
    setBusy('export')
    try {
      const r = await callrecApi.exportIds(ids)
      flash(`已导出 ${r.count} 条到 ${r.dir}`)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy('') }
  }

  const doRepair = async (): Promise<void> => {
    setError('')
    setBusy('repair')
    try {
      const r = await callrecApi.repair(false)
      await refresh()
      const parts = [`改名 ${r.renamed} 条`, `恢复 ${r.recovered} 条`]
      if (r.duplicates > 0) parts.push(`去重 ${r.duplicates} 条`)
      if (r.unrecognized > 0) parts.push(`未识别 ${r.unrecognized} 条（原地保留）`)
      if (r.missing > 0) parts.push(`文件缺失 ${r.missing} 条`)
      flash(`库整理完成：${parts.join('，')}`)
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
    () => list.filter((r) => {
      const deleted = r.deleted === true
      if (trashMode !== deleted) return false
      return kindFilter === 'all' || (r.kind ?? 'other') === kindFilter
    }),
    [list, kindFilter, trashMode],
  )
  const cur = list.find((r) => r.id === selected)
  // 换过滤条件就回到第一批，否则会停在「已展开 300 条」的状态
  React.useEffect(() => { setShownCount(60) }, [kindFilter, trashMode, query])
  const pageRows = visible.slice(0, shownCount)
  const groups: Array<{ label: string; rows: CallRecording[] }> = []
  for (const r of pageRows) {
    const label = groupLabelOf(r.startTime)
    const last = groups[groups.length - 1]
    if (last !== undefined && last.label === label) last.rows.push(r)
    else groups.push({ label, rows: [r] })
  }
  const asrRunning = detail.asrStatus === 'running'
  const sumRunning = detail.sumStatus === 'running'
  // 识别中每秒刷新一次已用时，长音频不会「点了没反应」
  const [, setTick] = React.useState(0)
  React.useEffect(() => {
    if (!asrRunning && !sumRunning) return
    const t = window.setInterval(() => setTick((x) => x + 1), 1000)
    return () => window.clearInterval(t)
  }, [asrRunning, sumRunning])
  const elapsedSec = ((): number => {
    if (!asrRunning || detail.updatedAt === undefined) return 0
    const started = new Date(detail.updatedAt).getTime()
    return Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : 0
  })()
  const pending = list.filter((r) => r.asr !== 'done').length
  // 旧宿主没有 missing 字段：「整理库」依赖新 host，未重启前禁用，避免旧逻辑误移文件
  const repairReady = typeof status?.missing === 'number'

  return (
    <div className={`cr-page${cur !== undefined ? ' has-detail' : ''}`} data-agentlex-callrec-root="1">
      <div className="cr-toolbar">
        <div className="cr-toolbar-top">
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
          <button className="cr-btn primary" disabled={busy === 'viaim'} onClick={() => void doViaimSync()}>
            {busy === 'viaim' ? '同步中…' : '同步讯飞'}
          </button>
        </div>
        <div className="cr-toolbar-sub">
          <span className="cr-stat">
            共 <b>{visible.length}</b> 条{pending > 0 ? <> · 待识别 <b>{pending}</b></> : null}
          </span>
          <span className="cr-grow" />
          {manageMode ? (
            <>
              <button className="cr-btn ghost" disabled={busy === 'export' || selectedIds.length === 0} onClick={() => void doExport(selectedIds)}>
                {busy === 'export' ? '导出中…' : `导出选中（${selectedIds.length}）`}
              </button>
              <button className={`cr-btn ghost${trashMode ? ' primary' : ''}`} onClick={() => { setTrashMode(!trashMode); setSelectedIds([]); setEdit(null) }}>
                {trashMode ? '返回录音库' : '回收站'}
              </button>
              <button
                className="cr-btn ghost"
                disabled={busy === 'repair' || !repairReady}
                onClick={() => void doRepair()}
                title={repairReady ? '统一命名、补号码/方向、恢复 _orphans、去重（只移动不删除）' : '需要重启 DSH 后生效'}
              >
                {busy === 'repair' ? '修复中…' : '修复命名与归位'}
              </button>
              <button className="cr-btn ghost" onClick={() => { setManageMode(false); setSelectedIds([]); setEdit(null); setTrashMode(false) }}>
                退出管理
              </button>
            </>
          ) : (
            <>
              <button className="cr-btn ghost" onClick={() => void openCfg()}>设置</button>
              <button className="cr-btn ghost" disabled={busy === 'scan'} onClick={() => void doRescan()}>
                {busy === 'scan' ? '扫描中…' : '扫描本地目录'}
              </button>
              <button className="cr-btn ghost" onClick={() => setManageMode(true)}>管理</button>
            </>
          )}
        </div>
      </div>

      {showCfg && (
        <div className="cr-cfg">
          <div className="cr-login">
            <div className="cr-login-head">
              讯飞耳机登录
              <span className={`cr-tag${viaimLoggedIn === true ? ' ok' : viaimLoggedIn === false ? ' warn' : ''}`}>
                {viaimLoggedIn === true ? '已登录' : viaimLoggedIn === false ? '未登录' : '检查中'}
              </span>
            </div>
            <div className="cr-login-body">
              <input
                className="cr-login-input"
                value={loginPhone}
                onChange={(e) => setLoginPhone(e.target.value)}
                placeholder="手机号"
                inputMode="numeric"
              />
              <button className="cr-btn" disabled={loginBusy !== '' || loginPhone.trim() === ''} onClick={() => void doSendLoginSms()}>
                {loginBusy === 'sms' ? '发送中…' : '发送验证码'}
              </button>
              <input
                className="cr-login-input cr-login-code"
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value)}
                placeholder="验证码"
                inputMode="numeric"
                maxLength={8}
              />
              <button className="cr-btn primary" disabled={loginBusy !== '' || loginCode.trim() === ''} onClick={() => void doVerifyLogin()}>
                {loginBusy === 'verify' ? '登录中…' : '登录'}
              </button>
            </div>
            <div className="cr-hint">
              讯飞 CLI 不会自动续期，隔一阵就要重新登录一次；手机号只记在本机浏览器。
            </div>
          </div>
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
              还没有录音
              <br />
              点上方「同步讯飞」拉取耳机录音，<br />或把音频放进录音目录后点「扫描本地目录」
            </div>
          )}
          {query.trim() === '' && groups.map((g) => (
            <React.Fragment key={g.label}>
              <div className="cr-group-head">{g.label}<em>{g.rows.length}</em></div>
              {g.rows.map((r) => (
                <div
                  key={r.id}
                  className={`cr-row${r.id === selected ? ' is-on' : ''}`}
                  onClick={() => void openOne(r.id)}
                >
                  <div className="cr-row-top">
                    {manageMode && (
                      <input
                        type="checkbox"
                        className="cr-sel"
                        checked={selectedIds.includes(r.id)}
                        onChange={() => toggleSelect(r.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label="选择这条录音"
                      />
                    )}
                    <span className="cr-who">{whoOf(r)}</span>
                    <span className="cr-dur">{fmtDuration(r.duration)}</span>
                  </div>
                  <div className="cr-row-sub">
                    <SourceBadge source={r.source} />
                    <span>{fmtTime(r.startTime)}</span>
                    {r.kind === 'meeting' && <span>会议</span>}
                    {r.callType !== '' && <span>{r.callType}</span>}
                    {r.missing === true && <span className="cr-tag warn">文件缺失</span>}
                    {r.asr === 'running' && <span className="cr-tag busy">识别中</span>}
                    {r.hasSummary === true && <span className="cr-tag ok">纪要</span>}
                  </div>
                </div>
              ))}
            </React.Fragment>
          ))}
          {query.trim() === '' && visible.length > shownCount && (
            <button className="cr-more" onClick={() => setShownCount((n) => n + 60)}>
              再显示 60 条（还有 {visible.length - shownCount} 条）
            </button>
          )}
        </div>

        <div className="cr-detail">
          {cur === undefined
            ? <div className="cr-empty">从左侧选一条录音<br />耳机录音的逐字稿由讯飞云端生成，音频不会二次上传</div>
            : (
              <>
                <div className="cr-detail-head">
                  <button className="cr-back" type="button" onClick={() => setSelected('')}>← 返回列表</button>
                  <div className="cr-detail-title">
                    <span className={`cr-kind-tag${cur.kind === 'meeting' ? ' is-meeting' : ''}`}>{cur.kind === 'meeting' ? '会议' : '电话'}</span>
                    <span className="cr-detail-name">{whoOf(cur)}</span>
                    <SourceBadge source={cur.source} />
                    {cur.callType !== '' && <span className="cr-tag">{cur.callType}</span>}
                  </div>
                  <div className="cr-detail-meta">
                    {cur.startTime} · {fmtDuration(cur.duration)} · {Math.round(cur.size / 1024)} KB
                    {asrRunning && <> · <span className="cr-tag busy">识别中 已用 {fmtDuration(elapsedSec)}</span></>}
                    {sumRunning && <> · <span className="cr-tag busy">提炼中</span></>}
                  </div>
                </div>

                <div className="cr-player-box">
                  <AudioBar key={cur.id} src={callrecApi.audioUrl(cur.id)} duration={cur.duration} />
                </div>

                {manageMode && (cur.deleted === true ? (
                  <div className="cr-actions">
                    <button className="cr-btn primary" onClick={() => void doRestore(cur.id)}>恢复到录音库</button>
                  </div>
                ) : (
                  <div className="cr-actions">
                    <button className="cr-btn" onClick={() => void openEdit(cur)}>编辑备注 / 案件</button>
                    <button className="cr-btn" onClick={() => void doExport([cur.id])}>导出本条</button>
                    <button className="cr-btn danger" onClick={() => void doDelete(cur.id)}>删除（移入回收站）</button>
                  </div>
                ))}

                {manageMode && edit !== null && edit.id === cur.id && (
                  <div className="cr-edit">
                    <label>名称<input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="自定义标题，留空则用联系人或号码" /></label>
                    <label>联系人<input value={edit.contact} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} placeholder="通讯录里没名字时手动填" /></label>
                    <label>备注<input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="这通电话是关于什么的" /></label>
                    <label>关联案件
                      <select value={edit.caseId} onChange={(e) => setEdit({ ...edit, caseId: e.target.value })}>
                        <option value="">不关联</option>
                        {caseOptions.map((c) => (
                          <option key={c.id} value={c.id}>{c.kind === 'case' ? '案件' : '非诉'} · {c.name}</option>
                        ))}
                      </select>
                    </label>
                    <div className="cr-edit-foot">
                      <button className="cr-btn" onClick={() => setEdit(null)}>取消</button>
                      <button className="cr-btn primary" onClick={() => void saveEdit()}>保存</button>
                    </div>
                  </div>
                )}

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
                      重点纪要{detail.summarySource !== undefined && <span className="cr-src-note">{detail.summarySource}</span>}
                    </div>
                    <div className="cr-text">{detail.summary}</div>
                  </>
                )}
                {(detail.todos ?? []).length > 0 && (
                  <>
                    <div className="cr-sec-title">
                      待办
                      <span className="cr-src-note">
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
                {asrRunning && (detail.transcript ?? '') === '' && (
                  <>
                    <div className="cr-sec-title">逐字稿</div>
                    <div className="cr-text">
                      正在本地识别… 已用 {fmtDuration(elapsedSec)}。长音频会比较久，可以离开本页，识别完会自动刷新。
                    </div>
                  </>
                )}
                {(detail.transcript ?? '') !== '' && (
                  <>
                    <div className="cr-sec-title">
                      逐字稿{detail.asrSource !== undefined && <span className="cr-src-note">{detail.asrSource}</span>}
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
