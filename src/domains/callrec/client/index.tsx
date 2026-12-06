/**
 * dsh-legal-suite/callrec — browser half。
 *
 * 界面形态：**独立一级入口「我的录音」**，边栏排在「技能与工具」正下方，
 * 面板覆盖会话中间列。原先它是「技能与工具 → 小工具」里的一个 tab，
 * 录音属于高频日常操作，埋在技术工具里既找不到、手机上也不好用，故拆出。
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { createRoot, type Root } from 'react-dom/client'
import { CALLREC_CSS } from './callrec.css.ts'
import { CallRecView } from './CallRecView.tsx'
import { mountCallRecSidebarEntry } from './sidebar-entry.ts'

export const name = 'dsh-legal-suite/callrec'

const STYLE_ATTR = 'data-agentlex-callrec-css'
const CONVERSATION_COLUMN_SELECTOR = '[data-pane="conversation"], [class*="centerCol"]'
const ACTIVE_ATTR = 'data-agentlex-callrec-active'
const OTHER_ACTIVE_ATTRS = [
  'data-agentlex-skills-active',
  'data-dsh-litigation-active',
  'data-dsh-nonlitigation-active',
  'data-dsh-task-active',
  'data-dsh-taskboard-active',
  'data-dsh-ssh-active',
]
const ACTIVATE_EVENT = 'dsh-panel-activate'
const PANEL_NAME = 'callrec'

/** 注入我的录音样式（幂等；卸载时移除）。 */
export function injectCallRecCss(): () => void {
  if (typeof document === 'undefined') return () => {}
  if (document.querySelector(`style[${STYLE_ATTR}]`) === null) {
    const tag = document.createElement('style')
    tag.setAttribute(STYLE_ATTR, '1')
    tag.textContent = CALLREC_CSS
    document.head.appendChild(tag)
  }
  return () => { document.querySelector(`style[${STYLE_ATTR}]`)?.remove() }
}

/** 面板开合状态（极简订阅器，和套件里其它面板一致）。 */
class PanelState {
  private open = false
  private listeners = new Set<() => void>()
  isOpen(): boolean { return this.open }
  setOpen(next: boolean): void {
    if (this.open === next) return
    this.open = next
    for (const listener of this.listeners) listener()
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

export function apply(ctx: ClientContext): void {
  const disposeCss = injectCallRecCss()
  ctx.effect(() => () => disposeCss(), 'dsh-legal-suite/callrec: styles')

  if (typeof document === 'undefined') return

  const state = new PanelState()
  const disposers: Array<() => void> = []
  let root: Root | undefined
  let container: HTMLDivElement | undefined
  let activeApplied = false

  const teardownPanel = (): void => {
    root?.unmount()
    root = undefined
    container?.remove()
    container = undefined
  }

  const ensurePanel = (): void => {
    if (!state.isOpen()) return
    if (container !== undefined && container.isConnected) return
    const column = document.querySelector<HTMLElement>(CONVERSATION_COLUMN_SELECTOR)
    if (column === null) return
    container = document.createElement('div')
    container.dataset.agentlexCallrecView = ''
    container.dataset.dshPlugin = 'callrec'
    container.className = 'cr-view-host'
    column.appendChild(container)
    root = createRoot(container)
    root.render(<CallRecView onClose={() => state.setOpen(false)} />)
  }

  const applyActive = (): void => {
    if (state.isOpen()) {
      for (const attr of OTHER_ACTIVE_ATTRS) document.documentElement.removeAttribute(attr)
      document.documentElement.setAttribute(ACTIVE_ATTR, '')
      document.dispatchEvent(new CustomEvent(ACTIVATE_EVENT, { detail: PANEL_NAME }))
      ensurePanel()
      activeApplied = true
    } else {
      document.documentElement.removeAttribute(ACTIVE_ATTR)
      teardownPanel()
      activeApplied = false
    }
  }

  state.subscribe(applyActive)

  // 其它面板被激活时自动收起；反之亦然（避免两层覆盖打架）。
  const onOtherActivate = (event: Event): void => {
    const other = (event as CustomEvent).detail as string
    if (other !== PANEL_NAME && state.isOpen()) state.setOpen(false)
  }
  document.addEventListener(ACTIVATE_EVENT, onOtherActivate)
  disposers.push(() => document.removeEventListener(ACTIVATE_EVENT, onOtherActivate))

  // 点侧栏的其它行时收起面板（和技能与工具一致的手感）。
  const onClickSidebarRow = (event: MouseEvent): void => {
    if (!state.isOpen()) return
    const target = event.target as HTMLElement | null
    if (target === null) return
    const ROW = '[class*="sessionRow"], [class*="projectRow"], [class*="searchResultRow"], [class*="searchResultWorkspace"], [class*="newSession"]'
    if (target.closest(ROW) !== null) state.setOpen(false)
  }
  document.addEventListener('click', onClickSidebarRow, true)
  disposers.push(() => document.removeEventListener('click', onClickSidebarRow, true))

  // 中间列被 React 重建后补挂面板。
  const waitObserver = new MutationObserver(() => { if (state.isOpen()) ensurePanel() })
  waitObserver.observe(document.body, { childList: true, subtree: true })
  disposers.push(() => waitObserver.disconnect())

  try {
    disposers.push(mountCallRecSidebarEntry({
      onToggle: () => state.setOpen(!state.isOpen()),
      active: { subscribe: (l) => state.subscribe(l), isOpen: () => state.isOpen() },
    }))
  } catch (error) {
    console.warn('[agentlex-callrec] sidebar entry failed:', error)
  }

  ctx.effect(() => () => {
    for (const d of disposers) { try { d() } catch { /* noop */ } }
    if (activeApplied) document.documentElement.removeAttribute(ACTIVE_ATTR)
    teardownPanel()
  }, 'dsh-legal-suite/callrec: panel')
}
