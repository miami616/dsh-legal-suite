/**
 * dsh-legal-suite/callrec — browser half。
 *
 * 界面形态：并入「技能与工具 → 小工具」（分组「录音与通话」，卡片「通话录音」），
 * 由 skills-tools 域在面板内直接渲染 CallRecPage。本入口只负责注入样式。
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { CALLREC_CSS } from './callrec.css.ts'

export const name = 'dsh-legal-suite/callrec'

const STYLE_ATTR = 'data-agentlex-callrec-css'

/** 注入通话录音页样式（幂等；卸载时移除）。 */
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

export function apply(ctx: ClientContext): void {
  const disposeCss = injectCallRecCss()
  ctx.effect(() => () => disposeCss(), 'dsh-legal-suite/callrec: styles')
}
