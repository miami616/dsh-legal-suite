import React from 'react'
import { CallRecPage } from './CallRecPage.tsx'

/** 独立录音工作台外壳；标题、关闭与页面操作由页面统一组织。 */
export function CallRecView({ onClose }: { onClose: () => void }): React.ReactElement {
  return (
    <div className="cr-view" data-agentlex-callrec-view="">
      <CallRecPage onClose={onClose} />
    </div>
  )
}
