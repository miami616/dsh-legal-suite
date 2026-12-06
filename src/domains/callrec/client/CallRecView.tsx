/**
 * 我的录音 — 独立面板外壳。
 *
 * 从「技能与工具 → 小工具」里拆出来单独成页后，这里负责面板自身的标题栏与关闭，
 * 录音列表/详情仍由 CallRecPage 渲染（它只管内容，不管自己挂在哪）。
 */
import React from 'react'
import { CallRecPage } from './CallRecPage.tsx'

export function CallRecView({ onClose }: { onClose: () => void }): React.ReactElement {
  return (
    <div className="cr-view" data-agentlex-callrec-view="">
      <div className="cr-view-bar">
        <span className="cr-view-title">我的录音</span>
        <span className="cr-grow" />
        <button className="cr-view-close" type="button" onClick={onClose} aria-label="关闭我的录音">
          关闭
        </button>
      </div>
      <div className="cr-view-body">
        <CallRecPage />
      </div>
    </div>
  )
}
