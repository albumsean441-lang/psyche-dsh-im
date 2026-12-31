/**
 * Scoped stylesheet for `dsh-companion-im` adapting to DSH light/dark CSS tokens.
 */

const STYLE_ID = 'dsh-companion-im-styles';

export const COMPANION_IM_CSS = `
.cim-reset {
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--dsw-alias-text-primary, #e6eaf2);
}
.cim-reset * { box-sizing: border-box; }

/* Session row leading badge */
.cim-row-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 700;
  margin-right: 4px;
  flex-shrink: 0;
  background: rgba(18, 183, 245, 0.16);
  color: #12b7f5;
  border: 1px solid rgba(18, 183, 245, 0.36);
}
.cim-row-badge.cim-group {
  background: rgba(139, 92, 246, 0.16);
  color: #a78bfa;
  border-color: rgba(139, 92, 246, 0.36);
}
.cim-row-badge.cim-muted {
  opacity: 0.55;
}

/* Session header action pills */
.cim-header-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.cim-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 190, 0.1));
  color: var(--dsw-alias-text-primary, inherit);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.cim-pill:hover {
  border-color: rgba(18, 183, 245, 0.55);
  background: rgba(18, 183, 245, 0.12);
}
.cim-pill.cim-active {
  background: rgba(18, 183, 245, 0.16);
  border-color: rgba(18, 183, 245, 0.48);
  color: #38bdf8;
}
.cim-pill.cim-warn {
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(245, 158, 11, 0.4);
  color: #fbbf24;
}
.cim-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
  background: #94a3b8;
}
.cim-dot.online { background: #22c55e; box-shadow: 0 0 6px rgba(34, 197, 94, 0.65); }
.cim-dot.connecting { background: #f59e0b; }
.cim-dot.error { background: #ef4444; }

/* Input dock strip above composer */
.cim-input-dock {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  margin-bottom: 6px;
  border-radius: 8px;
  font-size: 11.5px;
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.08));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
}
.cim-input-dock-left, .cim-input-dock-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cim-muted-text {
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.88));
  font-size: 11.5px;
}

/* Turn tail receipt chip */
.cim-turn-tail {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.9));
}
.cim-turn-tail summary {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.07));
  list-style: none;
}
.cim-turn-tail-body {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.05));
  display: flex;
  flex-direction: column;
  gap: 5px;
}

/* Right Sidebar IM Pane (session-window coupled IM) */
.cim-right-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dsw-alias-surface-primary, transparent);
}
.cim-pane-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  flex-shrink: 0;
}
.cim-pane-title {
  font-weight: 600;
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cim-subtabs {
  display: flex;
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.18));
  flex-shrink: 0;
}
.cim-subtab {
  border: none;
  background: transparent;
  color: var(--dsw-alias-text-secondary, rgba(160, 170, 190, 0.9));
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.cim-subtab.active {
  background: rgba(18, 183, 245, 0.16);
  color: #38bdf8;
}

/* QQ-style bubble stream */
.cim-chat-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cim-msg-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  max-width: 100%;
}
.cim-msg-row.outbound {
  flex-direction: row-reverse;
}
.cim-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  background: linear-gradient(135deg, #3b82f6, #06b6d4);
  color: #fff;
}
.cim-msg-row.outbound .cim-avatar {
  background: linear-gradient(135deg, #8b5cf6, #ec4899);
}
.cim-msg-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 82%;
  min-width: 0;
}
.cim-msg-row.outbound .cim-msg-col {
  align-items: flex-end;
}
.cim-msg-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--dsw-alias-text-secondary, rgba(155, 165, 185, 0.85));
}
.cim-bubble {
  padding: 8px 11px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.5;
  word-break: break-word;
  white-space: pre-wrap;
  background: var(--dsw-alias-surface-secondary, rgba(130, 145, 175, 0.14));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
}
.cim-msg-row.inbound .cim-bubble {
  border-top-left-radius: 3px;
}
.cim-msg-row.outbound .cim-bubble {
  border-top-right-radius: 3px;
  background: linear-gradient(135deg, rgba(14, 165, 233, 0.22), rgba(59, 130, 246, 0.22));
  border-color: rgba(56, 189, 248, 0.38);
}
.cim-msg-row.proactive .cim-bubble {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.22), rgba(236, 72, 153, 0.18));
  border-color: rgba(192, 132, 252, 0.45);
}
.cim-msg-row.skipped .cim-bubble {
  opacity: 0.58;
  border-style: dashed;
}
.cim-bubble-img {
  max-width: 180px;
  max-height: 180px;
  border-radius: 8px;
  display: block;
}
.cim-bubble-voice {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.cim-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 500;
  background: rgba(148, 163, 184, 0.16);
  color: var(--dsw-alias-text-secondary, #cbd5e1);
}
.cim-tag.ok { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
.cim-tag.warn { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }
.cim-tag.err { background: rgba(239, 68, 68, 0.16); color: #f87171; }
.cim-tag.info { background: rgba(56, 189, 248, 0.16); color: #38bdf8; }
.cim-tag.purple { background: rgba(168, 85, 247, 0.18); color: #c084fc; }

/* Composer */
.cim-composer {
  padding: 10px;
  border-top: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}
.cim-composer-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.cim-composer-row {
  display: flex;
  gap: 6px;
  align-items: flex-end;
}
.cim-textarea, .cim-input, .cim-select {
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.1));
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  color: var(--dsw-alias-text-primary, inherit);
  border-radius: 8px;
  font-size: 12.5px;
  padding: 6px 9px;
  outline: none;
}
.cim-textarea:focus, .cim-input:focus, .cim-select:focus {
  border-color: #38bdf8;
}
.cim-textarea {
  flex: 1;
  min-height: 36px;
  max-height: 110px;
  resize: vertical;
  font-family: inherit;
}
.cim-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.28));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.14));
  color: var(--dsw-alias-text-primary, inherit);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.cim-btn:hover { border-color: rgba(56, 189, 248, 0.6); }
.cim-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cim-btn.primary {
  background: linear-gradient(135deg, #0ea5e9, #3b82f6);
  border-color: transparent;
  color: #fff;
}
.cim-btn.danger {
  background: rgba(239, 68, 68, 0.16);
  border-color: rgba(239, 68, 68, 0.42);
  color: #f87171;
}
.cim-btn.sm { padding: 3px 8px; font-size: 11.5px; border-radius: 6px; }

/* Cards, Gauges, Grids */
.cim-card {
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.06));
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cim-card-title {
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cim-meter {
  height: 6px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.2);
  overflow: hidden;
}
.cim-meter-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #38bdf8, #818cf8);
}

/* Full-page 3-column IM workbench */
.cim-workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}
.cim-wb-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.22));
  flex-shrink: 0;
}
.cim-wb-tabs {
  display: flex;
  gap: 6px;
}
.cim-wb-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 260px 1fr 300px;
  overflow: hidden;
}
.cim-wb-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  border-right: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.18));
}
.cim-wb-col:last-child { border-right: none; }
.cim-contact-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px 12px;
  cursor: pointer;
  border-bottom: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.12));
  transition: background 0.12s ease;
}
.cim-contact-item:hover { background: rgba(120, 140, 180, 0.1); }
.cim-contact-item.active { background: rgba(18, 183, 245, 0.14); }
.cim-scroll-page {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1080px;
}
.cim-sticker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 8px;
}
.cim-sticker-tile {
  border: 1px solid var(--dsw-alias-border-subtle, rgba(130, 145, 175, 0.24));
  border-radius: 8px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  background: var(--dsw-alias-surface-secondary, rgba(120, 140, 180, 0.06));
}
.cim-sticker-tile img {
  width: 52px;
  height: 52px;
  object-fit: contain;
  border-radius: 4px;
}
.cim-qr-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 16px;
  border-radius: 10px;
  border: 1px dashed rgba(56, 189, 248, 0.45);
  background: rgba(14, 165, 233, 0.06);
}
.cim-qr-box img {
  width: 196px;
  height: 196px;
  border-radius: 8px;
  background: #fff;
  padding: 6px;
}
.cim-wb-tabs, .cim-wb-topbar { flex-wrap: wrap; }
.cim-mm { display: grid; gap: 14px; }
.cim-learning fieldset { min-width: 0; border: 0; padding: 0; margin: 0; }
.cim-learning .cim-select { max-width: 100%; width: auto; }
.cim-learning .cim-mm-actions, .cim-learn-card { min-width: 0; overflow-wrap: anywhere; }
.cim-learn-card { font-variant-numeric: tabular-nums; container-type: inline-size; }
.cim-learn-card form { display: grid; gap: 6px; }
.cim-learn-card summary { font-weight: 500; }
.cim-learn-card small, .cim-learn-tag { font-size: 11px; background: rgba(14,165,233,.11); padding: 4px 8px; border-radius: 7px; }
.cim-learn-tag { align-self: flex-start; }
.cim-learn-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
@container (max-width: 360px) { .cim-learn-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.cim-learn-order { display:grid; gap:8px; margin:10px 0 4px; }
.cim-learn-order > div { display:grid; grid-template-columns:minmax(96px,1fr) minmax(45px,2fr) auto; gap:10px; align-items:center; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
.cim-learn-order progress { width:100%; height:8px; accent-color:#7290b4; }
.cim-learn-order > div:first-child progress { accent-color:#27c7ac; }
.cim-learn-metrics > div { display: grid; gap: 4px; padding: 9px; border-radius: 9px; background: rgba(125,145,180,.09); }
.cim-learn-metrics span { font-size: 11px; opacity: .8; }
.cim-learn-metrics strong { font-size: 16px; font-weight: 550; }
.cim-learn-vote { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; padding: 8px 0; font-size: 12px; border-bottom: 1px solid rgba(125,145,180,.15); }
.cim-search { margin: 0 auto; max-width: 1140px; width: 100%; }
.cim-search .cim-mm { min-width: 0; }
.cim-search .cim-search-rooms { grid-template-columns: repeat(auto-fit,minmax(min(400px,100%),1fr)); }
.cim-search .cim-card { display: flex; flex-direction: column; }
.cim-search .cim-textarea { min-height: 54px; resize: vertical; width: 100%; }
.cim-search .cim-mm-toggle { overflow-wrap: anywhere; }
.cim-search-meter { padding: 16px 18px; border: 1px solid rgba(14,165,233,.24); border-radius: 12px; background: rgba(14,165,233,.055); font-variant-numeric: tabular-nums; }
.cim-search-meter progress { display: block; width: 100%; height: 8px; margin: 10px 0; accent-color: #0ea5e9; }
.cim-mm-columns, .cim-assets-layout { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(340px, 100%), 1fr)); align-items: start; min-width: 0; border: 0; padding: 0; margin: 0; }
.cim-mm-card { min-width: 0; gap: 14px; padding: 18px; font-size: 13px; }
.cim-mm-card h3 { font-size: 15px; letter-spacing: .02em; margin: 0; }
.cim-mm-field { display: grid; gap: 6px; font-size: 12px; font-weight: 500; min-width: 0; }
.cim-mm-field input, .cim-mm-field select { width: 100%; min-width: 0; }
.cim-mm-toggle, .cim-mm-actions, .cim-mm-toolbar, .cim-mm-secret, .cim-mm-langs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cim-mm-toggle { cursor: pointer; overflow-wrap: anywhere; flex-wrap: nowrap; }
.cim-mm input { accent-color: #0ea5e9; }
.cim-mm-toolbar { justify-content: space-between; gap: 10px; }
.cim-mm-secret { align-items: flex-end; }
.cim-mm-secret label, .cim-mm-actions input { flex: 1; min-width: 100px; }
.cim-mm-pair { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(145px,100%),1fr)); gap: 12px; }
.cim-mm-help { font-size: 12px; opacity: .8; line-height: 1.65; overflow-wrap: anywhere; }
.cim-mm-notice { border-left: 3px solid #38bdf8; padding: 9px 12px; font-size: 12px; background: rgba(14,165,233,.07); }
.cim-mm-groups { display: grid; gap: 10px; max-height: 190px; overflow-y: auto; }
.cim-mm-grid { display: grid; grid-template-columns: repeat(auto-fill,minmax(88px,1fr)); gap: 10px; }
.cim-mm-tile { display: grid; gap: 6px; padding: 8px; border: 1px solid transparent; border-radius: 10px; background: rgba(120,140,180,.09); color: inherit; cursor: pointer; min-width: 0; }
.cim-mm-tile small { opacity: .75; }
.cim-mm-tile span { font-size: 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cim-mm-tile img { width: 100%; height: 78px; object-fit: contain; }
.cim-mm-tile[aria-pressed=true], .cim-mm-tile:hover { border-color: #38bdf8; }
.cim-mm-editor { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; border-radius: 10px; background: rgba(14,165,233,.06); padding: 12px; }
.cim-mm-editor img { width: 105px; height: 105px; object-fit: contain; }
.cim-mm-editor > div { display: grid; flex: 1; gap: 10px; min-width: min(200px,100%); }
.cim-mm-card summary { cursor: pointer; }
.cim-mm-card details label { margin-top: 10px; }
@media (max-width: 980px) {
  .cim-wb-grid { grid-template-columns: 220px 1fr; }
  .cim-wb-col.cim-inspector { display: none; }
}
`;

export function installCompanionImStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent = COMPANION_IM_CSS;
    document.head.appendChild(el);
  }
  return () => {
    // Keep styles mounted while any slot uses them; no aggressive removal needed
  };
}
