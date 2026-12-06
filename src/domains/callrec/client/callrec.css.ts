/**
 * callrec.css.ts — 通话录音页样式。
 *
 * 排版基线（8pt 栅格）：
 *   容器内边距 24px / 顶部 20px；工具条与内容之间 18px；两栏间距 16px；
 *   卡片圆角 12px、1px 边框 + 极淡投影；列表行 12px/16px；详情 22px/24px。
 * 选择器全部限定在 [data-agentlex-callrec-root]。
 */
export const CALLREC_CSS = `
[data-agentlex-callrec-root] {
  --cr-accent: var(--alx-accent, var(--accent, #3b6ef6));
  --cr-accent-soft: color-mix(in srgb, var(--cr-accent) 10%, transparent);
  --cr-bg: #ffffff;
  --cr-bg-soft: #f7f7f9;
  --cr-fg: #1b1b1f;
  --cr-fg-muted: #5f6068;
  --cr-fg-subtle: #8e8f98;
  --cr-border: #e9e9ee;
  --cr-ok: #16794a;
  --cr-danger: #c62828;
  --cr-radius: 12px;
  --cr-shadow: 0 1px 2px rgb(16 24 40 / .04);
  --cr-gap: 16px;

  /* DSH 主题优先，取不到时用上面的字面量 */
  --cr-bg: var(--dsw-alias-bg-layer-1, #ffffff);
  --cr-bg-soft: var(--paper-inset, #f7f7f9);
  --cr-fg: var(--dsw-alias-label-primary, #1b1b1f);
  --cr-fg-muted: var(--dsw-alias-label-secondary, #5f6068);
  --cr-fg-subtle: var(--dsw-alias-label-tertiary, #8e8f98);
  --cr-border: var(--dsw-alias-border-l2, #e9e9ee);

  color-scheme: var(--dsw-color-scheme, light);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
  box-sizing: border-box;
}
[data-agentlex-callrec-root] *,
[data-agentlex-callrec-root] *::before,
[data-agentlex-callrec-root] *::after { box-sizing: border-box; }

html[data-color-scheme="dark"] [data-agentlex-callrec-root] {
  --cr-bg: #1e1e22;
  --cr-bg-soft: #26262b;
  --cr-fg: #f1f1f4;
  --cr-fg-muted: #a8a8b0;
  --cr-fg-subtle: #7d7d88;
  --cr-border: #33333b;
  --cr-shadow: 0 1px 2px rgb(0 0 0 / .3);
}

/* ── 独立面板外壳（「我的录音」不再嵌在技能与工具里）── */
[data-agentlex-callrec-view] {
  position: absolute;
  inset: 0;
  z-index: 60;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  color: var(--dsw-alias-label-primary, #1b1b1f);

  /* 面板壳不在 [data-agentlex-callrec-root] 内，变量要在这里再定义一份 */
  --cr-accent: var(--alx-accent, var(--accent, #3b6ef6));
  --cr-accent-soft: color-mix(in srgb, var(--cr-accent) 10%, transparent);
  --cr-bg: var(--dsw-alias-bg-layer-1, #ffffff);
  --cr-bg-soft: var(--paper-inset, #f7f7f9);
  --cr-fg: var(--dsw-alias-label-primary, #1b1b1f);
  --cr-fg-muted: var(--dsw-alias-label-secondary, #5f6068);
  --cr-fg-subtle: var(--dsw-alias-label-tertiary, #8e8f98);
  --cr-border: var(--dsw-alias-border-l2, #e9e9ee);
  --cr-ok: #16794a;
  --cr-danger: #c62828;
  --cr-radius: 12px;
  --cr-shadow: 0 1px 2px rgb(16 24 40 / .04);
  --cr-gap: 16px;
}
html[data-color-scheme="dark"] [data-agentlex-callrec-view] {
  --cr-bg: #1e1e22;
  --cr-bg-soft: #26262b;
  --cr-fg: #f1f1f4;
  --cr-fg-muted: #a8a8b0;
  --cr-fg-subtle: #7d7d88;
  --cr-border: #33333b;
}
[data-agentlex-callrec-view] .cr-view-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 20px;
  border-bottom: 1px solid var(--cr-border);
}
[data-agentlex-callrec-view] .cr-view-title {
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -.01em;
  color: var(--cr-fg);
}
[data-agentlex-callrec-view] .cr-view-close {
  height: 30px;
  padding: 0 12px;
  font-size: 12.5px;
  border: 1px solid var(--cr-border);
  border-radius: 8px;
  background: var(--cr-bg);
  color: var(--cr-fg-muted);
  cursor: pointer;
  transition: background .15s ease, color .15s ease;
}
[data-agentlex-callrec-view] .cr-view-close:hover { background: var(--cr-bg-soft); color: var(--cr-fg); }
[data-agentlex-callrec-view] .cr-view-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
}

/* ── 边栏入口行（排在「技能与工具」正下方）── */
[data-agentlex-callrec-entry] {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: center;
  column-gap: 6px;
  width: calc(100% - 12px);
  min-height: 30px;
  margin: 1px 6px 2px;
  padding: 0 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5f6068);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background .15s ease, color .15s ease;
}
[data-agentlex-callrec-entry]:hover {
  background: var(--paper-inset, #f2f2f5);
  color: var(--dsw-alias-label-primary, #1b1b1f);
}
[data-agentlex-callrec-entry] .cr-entry-icon { display: inline-flex; align-items: center; justify-content: center; }
[data-agentlex-callrec-entry] .cr-entry-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
html[data-agentlex-callrec-active] [data-agentlex-callrec-entry] {
  background: color-mix(in srgb, var(--accent, #3b6ef6) 12%, transparent);
  color: var(--accent, #3b6ef6);
}

/* ── 页面容器：.cr-page 自身就带 data 属性，必须用「同元素」选择器，
      否则 [data-...] .cr-page 只匹配后代，根节点的 padding 永远不生效。 ── */
[data-agentlex-callrec-root].cr-page,
[data-agentlex-callrec-root] .cr-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 520px;
  padding: 20px 24px 24px;
  color: var(--cr-fg);
  font-size: 13px;
}

/* ── 工具条：拆成主/次两层。主行只放「找什么 + 干什么」，
      次要操作收进第二行，避免一横排挤九个控件。 ── */
[data-agentlex-callrec-root] .cr-toolbar {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 0 2px 12px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--cr-border);
}
[data-agentlex-callrec-root] .cr-toolbar-top {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
[data-agentlex-callrec-root] .cr-toolbar-sub {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  flex-wrap: wrap;
}
[data-agentlex-callrec-root] .cr-search {
  flex: 1 1 auto;
  min-width: 0;
  height: 32px;
  padding: 0 12px;
  font-size: 13px;
  border: 1px solid var(--cr-border);
  border-radius: 9px;
  background: var(--cr-bg-soft);
  color: var(--cr-fg);
  outline: none;
  transition: border-color .15s ease, background .15s ease, box-shadow .15s ease;
}
[data-agentlex-callrec-root] .cr-search::placeholder { color: var(--cr-fg-subtle); }
[data-agentlex-callrec-root] .cr-search:focus {
  border-color: var(--cr-accent);
  background: var(--cr-bg);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--cr-accent) 13%, transparent);
}
[data-agentlex-callrec-root] .cr-snippet {
  font-size: 11.5px; line-height: 1.6; color: var(--cr-fg-muted);
  margin-top: 4px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
[data-agentlex-callrec-root] .cr-stat {
  font-size: 12px;
  color: var(--cr-fg-subtle);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
[data-agentlex-callrec-root] .cr-stat b { color: var(--cr-fg); font-weight: 600; }
[data-agentlex-callrec-root] .cr-grow { flex: 1; }
/* 次要操作：默认无边框，只有 hover 才显形，视觉上退到背景里 */
[data-agentlex-callrec-root] button.cr-btn.ghost {
  height: 26px;
  padding: 0 9px;
  border-color: transparent;
  background: transparent;
  color: var(--cr-fg-muted);
  font-size: 12px;
}
[data-agentlex-callrec-root] button.cr-btn.ghost:hover {
  background: var(--cr-bg-soft);
  color: var(--cr-fg);
  border-color: transparent;
}

/* ── 两栏 ── */
[data-agentlex-callrec-root] .cr-cols {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: var(--cr-gap);
  flex: 1 1 auto;
  min-height: 0;
  align-items: stretch;
}
@media (max-width: 900px) {
  [data-agentlex-callrec-root] .cr-cols { grid-template-columns: 1fr; }
}

[data-agentlex-callrec-root] .cr-list,
[data-agentlex-callrec-root] .cr-detail {
  background: var(--cr-bg);
  border: 1px solid var(--cr-border);
  border-radius: var(--cr-radius);
  box-shadow: var(--cr-shadow);
  min-height: 0;
  height: 100%;
  overflow: auto;
}

/* ── 列表 ── */
/* 分组头：滚动时钉在顶部，方便知道自己在哪个月 */
[data-agentlex-callrec-root] .cr-group-head {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 9px 16px 7px;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: .04em;
  color: var(--cr-fg-subtle);
  background: color-mix(in srgb, var(--cr-bg) 94%, transparent);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-bottom: 1px solid color-mix(in srgb, var(--cr-border) 70%, transparent);
}
[data-agentlex-callrec-root] .cr-group-head em {
  font-style: normal;
  font-weight: 500;
  letter-spacing: 0;
  opacity: .7;
}
[data-agentlex-callrec-root] .cr-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 14px 11px;
  cursor: pointer;
  border-bottom: 1px solid color-mix(in srgb, var(--cr-border) 58%, transparent);
  transition: background .15s ease;
}
[data-agentlex-callrec-root] .cr-row:last-child { border-bottom: 0; }
[data-agentlex-callrec-root] .cr-row:hover { background: var(--cr-bg-soft); }
[data-agentlex-callrec-root] .cr-row.is-on {
  background: var(--cr-accent-soft);
  box-shadow: inset 2px 0 0 var(--cr-accent);
}
/* 主行：名字 + 时长。只放这两样，其余全部下沉到副行 */
[data-agentlex-callrec-root] .cr-row-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
[data-agentlex-callrec-root] .cr-who {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--cr-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-agentlex-callrec-root] .cr-dur {
  flex: none;
  font-size: 11.5px;
  color: var(--cr-fg-subtle);
  font-variant-numeric: tabular-nums;
}
/* 副行：来源 + 时间 + 关键状态，弱化处理 */
[data-agentlex-callrec-root] .cr-row-sub {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--cr-fg-subtle);
  font-variant-numeric: tabular-nums;
}
[data-agentlex-callrec-root] .cr-row-sub > span { white-space: nowrap; }
[data-agentlex-callrec-root] .cr-row-sub .cr-tag { padding: 0 5px; font-size: 10px; line-height: 1.6; }
[data-agentlex-callrec-root] .cr-more {
  display: block;
  margin: 12px 14px 14px;
  width: calc(100% - 28px);
  height: 32px;
  border: 1px dashed var(--cr-border);
  border-radius: 8px;
  background: transparent;
  color: var(--cr-fg-muted);
  font-size: 12px;
  cursor: pointer;
  transition: background .15s ease, color .15s ease;
}
[data-agentlex-callrec-root] .cr-more:hover { background: var(--cr-bg-soft); color: var(--cr-fg); }
[data-agentlex-callrec-root] .cr-tag {
  flex: none;
  font-size: 10.5px;
  line-height: 1.5;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--cr-bg-soft);
  color: var(--cr-fg-muted);
  border: 1px solid var(--cr-border);
}
[data-agentlex-callrec-root] .cr-tag.ok { color: var(--cr-ok); border-color: color-mix(in srgb, var(--cr-ok) 32%, transparent); }
[data-agentlex-callrec-root] .cr-tag.busy { color: var(--cr-accent); border-color: color-mix(in srgb, var(--cr-accent) 32%, transparent); }
[data-agentlex-callrec-root] .cr-tag.warn { color: #c2740b; border-color: color-mix(in srgb, #c2740b 34%, transparent); }
/* 详情里的「识别来源」是说明文字，不是渠道徽章，单独一个类，避免与 .cr-src 冲突 */
[data-agentlex-callrec-root] .cr-src-note {
  margin-left: 6px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--cr-fg-subtle);
  letter-spacing: 0;
}

/* ── 详情 ── */
[data-agentlex-callrec-root] .cr-detail { padding: 22px 24px 28px; }
[data-agentlex-callrec-root] .cr-detail-head { display: flex; flex-direction: column; gap: 6px; }
[data-agentlex-callrec-root] .cr-detail-title { display: flex; align-items: center; gap: 8px; }
[data-agentlex-callrec-root] .cr-detail-name {
  font-size: 17px; font-weight: 650; letter-spacing: -.012em; line-height: 1.35;
}
[data-agentlex-callrec-root] .cr-detail-meta {
  font-size: 12px; color: var(--cr-fg-subtle); font-variant-numeric: tabular-nums;
}

/* ── 播放器 ── */
[data-agentlex-callrec-root] .cr-player-box {
  margin: 16px 0;
  padding: 10px 14px;
  border: 1px solid var(--cr-border);
  border-radius: 10px;
  background: var(--cr-bg-soft);
}
[data-agentlex-callrec-root] .cr-player { display: flex; align-items: center; gap: 12px; }
[data-agentlex-callrec-root] .cr-audio { display: none; }
[data-agentlex-callrec-root] button.cr-play {
  flex: none; width: 34px; height: 34px; border-radius: 50%; border: 0;
  background: var(--cr-accent); color: #fff; cursor: pointer; padding: 0;
  display: flex; align-items: center; justify-content: center;
  font-size: 12px; line-height: 1;
  transition: transform .12s ease, filter .12s ease;
}
[data-agentlex-callrec-root] button.cr-play:hover { filter: brightness(1.06); }
[data-agentlex-callrec-root] button.cr-play:active { transform: scale(.94); }
[data-agentlex-callrec-root] .cr-kinds { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--cr-bg-soft); border: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-kind {
  border: 0; background: transparent; color: var(--cr-fg-muted);
  font-size: 12px; padding: 4px 12px; border-radius: 6px; cursor: pointer;
}
[data-agentlex-callrec-root] .cr-kind.is-on { background: var(--cr-bg); color: var(--cr-fg); box-shadow: 0 1px 2px rgb(0 0 0 / .08); font-weight: 600; }

[data-agentlex-callrec-root] .cr-thumb {
  position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px;
  border-radius: 50%; background: var(--cr-accent); box-shadow: 0 1px 4px rgb(0 0 0 / .25);
  opacity: 0; transition: opacity .12s ease; pointer-events: none;
}
[data-agentlex-callrec-root] .cr-track:hover .cr-thumb,
[data-agentlex-callrec-root] .cr-track.is-drag .cr-thumb { opacity: 1; }
[data-agentlex-callrec-root] .cr-track { touch-action: none; }

[data-agentlex-callrec-root] .cr-track {
  position: relative; flex: 1; height: 4px; border-radius: 2px;
  background: color-mix(in srgb, var(--cr-fg) 12%, transparent);
  cursor: pointer;
}
[data-agentlex-callrec-root] .cr-fill {
  position: absolute; inset: 0 auto 0 0; border-radius: 2px;
  background: var(--cr-accent); width: 0;
}
[data-agentlex-callrec-root] .cr-time {
  flex: none; font-size: 11.5px; color: var(--cr-fg-subtle);
  font-variant-numeric: tabular-nums; letter-spacing: .02em;
}

/* ── 操作 ── */
[data-agentlex-callrec-root] .cr-actions { display: flex; gap: 8px; flex-wrap: wrap; }
[data-agentlex-callrec-root] .cr-sel { margin-right: 2px; accent-color: var(--cr-accent); cursor: pointer; }
[data-agentlex-callrec-root] .cr-kind-tag {
  flex: none; font-size: 10.5px; line-height: 1; padding: 3px 6px; border-radius: 5px;
  background: color-mix(in srgb, var(--cr-accent) 14%, transparent);
  color: var(--cr-accent); letter-spacing: .02em;
}
[data-agentlex-callrec-root] .cr-kind-tag.is-meeting {
  background: color-mix(in srgb, var(--cr-ok) 16%, transparent); color: var(--cr-ok);
}
/* ── 来源徽章：同一列表里要一眼分清录音是从哪来的 ── */
[data-agentlex-callrec-root] .cr-src {
  flex: none; font-size: 10px; line-height: 1; padding: 3px 6px; border-radius: 5px;
  background: var(--cr-bg-soft); color: var(--cr-fg-muted);
  border: 1px solid var(--cr-border); letter-spacing: .02em;
}
[data-agentlex-callrec-root] .cr-src-yunxi {
  color: #2f6bd8; border-color: color-mix(in srgb, #2f6bd8 30%, transparent);
  background: color-mix(in srgb, #2f6bd8 10%, transparent);
}
[data-agentlex-callrec-root] .cr-src-viaim {
  color: #c85a1a; border-color: color-mix(in srgb, #c85a1a 30%, transparent);
  background: color-mix(in srgb, #c85a1a 10%, transparent);
}
[data-agentlex-callrec-root] .cr-src-icloud {
  color: #5a6b7d; border-color: color-mix(in srgb, #5a6b7d 30%, transparent);
  background: color-mix(in srgb, #5a6b7d 10%, transparent);
}
[data-agentlex-callrec-root] .cr-src-auday {
  color: #2f8f5b; border-color: color-mix(in srgb, #2f8f5b 30%, transparent);
  background: color-mix(in srgb, #2f8f5b 10%, transparent);
}
[data-agentlex-callrec-root] .cr-edit {
  display: grid; gap: 8px; padding: 12px; border-radius: 10px;
  border: 1px solid var(--cr-border); background: var(--cr-bg-soft);
}
[data-agentlex-callrec-root] .cr-edit label {
  display: grid; grid-template-columns: 72px 1fr; align-items: center; gap: 8px;
  font-size: 12.5px; color: var(--cr-fg);
}
[data-agentlex-callrec-root] .cr-edit input,
[data-agentlex-callrec-root] .cr-edit select {
  height: 32px; border-radius: 8px; border: 1px solid var(--cr-border);
  background: var(--cr-bg); color: var(--cr-fg); font-size: 12.5px; padding: 0 8px; min-width: 0;
}
[data-agentlex-callrec-root] .cr-edit-foot { display: flex; justify-content: flex-end; gap: 8px; }
[data-agentlex-callrec-root] button.cr-btn.danger { color: #c0392b; border-color: color-mix(in srgb, #c0392b 34%, transparent); }
[data-agentlex-callrec-root] button.cr-btn.danger:hover { background: color-mix(in srgb, #c0392b 10%, transparent); }
[data-agentlex-callrec-root] button.cr-btn {
  appearance: none;
  border: 1px solid var(--cr-border);
  background: var(--cr-bg);
  color: var(--cr-fg);
  height: 30px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 12.5px;
  cursor: pointer;
  transition: background .12s ease, transform .1s ease;
}
[data-agentlex-callrec-root] button.cr-btn:hover { background: var(--cr-bg-soft); }
[data-agentlex-callrec-root] button.cr-btn:active { transform: scale(.985); }
[data-agentlex-callrec-root] button.cr-btn.primary {
  background: var(--cr-accent); border-color: transparent; color: #fff;
}
[data-agentlex-callrec-root] button.cr-btn.primary:hover { filter: brightness(1.05); background: var(--cr-accent); }
[data-agentlex-callrec-root] button.cr-btn:disabled { opacity: .45; cursor: default; }

/* ── 分区 ── */
[data-agentlex-callrec-root] .cr-sec-title {
  margin: 22px 0 10px;
  font-size: 12px;
  font-weight: 650;
  color: var(--cr-fg-muted);
  letter-spacing: .03em;
}
[data-agentlex-callrec-root] .cr-src {
  margin-left: 8px; padding: 1px 7px; border-radius: 5px;
  background: var(--cr-bg-soft); border: 1px solid var(--cr-border);
  color: var(--cr-fg-subtle); font-size: 10.5px; font-weight: 400; letter-spacing: 0;
}
[data-agentlex-callrec-root] .cr-text {
  font-size: 13px;
  line-height: 1.85;
  white-space: pre-wrap;
  color: var(--cr-fg);
  background: var(--cr-bg-soft);
  border: 1px solid var(--cr-border);
  border-radius: 10px;
  padding: 14px 16px;
}
[data-agentlex-callrec-root] .cr-todos { margin: 0; padding: 0; list-style: none; }
[data-agentlex-callrec-root] .cr-todos li {
  display: flex; align-items: flex-start; gap: 9px;
  font-size: 13px; line-height: 1.7;
  padding: 9px 0;
  border-bottom: 1px dashed var(--cr-border);
}
[data-agentlex-callrec-root] .cr-todos li:last-child { border-bottom: 0; }
[data-agentlex-callrec-root] .cr-check {
  flex: none; width: 18px; height: 18px; margin-top: 3px; padding: 0;
  border-radius: 50%; border: 1.5px solid var(--cr-accent);
  background: transparent; color: #fff; font-size: 11px; line-height: 1;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: background .12s ease, border-color .12s ease, transform .1s ease;
}
[data-agentlex-callrec-root] .cr-check:hover { background: var(--cr-accent-soft); }
[data-agentlex-callrec-root] .cr-check:active { transform: scale(.9); }
[data-agentlex-callrec-root] .cr-check.is-done { background: var(--cr-accent); border-color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-todo-text { flex: 1; min-width: 0; }
[data-agentlex-callrec-root] .cr-todos li.is-done .cr-todo-text {
  text-decoration: line-through; color: var(--cr-fg-subtle);
}

/* ── 设置面板 ── */
[data-agentlex-callrec-root] .cr-cfg {
  flex: none;
  margin: 0 2px 16px;
  padding: 16px 18px;
  border: 1px solid var(--cr-border);
  border-radius: var(--cr-radius);
  background: var(--cr-bg);
  box-shadow: var(--cr-shadow);
}
[data-agentlex-callrec-root] .cr-login {
  display: flex; flex-direction: column; gap: 8px;
  margin-bottom: 16px; padding-bottom: 14px;
  border-bottom: 1px solid var(--cr-border);
}
[data-agentlex-callrec-root] .cr-login-head {
  display: flex; align-items: center; gap: 8px;
  font-size: 12.5px; font-weight: 650; color: var(--cr-fg);
}
[data-agentlex-callrec-root] .cr-login-body {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
[data-agentlex-callrec-root] .cr-login-input {
  height: 30px; padding: 0 10px; font-size: 12.5px;
  border: 1px solid var(--cr-border); border-radius: 8px;
  background: var(--cr-bg-soft); color: var(--cr-fg); outline: none;
  transition: border-color .15s ease, background .15s ease;
}
[data-agentlex-callrec-root] .cr-login-input:focus { border-color: var(--cr-accent); background: var(--cr-bg); }
[data-agentlex-callrec-root] .cr-login-input { width: 160px; }
[data-agentlex-callrec-root] .cr-login-code { width: 110px; }
[data-agentlex-callrec-root] .cr-cfg-grid {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 10px 12px;
  align-items: center;
}
[data-agentlex-callrec-root] .cr-cfg-grid label { font-size: 12px; color: var(--cr-fg-muted); }
[data-agentlex-callrec-root] .cr-cfg-grid input {
  width: 100%; height: 32px; padding: 0 10px; font-size: 12.5px;
  border: 1px solid var(--cr-border); border-radius: 8px;
  background: var(--cr-bg-soft); color: var(--cr-fg); outline: none;
}
[data-agentlex-callrec-root] .cr-cfg-grid input:focus { border-color: var(--cr-accent); background: var(--cr-bg); }
[data-agentlex-callrec-root] .cr-cfg-foot { display: flex; align-items: center; gap: 8px; margin-top: 14px; }

/* ── 移动端（≤820px）── */
/* 返回按钮只在窄屏出现 */
[data-agentlex-callrec-root] .cr-back {
  display: none;
  align-self: flex-start;
  height: 34px;
  padding: 0 12px;
  margin-bottom: 4px;
  border: 1px solid var(--cr-border);
  border-radius: 8px;
  background: var(--cr-bg);
  color: var(--cr-fg-muted);
  font-size: 13px;
  cursor: pointer;
}
[data-agentlex-callrec-root] .cr-back:active { background: var(--cr-bg-soft); }

@media (max-width: 820px) {
  [data-agentlex-callrec-root].cr-page,
  [data-agentlex-callrec-root] .cr-page { padding: 14px 14px 18px; min-height: 0; }
  [data-agentlex-callrec-root] .cr-toolbar { flex-wrap: wrap; gap: 8px; padding-bottom: 10px; margin-bottom: 12px; }
  [data-agentlex-callrec-root] .cr-search { flex: 1 1 100%; height: 38px; font-size: 14px; }
  [data-agentlex-callrec-root] .cr-kinds { order: 2; }
  [data-agentlex-callrec-root] .cr-stat { order: 3; font-size: 11.5px; }
  [data-agentlex-callrec-root] .cr-toolbar button.cr-btn { height: 36px; padding: 0 14px; font-size: 13px; order: 4; }
  [data-agentlex-callrec-root] .cr-cols { grid-template-columns: 1fr; gap: 10px; }
  [data-agentlex-callrec-root] .cr-list { height: auto; max-height: 44vh; }
  [data-agentlex-callrec-root] .cr-detail { padding: 16px 14px 22px; height: auto; }
  [data-agentlex-callrec-root] .cr-row { padding: 12px 14px; }
  [data-agentlex-callrec-root] .cr-who { font-size: 15px; }
  [data-agentlex-callrec-root] .cr-row-sub { font-size: 12.5px; }
  [data-agentlex-callrec-root] .cr-detail-name { font-size: 18px; }
  [data-agentlex-callrec-root] .cr-text { font-size: 14px; line-height: 1.9; padding: 12px 14px; }
  [data-agentlex-callrec-root] .cr-actions { gap: 8px; }
  [data-agentlex-callrec-root] .cr-actions button.cr-btn { height: 38px; padding: 0 14px; font-size: 13px; }
  [data-agentlex-callrec-root] button.cr-play { width: 44px; height: 44px; font-size: 15px; }
  [data-agentlex-callrec-root] .cr-track { height: 6px; }
  [data-agentlex-callrec-root] .cr-login {
  display: flex; flex-direction: column; gap: 8px;
  margin-bottom: 16px; padding-bottom: 14px;
  border-bottom: 1px solid var(--cr-border);
}
[data-agentlex-callrec-root] .cr-login-head {
  display: flex; align-items: center; gap: 8px;
  font-size: 12.5px; font-weight: 650; color: var(--cr-fg);
}
[data-agentlex-callrec-root] .cr-login-body {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
[data-agentlex-callrec-root] .cr-login-input {
  height: 30px; padding: 0 10px; font-size: 12.5px;
  border: 1px solid var(--cr-border); border-radius: 8px;
  background: var(--cr-bg-soft); color: var(--cr-fg); outline: none;
  transition: border-color .15s ease, background .15s ease;
}
[data-agentlex-callrec-root] .cr-login-input:focus { border-color: var(--cr-accent); background: var(--cr-bg); }
[data-agentlex-callrec-root] .cr-login-input { width: 160px; }
[data-agentlex-callrec-root] .cr-login-code { width: 110px; }
[data-agentlex-callrec-root] .cr-cfg-grid { grid-template-columns: 1fr; gap: 6px 0; }
  [data-agentlex-callrec-root] .cr-cfg-grid label { margin-top: 8px; }
  [data-agentlex-callrec-root] .cr-cfg { padding: 14px; }
  [data-agentlex-callrec-root] .cr-empty { padding: 28px 16px; }
}

/* ── 空态 / 提示 ── */
[data-agentlex-callrec-root] .cr-empty {
  height: 100%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 6px;
  padding: 48px 24px;
  text-align: center;
  color: var(--cr-fg-subtle);
  font-size: 13px;
  line-height: 1.9;
}
[data-agentlex-callrec-root] .cr-hint { font-size: 12px; color: var(--cr-fg-muted); }
[data-agentlex-callrec-root] .cr-err {
  margin: 10px 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--cr-danger) 8%, transparent);
  color: var(--cr-danger);
  font-size: 12.5px;
}

/* ── 窄屏：列表与详情互斥，不能并排也不能上下堆 ── */
@media (max-width: 820px) {
  [data-agentlex-callrec-root] .cr-back { display: inline-flex; align-items: center; }
  [data-agentlex-callrec-root].cr-page.has-detail .cr-list { display: none; }
  [data-agentlex-callrec-root].cr-page:not(.has-detail) .cr-detail { display: none; }
  [data-agentlex-callrec-root] .cr-cols { gap: 0; }
  [data-agentlex-callrec-root] .cr-list,
  [data-agentlex-callrec-root] .cr-detail { border-radius: 10px; }
  [data-agentlex-callrec-root] .cr-row { padding: 13px 14px 14px; }
  [data-agentlex-callrec-root] .cr-who { font-size: 14.5px; }
  [data-agentlex-callrec-root] .cr-row-sub { font-size: 12px; }
  [data-agentlex-callrec-root] .cr-group-head { padding: 10px 14px 8px; font-size: 11.5px; }
  [data-agentlex-callrec-root] .cr-detail { padding: 14px 14px 22px; }
  [data-agentlex-callrec-root] .cr-detail-name { font-size: 16px; }
  [data-agentlex-callrec-root] .cr-actions button.cr-btn { height: 38px; }
  [data-agentlex-callrec-view] .cr-view-bar { padding: 0 14px; height: 46px; }
}

`
