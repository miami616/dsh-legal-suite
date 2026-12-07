import React from 'react'
import { Maximize2, Minus, Plus, Scan } from 'lucide-react'
import { layoutMind, type MindLayoutNode } from '../mind-layout.ts'

/**
 * 图形化思维导图：横向树布局 + SVG 曲线 + 按分支着色 + 缩放。
 * 布局与解析在 mind-layout.ts（纯函数、有单测），这里只负责画面与交互。
 */
export function CallRecMindMap({ markdown }: { markdown: string }): React.ReactElement {
  const wrapRef = React.useRef<HTMLDivElement | null>(null)
  const [scale, setScale] = React.useState(1)
  const [selected, setSelected] = React.useState<MindLayoutNode | null>(null)
  const layout = React.useMemo(() => layoutMind(markdown), [markdown])

  const fit = React.useCallback((): void => {
    const el = wrapRef.current
    if (el === null || layout === null) return
    setScale(Math.min(1.4, Math.max(0.35, (el.clientWidth - 10) / layout.width)))
  }, [layout])

  React.useEffect(() => { fit() }, [fit])

  if (layout === null) {
    return <div className="cr-mind-empty">思维导图暂无可渲染的层级内容</div>
  }
  const { nodes, edges, width, height } = layout

  return (
    <div className="cr-mind">
      <div className="cr-mind-bar">
        <button type="button" className="cr-icon-button" onClick={fit} aria-label="适应宽度" title="适应宽度"><Maximize2 size={15} /></button>
        <span className="cr-mind-sep" />
        <button type="button" className="cr-icon-button" onClick={() => setScale((s) => Math.max(0.35, s - 0.15))} aria-label="缩小"><Minus size={15} /></button>
        <span className="cr-mind-pct">{Math.round(scale * 100)}%</span>
        <button type="button" className="cr-icon-button" onClick={() => setScale((s) => Math.min(2.5, s + 0.15))} aria-label="放大"><Plus size={15} /></button>
        <span className="cr-mind-sep" />
        <button type="button" className="cr-icon-button" onClick={() => setScale(1)} aria-label="重置缩放" title="重置"><Scan size={15} /></button>
      </div>
      <div className="cr-mind-viewport" ref={wrapRef}>
        <div className="cr-mind-canvas" style={{ width: width * scale, height: height * scale }}>
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }} role="img" aria-label="思维导图">
            {edges.map((e, i) => {
              const midX = (e.x1 + e.x2) / 2
              return <path key={`e${i}`} d={`M ${e.x1} ${e.y1} C ${midX} ${e.y1}, ${midX} ${e.y2}, ${e.x2} ${e.y2}`} fill="none" stroke={e.color} strokeWidth={1.6} opacity={0.8} />
            })}
            {nodes.map((n, i) => {
              const active = selected === n
              return (
                <g
                  key={`n${i}`}
                  className="cr-mind-node"
                  onClick={() => { if (n.hasChildren) setSelected(active ? null : n) }}
                  style={{ cursor: n.hasChildren ? 'pointer' : 'default' }}
                  role={n.hasChildren ? 'button' : undefined}
                  tabIndex={n.hasChildren ? 0 : undefined}
                  onKeyDown={(e) => { if (n.hasChildren && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSelected(active ? null : n) } }}
                  aria-label={n.hasChildren ? `${n.full}，展开要点` : n.full}
                >
                  <title>{n.full}</title>
                  {active && <rect x={n.x - 6} y={n.y - 15} width={n.w + 12} height={30} rx={7} fill="none" stroke={n.color} strokeWidth={1.2} opacity={0.7} />}
                  <text x={n.x} y={n.y} fontSize={13} fill={active ? n.color : 'var(--cr-text)'} fontWeight={n.depth <= 1 ? 600 : 400} dominantBaseline="middle">{n.text}</text>
                  {n.hasChildren
                    ? <circle cx={n.dotX} cy={n.y} r={5} fill="var(--cr-surface)" stroke={n.color} strokeWidth={1.8} />
                    : <circle cx={n.dotX} cy={n.y} r={5} fill={n.color} />}
                </g>
              )
            })}
          </svg>
        </div>
      </div>
      {selected !== null && (
        <div className="cr-mind-detail">
          <header>
            <strong style={{ color: selected.color }}>{selected.full}</strong>
            <button type="button" className="cr-icon-button" onClick={() => setSelected(null)} aria-label="收起要点"><Minus size={14} /></button>
          </header>
          <ul>{selected.details.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      )}
      <p className="cr-mind-hint">{nodes.some((n) => n.hasChildren) ? '点击带空心圆点的节点查看更深层级要点；可缩放查看。' : '可缩放查看。'}</p>
    </div>
  )
}
