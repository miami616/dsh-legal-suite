import React from 'react'
import { ArchiveRestore, CheckCircle2, FolderSearch, KeyRound, LoaderCircle, LogIn, NotebookText, ScanSearch, Send, Settings2, ShieldCheck, Trash2, Wrench } from 'lucide-react'
import { CallRecDialog } from './CallRecDialog.tsx'

export interface CallRecConfigState {
  dir: string
  url: string
  model: string
  key: string
  keyMasked: string
  prefer: string
}

export interface CallRecEditState {
  id: string
  title: string
  contact: string
  note: string
  caseId: string
  caseName: string
}

export interface CaseOption { id: string; name: string; kind: string }
export interface RepairReport {
  total: number
  renamed: number
  recovered: number
  unmatched: number
  unrecognized: number
  duplicates: number
  missing: number
  dryRun: boolean
}

interface SettingsDialogProps {
  cfg: CallRecConfigState
  onChange: (cfg: CallRecConfigState) => void
  onClose: () => void
  onSave: () => void
  saving: boolean
  viaimLoggedIn: boolean | null
  loginPhone: string
  loginCode: string
  loginBusy: '' | 'sms' | 'verify'
  onPhoneChange: (value: string) => void
  onCodeChange: (value: string) => void
  onSendSms: () => void
  onVerify: () => void
}

export function CallRecSettingsDialog(props: SettingsDialogProps): React.ReactElement {
  const { cfg, onChange, onClose, onSave, saving, viaimLoggedIn, loginPhone, loginCode, loginBusy, onPhoneChange, onCodeChange, onSendSms, onVerify } = props
  return (
    <CallRecDialog
      title="录音设置"
      description="管理录音目录、识别方式与讯飞耳机登录。"
      onClose={onClose}
      wide
      footer={<><button type="button" className="cr-button" onClick={onClose}>取消</button><button type="button" className="cr-button is-primary" disabled={saving} onClick={onSave}>{saving ? <LoaderCircle className="cr-spin" size={15} /> : <CheckCircle2 size={15} />}{saving ? '正在保存' : '保存设置'}</button></>}
    >
      <section className="cr-settings-section">
        <div className="cr-settings-title"><Settings2 size={17} /><div><h3>存储与识别</h3><p>默认使用本地识别，音频不需要离开本机。</p></div></div>
        <div className="cr-form-grid">
          <label className="cr-field is-full"><span>录音目录</span><input value={cfg.dir} onChange={(event) => onChange({ ...cfg, dir: event.target.value })} placeholder="音频所在文件夹" autoComplete="off" /></label>
          <label className="cr-field is-full"><span>首选识别方式</span><select value={cfg.prefer} onChange={(event) => onChange({ ...cfg, prefer: event.target.value })}><option value="local">本地识别 · 免费离线</option><option value="cloud">云端识别 · 使用已配置 API</option></select></label>
        </div>
        <details className="cr-advanced-settings">
          <summary>云端识别参数<span>仅在需要使用云端 API 时配置</span></summary>
          <div className="cr-form-grid">
            <label className="cr-field is-full"><span>API 地址</span><input value={cfg.url} onChange={(event) => onChange({ ...cfg, url: event.target.value })} placeholder="https://…/v1" autoComplete="off" /></label>
            <label className="cr-field"><span>识别模型</span><input value={cfg.model} onChange={(event) => onChange({ ...cfg, model: event.target.value })} placeholder="模型名称" autoComplete="off" /></label>
            <label className="cr-field"><span>API Key</span><span className="cr-input-with-icon"><KeyRound size={15} /><input type="password" value={cfg.key} onChange={(event) => onChange({ ...cfg, key: event.target.value })} placeholder={cfg.keyMasked === '' ? '未配置' : `已保存 ${cfg.keyMasked}，留空则不修改`} autoComplete="new-password" /></span></label>
          </div>
          <p className="cr-field-help"><ShieldCheck size={14} />密钥仅保存在本机配置文件中，界面只显示掩码。</p>
        </details>
      </section>

      <section className="cr-settings-section">
        <div className="cr-settings-title"><LogIn size={17} /><div><h3>讯飞耳机登录</h3><p>登录状态会过期；手机号仅记录在当前浏览器。</p></div><span className={`cr-connection-state${viaimLoggedIn === true ? ' is-online' : viaimLoggedIn === false ? ' is-offline' : ''}`}>{viaimLoggedIn === true ? '已登录' : viaimLoggedIn === false ? '未登录' : '检查中'}</span></div>
        <div className="cr-login-grid">
          <label className="cr-field"><span>手机号</span><input type="tel" inputMode="tel" autoComplete="tel" value={loginPhone} onChange={(event) => onPhoneChange(event.target.value)} placeholder="用于接收验证码" /></label>
          <button type="button" className="cr-button cr-login-send" disabled={loginBusy !== '' || loginPhone.trim() === ''} onClick={onSendSms}>{loginBusy === 'sms' ? <LoaderCircle className="cr-spin" size={15} /> : <Send size={15} />}{loginBusy === 'sms' ? '正在发送' : '发送验证码'}</button>
          <label className="cr-field"><span>短信验证码</span><input inputMode="numeric" autoComplete="one-time-code" value={loginCode} onChange={(event) => onCodeChange(event.target.value)} placeholder="输入验证码" maxLength={8} /></label>
          <button type="button" className="cr-button is-primary cr-login-verify" disabled={loginBusy !== '' || loginCode.trim() === ''} onClick={onVerify}>{loginBusy === 'verify' ? <LoaderCircle className="cr-spin" size={15} /> : <LogIn size={15} />}{loginBusy === 'verify' ? '正在登录' : '完成登录'}</button>
        </div>
      </section>
    </CallRecDialog>
  )
}

interface EditDialogProps {
  edit: CallRecEditState
  caseOptions: CaseOption[]
  saving: boolean
  onChange: (edit: CallRecEditState) => void
  onClose: () => void
  onSave: () => void
}

export function CallRecEditDialog({ edit, caseOptions, saving, onChange, onClose, onSave }: EditDialogProps): React.ReactElement {
  return (
    <CallRecDialog title="整理录音信息" description="补充名称、备注和案件关联；不会修改原始音频文件名。" onClose={onClose} footer={<><button type="button" className="cr-button" onClick={onClose}>取消</button><button type="button" className="cr-button is-primary" disabled={saving} onClick={onSave}>{saving && <LoaderCircle className="cr-spin" size={15} />}保存</button></>}>
      <form className="cr-form-grid" onSubmit={(event) => { event.preventDefault(); if (!saving) onSave() }}>
        <label className="cr-field is-full"><span>录音名称</span><input autoFocus value={edit.title} onChange={(event) => onChange({ ...edit, title: event.target.value })} placeholder="留空则显示联系人或号码" /></label>
        <label className="cr-field is-full"><span>联系人</span><input value={edit.contact} onChange={(event) => onChange({ ...edit, contact: event.target.value })} placeholder="通讯录未识别时可手动填写" /></label>
        <label className="cr-field is-full"><span>备注</span><textarea rows={3} value={edit.note} onChange={(event) => onChange({ ...edit, note: event.target.value })} placeholder="记录沟通背景、关键事项或归档提示" /></label>
        <label className="cr-field is-full"><span>关联案件 / 非诉项目</span><select value={edit.caseId} onChange={(event) => onChange({ ...edit, caseId: event.target.value })}><option value="">不关联</option>{caseOptions.map((option) => <option key={option.id} value={option.id}>{option.kind === 'case' ? '案件' : '非诉'} · {option.name}</option>)}</select></label>
        <button type="submit" className="cr-sr-only">保存</button>
      </form>
    </CallRecDialog>
  )
}

interface DeleteDialogProps {
  name: string
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}

export function CallRecDeleteDialog({ name, busy, onClose, onConfirm }: DeleteDialogProps): React.ReactElement {
  return (
    <CallRecDialog title="移入回收站？" description={`「${name}」的音频、逐字稿和纪要会一起移入回收站。`} onClose={onClose} footer={<><button type="button" className="cr-button" onClick={onClose}>取消</button><button type="button" className="cr-button is-danger" disabled={busy} onClick={onConfirm}><Trash2 size={15} />{busy ? '正在移入' : '移入回收站'}</button></>}>
      <div className="cr-recoverable-note"><ArchiveRestore size={18} /><p>不会立即永久删除。之后可在「回收站」中恢复，录音信息和处理结果都会保留。</p></div>
    </CallRecDialog>
  )
}

interface MaintenanceDialogProps {
  busy: string
  repairReady: boolean
  report: RepairReport | null
  onClose: () => void
  onScan: () => void
  onPreview: () => void
  onApply: () => void
  onBackfill: () => void
}

export function CallRecMaintenanceDialog({ busy, repairReady, report, onClose, onScan, onPreview, onApply, onBackfill }: MaintenanceDialogProps): React.ReactElement {
  return (
    <CallRecDialog title="录音库维护" description="扫描新文件，并在移动任何文件之前预览整理结果。" onClose={onClose} wide>
      <div className="cr-maintenance-grid">
        <section><span className="cr-maintenance-icon"><FolderSearch size={20} /></span><h3>收录本地音频</h3><p>扫描录音目录，新文件会按既有规则归档，并进入转写与纪要流水线。</p><button type="button" className="cr-button" disabled={busy !== ''} onClick={onScan}>{busy === 'scan' ? <LoaderCircle className="cr-spin" size={15} /> : <ScanSearch size={15} />}{busy === 'scan' ? '正在扫描' : '扫描本地目录'}</button></section>
        <section><span className="cr-maintenance-icon"><Wrench size={20} /></span><h3>整理命名与归位</h3><p>统一文件名、补全方向与号码、恢复可识别文件并隔离重复项。只移动，不硬删。</p><button type="button" className="cr-button" disabled={busy !== '' || !repairReady} title={repairReady ? '先检查，不移动文件' : '需要重启测试宿主后使用'} onClick={onPreview}>{busy === 'repair-preview' ? <LoaderCircle className="cr-spin" size={15} /> : <Wrench size={15} />}{busy === 'repair-preview' ? '正在检查' : '检查整理项'}</button></section>
        <section><span className="cr-maintenance-icon"><NotebookText size={20} /></span><h3>补全纪要视图</h3><p>本地识别的录音按同一套结构重生成报告、思维导图与分议题摘要；一次 20 条，后台串行执行。</p><button type="button" className="cr-button" disabled={busy !== ''} onClick={onBackfill}>{busy === 'backfill' ? <LoaderCircle className="cr-spin" size={15} /> : <NotebookText size={15} />}{busy === 'backfill' ? '正在排队' : '补全 20 条'}</button></section>
      </div>
      {!repairReady && <p className="cr-field-help">当前宿主尚未提供文件状态信息，维护功能已暂停，重启后可用。</p>}
      {report !== null && (
        <section className="cr-repair-report" aria-live="polite">
          <div className="cr-repair-report-head"><div><h3>{report.dryRun ? '整理预览' : '整理完成'}</h3><p>{report.dryRun ? '以下是将要执行的操作，目前尚未移动文件。' : '录音库已按预览口径完成整理。'}</p></div>{report.dryRun && <span>未执行</span>}</div>
          <dl><div><dt>规范命名</dt><dd>{report.renamed}</dd></div><div><dt>恢复归位</dt><dd>{report.recovered}</dd></div><div><dt>重复隔离</dt><dd>{report.duplicates}</dd></div><div><dt>无法识别</dt><dd>{report.unrecognized}</dd></div><div><dt>文件缺失</dt><dd>{report.missing}</dd></div></dl>
          {report.dryRun && <div className="cr-repair-actions"><p>无法识别的文件会原地保留，不会删除。</p><button type="button" className="cr-button is-primary" disabled={busy !== ''} onClick={onApply}>{busy === 'repair' ? <LoaderCircle className="cr-spin" size={15} /> : <CheckCircle2 size={15} />}{busy === 'repair' ? '正在整理' : '按预览执行'}</button></div>}
        </section>
      )}
    </CallRecDialog>
  )
}
