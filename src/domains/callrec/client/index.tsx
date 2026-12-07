/**
 * dsh-legal-suite/callrec — browser half。
 *
 * 界面形态：**宿主原生面板**。
 *   · `main`（keyed）注册 key=`callrec` → 中央列渲染录音页，与宿主其它面板平等切换；
 *   · `sidebar.panellist` 注册 id=`callrec`, order=80 → 侧栏面板列表里的「我的录音」，
 *     排在 MediaHub（order 87）之前。
 *
 * 旧实现是把一个绝对定位的覆盖层塞进会话列，还要靠 DOM 注入侧栏行。那样有两个硬伤：
 * 覆盖层会盖住整个中央列，点侧栏其它面板时面板不会关，表现为「卡在录音页出不去」；
 * 行位置也只能靠选择器猜。改成原生面板后两个问题都由宿主处理。
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { CallRecPage } from './CallRecPage.tsx'
import { CALLREC_CSS } from './callrec.css.ts'
import { mountSidebarEntry } from '../../../shared/sidebar-entry-core.ts'

export const name = 'dsh-legal-suite/callrec'

const STYLE_ATTR = 'data-agentlex-callrec-css'
/** 与 `main` 的 key、`sidebar.panellist` 的 id 保持一致。 */
const PANEL_KEY = 'callrec'
/** 面板在侧栏列表中的位置：小于 MediaHub 的 87，排它上面。 */
const PANEL_ORDER = 80

/** 注入录音页样式（幂等；卸载时移除）。 */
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

/** 用到的槽服务面（真实类型在宿主渲染层，这里只描述形状）。 */
interface SlotService {
  inject?(key: string, callback: () => () => void): (() => void) | undefined
  register(spec: Record<string, unknown>, component: unknown): () => void
}

/** 布局服务：切回对话用 `selectPanel(null)`。 */
interface LayoutService {
  selectPanel(panelId: string | null): void
}

/** 注入行用的图标（字符串，DOM 注入不吃 React 组件）。 */
const ENTRY_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8h1.2"/><path d="M5.4 5v6"/><path d="M8 3.2v9.6"/><path d="M10.6 5.4v5.2"/><path d="M13.5 8h-1.2"/></svg>'

/** 面板是否正被选中：给注入行做高亮用。取不到就当作未选中。 */
function panelInfoBridge(layout: LayoutService | undefined): { subscribe(l: () => void): () => void; isOpen(): boolean } | undefined {
  const info = (layout as unknown as { panelInfo?: { subscribe?: (l: () => void) => () => void; getSnapshot?: () => { activePanelId?: string | null } } } | undefined)?.panelInfo
  if (info === undefined || typeof info.subscribe !== 'function') return undefined
  const isOpen = (): boolean => {
    try { return info.getSnapshot?.()?.activePanelId === PANEL_KEY } catch { return false }
  }
  return { subscribe: (l) => info.subscribe!(l), isOpen }
}

/** 侧栏面板图标（16px 线性，与 MediaHub 等条目同一视觉语言）。 */
function RecordIcon({ size = 16 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 8h1.2" />
      <path d="M5.4 5v6" />
      <path d="M8 3.2v9.6" />
      <path d="M10.6 5.4v5.2" />
      <path d="M13.5 8h-1.2" />
    </svg>
  )
}

export function apply(ctx: ClientContext): void {
  const disposeCss = injectCallRecCss()
  ctx.effect(() => () => disposeCss(), 'dsh-legal-suite/callrec: styles')

  const readService = <T,>(key: string): T | undefined => {
    try {
      const getter = (ctx as unknown as { get?: (name: string) => unknown }).get
      if (typeof getter === 'function') return getter.call(ctx, key) as T | undefined
      return (ctx as unknown as Record<string, unknown>)[key] as T | undefined
    } catch {
      // cordis 对「未在 inject 里声明」的服务取值会抛错，这里必须吞掉：
      // 这个 apply 与其它域共用同一个 bundle，抛出去会把整个套件界面带崩。
      return undefined
    }
  }
  const slots = readService<SlotService>('slots')
  if (slots === undefined) {
    console.warn('[agentlex-callrec] 宿主没有 slots 服务，录音面板未注册')
    return
  }
  const layout = readService<LayoutService>('layout')

  /** 关掉面板回到对话；布局服务不可用时静默降级。 */
  const closePanel = (): void => {
    try { layout?.selectPanel(null) } catch { /* 宿主未提供 layout 时只能靠侧栏切换 */ }
  }

  /** 中央面板内容。组件只创建一次，避免每次注入都换类型导致重挂。 */
  const CallRecPanel = (): React.ReactElement => (
    <div className="cr-view" data-agentlex-callrec-view="">
      <CallRecPage onClose={closePanel} />
    </div>
  )

  // 老版宿主没有 slots.inject 时直接注册（此时声明已就绪）
  const registerPanel = (): (() => void) => slots.register({ name: 'main', key: PANEL_KEY }, CallRecPanel)

  const mount = (slot: string, register: () => () => void, label: string): void => {
    try {
      if (typeof slots.inject === 'function') {
        const injected = slots.inject(slot, register)
        if (injected !== undefined) {
          ctx.effect(() => () => injected(), `dsh-legal-suite/callrec: ${label}`)
          return
        }
      }
    } catch (error) {
      console.warn(`[agentlex-callrec] ${slot} inject 失败：`, error)
    }
    try {
      const dispose = register()
      ctx.effect(() => () => dispose(), `dsh-legal-suite/callrec: ${label}`)
    } catch (error) {
      console.warn(`[agentlex-callrec] ${slot} 注册失败：`, error)
    }
  }

  mount('main', registerPanel, 'panel')

  // 侧栏条目走注入行，由「法律事务」折叠组统一收纳（与诉讼/非诉/任务/技能工具并列），
  // 组本身位于宿主面板列表上方，因此视觉上排在「插件」之上。
  try {
    const disposeEntry = mountSidebarEntry({
      rowAttribute: 'data-agentlex-callrec-entry',
      rowSelector: '[data-agentlex-callrec-entry]',
      plugin: PANEL_KEY,
      icon: ENTRY_ICON,
      css: { entry: 'cr-entry', entryIcon: 'cr-entry-icon', entryLabel: 'cr-entry-label' },
      label: () => '我的录音',
      tooltip: () => '我的录音 · 通话 / 现场 / 会议',
      onToggle: () => { try { layout?.selectPanel(PANEL_KEY) } catch { /* 宿主无 layout 时忽略 */ } },
      position: 'after',
      familySelectors: ['[data-agentlex-skills-entry]', '[data-agentlex-callrec-entry]'],
      active: panelInfoBridge(layout),
    })
    ctx.effect(() => () => disposeEntry(), 'dsh-legal-suite/callrec: sidebar entry')
  } catch (error) {
    console.warn('[agentlex-callrec] 侧栏条目注入失败：', error)
  }
}
