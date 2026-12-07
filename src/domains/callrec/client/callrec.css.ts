/** 我的录音：主题化设计令牌、双栏工作台与移动分屏。 */
export const CALLREC_CSS = `
[data-agentlex-callrec-view],
[data-agentlex-callrec-root] {
  --cr-accent: var(--dsw-alias-brand-primary, var(--alx-accent, var(--accent, #3b6ef6)));
  --cr-accent-hover: var(--dsw-alias-button-primary-hover, var(--cr-accent));
  --cr-on-accent: var(--dsw-alias-brand-primary-invert, #ffffff);
  --cr-canvas: var(--dsw-alias-bg-base, #f7f8fa);
  --cr-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --cr-surface-2: var(--dsw-alias-bg-layer-2, #f5f6f8);
  --cr-overlay: var(--dsw-alias-bg-overlay, var(--cr-surface));
  --cr-text: var(--dsw-alias-label-primary, #1b1d23);
  --cr-text-2: var(--dsw-alias-label-secondary, #4b5260);
  --cr-text-3: var(--dsw-alias-label-tertiary, #646b76);
  --cr-border: var(--dsw-alias-border-l1, #e3e6eb);
  --cr-border-strong: var(--dsw-alias-border-l2, #d5d9e1);
  --cr-hover: var(--dsw-alias-interactive-bg-hover, var(--cr-surface-2));
  --cr-active: var(--dsw-alias-interactive-bg-active, color-mix(in srgb, var(--cr-accent) 10%, transparent));
  --cr-success: var(--dsw-alias-state-success-primary, #18794e);
  --cr-warning: var(--dsw-alias-state-warn-primary, #a15c07);
  --cr-danger: var(--dsw-alias-state-error-primary, #c73535);
  --cr-mask: var(--dsw-alias-bg-mask-2, rgb(15 23 42 / .38));
  --cr-shadow: 0 1px 2px rgb(15 23 42 / .035), 0 8px 24px rgb(15 23 42 / .025);
  --cr-shadow-dialog: 0 24px 80px rgb(15 23 42 / .22);
  color: var(--cr-text);
  font-family: inherit;
  color-scheme: var(--dsw-color-scheme, light);
}
[data-agentlex-callrec-root] *,
[data-agentlex-callrec-root] *::before,
[data-agentlex-callrec-root] *::after { box-sizing: border-box; }
[data-agentlex-callrec-root] button,
[data-agentlex-callrec-root] input,
[data-agentlex-callrec-root] select,
[data-agentlex-callrec-root] textarea { font: inherit; }
[data-agentlex-callrec-root] button,
[data-agentlex-callrec-root] select,
[data-agentlex-callrec-root] summary { cursor: pointer; touch-action: manipulation; }
[data-agentlex-callrec-root] button:disabled,
[data-agentlex-callrec-root] input:disabled,
[data-agentlex-callrec-root] select:disabled { cursor: not-allowed; opacity: .5; }
[data-agentlex-callrec-root] button:focus-visible,
[data-agentlex-callrec-root] input:focus-visible,
[data-agentlex-callrec-root] select:focus-visible,
[data-agentlex-callrec-root] textarea:focus-visible,
[data-agentlex-callrec-root] summary:focus-visible {
  outline: 2px solid var(--cr-accent);
  outline-offset: 2px;
}

[data-agentlex-callrec-view] {
  position: absolute;
  inset: 0;
  z-index: 60;
  overflow: hidden;
  background: var(--cr-canvas);
}
[data-agentlex-callrec-root].cr-page {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--cr-canvas);
  color: var(--cr-text);
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
}
.cr-sr-only {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  padding: 0 !important;
  margin: -1px !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0) !important;
  white-space: nowrap !important;
  border: 0 !important;
}
.cr-spin { animation: cr-spin .9s linear infinite; }
@keyframes cr-spin { to { transform: rotate(360deg); } }

/* 顶栏：只保留当前位置、主同步动作与全局设置。 */
[data-agentlex-callrec-root] .cr-topbar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 82px;
  padding: 18px 26px 16px;
  background: var(--cr-surface);
  border-bottom: 1px solid var(--cr-border);
}
[data-agentlex-callrec-root] .cr-page-heading { display: flex; align-items: center; gap: 12px; min-width: 0; }
[data-agentlex-callrec-root] .cr-page-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--cr-accent) 10%, var(--cr-surface));
  color: var(--cr-accent);
  border: 1px solid color-mix(in srgb, var(--cr-accent) 16%, var(--cr-border));
}
[data-agentlex-callrec-root] .cr-page-heading h1 { margin: 0; font-size: 21px; line-height: 1.25; letter-spacing: -.025em; font-weight: 680; }
[data-agentlex-callrec-root] .cr-page-heading p { margin: 4px 0 0; color: var(--cr-text-3); font-size: 12px; line-height: 1.4; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-topbar-actions { display: flex; align-items: center; gap: 8px; flex: none; }
[data-agentlex-callrec-root] .cr-library-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 5px;
  color: var(--cr-text-3);
  font-size: 12px;
  white-space: nowrap;
}

[data-agentlex-callrec-root] .cr-button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 13px;
  border: 1px solid var(--cr-border-strong);
  border-radius: 9px;
  background: var(--cr-surface);
  color: var(--cr-text-2);
  font-size: 13px;
  font-weight: 540;
  line-height: 1.2;
  white-space: nowrap;
  transition: background .18s ease, border-color .18s ease, color .18s ease, box-shadow .18s ease;
}
[data-agentlex-callrec-root] .cr-button:hover:not(:disabled) { background: var(--cr-hover); color: var(--cr-text); border-color: var(--cr-border-strong); }
[data-agentlex-callrec-root] .cr-button.is-primary { background: var(--cr-accent); border-color: var(--cr-accent); color: var(--cr-on-accent); box-shadow: 0 2px 5px color-mix(in srgb, var(--cr-accent) 18%, transparent); }
[data-agentlex-callrec-root] .cr-button.is-primary:hover:not(:disabled) { background: var(--cr-accent-hover); border-color: var(--cr-accent-hover); color: var(--cr-on-accent); }
[data-agentlex-callrec-root] .cr-button.is-quiet { border-color: transparent; background: transparent; box-shadow: none; }
[data-agentlex-callrec-root] .cr-button.is-active { background: var(--cr-active); border-color: color-mix(in srgb, var(--cr-accent) 25%, var(--cr-border)); color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-button.is-danger { background: var(--cr-danger); border-color: var(--cr-danger); color: var(--cr-on-accent); }
[data-agentlex-callrec-root] .cr-icon-button {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--cr-text-2);
  transition: background .18s ease, color .18s ease, border-color .18s ease;
}
[data-agentlex-callrec-root] .cr-icon-button:hover:not(:disabled) { background: var(--cr-hover); color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-icon-button.is-danger { color: var(--cr-danger); }
[data-agentlex-callrec-root] .cr-icon-button.is-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--cr-danger) 9%, transparent); }
[data-agentlex-callrec-root] .cr-close-button { margin-left: 2px; border-left-color: var(--cr-border); }

/* 搜索与筛选在同一工作流内，管理动作不挤占搜索空间。 */
[data-agentlex-callrec-root] .cr-commandbar { flex: none; display: flex; align-items: center; gap: 9px; padding: 16px 26px 10px; }
[data-agentlex-callrec-root] .cr-search-box {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  gap: 9px;
  min-width: 0;
  height: 40px;
  padding: 0 12px;
  border: 1px solid var(--cr-border);
  border-radius: 11px;
  background: var(--cr-surface);
  color: var(--cr-text-3);
  box-shadow: 0 1px 2px rgb(15 23 42 / .02);
  transition: border-color .18s ease, box-shadow .18s ease;
}
[data-agentlex-callrec-root] .cr-search-box:focus-within { border-color: var(--cr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--cr-accent) 11%, transparent); }
[data-agentlex-callrec-root] .cr-search-box input { flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0 !important; background: transparent; color: var(--cr-text); font-size: 13px; box-shadow: none !important; }
[data-agentlex-callrec-root] .cr-search-box input::placeholder { color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-search-box input::-webkit-search-cancel-button { display: none; }
[data-agentlex-callrec-root] .cr-search-box button { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-search-box button:hover { background: var(--cr-hover); color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-filterbar { flex: none; display: flex; align-items: center; gap: 8px; padding: 0 26px 14px; }
[data-agentlex-callrec-root] .cr-kind-tabs { display: inline-flex; align-items: center; gap: 3px; padding: 3px; border: 1px solid var(--cr-border); border-radius: 10px; background: var(--cr-surface-2); }
[data-agentlex-callrec-root] .cr-kind-tabs button { min-height: 28px; padding: 0 12px; border: 0; border-radius: 7px; background: transparent; color: var(--cr-text-2); font-size: 12px; transition: background .18s ease, color .18s ease, box-shadow .18s ease; }
[data-agentlex-callrec-root] .cr-kind-tabs button.is-active { background: var(--cr-surface); color: var(--cr-text); font-weight: 600; box-shadow: 0 1px 3px rgb(15 23 42 / .08); }
[data-agentlex-callrec-root] .cr-filter-select { min-width: 0; }
[data-agentlex-callrec-root] .cr-filter-select select,
[data-agentlex-callrec-root] .cr-rate select {
  height: 34px;
  padding: 0 28px 0 10px;
  border: 1px solid var(--cr-border);
  border-radius: 9px;
  background-color: var(--cr-surface);
  color: var(--cr-text-2);
  font-size: 12px;
}
[data-agentlex-callrec-root] .cr-filter-spacer { flex: 1; }
[data-agentlex-callrec-root] .cr-trash-button { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 9px; border: 0; border-radius: 8px; background: transparent; color: var(--cr-text-3); font-size: 12px; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-trash-button:hover,
[data-agentlex-callrec-root] .cr-trash-button.is-active { background: var(--cr-hover); color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-trash-button > span { display: inline-flex; min-width: 18px; height: 18px; align-items: center; justify-content: center; padding: 0 5px; border-radius: 9px; background: var(--cr-surface-2); font-size: 10px; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-batchbar { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 26px 12px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--cr-accent) 18%, var(--cr-border)); border-radius: 11px; background: color-mix(in srgb, var(--cr-accent) 5%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-batchbar strong { margin-right: auto; color: var(--cr-text-2); font-size: 12px; font-weight: 550; }

/* 主工作区 */
[data-agentlex-callrec-root] .cr-cols { flex: 1 1 auto; display: grid; grid-template-columns: 356px minmax(0, 1fr); gap: 16px; min-width: 0; min-height: 0; padding: 0 26px 24px; }
[data-agentlex-callrec-root] .cr-list-panel,
[data-agentlex-callrec-root] .cr-detail-panel { min-width: 0; min-height: 0; overflow: hidden; border: 1px solid var(--cr-border); border-radius: 15px; background: var(--cr-surface); box-shadow: var(--cr-shadow); }
[data-agentlex-callrec-root] .cr-list-panel { display: flex; flex-direction: column; }
[data-agentlex-callrec-root] .cr-list-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 52px; padding: 0 15px; border-bottom: 1px solid var(--cr-border); color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-list-head > div { display: flex; align-items: baseline; gap: 8px; }
[data-agentlex-callrec-root] .cr-list-head strong { color: var(--cr-text); font-size: 13px; font-weight: 620; }
[data-agentlex-callrec-root] .cr-list-head > div > span { font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-list-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
[data-agentlex-callrec-root] .cr-result-summary { padding: 11px 15px; border-bottom: 1px solid var(--cr-border); color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-group-head { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; justify-content: space-between; min-height: 32px; padding: 7px 15px 6px; border-bottom: 1px solid color-mix(in srgb, var(--cr-border) 70%, transparent); background: color-mix(in srgb, var(--cr-surface) 92%, transparent); backdrop-filter: blur(12px); color: var(--cr-text-3); font-size: 11px; font-weight: 580; }
[data-agentlex-callrec-root] .cr-group-head > span:last-child { font-weight: 450; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-row { position: relative; display: flex; align-items: stretch; border-bottom: 1px solid color-mix(in srgb, var(--cr-border) 66%, transparent); transition: background .18s ease, box-shadow .18s ease; }
[data-agentlex-callrec-root] .cr-row:hover { background: var(--cr-hover); }
[data-agentlex-callrec-root] .cr-row.is-selected { background: color-mix(in srgb, var(--cr-accent) 7%, var(--cr-surface)); box-shadow: inset 3px 0 0 var(--cr-accent); }
[data-agentlex-callrec-root] .cr-row.is-deleted .cr-row-content { opacity: .72; }
[data-agentlex-callrec-root] .cr-row-open { appearance: none; display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: start; gap: 10px; flex: 1; min-width: 0; padding: 13px 12px 13px 14px; border: 0; border-radius: 0; background: transparent; color: inherit; text-align: left; }
[data-agentlex-callrec-root] .cr-row-open:focus-visible { position: relative; z-index: 2; outline-offset: -3px; }
[data-agentlex-callrec-root] .cr-row-symbol { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; margin-top: 1px; border: 1px solid color-mix(in srgb, var(--cr-accent) 12%, var(--cr-border)); border-radius: 10px; background: color-mix(in srgb, var(--cr-accent) 7%, var(--cr-surface)); color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-row-symbol.is-meeting { background: color-mix(in srgb, var(--cr-success) 7%, var(--cr-surface)); border-color: color-mix(in srgb, var(--cr-success) 12%, var(--cr-border)); color: var(--cr-success); }
[data-agentlex-callrec-root] .cr-row-content { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
[data-agentlex-callrec-root] .cr-row-title-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
[data-agentlex-callrec-root] .cr-row-title-line > strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cr-text); font-size: 13px; font-weight: 610; line-height: 1.4; }
[data-agentlex-callrec-root] .cr-source { display: inline-flex; align-items: center; flex: none; min-height: 19px; padding: 1px 6px; border: 1px solid var(--cr-border); border-radius: 5px; background: var(--cr-surface-2); color: var(--cr-text-3); font-size: 10px; font-weight: 500; line-height: 1.2; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-source-viaim { color: var(--cr-warning); border-color: color-mix(in srgb, var(--cr-warning) 22%, var(--cr-border)); background: color-mix(in srgb, var(--cr-warning) 5%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-source-yunxi { color: var(--cr-accent); border-color: color-mix(in srgb, var(--cr-accent) 20%, var(--cr-border)); background: color-mix(in srgb, var(--cr-accent) 5%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-row-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 9px; color: var(--cr-text-3); font-size: 11px; line-height: 1.35; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-row-meta > span + span { position: relative; }
[data-agentlex-callrec-root] .cr-row-meta > span + span::before { content: ''; position: absolute; left: -5px; top: 50%; width: 2px; height: 2px; border-radius: 50%; background: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-row-note,
[data-agentlex-callrec-root] .cr-row-snippet { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 1; color: var(--cr-text-2); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
[data-agentlex-callrec-root] .cr-row-snippet { -webkit-line-clamp: 2; }
[data-agentlex-callrec-root] .cr-row-snippet em { margin-right: 6px; color: var(--cr-accent); font-style: normal; }
[data-agentlex-callrec-root] .cr-row-flags { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; min-height: 0; }
[data-agentlex-callrec-root] .cr-row-flags:empty { display: none; }
[data-agentlex-callrec-root] .cr-status { display: inline-flex; align-items: center; gap: 3px; color: var(--cr-text-3); font-size: 10px; line-height: 1.4; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-status + .cr-status { padding-left: 5px; border-left: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-status.is-running { color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-status.is-warning { color: var(--cr-warning); }
[data-agentlex-callrec-root] .cr-status.is-done { color: var(--cr-success); }
[data-agentlex-callrec-root] .cr-row-tail { display: flex; align-items: center; gap: 2px; align-self: center; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-row-tail time { font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-row-tail > svg { opacity: 0; transform: translateX(-3px); transition: opacity .18s ease, transform .18s ease; }
[data-agentlex-callrec-root] .cr-row:hover .cr-row-tail > svg,
[data-agentlex-callrec-root] .cr-row.is-selected .cr-row-tail > svg { opacity: 1; transform: translateX(0); }
[data-agentlex-callrec-root] .cr-row-check { position: relative; display: flex; align-items: center; justify-content: center; flex: none; width: 34px; min-height: 44px; margin-left: 5px; }
[data-agentlex-callrec-root] .cr-row-check input { position: absolute; width: 20px; height: 20px; opacity: 0; }
[data-agentlex-callrec-root] .cr-row-check > span { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border: 1.5px solid var(--cr-border-strong); border-radius: 5px; background: var(--cr-surface); color: var(--cr-on-accent); }
[data-agentlex-callrec-root] .cr-row-check input:checked + span { background: var(--cr-accent); border-color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-row-check input:focus-visible + span { outline: 2px solid var(--cr-accent); outline-offset: 2px; }
[data-agentlex-callrec-root] .is-managing .cr-row-open { padding-left: 2px; }
[data-agentlex-callrec-root] .cr-more-wrap { padding: 12px; }
[data-agentlex-callrec-root] .cr-more { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 38px; padding: 0 12px; border: 1px dashed var(--cr-border-strong); border-radius: 9px; background: transparent; color: var(--cr-text-2); font-size: 12px; }
[data-agentlex-callrec-root] .cr-more span { color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-more:hover { background: var(--cr-hover); }

/* 空态与骨架 */
[data-agentlex-callrec-root] .cr-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 300px; height: 100%; padding: 30px 24px; text-align: center; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-empty-state > svg { margin-bottom: 14px; color: var(--cr-text-3); stroke-width: 1.4; }
[data-agentlex-callrec-root] .cr-empty-state h3 { margin: 0 0 7px; color: var(--cr-text); font-size: 15px; font-weight: 610; }
[data-agentlex-callrec-root] .cr-empty-state p { max-width: 300px; margin: 0; font-size: 12px; line-height: 1.75; }
[data-agentlex-callrec-root] .cr-empty-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
[data-agentlex-callrec-root] .cr-list-skeleton { display: flex; flex-direction: column; gap: 8px; padding: 14px; }
[data-agentlex-callrec-root] .cr-list-skeleton > span { display: block; height: 80px; border-radius: 10px; background: linear-gradient(100deg, var(--cr-surface-2) 20%, var(--cr-hover) 40%, var(--cr-surface-2) 60%); background-size: 200% 100%; animation: cr-shimmer 1.5s ease infinite; }
[data-agentlex-callrec-root] .cr-initial-skeleton { flex: 1; }
@keyframes cr-shimmer { to { background-position-x: -200%; } }

/* 详情与播放器 */
[data-agentlex-callrec-root] .cr-detail-panel { position: relative; }
[data-agentlex-callrec-root] .cr-detail-scroll { height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 26px 30px 32px; scrollbar-gutter: stable; }
[data-agentlex-callrec-root] .cr-detail-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; min-height: 340px; padding: 36px; text-align: center; }
[data-agentlex-callrec-root] .cr-placeholder-visual { display: flex; align-items: center; justify-content: center; gap: 6px; width: 88px; height: 70px; margin-bottom: 20px; border: 1px solid var(--cr-border); border-radius: 20px; background: var(--cr-surface-2); }
[data-agentlex-callrec-root] .cr-placeholder-visual > span { display: block; width: 4px; border-radius: 3px; background: var(--cr-accent); opacity: .65; }
[data-agentlex-callrec-root] .cr-placeholder-visual > span:nth-child(1),
[data-agentlex-callrec-root] .cr-placeholder-visual > span:nth-child(5) { height: 14px; opacity: .3; }
[data-agentlex-callrec-root] .cr-placeholder-visual > span:nth-child(2),
[data-agentlex-callrec-root] .cr-placeholder-visual > span:nth-child(4) { height: 28px; opacity: .45; }
[data-agentlex-callrec-root] .cr-placeholder-visual > span:nth-child(3) { height: 42px; }
[data-agentlex-callrec-root] .cr-detail-placeholder h2 { margin: 0 0 9px; font-size: 20px; letter-spacing: -.02em; }
[data-agentlex-callrec-root] .cr-detail-placeholder > p { max-width: 420px; margin: 0; color: var(--cr-text-3); font-size: 13px; line-height: 1.75; }
[data-agentlex-callrec-root] .cr-placeholder-features { display: flex; justify-content: center; flex-wrap: wrap; gap: 16px; margin-top: 22px; color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-placeholder-features > span { display: inline-flex; align-items: center; gap: 5px; }
[data-agentlex-callrec-root] .cr-back-button { display: none; align-items: center; gap: 7px; min-height: 40px; margin: -6px 0 15px; padding: 0; border: 0; background: transparent; color: var(--cr-text-2); font-size: 13px; }
[data-agentlex-callrec-root] .cr-detail-eyebrow { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-height: 20px; color: var(--cr-text-3); font-size: 11px; font-weight: 540; }
[data-agentlex-callrec-root] .cr-detail-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; margin-top: 9px; }
[data-agentlex-callrec-root] .cr-detail-title-wrap { min-width: 0; }
[data-agentlex-callrec-root] .cr-detail-title-wrap h2 { margin: 0; color: var(--cr-text); font-size: clamp(21px, 2.1vw, 27px); line-height: 1.3; letter-spacing: -.03em; font-weight: 670; overflow-wrap: anywhere; }
[data-agentlex-callrec-root] .cr-detail-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 7px 14px; margin-top: 10px; color: var(--cr-text-3); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-detail-meta > span { display: inline-flex; align-items: center; gap: 5px; }
[data-agentlex-callrec-root] .cr-detail-actions { display: flex; align-items: center; gap: 5px; flex: none; }
[data-agentlex-callrec-root] .cr-detail-context { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px 16px; margin-top: 15px; padding: 10px 12px; border-left: 2px solid color-mix(in srgb, var(--cr-accent) 45%, var(--cr-border)); background: color-mix(in srgb, var(--cr-accent) 3%, transparent); color: var(--cr-text-2); font-size: 12px; line-height: 1.65; }
[data-agentlex-callrec-root] .cr-detail-context > span { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
[data-agentlex-callrec-root] .cr-player-card { margin-top: 22px; padding: 15px 18px 9px; border: 1px solid color-mix(in srgb, var(--cr-accent) 12%, var(--cr-border)); border-radius: 14px; background: color-mix(in srgb, var(--cr-accent) 4%, var(--cr-surface-2)); }
[data-agentlex-callrec-root] .cr-audio { display: none; }
[data-agentlex-callrec-root] .cr-player-controls { display: flex; align-items: center; gap: 8px; }
[data-agentlex-callrec-root] .cr-play-button { appearance: none; display: inline-flex; align-items: center; justify-content: center; flex: none; width: 46px; height: 46px; padding: 0; border: 0; border-radius: 50%; background: var(--cr-accent); color: var(--cr-on-accent); box-shadow: 0 4px 12px color-mix(in srgb, var(--cr-accent) 22%, transparent); transition: background .18s ease, box-shadow .18s ease, transform .12s ease; }
[data-agentlex-callrec-root] .cr-play-button:hover:not(:disabled) { background: var(--cr-accent-hover); box-shadow: 0 5px 16px color-mix(in srgb, var(--cr-accent) 28%, transparent); }
[data-agentlex-callrec-root] .cr-play-button:active:not(:disabled) { transform: scale(.96); }
[data-agentlex-callrec-root] .cr-play-button > svg:not(.cr-spin) { transform: translateX(1px); }
[data-agentlex-callrec-root] .cr-skip { position: relative; width: 40px; height: 42px; }
[data-agentlex-callrec-root] .cr-skip > svg { transform: translateY(-3px); }
[data-agentlex-callrec-root] .cr-skip > span { position: absolute; bottom: 4px; font-size: 8px; font-weight: 650; }
[data-agentlex-callrec-root] .cr-player-times { display: flex; align-items: center; gap: 6px; margin-left: auto; color: var(--cr-text-3); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-player-times strong { color: var(--cr-text); font-weight: 600; }
[data-agentlex-callrec-root] .cr-rate { margin-left: 5px; }
[data-agentlex-callrec-root] .cr-rate select { height: 32px; padding-left: 8px; padding-right: 6px; background-color: transparent; border-color: transparent; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-seek-row { display: flex; align-items: center; min-height: 28px; }
[data-agentlex-callrec-root] .cr-seek { appearance: none; width: 100%; height: 28px; margin: 0; padding: 0; border: 0; outline: 0; background: transparent; }
[data-agentlex-callrec-root] .cr-seek::-webkit-slider-runnable-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, var(--cr-accent) 0 var(--cr-progress), color-mix(in srgb, var(--cr-text) 12%, transparent) var(--cr-progress) 100%); }
[data-agentlex-callrec-root] .cr-seek::-moz-range-track { height: 4px; border-radius: 4px; background: color-mix(in srgb, var(--cr-text) 12%, transparent); }
[data-agentlex-callrec-root] .cr-seek::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-seek::-webkit-slider-thumb { appearance: none; width: 14px; height: 14px; margin-top: -5px; border: 3px solid var(--cr-surface); border-radius: 50%; background: var(--cr-accent); box-shadow: 0 1px 5px rgb(15 23 42 / .25); }
[data-agentlex-callrec-root] .cr-seek::-moz-range-thumb { width: 10px; height: 10px; border: 3px solid var(--cr-surface); border-radius: 50%; background: var(--cr-accent); box-shadow: 0 1px 5px rgb(15 23 42 / .25); }
[data-agentlex-callrec-root] .cr-player-hint { padding: 0 2px 6px; color: var(--cr-text-3); font-size: 11px; line-height: 1.5; }
[data-agentlex-callrec-root] .cr-player-error { display: flex; align-items: flex-start; gap: 6px; padding: 2px 0 7px; color: var(--cr-danger); font-size: 11px; line-height: 1.5; }
[data-agentlex-callrec-root] .cr-player-error svg { flex: none; margin-top: 1px; }
[data-agentlex-callrec-root] .cr-pipeline-line { display: flex; align-items: center; gap: 7px; margin-top: 13px; color: var(--cr-accent); font-size: 11px; }
[data-agentlex-callrec-root] .cr-pipeline-line > span:last-child { margin-left: auto; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-inline-alert { display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--cr-danger) 22%, var(--cr-border)); border-radius: 10px; background: color-mix(in srgb, var(--cr-danger) 5%, var(--cr-surface)); color: var(--cr-danger); }
[data-agentlex-callrec-root] .cr-inline-alert > svg { flex: none; margin-top: 2px; }
[data-agentlex-callrec-root] .cr-inline-alert strong { font-size: 12px; }
[data-agentlex-callrec-root] .cr-inline-alert p { margin: 3px 0 0; color: var(--cr-text-2); font-size: 12px; line-height: 1.6; }

/* 详情内容分栏 */
[data-agentlex-callrec-root] .cr-detail-tabs { display: flex; align-items: center; gap: 4px; margin-top: 20px; border-bottom: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-detail-tabs > button { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 44px; padding: 0 14px; border: 0; background: transparent; color: var(--cr-text-3); font-size: 13px; transition: color .18s ease, background .18s ease; }
[data-agentlex-callrec-root] .cr-detail-tabs > button::after { content: ''; position: absolute; left: 12px; right: 12px; bottom: -1px; height: 2px; border-radius: 2px; background: var(--cr-accent); opacity: 0; transform: scaleX(.5); transition: opacity .18s ease, transform .18s ease; }
[data-agentlex-callrec-root] .cr-detail-tabs > button:hover { color: var(--cr-text); background: color-mix(in srgb, var(--cr-hover) 65%, transparent); }
[data-agentlex-callrec-root] .cr-detail-tabs > button.is-active { color: var(--cr-accent); font-weight: 600; }
[data-agentlex-callrec-root] .cr-detail-tabs > button.is-active::after { opacity: 1; transform: scaleX(1); }
[data-agentlex-callrec-root] .cr-detail-tabs > button em { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--cr-surface-2); color: var(--cr-text-2); font-size: 10px; font-style: normal; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-tab-loading { margin-left: auto; margin-right: 8px; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-tab-body { width: 100%; max-width: 980px; margin: 0 auto; }
[data-agentlex-callrec-root] .cr-content-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 22px 0 14px; }
[data-agentlex-callrec-root] .cr-content-toolbar h3 { margin: 0; font-size: 15px; font-weight: 630; }
[data-agentlex-callrec-root] .cr-content-toolbar p { margin: 4px 0 0; color: var(--cr-text-3); font-size: 11px; line-height: 1.5; }
[data-agentlex-callrec-root] .cr-content-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }
[data-agentlex-callrec-root] .cr-content-actions .cr-button { min-height: 33px; padding: 0 10px; font-size: 12px; }
[data-agentlex-callrec-root] .cr-document { padding: 19px 21px; border: 1px solid var(--cr-border); border-radius: 12px; background: var(--cr-surface-2); color: var(--cr-text); font-size: 14px; line-height: 1.95; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
[data-agentlex-callrec-root] .cr-summary-document { background: var(--cr-surface); border-color: var(--cr-border); box-shadow: 0 1px 2px rgb(15 23 42 / .025); }
[data-agentlex-callrec-root] .cr-transcript-document { font-size: 14px; line-height: 2; }
/* 讯飞报告/本地纪要按 Markdown 渲染：标题、列表、加粗各归其位 */
[data-agentlex-callrec-root] .cr-markdown { white-space: normal; }
[data-agentlex-callrec-root] .cr-markdown > :first-child { margin-top: 0; }
[data-agentlex-callrec-root] .cr-markdown > :last-child { margin-bottom: 0; }
[data-agentlex-callrec-root] .cr-markdown h1,
[data-agentlex-callrec-root] .cr-markdown h2,
[data-agentlex-callrec-root] .cr-markdown h3,
[data-agentlex-callrec-root] .cr-markdown h4 { margin: 1.1em 0 .5em; line-height: 1.4; font-weight: 650; color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-markdown h1 { font-size: 1.25em; }
[data-agentlex-callrec-root] .cr-markdown h2 { font-size: 1.12em; padding-bottom: .3em; border-bottom: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-markdown h3 { font-size: 1.02em; }
[data-agentlex-callrec-root] .cr-markdown h4 { font-size: .95em; color: var(--cr-text-2); }
[data-agentlex-callrec-root] .cr-markdown p { margin: .5em 0; }
[data-agentlex-callrec-root] .cr-markdown ul,
[data-agentlex-callrec-root] .cr-markdown ol { margin: .5em 0; padding-left: 1.5em; }
[data-agentlex-callrec-root] .cr-markdown li { margin: .3em 0; }
[data-agentlex-callrec-root] .cr-markdown li > ul,
[data-agentlex-callrec-root] .cr-markdown li > ol { margin: .2em 0; }
[data-agentlex-callrec-root] .cr-markdown strong { font-weight: 650; color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-markdown hr { margin: 1em 0; border: 0; border-top: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-markdown blockquote { margin: .6em 0; padding: .2em 0 .2em 1em; border-left: 3px solid var(--cr-border-strong); color: var(--cr-text-2); }
[data-agentlex-callrec-root] .cr-markdown code { padding: .1em .4em; border-radius: 5px; background: var(--cr-surface-2); font-size: .9em; }
[data-agentlex-callrec-root] .cr-markdown table { border-collapse: collapse; margin: .6em 0; width: 100%; }
[data-agentlex-callrec-root] .cr-markdown th,
[data-agentlex-callrec-root] .cr-markdown td { border: 1px solid var(--cr-border); padding: 6px 10px; text-align: left; }
/* 讯飞多视图切换：报告 / 思维导图 / 实时摘要 */
[data-agentlex-callrec-root] .cr-view-switch { display: inline-flex; gap: 3px; margin: 0 0 14px; padding: 3px; border: 1px solid var(--cr-border); border-radius: 10px; background: var(--cr-surface-2); }
[data-agentlex-callrec-root] .cr-view-switch button { min-height: 30px; padding: 0 14px; border: 0; border-radius: 7px; background: transparent; color: var(--cr-text-2); font-size: 12px; transition: background .18s ease, color .18s ease; }
[data-agentlex-callrec-root] .cr-view-switch button.is-active { background: var(--cr-surface); color: var(--cr-accent); font-weight: 600; box-shadow: 0 1px 3px rgb(15 23 42 / .08); }
/* 实时摘要：参考讯飞 App——彩色议题标签 + 时间段 + 连接线 + 同色浅底卡片 */
[data-agentlex-callrec-root] .cr-realtime { display: flex; flex-direction: column; gap: 22px; }
[data-agentlex-callrec-root] .cr-rt { --rt: #6366f1; display: flex; flex-direction: column; align-items: flex-start; }
[data-agentlex-callrec-root] .cr-rt-0 { --rt: #6366f1; }
[data-agentlex-callrec-root] .cr-rt-1 { --rt: #d97706; }
[data-agentlex-callrec-root] .cr-rt-2 { --rt: #16a34a; }
[data-agentlex-callrec-root] .cr-rt-chip { display: inline-block; padding: 6px 12px; border-radius: 8px; background: color-mix(in srgb, var(--rt) 12%, var(--cr-surface)); color: var(--rt); font-size: 13px; font-weight: 650; }
[data-agentlex-callrec-root] .cr-rt-time { margin: 8px 0 0 2px; color: var(--cr-text-3); font-size: 12px; font-variant-numeric: tabular-nums; }
/* 连接线：从时间段下方弯入卡片左上 */
[data-agentlex-callrec-root] .cr-rt-card { position: relative; margin: 6px 0 0 14px; width: calc(100% - 14px); padding: 16px 18px; border-radius: 12px; background: color-mix(in srgb, var(--rt) 5%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-rt-card::before { content: ''; position: absolute; left: -14px; top: -14px; width: 14px; height: 26px; border-left: 1.5px solid color-mix(in srgb, var(--rt) 45%, transparent); border-bottom: 1.5px solid color-mix(in srgb, var(--rt) 45%, transparent); border-bottom-left-radius: 12px; }
[data-agentlex-callrec-root] .cr-rt-card .cr-markdown { font-size: 13.5px; line-height: 1.85; color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-rt-card .cr-markdown h5 { margin: .9em 0 .4em; font-size: 14px; font-weight: 680; color: var(--cr-text); }
[data-agentlex-callrec-root] .cr-rt-card .cr-markdown h5:first-child { margin-top: 0; }
[data-agentlex-callrec-root] .cr-rt-card .cr-markdown ul { padding-left: 1.3em; }
[data-agentlex-callrec-root] .cr-rt-card .cr-markdown li { margin: .35em 0; }

/* 图形化思维导图 */
[data-agentlex-callrec-root] .cr-mind { border: 1px solid var(--cr-border); border-radius: 12px; background: var(--cr-surface-2); overflow: hidden; }
[data-agentlex-callrec-root] .cr-mind-bar { display: flex; align-items: center; gap: 2px; padding: 8px 10px; border-bottom: 1px solid var(--cr-border); background: var(--cr-surface); }
[data-agentlex-callrec-root] .cr-mind-bar .cr-icon-button { width: 30px; height: 30px; }
[data-agentlex-callrec-root] .cr-mind-sep { width: 1px; height: 16px; margin: 0 6px; background: var(--cr-border); }
[data-agentlex-callrec-root] .cr-mind-pct { min-width: 44px; text-align: center; color: var(--cr-text-2); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-mind-viewport { overflow: auto; max-height: 480px; padding: 12px; }
[data-agentlex-callrec-root] .cr-mind-canvas { position: relative; }
[data-agentlex-callrec-root] .cr-mind-node text { user-select: none; }
[data-agentlex-callrec-root] .cr-mind-node:hover text { fill: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-mind-detail { margin: 0 12px 12px; padding: 12px 14px; border: 1px solid var(--cr-border); border-radius: 10px; background: var(--cr-surface); }
[data-agentlex-callrec-root] .cr-mind-detail > header { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
[data-agentlex-callrec-root] .cr-mind-detail strong { font-size: 13px; }
[data-agentlex-callrec-root] .cr-mind-detail ul { margin: 0; padding-left: 1.3em; color: var(--cr-text-2); font-size: 12.5px; line-height: 1.7; }
[data-agentlex-callrec-root] .cr-mind-detail.is-empty { color: var(--cr-text-3); font-size: 12px; }
[data-agentlex-callrec-root] .cr-mind-hint { margin: 0; padding: 0 12px 10px; color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-mind-empty { padding: 30px; text-align: center; color: var(--cr-text-3); font-size: 13px; }
@media (max-width: 760px) {
  [data-agentlex-callrec-root] .cr-view-switch { display: flex; }
  [data-agentlex-callrec-root] .cr-view-switch button { flex: 1; min-height: 40px; }
  [data-agentlex-callrec-root] .cr-mind-viewport { max-height: 360px; }
}
[data-agentlex-callrec-root] .cr-content-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 250px; padding: 30px 20px; text-align: center; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-content-empty > svg { margin-bottom: 13px; stroke-width: 1.4; }
[data-agentlex-callrec-root] .cr-content-empty h3 { margin: 0 0 7px; color: var(--cr-text); font-size: 15px; }
[data-agentlex-callrec-root] .cr-content-empty p { max-width: 410px; margin: 0 0 16px; font-size: 12px; line-height: 1.75; }
[data-agentlex-callrec-root] .cr-content-loading { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 240px; color: var(--cr-text-3); font-size: 12px; }
[data-agentlex-callrec-root] .cr-processing { display: flex; align-items: center; gap: 14px; min-height: 130px; padding: 24px; border: 1px solid color-mix(in srgb, var(--cr-accent) 16%, var(--cr-border)); border-radius: 12px; background: color-mix(in srgb, var(--cr-accent) 4%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-processing-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 42px; height: 42px; border-radius: 12px; background: color-mix(in srgb, var(--cr-accent) 10%, var(--cr-surface)); color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-processing h3 { margin: 0 0 5px; font-size: 14px; }
[data-agentlex-callrec-root] .cr-processing p { margin: 0; color: var(--cr-text-3); font-size: 12px; line-height: 1.6; }
[data-agentlex-callrec-root] .cr-processing-time { margin-left: auto; color: var(--cr-text-3); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-todo-list { margin: 0; padding: 0 14px; list-style: none; border: 1px solid var(--cr-border); border-radius: 12px; background: var(--cr-surface); }
[data-agentlex-callrec-root] .cr-todo-list li { display: flex; align-items: flex-start; gap: 12px; min-height: 56px; padding: 14px 2px; border-bottom: 1px solid var(--cr-border); color: var(--cr-text); font-size: 14px; line-height: 1.7; }
[data-agentlex-callrec-root] .cr-todo-list li:last-child { border-bottom: 0; }
[data-agentlex-callrec-root] .cr-todo-list li > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
[data-agentlex-callrec-root] .cr-todo-list li.is-done > span { color: var(--cr-text-3); text-decoration: line-through; }
[data-agentlex-callrec-root] .cr-todo-check { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none; width: 24px; height: 24px; margin-top: 1px; padding: 0; border: 1.5px solid var(--cr-border-strong); border-radius: 7px; background: var(--cr-surface); color: var(--cr-on-accent); transition: background .18s ease, border-color .18s ease; }
[data-agentlex-callrec-root] .cr-todo-check::before { content: ''; position: absolute; inset: -9px; }
[data-agentlex-callrec-root] .cr-todo-check:hover { border-color: var(--cr-accent); background: color-mix(in srgb, var(--cr-accent) 6%, var(--cr-surface)); }
[data-agentlex-callrec-root] .cr-todo-check[aria-pressed="true"] { border-color: var(--cr-success); background: var(--cr-success); }
[data-agentlex-callrec-root] .cr-detail-foot { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 24px; color: var(--cr-text-3); font-size: 10px; line-height: 1.6; text-align: center; }

/* 对话框 */
[data-agentlex-callrec-root] .cr-dialog-layer { position: absolute; inset: 0; z-index: 100; display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--cr-mask); backdrop-filter: blur(4px); animation: cr-fade-in .18s ease; }
[data-agentlex-callrec-root] .cr-dialog { display: flex; flex-direction: column; width: min(520px, 100%); max-height: 100%; overflow: hidden; border: 1px solid var(--cr-border); border-radius: 18px; outline: 0; background: var(--cr-overlay); box-shadow: var(--cr-shadow-dialog); animation: cr-dialog-in .22s ease; }
[data-agentlex-callrec-root] .cr-dialog.is-wide { width: min(720px, 100%); }
[data-agentlex-callrec-root] .cr-dialog-head { flex: none; display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 22px 24px 17px; border-bottom: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-dialog-head h2 { margin: 0; font-size: 19px; line-height: 1.35; letter-spacing: -.02em; }
[data-agentlex-callrec-root] .cr-dialog-head p { margin: 6px 0 0; color: var(--cr-text-3); font-size: 12px; line-height: 1.6; }
[data-agentlex-callrec-root] .cr-dialog-body { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 20px 24px 24px; }
[data-agentlex-callrec-root] .cr-dialog-foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 14px 24px; border-top: 1px solid var(--cr-border); background: var(--cr-surface); }
[data-agentlex-callrec-root] .cr-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 15px; }
[data-agentlex-callrec-root] .cr-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; color: var(--cr-text-2); font-size: 12px; font-weight: 540; }
[data-agentlex-callrec-root] .cr-field.is-full { grid-column: 1 / -1; }
[data-agentlex-callrec-root] .cr-field input,
[data-agentlex-callrec-root] .cr-field select,
[data-agentlex-callrec-root] .cr-field textarea { width: 100%; min-width: 0; min-height: 40px; padding: 9px 11px; border: 1px solid var(--cr-border-strong); border-radius: 9px; outline: 0; background: var(--cr-surface); color: var(--cr-text); font-size: 13px; font-weight: 400; line-height: 1.5; transition: border-color .18s ease, box-shadow .18s ease; }
[data-agentlex-callrec-root] .cr-field textarea { resize: vertical; min-height: 86px; }
[data-agentlex-callrec-root] .cr-field input:focus,
[data-agentlex-callrec-root] .cr-field select:focus,
[data-agentlex-callrec-root] .cr-field textarea:focus { border-color: var(--cr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--cr-accent) 10%, transparent); }
[data-agentlex-callrec-root] .cr-field input::placeholder,
[data-agentlex-callrec-root] .cr-field textarea::placeholder { color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-input-with-icon { position: relative; display: block; }
[data-agentlex-callrec-root] .cr-input-with-icon > svg { position: absolute; left: 11px; top: 50%; z-index: 1; transform: translateY(-50%); color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-input-with-icon > input { padding-left: 34px; }
[data-agentlex-callrec-root] .cr-settings-section + .cr-settings-section { margin-top: 22px; padding-top: 22px; border-top: 1px solid var(--cr-border); }
[data-agentlex-callrec-root] .cr-settings-title { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 16px; color: var(--cr-text-2); }
[data-agentlex-callrec-root] .cr-settings-title > svg { flex: none; margin-top: 2px; color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-settings-title h3 { margin: 0; color: var(--cr-text); font-size: 14px; }
[data-agentlex-callrec-root] .cr-settings-title p { margin: 4px 0 0; color: var(--cr-text-3); font-size: 11px; font-weight: 400; line-height: 1.5; }
[data-agentlex-callrec-root] .cr-connection-state { margin-left: auto; padding: 3px 8px; border-radius: 10px; background: var(--cr-surface-2); color: var(--cr-text-3); font-size: 10px; white-space: nowrap; }
[data-agentlex-callrec-root] .cr-connection-state.is-online { background: color-mix(in srgb, var(--cr-success) 9%, var(--cr-surface)); color: var(--cr-success); }
[data-agentlex-callrec-root] .cr-connection-state.is-offline { background: color-mix(in srgb, var(--cr-warning) 9%, var(--cr-surface)); color: var(--cr-warning); }
[data-agentlex-callrec-root] .cr-advanced-settings { margin-top: 16px; border: 1px solid var(--cr-border); border-radius: 10px; background: var(--cr-surface-2); }
[data-agentlex-callrec-root] .cr-advanced-settings > summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px; color: var(--cr-text-2); font-size: 12px; font-weight: 550; }
[data-agentlex-callrec-root] .cr-advanced-settings > summary > span { color: var(--cr-text-3); font-size: 10px; font-weight: 400; }
[data-agentlex-callrec-root] .cr-advanced-settings > .cr-form-grid { padding: 5px 12px 12px; }
[data-agentlex-callrec-root] .cr-field-help { display: flex; align-items: flex-start; gap: 6px; margin: 0; padding: 0 12px 12px; color: var(--cr-text-3); font-size: 10px; line-height: 1.6; }
[data-agentlex-callrec-root] .cr-field-help > svg { flex: none; margin-top: 1px; }
[data-agentlex-callrec-root] .cr-login-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: end; }
[data-agentlex-callrec-root] .cr-login-send,
[data-agentlex-callrec-root] .cr-login-verify { min-height: 40px; }
[data-agentlex-callrec-root] .cr-recoverable-note { display: flex; align-items: flex-start; gap: 11px; padding: 14px; border-radius: 10px; background: var(--cr-surface-2); color: var(--cr-text-2); }
[data-agentlex-callrec-root] .cr-recoverable-note > svg { flex: none; margin-top: 2px; color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-recoverable-note p { margin: 0; font-size: 12px; line-height: 1.7; }
[data-agentlex-callrec-root] .cr-maintenance-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
[data-agentlex-callrec-root] .cr-maintenance-grid > section { display: flex; flex-direction: column; align-items: flex-start; padding: 17px; border: 1px solid var(--cr-border); border-radius: 12px; background: var(--cr-surface); }
[data-agentlex-callrec-root] .cr-maintenance-icon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; margin-bottom: 13px; border-radius: 10px; background: color-mix(in srgb, var(--cr-accent) 8%, var(--cr-surface)); color: var(--cr-accent); }
[data-agentlex-callrec-root] .cr-maintenance-grid h3 { margin: 0 0 7px; font-size: 14px; }
[data-agentlex-callrec-root] .cr-maintenance-grid p { flex: 1; margin: 0 0 16px; color: var(--cr-text-3); font-size: 11px; line-height: 1.75; }
[data-agentlex-callrec-root] .cr-repair-report { margin-top: 18px; padding: 16px; border: 1px solid var(--cr-border); border-radius: 12px; background: var(--cr-surface-2); }
[data-agentlex-callrec-root] .cr-repair-report-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
[data-agentlex-callrec-root] .cr-repair-report-head h3 { margin: 0; font-size: 14px; }
[data-agentlex-callrec-root] .cr-repair-report-head p { margin: 4px 0 0; color: var(--cr-text-3); font-size: 11px; }
[data-agentlex-callrec-root] .cr-repair-report-head > span { padding: 3px 7px; border-radius: 6px; background: color-mix(in srgb, var(--cr-warning) 9%, var(--cr-surface)); color: var(--cr-warning); font-size: 10px; }
[data-agentlex-callrec-root] .cr-repair-report dl { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin: 15px 0 0; }
[data-agentlex-callrec-root] .cr-repair-report dl > div { padding: 10px; border-radius: 8px; background: var(--cr-surface); text-align: center; }
[data-agentlex-callrec-root] .cr-repair-report dt { color: var(--cr-text-3); font-size: 10px; }
[data-agentlex-callrec-root] .cr-repair-report dd { margin: 4px 0 0; color: var(--cr-text); font-size: 18px; font-weight: 650; font-variant-numeric: tabular-nums; }
[data-agentlex-callrec-root] .cr-repair-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; }
[data-agentlex-callrec-root] .cr-repair-actions p { margin: 0; color: var(--cr-text-3); font-size: 10px; line-height: 1.5; }

/* 非阻断反馈 */
[data-agentlex-callrec-root] .cr-notices { position: absolute; left: 50%; bottom: 22px; z-index: 120; display: flex; flex-direction: column; align-items: center; gap: 8px; width: min(620px, calc(100% - 32px)); transform: translateX(-50%); pointer-events: none; }
[data-agentlex-callrec-root] .cr-toast { display: flex; align-items: flex-start; gap: 12px; max-width: 100%; padding: 11px 12px 11px 15px; border: 1px solid var(--cr-border-strong); border-radius: 11px; background: var(--cr-overlay); color: var(--cr-text); box-shadow: 0 12px 36px rgb(15 23 42 / .16); font-size: 12px; line-height: 1.6; pointer-events: auto; animation: cr-toast-in .2s ease; }
[data-agentlex-callrec-root] .cr-toast > span { min-width: 0; overflow-wrap: anywhere; }
[data-agentlex-callrec-root] .cr-toast.is-error { border-color: color-mix(in srgb, var(--cr-danger) 30%, var(--cr-border)); color: var(--cr-danger); }
[data-agentlex-callrec-root] .cr-toast.is-success { border-color: color-mix(in srgb, var(--cr-success) 26%, var(--cr-border)); }
[data-agentlex-callrec-root] .cr-toast > button { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 22px; height: 22px; margin: -1px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--cr-text-3); }
[data-agentlex-callrec-root] .cr-toast > button:hover { background: var(--cr-hover); color: var(--cr-text); }
@keyframes cr-fade-in { from { opacity: 0; } }
@keyframes cr-dialog-in { from { opacity: 0; transform: translateY(8px) scale(.985); } }
@keyframes cr-toast-in { from { opacity: 0; transform: translateY(8px); } }

/* 边栏入口保持与套件其它一级入口一致。 */
[data-agentlex-callrec-entry] { display: grid; grid-template-columns: 18px minmax(0, 1fr); align-items: center; column-gap: 6px; width: calc(100% - 12px); min-height: 30px; margin: 1px 6px 2px; padding: 0 6px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary, #5f6068); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; transition: background .15s ease, color .15s ease; }
[data-agentlex-callrec-entry]:hover { background: var(--dsw-alias-interactive-bg-hover, #f2f2f5); color: var(--dsw-alias-label-primary, #1b1b1f); }
[data-agentlex-callrec-entry] .cr-entry-icon { display: inline-flex; align-items: center; justify-content: center; }
[data-agentlex-callrec-entry] .cr-entry-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
html[data-agentlex-callrec-active] [data-agentlex-callrec-entry] { background: var(--dsw-specific-sidebar-nav-item-active-bg, color-mix(in srgb, var(--accent, #3b6ef6) 12%, transparent)); color: var(--dsw-specific-sidebar-nav-item-active-accent, var(--accent, #3b6ef6)); }

@media (max-width: 1050px) {
  [data-agentlex-callrec-root] .cr-cols { grid-template-columns: 322px minmax(0, 1fr); gap: 12px; padding-left: 18px; padding-right: 18px; }
  [data-agentlex-callrec-root] .cr-commandbar,
  [data-agentlex-callrec-root] .cr-filterbar { padding-left: 18px; padding-right: 18px; }
  [data-agentlex-callrec-root] .cr-detail-scroll { padding-left: 22px; padding-right: 22px; }
  [data-agentlex-callrec-root] .cr-library-badge { display: none; }
}

@media (max-width: 760px) {
  [data-agentlex-callrec-root] .cr-topbar { min-height: 68px; padding: 12px 14px; gap: 10px; }
  [data-agentlex-callrec-root] .cr-page-mark { width: 36px; height: 36px; border-radius: 10px; }
  [data-agentlex-callrec-root] .cr-page-heading { gap: 9px; }
  [data-agentlex-callrec-root] .cr-page-heading h1 { font-size: 19px; }
  [data-agentlex-callrec-root] .cr-page-heading p { font-size: 10px; }
  [data-agentlex-callrec-root] .cr-topbar-actions { gap: 3px; }
  [data-agentlex-callrec-root] .cr-button { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-icon-button { width: 44px; height: 44px; }
  [data-agentlex-callrec-root] .cr-sync-button { min-height: 44px; padding: 0 11px; font-size: 12px; }
  [data-agentlex-callrec-root] .cr-commandbar { flex-wrap: wrap; gap: 8px; padding: 12px 14px 10px; }
  [data-agentlex-callrec-root] .cr-search-box { flex: 1 1 100%; height: 48px; padding-left: 10px; padding-right: 4px; }
  [data-agentlex-callrec-root] .cr-search-box input { font-size: 16px; }
  [data-agentlex-callrec-root] .cr-search-box button { width: 44px; height: 44px; }
  [data-agentlex-callrec-root] .cr-commandbar > .cr-button { flex: 1; min-height: 44px; }
  [data-agentlex-callrec-root] .cr-filterbar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px; padding: 0 14px 11px; }
  [data-agentlex-callrec-root] .cr-kind-tabs { grid-column: 1 / -1; display: grid; grid-template-columns: .7fr .7fr 1.3fr; }
  [data-agentlex-callrec-root] .cr-kind-tabs button { min-height: 44px; padding: 0 8px; }
  [data-agentlex-callrec-root] .cr-filter-select select { width: 100%; height: 44px; font-size: 12px; }
  [data-agentlex-callrec-root] .cr-filter-spacer { display: none; }
  [data-agentlex-callrec-root] .cr-trash-button { min-height: 44px; padding: 0 8px; }
  [data-agentlex-callrec-root] .cr-batchbar { margin: 0 14px 10px; padding: 9px; }
  [data-agentlex-callrec-root] .cr-batchbar strong { flex: 1 1 100%; }
  [data-agentlex-callrec-root] .cr-batchbar .cr-button { flex: 1; min-height: 44px; padding: 0 8px; font-size: 11px; }
  [data-agentlex-callrec-root] .cr-cols { display: block; min-height: 0; padding: 0 12px max(12px, env(safe-area-inset-bottom)); }
  [data-agentlex-callrec-root] .cr-list-panel,
  [data-agentlex-callrec-root] .cr-detail-panel { height: 100%; border-radius: 13px; }
  [data-agentlex-callrec-root].cr-page.has-detail .cr-list-panel { display: none; }
  [data-agentlex-callrec-root].cr-page:not(.has-detail) .cr-detail-panel { display: none; }
  [data-agentlex-callrec-root] .cr-list-head { min-height: 46px; }
  [data-agentlex-callrec-root] .cr-row-open { grid-template-columns: 38px minmax(0, 1fr) auto; min-height: 84px; padding: 14px 12px; }
  [data-agentlex-callrec-root] .cr-row-symbol { width: 38px; height: 38px; }
  [data-agentlex-callrec-root] .cr-row-title-line > strong { font-size: 14px; }
  [data-agentlex-callrec-root] .cr-row-meta { font-size: 11px; }
  [data-agentlex-callrec-root] .cr-row-tail > svg { display: none; }
  [data-agentlex-callrec-root] .cr-row-check { width: 38px; }
  [data-agentlex-callrec-root] .cr-detail-scroll { padding: 16px 16px 26px; }
  [data-agentlex-callrec-root] .cr-back-button { display: inline-flex; min-height: 44px; }
  [data-agentlex-callrec-root] .cr-detail-title-row { flex-direction: column; gap: 12px; }
  [data-agentlex-callrec-root] .cr-detail-title-wrap h2 { font-size: 23px; }
  [data-agentlex-callrec-root] .cr-detail-actions { width: 100%; }
  [data-agentlex-callrec-root] .cr-detail-actions .cr-button { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-detail-meta { font-size: 11px; gap: 6px 11px; }
  [data-agentlex-callrec-root] .cr-player-card { margin-top: 18px; padding: 13px 12px 7px; }
  [data-agentlex-callrec-root] .cr-player-controls { gap: 3px; }
  [data-agentlex-callrec-root] .cr-play-button { width: 48px; height: 48px; }
  [data-agentlex-callrec-root] .cr-skip { width: 44px; height: 44px; }
  [data-agentlex-callrec-root] .cr-player-times { gap: 4px; font-size: 11px; }
  [data-agentlex-callrec-root] .cr-rate { margin-left: 0; }
  [data-agentlex-callrec-root] .cr-rate select { height: 44px; }
  [data-agentlex-callrec-root] .cr-seek { height: 44px; }
  [data-agentlex-callrec-root] .cr-pipeline-line { align-items: flex-start; flex-wrap: wrap; line-height: 1.5; }
  [data-agentlex-callrec-root] .cr-pipeline-line > span:last-child { flex: 1 1 100%; margin-left: 21px; }
  [data-agentlex-callrec-root] .cr-detail-tabs { margin-top: 15px; }
  [data-agentlex-callrec-root] .cr-detail-tabs > button { flex: 1; gap: 5px; min-height: 48px; padding: 0 5px; font-size: 12px; }
  [data-agentlex-callrec-root] .cr-detail-tabs > button::after { left: 7px; right: 7px; }
  [data-agentlex-callrec-root] .cr-tab-loading { display: none; }
  [data-agentlex-callrec-root] .cr-content-toolbar { flex-direction: column; align-items: stretch; gap: 12px; margin-top: 18px; }
  [data-agentlex-callrec-root] .cr-content-actions { justify-content: flex-start; }
  [data-agentlex-callrec-root] .cr-content-actions .cr-button { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-document { padding: 16px; font-size: 16px; line-height: 1.9; }
  [data-agentlex-callrec-root] .cr-transcript-document { font-size: 16px; }
  [data-agentlex-callrec-root] .cr-content-empty { min-height: 230px; }
  [data-agentlex-callrec-root] .cr-processing { align-items: flex-start; flex-wrap: wrap; padding: 18px; }
  [data-agentlex-callrec-root] .cr-processing-time { margin-left: 56px; }
  [data-agentlex-callrec-root] .cr-todo-list li { min-height: 60px; padding: 15px 2px; }
  [data-agentlex-callrec-root] .cr-todo-check { width: 28px; height: 28px; margin-top: 0; }
  [data-agentlex-callrec-root] .cr-detail-foot { align-items: flex-start; text-align: left; }
  [data-agentlex-callrec-root] .cr-dialog-layer { align-items: flex-end; padding: 0; }
  [data-agentlex-callrec-root] .cr-dialog,
  [data-agentlex-callrec-root] .cr-dialog.is-wide { width: 100%; max-width: none; max-height: 92%; border-radius: 20px 20px 0 0; border-bottom: 0; }
  [data-agentlex-callrec-root] .cr-dialog-head { padding: 19px 18px 15px; }
  [data-agentlex-callrec-root] .cr-dialog-body { padding: 18px; }
  [data-agentlex-callrec-root] .cr-dialog-foot { padding: 12px 18px max(12px, env(safe-area-inset-bottom)); }
  [data-agentlex-callrec-root] .cr-dialog-foot .cr-button { flex: 1; min-height: 44px; }
  [data-agentlex-callrec-root] .cr-more { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-empty-actions .cr-button { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-form-grid { grid-template-columns: 1fr; }
  [data-agentlex-callrec-root] .cr-field input,
  [data-agentlex-callrec-root] .cr-field select,
  [data-agentlex-callrec-root] .cr-field textarea { min-height: 44px; font-size: 16px; }
  [data-agentlex-callrec-root] .cr-login-grid { grid-template-columns: 1fr; }
  [data-agentlex-callrec-root] .cr-login-send,
  [data-agentlex-callrec-root] .cr-login-verify { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-maintenance-grid { grid-template-columns: 1fr; }
  [data-agentlex-callrec-root] .cr-repair-report dl { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  [data-agentlex-callrec-root] .cr-repair-actions { align-items: stretch; flex-direction: column; }
  [data-agentlex-callrec-root] .cr-repair-actions .cr-button { min-height: 44px; }
  [data-agentlex-callrec-root] .cr-notices { bottom: max(16px, env(safe-area-inset-bottom)); }
}

@media (max-width: 390px) {
  [data-agentlex-callrec-root] .cr-page-mark { display: none; }
  [data-agentlex-callrec-root] .cr-topbar-actions { gap: 0; }
  [data-agentlex-callrec-root] .cr-sync-button { padding: 0 9px; }
  [data-agentlex-callrec-root] .cr-row-source { display: none; }
  [data-agentlex-callrec-root] .cr-detail-tabs > button > svg { display: none; }
  [data-agentlex-callrec-root] .cr-player-times > span:first-of-type { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  [data-agentlex-callrec-root] *,
  [data-agentlex-callrec-root] *::before,
  [data-agentlex-callrec-root] *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
}
`
