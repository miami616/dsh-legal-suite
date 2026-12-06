/**
 * 我的录音 — 边栏入口（独立一级入口，排在「技能与工具」下面）。
 *
 * 复用共享的 sidebar-entry-core 注入逻辑。familySelectors 指向技能与工具那一行，
 * position='after' 就把它排在技能与工具的正下方——用户明确要求这个位置。
 */
import { mountSidebarEntry as mountSharedSidebarEntry } from '../../../shared/sidebar-entry-core.ts'

/** 稳定 data 属性标识注入的入口行。 */
export const CALLREC_ENTRY_SELECTOR = '[data-agentlex-callrec-entry]'

/** 内联图标：声波（与业务域 16px 线性图标一致）。 */
const ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8h1.2"/><path d="M5.4 5v6"/><path d="M8 3v10"/><path d="M10.6 5.4v5.2"/><path d="M13.5 8h-1.2"/></svg>'

export interface CallRecSidebarEntryOptions {
  onToggle(): void
  active?: {
    subscribe(listener: () => void): () => void
    isOpen(): boolean
  }
}

export function mountCallRecSidebarEntry(options: CallRecSidebarEntryOptions): () => void {
  return mountSharedSidebarEntry({
    rowAttribute: 'data-agentlex-callrec-entry',
    rowSelector: CALLREC_ENTRY_SELECTOR,
    plugin: 'callrec',
    icon: ICON,
    css: { entry: 'cr-entry', entryIcon: 'cr-entry-icon', entryLabel: 'cr-entry-label' },
    label: () => '我的录音',
    tooltip: () => '我的录音 · 通话 / 现场 / 会议（含讯飞耳机同步）',
    onToggle: options.onToggle,
    position: 'after',
    familySelectors: ['[data-agentlex-skills-entry]'],
    active: options.active,
  })
}
