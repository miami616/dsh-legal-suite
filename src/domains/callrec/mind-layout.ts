/**
 * mind-layout.ts — 把讯飞 mind（层级 Markdown）排成横向思维导图的纯函数。
 *
 * 与渲染无关，便于单测：解析层级 → 生成节点/连线坐标 → 计算画布尺寸。
 * 布局约定：根在最左，分支居中，叶在右；按列取最大宽度定列位，避免长短标签互相压住。
 */

export interface MindTreeNode {
  text: string
  level: number
  children: MindTreeNode[]
}

export interface MindLayoutNode {
  /** 画布上显示的文本（过长会截断并加省略号） */
  text: string
  /** 原始完整文本，用于 title 与详情面板 */
  full: string
  x: number
  y: number
  /** 文本宽度（含截断后的实际宽度） */
  w: number
  color: string
  depth: number
  /** 圆点横坐标：文本右端 */
  dotX: number
  /** 是否还有未渲染的更深层级（点击可展开） */
  hasChildren: boolean
  /** 未渲染的深层要点 */
  details: string[]
}

export interface MindLayoutEdge {
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
}

export interface MindLayout {
  nodes: MindLayoutNode[]
  edges: MindLayoutEdge[]
  width: number
  height: number
  /** 实际渲染到第几层（从根算 0） */
  renderDepth: number
}

export const MIND_FONT = 13
export const MIND_ROW_H = 46
export const MIND_COL_GAP = 46
export const MIND_MAX_CHARS = 20

const BRANCH_COLORS = ['#f59e0b', '#22d3ee', '#a3e635', '#9ca3af', '#ec4899', '#8b5cf6', '#10b981', '#ef4444']
const LEAF_COLORS = ['#22c55e', '#a855f7', '#3b82f6', '#a855f7', '#22d3ee', '#ef4444', '#a3e635', '#22c55e', '#9ca3af', '#f59e0b']
const ROOT_COLOR = '#3b82f6'

/** 中日韩全角字符按 1em 计，其余按 0.62em 估。 */
export function mindTextWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? MIND_FONT : MIND_FONT * 0.62
  return Math.ceil(w)
}

export function truncateMindText(text: string): string {
  return text.length > MIND_MAX_CHARS ? `${text.slice(0, MIND_MAX_CHARS - 1)}…` : text
}

/** 解析 Markdown 标题层级为树；无标题时返回 null。单根节点会被提为根。 */
export function parseMind(markdown: string): MindTreeNode | null {
  const root: MindTreeNode = { text: '', level: 0, children: [] }
  const stack: MindTreeNode[] = [root]
  for (const raw of String(markdown ?? '').split('\n')) {
    const m = /^(#{1,6})\s+(.*)$/.exec(raw.trim())
    if (m === null) continue
    const level = m[1].length
    const text = m[2].trim()
    if (text === '') continue
    const node: MindTreeNode = { text, level, children: [] }
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
    stack[stack.length - 1].children.push(node)
    stack.push(node)
  }
  if (root.children.length === 0) return null
  if (root.children.length === 1) {
    const only = root.children[0]
    // 若只有一个顶层标题，它就是根；避免再套一层虚构节点
    return only
  }
  return { text: '纪要', level: 1, children: root.children }
}

function maxLevelOf(node: MindTreeNode): number {
  return node.children.reduce((m, c) => Math.max(m, maxLevelOf(c)), node.level)
}

function collectDeeper(node: MindTreeNode, renderLevel: number, out: string[]): void {
  for (const child of node.children) {
    if (child.level > renderLevel) out.push(child.text)
    collectDeeper(child, renderLevel, out)
  }
}

/** 层级树 → 画布坐标。默认渲染根 + 两层（分支与子议题），更深的转成 details。 */
export function layoutMind(markdown: string, options: { renderDepth?: number } = {}): MindLayout | null {
  const root = parseMind(markdown)
  if (root === null) return null
  const renderDepth = Math.max(0, Math.min(options.renderDepth ?? 2, maxLevelOf(root) - root.level))

  // 第一遍：建结构，算出每列最大宽度
  interface Draft { node: MindTreeNode; depth: number; text: string; w: number; details: string[]; hasChildren: boolean; children: Draft[]; y: number; color: string; parent?: Draft }
  let branchIndex = 0
  let leafIndex = 0

  const build = (node: MindTreeNode, depth: number, parent: Draft | undefined): Draft => {
    const text = truncateMindText(node.text)
    const renderedKids = node.children.filter((c) => c.level <= root.level + renderDepth)
    const color = depth === 0
      ? ROOT_COLOR
      : depth === 1
        ? BRANCH_COLORS[branchIndex++ % BRANCH_COLORS.length]
        : LEAF_COLORS[leafIndex++ % LEAF_COLORS.length]
    const details: string[] = []
    if (depth >= 1) collectDeeper(node, root.level + renderDepth, details)
    const draft: Draft = {
      node, depth, text, w: mindTextWidth(text), details, hasChildren: details.length > 0,
      children: [], y: 0, color, parent,
    }
    draft.children = renderedKids.map((c) => build(c, depth + 1, draft))
    return draft
  }
  const tree = build(root, 0, undefined)

  const colMax: number[] = []
  const walk = (d: Draft): void => {
    colMax[d.depth] = Math.max(colMax[d.depth] ?? 0, d.w)
    d.children.forEach(walk)
  }
  walk(tree)
  const colX: number[] = []
  let cursor = 16
  for (let d = 0; d < colMax.length; d += 1) {
    colX[d] = cursor
    cursor += (colMax[d] ?? 0) + MIND_COL_GAP
  }

  // 第二遍：叶子按序占行，父节点取子节点纵向中点
  let nextLeafRow = 0
  const assignY = (d: Draft): void => {
    if (d.children.length === 0) {
      d.y = nextLeafRow * MIND_ROW_H + MIND_ROW_H / 2
      nextLeafRow += 1
      return
    }
    d.children.forEach(assignY)
    d.y = d.children.reduce((s, c) => s + c.y, 0) / d.children.length
  }
  assignY(tree)

  const nodes: MindLayoutNode[] = []
  const edges: MindLayoutEdge[] = []
  const flatten = (d: Draft): void => {
    const x = colX[d.depth]
    nodes.push({
      text: d.text, full: d.node.text, x, y: d.y, w: d.w,
      color: d.color, depth: d.depth, dotX: x + d.w + 14,
      hasChildren: d.hasChildren, details: d.details,
    })
    if (d.parent !== undefined) {
      edges.push({
        x1: colX[d.parent.depth] + d.parent.w + 14,
        y1: d.parent.y,
        x2: x - 10,
        y2: d.y,
        color: d.color,
      })
    }
    d.children.forEach(flatten)
  }
  flatten(tree)

  const width = Math.max(...nodes.map((n) => n.dotX + 30), 120)
  const height = Math.max(nextLeafRow * MIND_ROW_H, MIND_ROW_H) + 8
  return { nodes, edges, width, height, renderDepth }
}
