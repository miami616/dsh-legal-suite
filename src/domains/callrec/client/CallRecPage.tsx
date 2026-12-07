import React from 'react'
import { AudioLines, CheckSquare2, FolderCog, HardDrive, LoaderCircle, RefreshCw, Search, Settings2, Trash2, Wrench, X } from 'lucide-react'
import { callrecApi } from './callrec-api.ts'
import type { CallDetail, CallRecording, CallRecStatus } from '../store/types.ts'
import type { CallRecSearchHit } from '../search.ts'
import { CallRecList } from './CallRecList.tsx'
import { CallRecDetail, type DetailTab } from './CallRecDetail.tsx'
import {
  CallRecDeleteDialog, CallRecEditDialog, CallRecMaintenanceDialog, CallRecSettingsDialog,
  type CallRecConfigState, type CallRecEditState, type CaseOption, type RepairReport,
} from './CallRecDialogs.tsx'
import { matchesStatus, type KindFilter, type SourceFilter, type StatusFilter } from './callrec-utils.ts'

const POLL_MS = 3000
const LIST_REFRESH_MS = 12000
const EMPTY_DETAIL: CallDetail = { id: '' }

interface CallRecPageProps { onClose?: () => void }

export function CallRecPage({ onClose }: CallRecPageProps = {}): React.ReactElement {
  const [status, setStatus] = React.useState<CallRecStatus | null>(null)
  const [list, setList] = React.useState<CallRecording[]>([])
  const [initialLoading, setInitialLoading] = React.useState(true)
  const [selected, setSelected] = React.useState('')
  const [detail, setDetail] = React.useState<CallDetail>(EMPTY_DETAIL)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [detailRevision, setDetailRevision] = React.useState(0)
  const [activeTab, setActiveTab] = React.useState<DetailTab>('summary')
  const [kindFilter, setKindFilter] = React.useState<KindFilter>('all')
  const [sourceFilter, setSourceFilter] = React.useState<SourceFilter>('all')
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('all')
  const [query, setQuery] = React.useState('')
  const [hits, setHits] = React.useState<CallRecSearchHit[]>([])
  const [searching, setSearching] = React.useState(false)
  const [shownCount, setShownCount] = React.useState(60)
  const [showCfg, setShowCfg] = React.useState(false)
  const [cfg, setCfg] = React.useState<CallRecConfigState>({ dir: '', url: '', model: '', key: '', keyMasked: '', prefer: 'local' })
  const [busy, setBusy] = React.useState('')
  const [viaimLoggedIn, setViaimLoggedIn] = React.useState<boolean | null>(null)
  const [loginPhone, setLoginPhone] = React.useState(() => {
    try { return window.localStorage.getItem('viaim-login-phone') ?? '' } catch { return '' }
  })
  const [loginCode, setLoginCode] = React.useState('')
  const [loginBusy, setLoginBusy] = React.useState<'' | 'sms' | 'verify'>('')
  const [error, setError] = React.useState('')
  const [note, setNote] = React.useState('')
  const [manageMode, setManageMode] = React.useState(false)
  const [trashMode, setTrashMode] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [edit, setEdit] = React.useState<CallRecEditState | null>(null)
  const [caseOptions, setCaseOptions] = React.useState<CaseOption[]>([])
  const [deleteTarget, setDeleteTarget] = React.useState<CallRecording | null>(null)
  const [maintenanceOpen, setMaintenanceOpen] = React.useState(false)
  const [repairReport, setRepairReport] = React.useState<RepairReport | null>(null)
  const flashTimer = React.useRef<number | undefined>(undefined)
  const refreshInFlight = React.useRef(false)
  const searchSequence = React.useRef(0)

  const flash = React.useCallback((message: string): void => {
    window.clearTimeout(flashTimer.current)
    setNote(message)
    flashTimer.current = window.setTimeout(() => setNote(''), 3600)
  }, [])

  React.useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  const refresh = React.useCallback(async (reportError = true): Promise<void> => {
    if (refreshInFlight.current) return
    refreshInFlight.current = true
    try {
      const [nextStatus, nextList] = await Promise.all([callrecApi.status(), callrecApi.list()])
      setStatus(nextStatus)
      setList(nextList)
    } catch (cause) {
      if (reportError) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      refreshInFlight.current = false
      setInitialLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(false)
    }, LIST_REFRESH_MS)
    const onVisible = (): void => { if (document.visibilityState === 'visible') void refresh(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [refresh])

  /** 每个选中项只有一条详情读取链，切换录音或手动重跑会取消旧链。 */
  React.useEffect(() => {
    if (selected === '') {
      setDetail(EMPTY_DETAIL)
      setDetailLoading(false)
      return
    }
    let disposed = false
    let timer: number | undefined
    let first = true
    const load = async (): Promise<void> => {
      if (first) setDetailLoading(true)
      try {
        const next = await callrecApi.detail(selected)
        if (disposed) return
        setDetail(next)
        const running = next.asrStatus === 'running' || next.sumStatus === 'running'
        if (running) timer = window.setTimeout(() => void load(), POLL_MS)
        else if (!first) void refresh(false)
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (!disposed && first) setDetailLoading(false)
        first = false
      }
    }
    void load()
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [selected, detailRevision, refresh])

  /** 搜索去抖 + 取消旧请求 + 序号兜底，较慢的旧响应不能覆盖新关键词。 */
  React.useEffect(() => {
    const q = query.trim()
    const sequence = ++searchSequence.current
    if (q === '') {
      setHits([])
      setSearching(false)
      return
    }
    setSearching(true)
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void callrecApi.search(q, controller.signal).then((result) => {
        if (sequence === searchSequence.current) setHits(result.items)
      }).catch((cause: unknown) => {
        if (sequence !== searchSequence.current || (cause instanceof DOMException && cause.name === 'AbortError')) return
        setError(cause instanceof Error ? cause.message : String(cause))
      }).finally(() => {
        if (sequence === searchSequence.current) setSearching(false)
      })
    }, 280)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [query])

  React.useEffect(() => { setShownCount(60) }, [kindFilter, sourceFilter, statusFilter, trashMode, query])

  const openOne = (id: string): void => {
    setError('')
    setDetail(EMPTY_DETAIL)
    setActiveTab('summary')
    setSelected(id)
  }

  const refreshViaimLogin = React.useCallback(async (): Promise<void> => {
    try {
      const result = await callrecApi.viaimLogin({ step: 'status' })
      setViaimLoggedIn(result.loggedIn === true)
    } catch { setViaimLoggedIn(false) }
  }, [])

  const openCfg = async (): Promise<void> => {
    setError('')
    setBusy('config-load')
    try {
      const config = await callrecApi.getConfig()
      setCfg({ dir: config.recordingsDir, url: config.cloudUrl, model: config.cloudModel, key: '', keyMasked: config.cloudKeyMasked, prefer: config.asrPrefer ?? 'local' })
      setShowCfg(true)
      void refreshViaimLogin()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const saveCfg = async (): Promise<void> => {
    setError('')
    setBusy('config')
    try {
      await callrecApi.saveConfig({ dir: cfg.dir, url: cfg.url, model: cfg.model, key: cfg.key, prefer: cfg.prefer })
      setShowCfg(false)
      await refresh()
      flash('录音设置已保存')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doSendLoginSms = async (): Promise<void> => {
    setError('')
    setLoginBusy('sms')
    try {
      await callrecApi.viaimLogin({ step: 'sms', phone: loginPhone.trim() })
      try { window.localStorage.setItem('viaim-login-phone', loginPhone.trim()) } catch { /* 浏览器禁用存储时不影响登录 */ }
      flash('验证码已发送，请查收短信')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setLoginBusy('') }
  }

  const doVerifyLogin = async (): Promise<void> => {
    setError('')
    setLoginBusy('verify')
    try {
      await callrecApi.viaimLogin({ step: 'verify', phone: loginPhone.trim(), code: loginCode.trim() })
      setLoginCode('')
      setViaimLoggedIn(true)
      flash('讯飞耳机已登录，可以同步录音')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setLoginBusy('') }
  }

  const doRescan = async (): Promise<void> => {
    setError('')
    setBusy('scan')
    try {
      const result = await callrecApi.rescan()
      await refresh()
      flash(result.queued > 0 ? `新增 ${result.added} 条，已启动后台整理` : `扫描完成，新增 ${result.added} 条`)
      if (result.queued > 0 && selected !== '') setDetailRevision((revision) => revision + 1)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doViaimSync = async (): Promise<void> => {
    setError('')
    setBusy('viaim')
    try {
      const result = await callrecApi.viaimSync({ limit: 20 })
      await refresh()
      if (result.ok !== true) throw new Error(result.error ?? '同步失败')
      const parts = [`新增 ${result.ingested} 条`]
      if (result.skipped > 0) parts.push(`已存在 ${result.skipped} 条`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 条`)
      flash(`讯飞同步完成：${parts.join('，')}`)
      if (result.ingested > 0 && selected !== '') setDetailRevision((revision) => revision + 1)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message)
      if (message.includes('未登录')) await openCfg()
    } finally { setBusy('') }
  }

  const toggleSelect = (id: string): void => {
    setSelectedIds((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id])
  }

  const openEdit = (recording: CallRecording): void => {
    setEdit({ id: recording.id, title: recording.title ?? '', contact: recording.contact ?? '', note: recording.note ?? '', caseId: recording.caseId ?? '', caseName: recording.caseName ?? '' })
    if (caseOptions.length === 0) void callrecApi.cases().then(setCaseOptions).catch(() => setCaseOptions([]))
  }

  const saveEdit = async (): Promise<void> => {
    if (edit === null) return
    setBusy('edit')
    const picked = caseOptions.find((option) => option.id === edit.caseId)
    try {
      await callrecApi.update(edit.id, { title: edit.title, contact: edit.contact, note: edit.note, caseId: edit.caseId, caseName: edit.caseId === '' ? '' : (picked?.name ?? edit.caseName) })
      setEdit(null)
      await refresh()
      flash('录音信息已更新')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const confirmDelete = async (): Promise<void> => {
    if (deleteTarget === null) return
    const id = deleteTarget.id
    setBusy('delete')
    try {
      await callrecApi.deleteOne(id)
      setDeleteTarget(null)
      setSelectedIds((previous) => previous.filter((item) => item !== id))
      if (selected === id) setSelected('')
      await refresh()
      flash('已移入回收站，可随时恢复')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doRestore = async (id: string): Promise<void> => {
    setBusy(`restore:${id}`)
    try {
      await callrecApi.restore(id)
      if (selected === id) setSelected('')
      await refresh()
      flash('录音已恢复到录音库')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doExport = async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return
    setError('')
    setBusy('export')
    try {
      const result = await callrecApi.exportIds(ids)
      flash(`已导出 ${result.count} 条至 ${result.dir}`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  /** 批量补全本地录音的多视图纪要（后台串行，逐条落盘）。 */
  const doBackfill = async (): Promise<void> => {
    setError('')
    setBusy('backfill')
    try {
      const result = await callrecApi.summaryBackfill({ limit: 20 })
      if (result.started === 0) flash('没有需要补全的录音（本地识别且已有多视图）')
      else flash(`已开始补全 ${result.started} 条，后台串行执行，可关闭本页`)
      window.setTimeout(() => { void refresh(false) }, 4000)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doRepair = async (dryRun: boolean): Promise<void> => {
    setError('')
    setBusy(dryRun ? 'repair-preview' : 'repair')
    try {
      const report = await callrecApi.repair(dryRun)
      setRepairReport(report)
      if (!dryRun) {
        await refresh()
        flash('录音库整理完成')
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doTranscribe = async (id: string): Promise<void> => {
    setError('')
    setBusy('asr')
    try {
      await callrecApi.transcribe(id)
      setDetail((previous) => previous.id === id || previous.id === '' ? { ...previous, id, asrStatus: 'running' } : previous)
      setDetailRevision((revision) => revision + 1)
      flash('已开始本地转写，音频不会上传')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doCloudApiAsr = async (id: string): Promise<void> => {
    setError('')
    setBusy('cloudapi')
    try {
      await callrecApi.cloudAsr(id)
      const next = await callrecApi.detail(id)
      setDetail(next)
      await refresh()
      flash('云端转写已完成')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const doSummary = async (id: string): Promise<void> => {
    setError('')
    setBusy('sum')
    try {
      await callrecApi.summary(id)
      setDetail((previous) => previous.id === id || previous.id === '' ? { ...previous, id, sumStatus: 'running' } : previous)
      setDetailRevision((revision) => revision + 1)
      flash('已开始整理重点纪要')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  /** 拉取讯飞云端已整理好的报告，替换本地模型纪要。 */
  const doViaimRefresh = async (id: string): Promise<void> => {
    setError('')
    setBusy('viaim-refresh')
    try {
      const result = await callrecApi.viaimRefresh(id)
      if (result.running === true) { flash('正在拉取讯飞纪要…'); return }
      setDetail(await callrecApi.detail(id))
      await refresh()
      flash('已采用讯飞云端纪要')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  /** 讯飞没给待办时，从纪要正文里用本地模型补一份。 */
  const doExtractTodos = async (id: string): Promise<void> => {
    setError('')
    setBusy('todos')
    try {
      const result = await callrecApi.todosExtract(id)
      if (result.running === true) { flash('正在提取待办…'); return }
      setDetail(await callrecApi.detail(id))
      await refresh(false)
      flash((result.extracted ?? 0) > 0 ? `已提取 ${result.extracted} 项待办` : '纪要里没有需要我方可执行的待办')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const toggleTodo = async (id: string, index: number, done: boolean): Promise<void> => {
    try {
      const result = await callrecApi.toggleTodo(id, index, done)
      setDetail((previous) => previous.id === id ? { ...previous, todos: result.todos } : previous)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  const doTodosToTask = async (id: string): Promise<void> => {
    setError('')
    setBusy('task')
    try {
      const result = await callrecApi.todosToTask(id)
      flash(`已写入任务中心 ${result.created.length} 条`)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setBusy('') }
  }

  const copyText = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      flash(`${label}已复制`)
    } catch { setError('复制失败，请检查浏览器的剪贴板权限') }
  }

  const libraryRecords = React.useMemo(() => list.filter((recording) => recording.deleted !== true), [list])
  const activeRecords = React.useMemo(() => list.filter((recording) => (recording.deleted === true) === trashMode), [list, trashMode])
  const visible = React.useMemo(() => activeRecords.filter((recording) =>
    (kindFilter === 'all' || (recording.kind ?? 'other') === kindFilter)
    && (sourceFilter === 'all' || (recording.source ?? 'local') === sourceFilter)
    && matchesStatus(recording, statusFilter),
  ), [activeRecords, kindFilter, sourceFilter, statusFilter])
  const current = list.find((recording) => recording.id === selected)
  const pendingCount = libraryRecords.filter((recording) => recording.asr !== 'done' && recording.asr !== 'running' && recording.hasSummary !== true).length
  const repairReady = typeof status?.missing === 'number'
  const visibleIds = React.useMemo(() => new Set(visible.map((recording) => recording.id)), [visible])
  const visibleHitCount = hits.filter((hit) => visibleIds.has(hit.id)).length
  const pageIds = visible.slice(0, shownCount).map((recording) => recording.id)
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))

  const changeTrashMode = (next: boolean): void => {
    setTrashMode(next)
    setSelected('')
    setSelectedIds([])
    setQuery('')
    setEdit(null)
  }

  const clearFilters = (): void => {
    setKindFilter('all')
    setSourceFilter('all')
    setStatusFilter('all')
    setQuery('')
  }

  return (
    <div className={`cr-page${current !== undefined ? ' has-detail' : ''}${manageMode ? ' is-managing' : ''}`} data-agentlex-callrec-root="1">
      <header className="cr-topbar">
        <div className="cr-page-heading">
          <span className="cr-page-mark" aria-hidden="true"><AudioLines size={22} /></span>
          <div><h1>我的录音</h1><p>{initialLoading ? '正在读取录音库…' : `${libraryRecords.length} 条录音${pendingCount > 0 ? ` · ${pendingCount} 条待转写` : ' · 均已完成转写'}`}</p></div>
        </div>
        <div className="cr-topbar-actions">
          <span className="cr-library-badge"><HardDrive size={14} />本地归档</span>
          <button type="button" className="cr-button is-primary cr-sync-button" disabled={busy === 'viaim'} onClick={() => void doViaimSync()}>
            <RefreshCw className={busy === 'viaim' ? 'cr-spin' : ''} size={16} />{busy === 'viaim' ? '正在同步' : '同步讯飞'}
          </button>
          <button type="button" className="cr-icon-button cr-settings-button" onClick={() => void openCfg()} disabled={busy === 'config-load'} aria-label="录音设置" title="录音设置"><Settings2 size={18} /></button>
          {onClose !== undefined && <button type="button" className="cr-icon-button cr-close-button" onClick={onClose} aria-label="关闭我的录音" title="关闭"><X size={19} /></button>}
        </div>
      </header>

      <div className="cr-commandbar">
        <label className="cr-search-box">
          <Search size={17} aria-hidden="true" />
          <span className="cr-sr-only">搜索录音</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape' && query !== '') { event.preventDefault(); setQuery('') } }}
            placeholder="搜索联系人、号码、案件或通话内容"
            type="search"
            autoComplete="off"
          />
          {query !== '' && <button type="button" onClick={() => setQuery('')} aria-label="清空搜索"><X size={15} /></button>}
        </label>
        <button type="button" className={`cr-button cr-manage-button${manageMode ? ' is-active' : ''}`} onClick={() => { setManageMode(!manageMode); setSelectedIds([]) }}><CheckSquare2 size={16} />{manageMode ? '退出管理' : '管理'}</button>
        <button type="button" className="cr-button cr-scan-button" disabled={busy === 'scan'} onClick={() => void doRescan()}><FolderCog size={16} /><span>{busy === 'scan' ? '扫描中' : '扫描'}</span></button>
      </div>

      <div className="cr-filterbar">
        <div className="cr-kind-tabs" role="group" aria-label="录音类型">
          {([['all', '全部'], ['call', '通话'], ['meeting', '会议 / 现场']] as const).map(([value, label]) => <button key={value} type="button" className={kindFilter === value ? 'is-active' : ''} aria-pressed={kindFilter === value} onClick={() => setKindFilter(value)}>{label}</button>)}
        </div>
        <label className="cr-filter-select"><span className="cr-sr-only">按来源筛选</span><select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value as SourceFilter)} aria-label="按来源筛选"><option value="all">全部来源</option><option value="yunxi">云犀</option><option value="viaim">讯飞耳机</option><option value="icloud">语音备忘录</option><option value="auday">Auday</option><option value="local">本地文件</option></select></label>
        <label className="cr-filter-select"><span className="cr-sr-only">按状态筛选</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} aria-label="按状态筛选"><option value="all">全部状态</option><option value="pending">待转写</option><option value="running">处理中</option><option value="failed">失败 / 缺失</option><option value="summary">已有纪要</option><option value="todo">有待办</option></select></label>
        <span className="cr-filter-spacer" />
        <button type="button" className={`cr-trash-button${trashMode ? ' is-active' : ''}`} onClick={() => changeTrashMode(!trashMode)}><Trash2 size={15} />{trashMode ? '返回录音库' : '回收站'}{!trashMode && list.some((recording) => recording.deleted === true) && <span>{list.filter((recording) => recording.deleted === true).length}</span>}</button>
      </div>

      {manageMode && (
        <div className="cr-batchbar">
          <strong>{selectedIds.length > 0 ? `已选 ${selectedIds.length} 项` : '选择录音后可批量导出'}</strong>
          <button type="button" className="cr-button is-quiet" onClick={() => setSelectedIds(allPageSelected ? selectedIds.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...selectedIds, ...pageIds])))}>{allPageSelected ? '取消本页' : '选择本页'}</button>
          <button type="button" className="cr-button" disabled={selectedIds.length === 0 || busy === 'export'} onClick={() => void doExport(selectedIds)}>{busy === 'export' ? <LoaderCircle className="cr-spin" size={15} /> : <HardDrive size={15} />}导出选中</button>
          <button type="button" className="cr-button" onClick={() => { setMaintenanceOpen(true); setRepairReport(null) }}><Wrench size={15} />录音库维护</button>
        </div>
      )}

      <div className="cr-notices" aria-live="polite">
        {error !== '' && <div className="cr-toast is-error" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="关闭错误提示"><X size={15} /></button></div>}
        {note !== '' && <div className="cr-toast is-success" role="status"><span>{note}</span><button type="button" onClick={() => setNote('')} aria-label="关闭提示"><X size={15} /></button></div>}
      </div>

      <div className="cr-cols">
        <aside className="cr-list-panel" aria-label="录音列表">
          <header className="cr-list-head"><div><strong>{query.trim() !== '' ? '搜索结果' : trashMode ? '回收站' : '录音库'}</strong><span>{query.trim() !== '' ? `${visibleHitCount} 条命中` : `${visible.length} 条`}</span></div><span>{manageMode ? '勾选以批量操作' : '按时间倒序'}</span></header>
          {initialLoading
            ? <div className="cr-list-skeleton cr-initial-skeleton" aria-label="正在读取录音"><span /><span /><span /><span /></div>
            : <CallRecList
                records={visible}
                libraryEmpty={activeRecords.length === 0}
                selectedId={selected}
                manageMode={manageMode}
                selectedIds={selectedIds}
                shownCount={shownCount}
                query={query}
                hits={hits}
                searching={searching}
                trashMode={trashMode}
                onToggleSelect={toggleSelect}
                onOpen={openOne}
                onMore={() => setShownCount((count) => count + 60)}
                onSync={() => void doViaimSync()}
                onScan={() => void doRescan()}
                onClearFilters={clearFilters}
                onLeaveTrash={() => changeTrashMode(false)}
              />}
        </aside>
        <CallRecDetail
          recording={current}
          detail={detail}
          detailLoading={detailLoading}
          status={status}
          activeTab={activeTab}
          manageMode={manageMode}
          busy={busy}
          onBack={() => setSelected('')}
          onTabChange={setActiveTab}
          onTranscribe={(id) => void doTranscribe(id)}
          onCloudAsr={(id) => void doCloudApiAsr(id)}
          onSummary={(id) => void doSummary(id)}
          onViaimRefresh={(id) => void doViaimRefresh(id)}
          onExtractTodos={(id) => void doExtractTodos(id)}
          onToggleTodo={(id, index, done) => void toggleTodo(id, index, done)}
          onTodosToTask={(id) => void doTodosToTask(id)}
          onCopy={(text, label) => void copyText(text, label)}
          onEdit={openEdit}
          onExport={(ids) => void doExport(ids)}
          onDelete={setDeleteTarget}
          onRestore={(id) => void doRestore(id)}
        />
      </div>

      {showCfg && <CallRecSettingsDialog cfg={cfg} onChange={setCfg} onClose={() => setShowCfg(false)} onSave={() => void saveCfg()} saving={busy === 'config'} viaimLoggedIn={viaimLoggedIn} loginPhone={loginPhone} loginCode={loginCode} loginBusy={loginBusy} onPhoneChange={setLoginPhone} onCodeChange={setLoginCode} onSendSms={() => void doSendLoginSms()} onVerify={() => void doVerifyLogin()} />}
      {edit !== null && <CallRecEditDialog edit={edit} caseOptions={caseOptions} saving={busy === 'edit'} onChange={setEdit} onClose={() => setEdit(null)} onSave={() => void saveEdit()} />}
      {deleteTarget !== null && <CallRecDeleteDialog name={deleteTarget.title ?? deleteTarget.contact ?? deleteTarget.fullNumber ?? deleteTarget.callerNo ?? '这条录音'} busy={busy === 'delete'} onClose={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
      {maintenanceOpen && <CallRecMaintenanceDialog busy={busy} repairReady={repairReady} report={repairReport} onClose={() => setMaintenanceOpen(false)} onScan={() => void doRescan()} onPreview={() => void doRepair(true)} onApply={() => void doRepair(false)} onBackfill={() => void doBackfill()} />}
    </div>
  )
}
