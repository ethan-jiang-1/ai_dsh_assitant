/**
 * Human-reviewable CSS stylesheets for `dsh-smart-assistant/client` (split from `theme.ts` in Slice 3).
 *
 * Pure static CSS template literals — zero runtime logic, formatted so every rule is line-diffable
 * in `git diff`. Governed by Gate 7b style hygiene (no minified lines > 320 chars, zero `!important`,
 * zero host CSS-module `[class*=...]` coupling).
 * @module dsh-smart-assistant/client/chrome/theme-styles
 */
export const SEMANTIC_VARS = `
body {
  --dsha-warn:var(--dsw-alias-state-warn-label,#d97706);
  --dsha-warn-tint:rgba(245,158,11,.1);
  --dsha-warn-line:rgba(245,158,11,.28);
  --dsha-accent:var(--dsw-alias-state-business-primary,#4176e6);
  --dsha-accent-tint:color-mix(in srgb,var(--dsha-accent) 10%,transparent);
  --dsha-on-accent:var(--dsw-alias-label-primary-foreground,#fff);
  --dsha-accent-line:color-mix(in srgb,var(--dsha-accent) 30%,transparent);
  --dsha-success:var(--dsw-alias-state-success-primary,#22c55e);
  --dsha-success-tint:rgba(34,197,94,.1);
  --dsha-info:var(--dsha-accent);
  --dsha-info-tint:var(--dsha-accent-tint);
  --dsha-neg:var(--dsw-alias-state-error-primary,#ef4444);
  --dsha-font:-apple-system,BlinkMacSystemFont,"Inter","SF Pro Text","PingFang SC",sans-serif;
  --dsha-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
}

body[data-ds-dark-theme] {
  --dsha-warn:var(--dsw-alias-state-warn-secondary,#f7ad31);
  --dsha-warn-tint:rgba(245,158,11,.13);
  --dsha-warn-line:rgba(245,158,11,.32);
  --dsha-success-tint:rgba(78,209,126,.12);
}
`

export const READER_CSS = `
.dsha-reader {
  display:flex;
  flex-direction:column;
  height:100%;
  width:100%;
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsha-font);
  font-size:13px;
  line-height:1.55;
  outline:none;
}

.dsha-reader-head {
  padding:10px 14px;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  flex-wrap:wrap;
}

.dsha-reader-tabs {
  display:flex;
  gap:4px;
  padding:8px 14px 3px;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
  flex-wrap:nowrap;
  overflow-x:auto;
  overflow-y:hidden;
  scrollbar-width:thin;
  overscroll-behavior-x:contain;
}

.dsha-reader-tab {
  border:none;
  border-bottom:2px solid transparent;
  background:transparent;
  padding:6px 10px;
  font-size:12px;
  font-weight:500;
  color:var(--dsw-alias-label-secondary);
  cursor:pointer;
  font-family:inherit;
  flex:0 0 auto;
  white-space:nowrap;
}

.dsha-reader-tab:focus-visible {
  outline:2px solid var(--dsha-accent);
  outline-offset:-2px;
  border-radius:4px;
}

.dsha-reader-tab.on {
  color:var(--dsw-alias-label-primary);
  border-bottom-color:var(--dsw-alias-label-primary);
}

.dsha-reader-body {
  flex:1;
  overflow-y:auto;
  overflow-x:hidden;
  padding:12px 14px;
  display:flex;
  flex-direction:column;
  gap:14px;
}

.dsha-reader-wide .dsha-reader-body {
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:18px;
  align-items:start;
}

.dsha-reader-col {
  display:flex;
  flex-direction:column;
  gap:14px;
  min-width:0;
}

.dsha-reader-label {
  font-size:11.5px;
  font-weight:500;
  color:var(--dsw-alias-label-tertiary);
  margin-bottom:5px;
}

.dsha-reader-item {
  padding:7px 9px;
  border-radius:var(--dsw-radius-sm,8px);
  font-size:13px;
  line-height:1.55;
  color:var(--dsw-alias-label-primary);
  border:none;
  background:transparent;
  width:100%;
  box-sizing:border-box;
  text-align:left;
  cursor:pointer;
  font-family:inherit;
  display:block;
  min-width:0;
  overflow-wrap:anywhere;
  word-break:break-word;
  transition:background .12s;
}

.dsha-reader-item:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-reader-item.linked {
  background:var(--dsha-accent-tint);
}

.dsha-reader-pill {
  display:inline-flex;
  align-items:center;
  gap:4px;
  padding:2px 8px;
  border-radius:999px;
  corner-shape:round;
  background:var(--dsha-success-tint);
  color:var(--dsha-success);
  font-size:11px;
  font-weight:500;
}

.dsha-reader-cite {
  display:inline-block;
  max-width:100%;
  white-space:normal;
  overflow-wrap:anywhere;
  word-break:break-word;
  box-sizing:border-box;
  vertical-align:middle;
  font-family:var(--dsha-mono);
  font-size:11px;
  color:var(--dsha-accent);
  background:var(--dsw-alias-bg-layer-1);
  border:.5px solid var(--dsha-accent-line);
  padding:1px 5px;
  border-radius:var(--dsw-radius-xs,4px);
  margin-left:6px;
}

.dsha-reader-table,.dsha-audit-tbl {
  width:100%;
  border-collapse:collapse;
  font-size:12px;
}

.dsha-reader-table th,.dsha-audit-tbl th {
  text-align:left;
  padding:6px;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
  font-size:11.5px;
  font-weight:500;
  color:var(--dsw-alias-label-tertiary);
  white-space:nowrap;
}

.dsha-reader-table td,.dsha-audit-tbl td {
  padding:6px;
  border-bottom:.5px solid var(--dsw-alias-border-l1);
  vertical-align:top;
}

.dsha-reader-table tr:last-child td,.dsha-audit-tbl tr:last-child td {
  border-bottom:none;
}

.dsha-reader .dsha-reader-table td:last-child {
  padding-right:10px;
  white-space:nowrap;
}

.dsha-audit-wrap {
  width:100%;
  max-width:100%;
  overflow-x:auto;
}

.dsha-audit-tbl td:nth-child(-n+4) {
  white-space:nowrap;
}

.dsha-audit-tbl td:last-child {
  white-space:normal;
  word-break:break-word;
  overflow-wrap:anywhere;
}

/* BUG-438: a long path column must not squeeze to 52px; keep a readable table and scroll it. */
.dsha-audit-tbl {
  min-width:920px;
  width:100%;
  table-layout:fixed;
}

.dsha-audit-tbl th:nth-child(1),.dsha-audit-tbl td:nth-child(1) {
  width:126px;
}

.dsha-audit-tbl th:nth-child(2),.dsha-audit-tbl td:nth-child(2) {
  width:124px;
}

.dsha-audit-tbl th:nth-child(3),.dsha-audit-tbl td:nth-child(3) {
  width:118px;
}

.dsha-audit-tbl th:nth-child(4),.dsha-audit-tbl td:nth-child(4) {
  width:112px;
}

.dsha-reader-mono {
  font-family:var(--dsha-mono),var(--dsha-font);
  font-weight:500;
  overflow-wrap:anywhere;
  word-break:break-word;
}

.dsha-reader-code {
  background:var(--dsw-alias-bg-base);
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-sm,8px);
  padding:9px 10px;
  font-family:var(--dsha-mono);
  font-size:11.5px;
  line-height:1.55;
  margin:0;
  white-space:pre;
  overflow-x:auto;
}

.dsha-reader-hl {
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
  font-weight:600;
  padding:1px 3px;
  border-radius:3px;
}

.dsha-reader-btn {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:5px;
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-sm,8px);
  padding:4px 10px;
  min-height:28px;
  background:transparent;
  color:var(--dsw-alias-label-primary);
  font-size:12.5px;
  font-weight:500;
  cursor:pointer;
  font-family:inherit;
  transition:background .12s,border-color .12s;
}

.dsha-reader-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-reader-btn:disabled {
  opacity:.5;
  cursor:not-allowed;
}

.dsha-reader-btn.pri {
  background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));
  color:var(--dsw-alias-label-primary-foreground,#fff);
  border-color:transparent;
}

.dsha-reader-btn.pri:hover {
  opacity:.9;
}
`

export const PAGE_AND_CARD_CSS = `
.dsha-page {
  display:flex;
  flex-direction:column;
  width:100%;
  height:100%;
  min-width:0;
  min-height:0;
  overflow:hidden;
  background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsha-font);
  font-size:14px;
  line-height:1.6;
}

.dsha-page-scroll {
  flex:1;
  min-height:0;
  overflow-y:auto;
  scrollbar-gutter:stable;
}

.dsha-page-content {
  max-width:960px;
  margin:0 auto;
  padding:0 clamp(24px,4vw,48px) 56px;
  display:flex;
  flex-direction:column;
  gap:20px;
  box-sizing:border-box;
}

.dsha-page-head {
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:14px;
  padding-top:28px;
}

[data-platform="darwin"] .dsha-page-head {
  padding-top:calc(28px + var(--dsh-frame-top-clearance,0px));
}

.dsha-page-head h1 {
  margin:0;
  font-size:20px;
  line-height:28px;
  font-weight:500;
  letter-spacing:-.01em;
  color:var(--dsw-alias-label-primary);
}

.dsha-page-sub {
  margin:2px 0 0;
  font-size:13px;
  color:var(--dsw-alias-label-tertiary);
  line-height:1.5;
}

.dsha-quick-bar {
  display:flex;
  align-items:center;
  gap:8px;
  padding:6px 8px 6px 12px;
  border-radius:var(--dsw-radius-lg,16px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  transition:border-color .15s;
}

.dsha-quick-bar:focus-within {
  border-color:var(--dsha-accent);
}

html body .dsha-quick-bar>span {
  flex:1;
  min-width:0;
  border:0;
  background:transparent;
  padding:0;
  height:30px;
  display:flex;
}

html body .dsha-quick-bar input,html body .dsha-search-box input {
  width:100%;
  min-width:0;
  border:0;
  background:transparent;
  outline:none;
  font-size:13.5px;
}

.dsha-filter-row {
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:space-between;
  gap:10px;
}

.dsha-filter-tabs {
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:6px;
}

.dsha-filter-tab {
  display:inline-flex;
  align-items:center;
  gap:5px;
  height:28px;
  padding:0 11px;
  border:0;
  border-radius:14px;
  background:transparent;
  color:var(--dsw-alias-label-tertiary);
  font:inherit;
  font-size:13px;
  line-height:20px;
  cursor:pointer;
  transition:background .12s,color .12s;
}

.dsha-filter-tab:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-filter-tab.on {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
  font-weight:500;
}

.dsha-search-box {
  display:flex;
  align-items:center;
  gap:4px;
  height:34px;
  min-width:200px;
  flex:0 1 260px;
  padding:0 10px;
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-md,12px);
  background:transparent;
  transition:border-color .15s;
}

.dsha-search-box:focus-within {
  border-color:var(--dsha-accent);
}

html body .dsha-search-box>:not(button) {
  flex:1;
  min-width:0;
  border:0;
  background:transparent;
  padding:0;
  height:100%;
}

.dsha-search-box>button {
  flex:none;
  width:auto;
}

.dsha-search-box input::-webkit-search-cancel-button {
  -webkit-appearance:none;
  appearance:none;
}

.dsha-section {
  display:flex;
  flex-direction:column;
  gap:10px;
}

.dsha-sec-hd {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  min-height:28px;
}

.dsha-sec-title {
  display:inline-flex;
  align-items:center;
  gap:7px;
  font-size:13px;
  font-weight:500;
  color:var(--dsw-alias-label-secondary);
}

.dsha-cab-card {
  border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));
  border-radius:var(--dsw-radius-xl,20px);
  padding:16px 18px;
  background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-1));
  display:flex;
  flex-direction:column;
  gap:10px;
  min-width:0;
  max-width:100%;
  box-sizing:border-box;
}

.dsha-cab-grid {
  display:grid;
  grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));
  gap:12px;
}

.dsha-mem-list {
  display:flex;
  flex-direction:column;
  gap:2px;
  margin:0;
  padding:0;
  list-style:none;
  min-width:0;
  max-width:100%;
}

.dsha-mem-item {
  display:flex;
  align-items:flex-start;
  justify-content:space-between;
  gap:10px;
  padding:7px 10px;
  margin:0;
  border-radius:var(--dsw-radius-md,12px);
  font-size:13.5px;
  line-height:1.55;
  color:var(--dsw-alias-label-primary);
  min-width:0;
  max-width:100%;
  box-sizing:border-box;
  overflow-wrap:anywhere;
  word-break:break-word;
  transition:background .12s;
}

.dsha-mem-item:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-save-bar {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:10px 14px;
  border-radius:var(--dsw-radius-md,12px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  font-size:12.5px;
  color:var(--dsw-alias-label-secondary);
}

.dsha-file-grid {
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:10px;
  min-width:0;
}

@media (max-width:680px) {
  .dsha-file-grid {
    grid-template-columns:minmax(0,1fr);
  }
}

.dsha-file-card {
  position:relative;
  box-sizing:border-box;
  display:flex;
  align-items:center;
  gap:10px;
  min-width:0;
  height:62px;
  padding:8px 12px;
  overflow:hidden;
  border:.5px solid var(--dsw-alias-border-l1);
  border-radius:var(--dsw-radius-lg,16px);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  transition:background-color .12s ease,border-color .12s ease;
}

.dsha-file-card:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  border-color:var(--dsw-alias-border-l2);
}

.dsha-file-hit {
  position:absolute;
  z-index:1;
  inset:0;
  width:100%;
  padding:0;
  border:0;
  border-radius:inherit;
  background:transparent;
  cursor:pointer;
}

.dsha-file-icon {
  position:relative;
  z-index:2;
  flex:none;
  display:grid;
  place-items:center;
  width:40px;
  height:40px;
  pointer-events:none;
  border:.5px solid var(--dsw-alias-border-l1);
  border-radius:10px;
  background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);
  color:var(--dsha-accent);
}

.dsha-file-body {
  position:relative;
  z-index:2;
  display:flex;
  flex:1;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  min-width:0;
  pointer-events:none;
}

.dsha-file-meta {
  display:flex;
  flex:1;
  flex-direction:column;
  gap:2px;
  min-width:0;
}

.dsha-file-name {
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  font-size:13px;
  font-weight:500;
  line-height:20px;
  color:var(--dsw-alias-label-primary);
}

.dsha-file-sub {
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  font-size:11.5px;
  line-height:16px;
  color:var(--dsw-alias-label-tertiary);
}

.dsha-file-hover {
  display:none;
  color:var(--dsha-accent);
  font-weight:500;
}

.dsha-file-card:hover .dsha-file-def {
  display:none;
}

.dsha-file-card:hover .dsha-file-hover {
  display:inline;
}

.dsha-empty-row {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  padding:12px 16px;
  border-radius:var(--dsw-radius-lg,16px);
  border:.5px dashed var(--dsw-alias-border-l2);
  font-size:13px;
  color:var(--dsw-alias-label-tertiary);
}
`

export const MD_AND_SHELL_CSS = `
.dsha-md-pre {
  margin:8px 0;
  padding:9px 11px;
  border-radius:var(--dsw-radius-sm,8px);
  background:var(--dsw-alias-bg-base);
  border:.5px solid var(--dsw-alias-border-l2);
  overflow-x:auto;
  font-size:12px;
  line-height:1.5;
}

.dsha-md-q {
  margin:8px 0;
  padding:6px 10px;
  border-left:2px solid var(--dsha-accent);
  background:var(--dsha-accent-tint);
  color:var(--dsw-alias-label-secondary);
  font-size:13px;
  overflow-wrap:anywhere;
  word-break:break-word;
}

.dsha-md-cite {
  border:.5px solid var(--dsha-accent-line);
  border-radius:4px;
  padding:0 5px;
  margin:0 2px;
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
  font-size:12px;
  cursor:pointer;
  max-width:100%;
  overflow-wrap:anywhere;
  word-break:break-word;
}

.dsha-md-code {
  padding:1px 4px;
  border-radius:4px;
  background:var(--dsw-alias-bg-base);
  font-size:12px;
  overflow-wrap:anywhere;
  word-break:break-word;
}

.dsha-md-tbl {
  width:100%;
  border-collapse:collapse;
  font-size:12px;
  line-height:1.5;
}

.dsha-md-tbl th,.dsha-md-tbl td {
  text-align:left;
  padding:5px 8px;
  border-bottom:.5px solid var(--dsw-alias-border-l2);
}

.dsha-seat-dot {
  width:16px;
  height:16px;
  border-radius:5px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  font-size:10px;
  font-weight:700;
  color:#fff;
  flex-shrink:0;
  white-space:nowrap;
  overflow:hidden;
  line-height:1;
}

.dsha-seat-dot.running {
  box-shadow:0 0 0 2px var(--dsha-success);
}

.dsha-seat-hover {
  display:flex;
  flex-direction:column;
  gap:4px;
  padding:6px 0;
  border-top:.5px solid var(--dsw-alias-border-l2);
  font-size:12px;
  color:var(--dsw-alias-label-secondary);
}

span:has([data-testid="dsha-hero-brand-mark"]) + span {
  display:none;
}

div:has(> span [data-testid="dsha-hero-brand-mark"]) > span:first-child {
  flex:0 1 auto;
  min-width:0;
  max-width:100%;
}

.dsha-hero-brand {
  display:inline-flex;
  flex-wrap:wrap;
  align-items:center;
  justify-content:center;
  column-gap:10px;
  row-gap:12px;
  max-width:100%;
}

.dsha-hero-brand-name {
  min-width:0;
  font-size:26px;
  line-height:32px;
  font-weight:500;
  letter-spacing:-.01em;
  color:var(--dsw-alias-label-primary);
}

[data-conversation-content] div:has(> button):has(.dsha-hero-wrap) {
  flex-wrap:wrap;
  row-gap:6px;
}

[data-conversation-content] div:has(> [data-slot="conversation.hero.options"] .dsha-hero-wrap),
[data-conversation-content] div:has(> .dsha-hero-wrap) {
  flex:1 0 100%;
  margin-left:0;
  min-width:0;
  max-width:100%;
  overflow:visible;
}

.dsha-hero-seat {
  display:inline-flex;
  align-items:center;
  gap:5px;
  padding:2px 9px;
  border-radius:999px;
  corner-shape:round;
  background:var(--dsha-accent-tint);
  border:.5px solid var(--dsha-accent-line);
  font-size:12px;
  color:var(--dsw-alias-label-primary);
  max-width:100%;
  min-width:0;
  flex:0 1 auto;
  overflow:hidden;
  white-space:nowrap;
  box-sizing:border-box;
}

.dsha-hero-seat.muted {
  background:var(--dsw-alias-bg-layer-1);
  border-color:var(--dsw-alias-border-l2);
  color:var(--dsw-alias-label-secondary);
}

.dsha-hero-seat strong,.dsha-hero-seat>span:not(.dsha-hero-role) {
  flex-shrink:0;
}

.dsha-hero-role {
  font-size:11.5px;
  color:var(--dsw-alias-label-secondary);
  min-width:0;
  flex:0 1 auto;
  max-width:min(480px,100%);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-hero-wrap {
  display:flex;
  flex-direction:column;
  align-items:flex-start;
  gap:8px;
  width:100%;
  min-width:0;
}

.dsha-hero-row,.dsha-cab-row {
  display:flex;
  align-items:center;
  gap:8px;
  flex-wrap:wrap;
  min-width:0;
}

.dsha-toast-fb {
  margin-top:6px;
  display:flex;
  align-items:center;
  gap:8px;
  padding:8px 12px;
  border-radius:10px;
  background:var(--dsw-alias-bg-overlay);
  color:var(--dsw-alias-label-primary);
  border:.5px solid var(--dsw-alias-border-l2);
  box-shadow:0 4px 16px rgba(0,0,0,.16);
  font-size:12.5px;
}

.dsha-toast-act {
  background:transparent;
  border:none;
  color:var(--dsha-accent);
  cursor:pointer;
}

.dsha-toast-x {
  background:transparent;
  border:none;
  color:var(--dsw-alias-label-tertiary);
  cursor:pointer;
}

.dsha-toast-stack {
  position:fixed;
  bottom:18px;
  right:18px;
  z-index:9999;
}

.dsha-between {
  justify-content:space-between;
}

.dsha-hero-starter {
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:999px;
  corner-shape:round;
  padding:3px 10px;
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);
  font-size:11.5px;
  cursor:pointer;
  font-family:var(--dsha-font);
  white-space:nowrap;
  max-width:240px;
  overflow:hidden;
  text-overflow:ellipsis;
}

.dsha-hero-starter.pri {
  border-color:var(--dsha-accent-line);
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
  font-weight:500;
}

.dsha-hero-cards {
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(176px,100%),1fr));
  gap:8px;
  width:100%;
}

.dsha-hero-card {
  border:.5px solid var(--dsw-alias-border-l1);
  border-radius:var(--dsw-radius-lg,16px);
  padding:11px 13px;
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  text-align:left;
  cursor:pointer;
  font-family:var(--dsha-font);
  display:flex;
  flex-direction:column;
  gap:3px;
  white-space:normal;
  max-width:none;
  transition:border-color .14s,background .14s;
}

.dsha-hero-card:hover {
  border-color:var(--dsw-alias-border-l2);
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-hero-card.pri {
  border-color:var(--dsha-accent-line);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  font-weight:inherit;
}

.dsha-hero-card-k {
  font-family:var(--dsha-mono);
  font-size:10px;
  font-weight:600;
  letter-spacing:.05em;
  color:var(--dsha-accent);
}

.dsha-hero-card-t {
  font-size:13px;
  font-weight:500;
  color:var(--dsw-alias-label-primary);
}

.dsha-hero-card-d {
  font-size:11.5px;
  color:var(--dsw-alias-label-secondary);
  line-height:1.4;
}

.dsha-nav-badge {
  position:absolute;
  top:-5px;
  left:100%;
  min-width:12px;
  height:12px;
  padding:0 3px;
  border-radius:999px;
  corner-shape:round;
  background:#b45309;
  color:#fff;
  font-size:8px;
  font-weight:700;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  line-height:1;
  box-shadow:0 0 0 1.5px var(--dsw-alias-bg-layer-1);
  pointer-events:none;
}

body[data-ds-dark-theme] .dsha-nav-badge {
  background:var(--dsha-warn);
  color:#18181b;
}

.dsha-footer-utils.rail .dsha-nav-badge {
  left:calc(100% - 2px);
  top:-4px;
}

.dsha-nav-badge.info {
  background:#2558d9;
  color:#fff;
}

body[data-ds-dark-theme] .dsha-nav-badge.info {
  background:#2558d9;
  color:#fff;
}

.dsha-menu-btn {
  display:flex;
  align-items:center;
  gap:8px;
  width:100%;
  border:none;
  background:transparent;
  padding:7px 10px;
  border-radius:var(--dsw-radius-sm,8px);
  text-align:left;
  font-size:13px;
  color:var(--dsw-alias-label-primary);
  cursor:pointer;
  font-family:inherit;
}

.dsha-menu-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}
`

export const LEGACY_AND_DOCK_CSS = `
.dsha-cab {
  display:flex;
  flex-direction:column;
  height:100%;
  overflow:hidden;
  background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsha-font);
}

.dsha-cab-body {
  flex:1;
  overflow-y:auto;
  padding:16px 20px;
  display:flex;
  flex-direction:column;
  gap:14px;
  max-width:960px;
  width:100%;
  margin:0 auto;
  box-sizing:border-box;
}

[data-platform="darwin"] .dsha-cab-body {
  padding-top:calc(16px + var(--dsh-frame-top-clearance,0px));
}

.dsha-cab-lbl {
  display:flex;
  flex-direction:column;
  gap:4px;
  font-size:11.5px;
  color:var(--dsw-alias-label-secondary);
}

.dsha-cab-in {
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-sm,8px);
  padding:6px 10px;
  background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);
  font-size:13px;
  font-family:inherit;
}

.dsha-cab-ta {
  width:100%;
  min-height:160px;
  box-sizing:border-box;
  border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-lg,16px);
  padding:12px 14px;
  background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsha-mono);
  font-size:12.5px;
  line-height:1.6;
  resize:vertical;
}

.dsha-cab-ta:focus {
  outline:none;
  border-color:var(--dsha-accent);
}

.dsha-cab-tag {
  display:inline-flex;
  align-items:center;
  gap:4px;
  padding:1px 8px;
  border-radius:999px;
  corner-shape:round;
  font-size:11px;
  font-weight:500;
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
}

.dsha-cab-tag.ok {
  background:var(--dsha-success-tint);
  color:var(--dsha-success);
}

.dsha-cab-tag.warn {
  background:var(--dsha-warn-tint);
  color:var(--dsha-warn);
}

.dsha-cab-tag.err {
  background:rgba(239,68,68,.11);
  color:var(--dsha-neg);
}

.dsha-cab-tag.run {
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
}

.dsha-cab-warn,.dsha-cab-notice {
  padding:10px 14px;
  border-radius:var(--dsw-radius-md,12px);
  background:var(--dsha-warn-tint);
  border:1px solid var(--dsha-warn-line);
  color:var(--dsha-warn);
  font-size:12.5px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
}

.dsha-cab-notice.ok {
  background:var(--dsha-success-tint);
  border-color:rgba(34,197,94,.28);
  color:var(--dsha-success);
}

.dsha-cab-notice.err {
  background:rgba(239,68,68,.09);
  border-color:rgba(239,68,68,.3);
  color:var(--dsha-neg);
}

.dsha-cab-diff {
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));
  gap:8px;
  min-width:0;
}

.dsha-cab-box {
  padding:8px 10px;
  border-radius:var(--dsw-radius-sm,8px);
  font-size:12px;
  border:.5px solid var(--dsw-alias-border-l1);
  min-width:0;
  overflow-wrap:anywhere;
  word-break:break-word;
}

.dsha-cab-box.keep {
  background:var(--dsha-success-tint);
}

.dsha-cab-box.drop {
  background:var(--dsha-warn-tint);
}

.dsha-util-pill {
  display:inline-flex;
  align-items:center;
  gap:5px;
  padding:3px 10px;
  height:28px;
  box-sizing:border-box;
  border-radius:var(--dsw-radius-sm,8px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:transparent;
  color:var(--dsw-alias-label-primary);
  font-size:12px;
  font-weight:500;
  cursor:pointer;
  font-family:var(--dsha-font);
  white-space:nowrap;
  transition:background .12s;
}

.dsha-util-txt {
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  max-width:140px;
}

.dsha-util-pill:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-util-pill.pri {
  background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));
  color:var(--dsw-alias-label-primary-foreground,#fff);
  border-color:transparent;
}

.dsha-util-pill.pri:hover {
  opacity:.9;
}

.dsha-util-pill.warn {
  background:var(--dsha-warn-tint);
  border-color:var(--dsha-warn-line);
  color:var(--dsha-warn);
}

.dsha-util-dot {
  width:6px;
  height:6px;
  border-radius:999px;
  corner-shape:round;
  background:var(--dsha-warn);
  flex-shrink:0;
}

.dsha-dock-bar {
  display:flex;
  flex-direction:column;
  gap:6px;
  width:100%;
  max-width:780px;
  margin:0 auto 6px;
  box-sizing:border-box;
  font-family:var(--dsha-font);
}

.dsha-dock-pill {
  display:flex;
  align-items:center;
  gap:8px;
  padding:7px 12px;
  border-radius:var(--dsw-radius-md,12px);
  font-size:12.5px;
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  width:100%;
  min-width:0;
  box-sizing:border-box;
}

.dsha-dock-pill.warn {
  background:linear-gradient(var(--dsha-warn-tint),var(--dsha-warn-tint)),var(--dsw-alias-bg-layer-1);
  border-color:var(--dsha-warn-line);
  color:var(--dsha-warn);
  backdrop-filter:blur(8px);
}

.dsha-dock-pill.err {
  background:linear-gradient(rgba(239,68,68,.09),rgba(239,68,68,.09)),var(--dsw-alias-bg-layer-1);
  border-color:rgba(239,68,68,.3);
  color:var(--dsha-neg);
  backdrop-filter:blur(8px);
}

.dsha-dock-txt {
  display:inline-flex;
  align-items:center;
  gap:6px;
  min-width:0;
  flex:1 1 auto;
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-dock-cnt {
  flex-shrink:0;
  font-family:var(--dsha-mono);
  font-size:10.5px;
  font-weight:600;
  opacity:.85;
  white-space:nowrap;
}

.dsha-dock-btn {
  border:none;
  border-radius:var(--dsw-radius-sm,8px);
  padding:3px 10px;
  height:24px;
  font-size:11.5px;
  font-weight:500;
  background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));
  color:var(--dsw-alias-label-primary-foreground,#fff);
  cursor:pointer;
  font-family:inherit;
  white-space:nowrap;
  flex-shrink:0;
}

.dsha-dock-btn.ghost {
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  border:.5px solid var(--dsw-alias-border-l2);
}

.dsha-brand-name {
  font-weight:600;
  font-size:14px;
  letter-spacing:-.01em;
  color:var(--dsw-alias-label-primary);
  white-space:nowrap;
}

.dsha-topic-dot {
  width:16px;
  height:16px;
  border-radius:5px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  font-size:10px;
  font-weight:600;
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
  border:.5px solid var(--dsha-accent-line);
  flex-shrink:0;
  line-height:1;
}

.dsha-view-wrap {
  padding:16px 24px 120px;
  display:flex;
  flex-direction:column;
  gap:16px;
  max-width:960px;
  width:100%;
  margin:0 auto;
  box-sizing:border-box;
  font-family:var(--dsha-font);
  color:var(--dsw-alias-label-primary);
}

.dsha-view-stack {
  display:flex;
  flex-direction:column;
  gap:10px;
}

.dsha-view-item {
  border:.5px solid var(--dsw-alias-border-l1);
  border-radius:var(--dsw-radius-lg,16px);
  padding:12px 14px;
  background:var(--dsw-alias-bg-layer-1);
  display:flex;
  flex-direction:column;
  gap:8px;
}

.dsha-view-muted {
  font-size:12.5px;
  color:var(--dsw-alias-label-secondary);
  line-height:1.55;
}

.dsha-view-list {
  margin:0;
  padding-left:18px;
  display:flex;
  flex-direction:column;
  gap:4px;
  font-size:13px;
  line-height:1.55;
}

.dsha-input-bar {
  display:inline-flex;
  align-items:center;
  gap:6px;
  margin-left:4px;
  font-family:var(--dsha-font);
}

.dsha-seg-toggle {
  display:inline-flex;
  padding:2px;
  border-radius:var(--dsw-radius-sm,8px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-2);
  gap:2px;
}

.dsha-seg-opt {
  display:inline-flex;
  align-items:center;
  gap:4px;
  border:none;
  border-radius:6px;
  padding:2px 8px;
  height:22px;
  font-size:11.5px;
  font-weight:500;
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  cursor:pointer;
  font-family:inherit;
  white-space:nowrap;
  transition:background .12s,color .12s;
}

.dsha-seg-opt.on {
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  box-shadow:0 1px 2px rgba(0,0,0,.08);
}

.dsha-pin-btn {
  display:inline-flex;
  align-items:center;
  gap:4px;
  border:none;
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  font-size:11.5px;
  font-weight:500;
  padding:2px 7px;
  border-radius:6px;
  cursor:pointer;
  font-family:var(--dsha-font);
  white-space:nowrap;
}

.dsha-pin-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-pin-btn.saved {
  color:var(--dsha-success);
  background:var(--dsha-success-tint);
}

.dsha-handoff-steps {
  display:flex;
  align-items:center;
  gap:6px;
  flex-wrap:wrap;
}

.dsha-step-pill {
  font-family:var(--dsha-mono),var(--dsha-font);
  font-size:11px;
  padding:2px 8px;
  border-radius:6px;
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);
}

.dsha-step-pill.done {
  border-color:rgba(34,197,94,.3);
  color:var(--dsha-success);
}

.dsha-step-pill.running {
  border-color:var(--dsha-warn-line);
  color:var(--dsha-warn);
}

.dsha-step-pill.warn {
  border-color:var(--dsha-warn-line);
  background:var(--dsha-warn-tint);
  color:var(--dsha-warn);
}

.dsha-adv-summary {
  cursor:pointer;
  font-size:12.5px;
  font-weight:500;
  color:var(--dsw-alias-label-secondary);
  user-select:none;
}

.dsha-card-more {
  position:relative;
  display:inline-flex;
}

.dsha-card-menu {
  position:absolute;
  right:0;
  top:calc(100% + 4px);
  z-index:20;
  min-width:128px;
  padding:4px;
  border-radius:var(--dsw-radius-md,12px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-overlay);
  box-shadow:0 8px 24px rgba(0,0,0,.18);
  display:flex;
  flex-direction:column;
  gap:2px;
}

.dsha-card-menu>button {
  border:none;
  background:transparent;
  text-align:left;
  width:100%;
  padding:6px 9px;
  border-radius:var(--dsw-radius-sm,8px);
  font-size:12.5px;
  color:var(--dsw-alias-label-primary);
  cursor:pointer;
  font-family:inherit;
}

.dsha-card-menu>button:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-seal-banner {
  display:inline-flex;
  align-items:center;
  gap:6px;
  padding:5px 10px;
  border-radius:var(--dsw-radius-sm,8px);
  font-size:11.5px;
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);
}

.dsha-turn-matters {
  display:flex;
  flex-direction:column;
  gap:8px;
  margin:8px 0 4px;
  width:100%;
}

.dsha-matter-dot {
  width:16px;
  height:16px;
  border-radius:5px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  font-size:10px;
  font-weight:700;
  background:var(--dsha-accent);
  color:#fff;
  flex-shrink:0;
  line-height:1;
}

.dsha-matter-dot.running {
  box-shadow:0 0 0 2px var(--dsha-success);
}

.dsha-matter-dot.warn {
  box-shadow:0 0 0 2px var(--dsha-warn);
}

.dsha-matter-dot.unread {
  box-shadow:0 0 0 2px var(--dsha-accent);
}

.dsha-matter-card,.dsha-ask-card {
  margin:0;
  padding:12px 14px;
  border-radius:var(--dsw-radius-lg,16px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  font-family:var(--dsha-font);
  display:flex;
  flex-direction:column;
  gap:7px;
  max-width:100%;
  box-sizing:border-box;
}

.dsha-matter-card {
  border-left:2.5px solid var(--dsha-accent);
}

.dsha-matter-card.muted {
  opacity:.72;
}

.dsha-ask-card {
  background:var(--dsw-alias-bg-layer-2);
  padding:10px 13px;
}

.dsha-matter-hd {
  display:flex;
  align-items:center;
  gap:7px;
  flex-wrap:wrap;
  min-width:0;
}

.dsha-matter-title {
  font-size:13px;
  font-weight:600;
  color:var(--dsw-alias-label-primary);
  min-width:0;
  overflow-wrap:anywhere;
}

.dsha-matter-sum {
  font-size:12px;
  color:var(--dsw-alias-label-secondary);
  line-height:1.5;
  overflow-wrap:anywhere;
}

.dsha-matter-act {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:8px;
  flex-wrap:wrap;
}

.dsha-dot-fb {
  width:8px;
  height:8px;
  border-radius:999px;
  display:inline-block;
  background:var(--dsw-alias-label-tertiary);
}

.dsha-dot-fb.done {
  background:var(--dsha-success);
}

.dsha-dot-fb.warning {
  background:var(--dsha-warn);
}

.dsha-dot-fb.ongoing {
  background:var(--dsha-accent);
}

.dsha-dot-fb.error {
  background:var(--dsha-neg);
}

.dsha-switch-fb {
  width:34px;
  height:20px;
  border-radius:999px;
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-2);
  padding:2px;
  cursor:pointer;
  display:inline-flex;
  align-items:center;
}

.dsha-switch-fb.on {
  background:var(--dsha-accent);
  justify-content:flex-end;
}

.dsha-switch-thumb {
  width:14px;
  height:14px;
  border-radius:50%;
  background:#fff;
}

.dsha-modal-fb {
  position:fixed;
  inset:0;
  z-index:50;
  background:rgba(0,0,0,.45);
  display:grid;
  place-items:center;
  padding:16px;
}

.dsha-modal-card {
  width:min(440px,100%);
  padding:18px 20px;
  border-radius:var(--dsw-radius-xl,20px);
  background:var(--dsw-alias-bg-layer-1);
  border:.5px solid var(--dsw-alias-border-l2);
  display:flex;
  flex-direction:column;
  gap:10px;
}
`

export const COMPANION_AND_PROVENANCE_CSS = `
.dsha-mem-prov {
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:4px 6px;
  font-size:11.5px;
  line-height:1.4;
  min-width:0;
}

.dsha-mem-act {
  display:inline-flex;
  flex-wrap:wrap;
  align-items:center;
  gap:2px;
  flex-shrink:0;
  opacity:.72;
  transition:opacity .12s;
}

.dsha-mem-item:hover .dsha-mem-act,.dsha-mem-item:focus-within .dsha-mem-act {
  opacity:1;
}

.dsha-mem-pencil {
  display:inline-flex;
  flex-shrink:0;
  opacity:0;
  transition:opacity .12s;
}

.dsha-mem-item:hover .dsha-mem-pencil,.dsha-mem-item:focus-within .dsha-mem-pencil {
  opacity:1;
}

.dsha-dock-rows {
  display:flex;
  flex-direction:column;
  gap:4px;
  width:100%;
  min-width:0;
}

.dsha-dock-row {
  display:flex;
  align-items:center;
  gap:6px;
  width:100%;
  min-width:0;
  padding:2px 0;
}

.dsha-pending-block {
  display:flex;
  flex-direction:column;
  gap:8px;
  padding:10px 12px;
  border-radius:var(--dsw-radius-md,12px);
  background:var(--dsha-warn-tint);
  border:.5px solid var(--dsha-warn-line);
}

.dsha-pending-row {
  display:flex;
  align-items:center;
  flex-wrap:wrap;
  gap:8px;
  min-width:0;
  font-size:12.5px;
}

.dsha-pending-label {
  flex:1 1 180px;
  min-width:0;
  color:var(--dsw-alias-label-primary);
  overflow-wrap:anywhere;
}

.dsha-pending-input {
  flex:1 1 200px;
  min-width:0;
  height:28px;
  padding:0 9px;
  border-radius:var(--dsw-radius-sm,8px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  font:inherit;
  font-size:12.5px;
}

.dsha-pending-input:focus {
  outline:none;
  border-color:var(--dsha-accent);
}

.dsha-adv-details {
  padding:2px 14px 12px;
}

.dsha-adv-details>.dsha-adv-summary {
  list-style:none;
  cursor:pointer;
  padding:11px 0;
  font-size:12.5px;
  color:var(--dsw-alias-label-secondary);
}

.dsha-adv-details>.dsha-adv-summary::-webkit-details-marker {
  display:none;
}

.dsha-adv-details[open]>.dsha-adv-summary {
  border-bottom:.5px solid var(--dsw-alias-border-l1);
  margin-bottom:6px;
}

.dsha-specialist-intro {
  grid-column:1/-1;
  display:block;
  line-height:1.6;
  max-width:none;
  border-radius:var(--dsw-radius-md,12px);
}

.dsha-hero-row>.dsha-hero-seat {
  flex:1 1 auto;
  min-width:0;
}

.dsha-hero-row>.dsha-hero-starter,.dsha-hero-row>.dsha-util-pill {
  flex:none;
}

.dsha-input-wrap {
  display:flex;
  align-items:center;
  gap:6px;
  flex:1;
  min-width:0;
  color:var(--dsw-alias-label-secondary);
}

.dsha-quick-bar input::placeholder,.dsha-search-box input::placeholder {
  color:var(--dsw-alias-label-secondary);
  opacity:.92;
}

.dsha-view-wrap,.dsha-page-content {
  container-type:inline-size;
}

@container (max-width:900px) {
  .dsha-file-grid {
    grid-template-columns:minmax(0,1fr);
  }
}

@container (max-width:560px) {
  .dsha-quick-bar {
    flex-wrap:wrap;
    padding:8px 10px;
    gap:6px 8px;
  }
  html body .dsha-quick-bar>span {
    flex:1 1 200px;
  }
}

.dsha-kb-search {
  display:flex;
  align-items:center;
  gap:8px;
  flex-wrap:wrap;
  margin-top:8px;
}

.dsha-kb-search > *:first-child {
  flex:1 1 220px;
  min-width:0;
}

.dsha-kb-search input {
  width:100%;
  min-width:0;
  box-sizing:border-box;
}

.dsha-end { justify-content:flex-end; }
.dsha-mt4 { margin-top:4px; }
.dsha-mt6 { margin-top:6px; }
.dsha-mt8 { margin-top:8px; }
.dsha-col4 { display:flex; flex-direction:column; gap:4px; }
.dsha-col4-flex { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.dsha-wrap-txt { flex:1; min-width:0; overflow-wrap:anywhere; word-break:break-word; }
.dsha-flex1 { flex:1; min-width:0; }
.dsha-mt10 { margin-top:10px; }
.dsha-g4 { gap:4px; }
.dsha-g6 { gap:6px; }
.dsha-f11 { font-size:11.5px; }
.dsha-f12 { font-size:12px; }
.dsha-f14 { font-size:14px; font-weight:500; }
.dsha-foot { justify-content:space-between; margin-top:auto; padding-top:4px; }
.dsha-in-full { width:100%; box-sizing:border-box; }
.dsha-in-title { flex:1 1 200px; min-width:200px; }
.dsha-in-210 { width:210px; }
.dsha-ox { overflow-x:auto; }
.dsha-col6 { display:flex; flex-direction:column; gap:6px; }
.dsha-cur-def { cursor:default; }
.dsha-cur-rec { cursor:default; background:var(--dsha-accent-tint); }
.dsha-c-warn { color:var(--dsha-warn); }
.dsha-c-ok { color:var(--dsha-success); }
.dsha-ta-r { text-align:right; }
.dsha-mb6 { margin-bottom:6px; }
.dsha-nowrap1 { flex:1; min-width:0; flex-wrap:nowrap; }
.dsha-seat-ttl { min-width:0; overflow-wrap:anywhere; font-weight:500; }
.dsha-f11-t { font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
.dsha-wrap-g4 { flex-wrap:wrap; gap:4px; }
.dsha-ai-start { align-items:flex-start; }
.dsha-pt14 { font-size:12px; padding-top:14px; }
.dsha-in-desk { flex:1; min-width:220px; }
.dsha-w165 { width:165px; }
.dsha-col14 { display:flex; flex-direction:column; gap:14px; }
.dsha-ib { display:inline-flex; }
.dsha-lbl-chk { font-size:12.5px; cursor:pointer; }
`

export const ACTION_BOARD_AND_SURFACE_CSS = `
html body [data-slot="sidebar.session.action"] button[type="button"] {
  display:none;
}

[data-shell-leading] button + button {
  display:none;
}

.dsha-brand-hit {
  display:inline-flex;
  align-items:center;
  cursor:pointer;
}

.dsha-board {
  display:flex;
  flex-direction:column;
  height:100%;
  min-height:0;
  padding:4px 8px 6px 4px;
  gap:8px;
  font-family:var(--dsha-font);
  box-sizing:border-box;
}

.dsha-board-rail {
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:6px;
  padding:4px 0;
  flex:1 1 auto;
  height:auto;
  max-height:100%;
  min-height:0;
  overflow-y:auto;
  overscroll-behavior:contain;
  scrollbar-width:thin;
  box-sizing:border-box;
}

.dsha-rail-btn {
  width:36px;
  height:36px;
  flex-shrink:0;
  border-radius:var(--dsw-radius-sm,8px);
  border:none;
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  display:inline-flex;
  align-items:center;
  justify-content:center;
  cursor:pointer;
  transition:background .12s,color .12s;
}

.dsha-rail-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-rail-btn.active {
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsha-accent);
  box-shadow:0 1px 2px rgba(0,0,0,.06);
}

.dsha-home-anchor {
  width:100%;
  text-align:left;
  display:flex;
  align-items:center;
  gap:10px;
  padding:9px 10px;
  border-radius:var(--dsw-radius-md,12px);
  border:.5px solid transparent;
  background:transparent;
  cursor:pointer;
  font-family:inherit;
  color:var(--dsw-alias-label-primary);
  transition:background .14s,border-color .14s,box-shadow .14s;
  flex-shrink:0;
  box-sizing:border-box;
}

.dsha-home-anchor:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-home-anchor.active {
  background:var(--dsw-alias-bg-layer-1);
  border-color:var(--dsha-accent-line);
  box-shadow:0 1px 2px rgba(0,0,0,.05);
}

.dsha-home-avatar {
  width:32px;
  height:32px;
  border-radius:9px;
  background:var(--dsha-accent-tint);
  color:var(--dsha-accent);
  border:.5px solid var(--dsha-accent-line);
  display:inline-flex;
  align-items:center;
  justify-content:center;
  flex-shrink:0;
}

.dsha-home-anchor.active .dsha-home-avatar {
  background:var(--dsha-accent);
  color:var(--dsha-on-accent);
  border-color:var(--dsha-accent);
}

.dsha-home-meta {
  min-width:0;
  flex:1;
  display:flex;
  flex-direction:column;
  gap:1px;
}

.dsha-home-trow {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:6px;
}

.dsha-home-title {
  font-size:13.5px;
  font-weight:600;
  color:var(--dsw-alias-label-primary);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-home-hint {
  font-size:11px;
  color:var(--dsha-accent);
  opacity:0;
  transition:opacity .14s;
  white-space:nowrap;
}

.dsha-home-anchor:not(.active):hover .dsha-home-hint {
  opacity:1;
}

.dsha-home-sub {
  font-size:11.5px;
  color:var(--dsw-alias-label-tertiary);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-board-scroll {
  flex:1;
  min-height:0;
  overflow-y:auto;
  display:flex;
  flex-direction:column;
  gap:10px;
  padding:3px 4px 3px 3px;
}

.dsha-board-empty {
  display:flex;
  flex-direction:column;
  align-items:flex-start;
  gap:6px;
  padding:10px 8px;
  font-size:12px;
  color:var(--dsw-alias-label-tertiary);
}

.dsha-board-clear-btn {
  border:.5px solid var(--dsw-alias-border-l2);
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  border-radius:6px;
  padding:2px 8px;
  font-size:11.5px;
  cursor:pointer;
  font-family:inherit;
}

.dsha-board-clear-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-board-sec {
  font-size:11px;
  font-weight:600;
  color:var(--dsw-alias-label-tertiary);
  padding:2px 8px 0;
  letter-spacing:.02em;
}

.dsha-board-srch-btn {
  border:none;
  background:transparent;
  color:var(--dsw-alias-label-tertiary);
  cursor:pointer;
  padding:2px;
  border-radius:5px;
  display:inline-flex;
}

.dsha-board-srch-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-board-search-row {
  padding:0 6px;
}

.dsha-board-search-row input {
  width:100%;
  box-sizing:border-box;
  font-size:12px;
  padding:4px 8px;
}

.dsha-matter-tool-row {
  display:flex;
  align-items:center;
  gap:7px;
  padding:6px 10px;
  border-radius:var(--dsw-radius-md,12px);
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  font-size:12.5px;
}

.dsha-board-group {
  display:flex;
  flex-direction:column;
  gap:2px;
}

.dsha-board-ghd {
  display:flex;
  align-items:center;
  gap:6px;
  padding:3px 8px;
  font-size:11.5px;
  font-weight:600;
  color:var(--dsw-alias-label-secondary);
}

.dsha-board-ghd.warn {
  color:var(--dsha-warn);
}

.dsha-board-cnt {
  margin-left:auto;
  font-size:11px;
  font-weight:600;
  font-variant-numeric:tabular-nums;
  color:var(--dsw-alias-label-tertiary);
}

.dsha-board-ghd.warn .dsha-board-cnt {
  background:var(--dsha-warn-tint);
  color:var(--dsha-warn);
  border:.5px solid var(--dsha-warn-line);
  padding:0 6px;
  border-radius:999px;
  line-height:17px;
}

.dsha-board-item {
  width:100%;
  text-align:left;
  display:flex;
  align-items:flex-start;
  gap:8px;
  padding:7px 9px;
  border-radius:var(--dsw-radius-sm,8px);
  border:.5px solid transparent;
  background:transparent;
  cursor:pointer;
  font-family:inherit;
  color:var(--dsw-alias-label-primary);
  position:relative;
  transition:background .12s,border-color .12s;
  box-sizing:border-box;
}

.dsha-board-item:hover {
  background:var(--dsw-alias-interactive-bg-hover);
}

.dsha-board-item.selected {
  background:var(--dsw-alias-bg-layer-1);
  border-color:var(--dsha-matter-line,var(--dsw-alias-border-l2));
  box-shadow:0 1px 2px rgba(0,0,0,.05);
}

.dsha-board-item.selected::before {
  content:"";
  position:absolute;
  left:0;
  top:7px;
  bottom:7px;
  width:2.5px;
  border-radius:0 2px 2px 0;
  background:var(--dsha-matter-accent,var(--dsha-warn));
}

.dsha-board-dot {
  display:inline-flex;
  align-items:center;
  padding-top:5px;
  flex-shrink:0;
}

.dsha-board-meta {
  min-width:0;
  flex:1;
  display:flex;
  flex-direction:column;
  gap:1px;
}

.dsha-board-title {
  font-size:13px;
  font-weight:500;
  color:var(--dsw-alias-label-primary);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-board-sub {
  font-size:11.5px;
  color:var(--dsw-alias-label-tertiary);
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
}

.dsha-board-item.waiting .dsha-board-sub {
  color:var(--dsha-warn);
}

.dsha-board-item.archived {
  opacity:.72;
}

.dsha-board-item.archived:hover,.dsha-board-item.archived.selected {
  opacity:1;
}

.dsha-board-arch {
  display:flex;
  flex-direction:column;
  gap:2px;
  padding-top:2px;
}

.dsha-board-arch-btn {
  width:100%;
  display:flex;
  align-items:center;
  gap:6px;
  padding:5px 8px;
  border:none;
  border-radius:var(--dsw-radius-sm,8px);
  background:transparent;
  color:var(--dsw-alias-label-tertiary);
  font-size:12px;
  cursor:pointer;
  font-family:inherit;
}

.dsha-board-arch-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-secondary);
}

.dsha-board-arch-list {
  display:flex;
  flex-direction:column;
  gap:2px;
}

.dsha-footer-utils {
  display:grid;
  grid-template-columns:repeat(3,1fr);
  gap:4px;
  width:100%;
  padding:6px 0 4px;
  border-top:.5px solid var(--dsw-alias-border-l1);
  box-sizing:border-box;
}

.dsha-footer-utils.rail {
  grid-template-columns:1fr;
  width:auto;
  padding:4px 0;
  border-top:none;
  flex:none;
  position:relative;
  z-index:1;
}

.dsha-footer-btn {
  display:flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  gap:2px;
  padding:6px 4px;
  min-height:36px;
  border:none;
  border-radius:var(--dsw-radius-sm,8px);
  background:transparent;
  color:var(--dsw-alias-label-secondary);
  cursor:pointer;
  font-family:var(--dsha-font);
  transition:background .12s,color .12s;
}

.dsha-footer-utils.rail .dsha-footer-btn {
  width:36px;
  height:36px;
  padding:0;
}

.dsha-footer-btn:hover {
  background:var(--dsw-alias-interactive-bg-hover);
  color:var(--dsw-alias-label-primary);
}

.dsha-footer-btn.active {
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsha-accent);
  box-shadow:0 1px 2px rgba(0,0,0,.05);
}

.dsha-footer-lbl {
  font-size:11px;
  font-weight:500;
  line-height:14px;
  white-space:nowrap;
}

body {
  --dsha-matter-desk:#f8f5ef;
  --dsha-matter-accent:#9a5b13;
  --dsha-matter-line:rgba(154,91,19,.24);
}

body[data-ds-dark-theme] {
  --dsha-matter-desk:#1b1814;
  --dsha-matter-accent:#e5a956;
  --dsha-matter-line:rgba(229,169,86,.3);
}

html[data-dsha-surface="matter"] body [data-conversation-content],html[data-dsha-surface="matter"] body [data-conversation-scroll] {
  background:var(--dsha-matter-desk);
}

html[data-dsha-surface="matter"] body [data-composer-seat] {
  background:linear-gradient(180deg,color-mix(in srgb,var(--dsha-matter-desk) 0%,transparent) 0px,var(--dsha-matter-desk) 36px);
}

html[data-dsha-surface="matter"] header[data-window-drag] {
  background:var(--dsha-matter-desk);
  border-bottom-color:var(--dsha-matter-line);
  box-shadow:inset 0 2px 0 var(--dsha-matter-accent);
}

.dsha-rail-overflow {
  font-size:11px;
  font-weight:600;
  font-variant-numeric:tabular-nums;
  color:var(--dsha-warn);
}

.dsha-collapsed-alert {
  display:none;
}

.dsha-alert-short {
  display:none;
}

[data-sidebar-collapsed] .dsha-collapsed-alert {
  display:inline-flex;
}

.dsha-matter-back,.dsha-matter-archive,.dsha-header-utils,.dsha-header-matter-tag {
  flex-shrink:0;
  white-space:nowrap;
}

.dsha-header-utils {
  display:inline-flex;
  gap:6px;
  align-items:center;
  min-width:0;
}

button.dsha-header-matter-tag {
  border:.5px solid var(--dsha-warn-line);
  cursor:pointer;
  font-family:inherit;
}

button.dsha-header-matter-tag:hover {
  filter:brightness(.96);
}

header[data-window-drag] div:has(> nav):has(.dsha-matter-back) {
  min-width:0;
  gap:6px;
}

header[data-window-drag] div:has(> nav):has(.dsha-matter-back) > nav {
  flex:1 1 0;
  min-width:0;
  overflow:hidden;
}

header[data-window-drag] div:has(> nav):has(.dsha-matter-back) > nav > span {
  flex:1 1 auto;
  min-width:0;
  max-width:100%;
}

header[data-window-drag] div:has(> nav):has(.dsha-matter-back) > nav > span > span:last-of-type {
  flex:1 1 0;
  min-width:0;
  overflow:hidden;
  text-overflow:ellipsis;
}

header[data-window-drag] div:has(> nav):has(.dsha-matter-back) > div {
  flex:0 0 auto;
}

@container (max-width:640px) {
  header[data-window-drag] div:has(> nav):has(.dsha-matter-back) > div {
    gap:4px;
  }
  header[data-window-drag] div:has(.dsha-header-utils):not(:has(> nav)) {
    margin-left:8px;
    gap:4px;
  }
  .dsha-header-utils {
    gap:4px;
  }
  header[data-window-drag] button.dsha-matter-back {
    padding:0 7px;
    font-size:12px;
  }
  .dsha-back-name {
    display:none;
  }
  .dsha-matter-back span[data-short]::after {
    content:attr(data-short);
  }
  header[data-window-drag] button.dsha-matter-archive {
    padding:0 8px;
    font-size:12px;
  }
  .dsha-collapsed-alert {
    padding:2px 7px;
    font-size:11px;
  }
}

@container (max-width:520px) {
  .dsha-arch-verb,.dsha-alert-suffix {
    display:none;
  }
  .dsha-alert-short {
    display:inline;
  }
  header[data-window-drag] div:has(.dsha-header-utils):not(:has(> nav)) {
    margin-left:4px;
    gap:3px;
  }
  .dsha-header-utils {
    gap:3px;
  }
  header[data-window-drag] button.dsha-matter-archive {
    padding:0 6px;
  }
  .dsha-header-matter-tag {
    max-width:76px;
    overflow:hidden;
    text-overflow:ellipsis;
  }
}

.dsha-md-link {
  color:var(--dsha-accent);
  text-decoration:underline;
  overflow-wrap:anywhere;
}

.dsha-uq-block {
  display:flex;
  flex-direction:column;
  gap:8px;
  padding:10px 12px;
  border-radius:var(--dsw-radius-md,12px);
  background:var(--dsha-warn-tint);
  border:.5px solid var(--dsha-warn-line);
}

.dsha-uq-item {
  display:flex;
  flex-direction:column;
  gap:5px;
}

.dsha-uq-q {
  font-size:12.5px;
  font-weight:500;
  color:var(--dsw-alias-label-primary);
}

.dsha-uq-chips {
  display:flex;
  flex-wrap:wrap;
  gap:6px;
}

.dsha-uq-chip {
  display:inline-flex;
  align-items:center;
  gap:5px;
  padding:4px 10px;
  border-radius:999px;
  border:.5px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);
  font-size:12px;
  font-weight:500;
  cursor:pointer;
  font-family:inherit;
  transition:border-color .12s,background .12s;
}

.dsha-uq-chip:hover {
  border-color:var(--dsha-warn);
}

.dsha-uq-chip.selected {
  background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary));
  color:var(--dsw-alias-label-primary-foreground,#fff);
  border-color:transparent;
}

.dsha-uq-rec {
  font-size:10.5px;
  padding:0 5px;
  border-radius:999px;
  background:var(--dsha-success-tint);
  color:var(--dsha-success);
}

.dsha-uq-chip.selected .dsha-uq-rec {
  background:rgba(255,255,255,.22);
  color:inherit;
}

/* V5.5 Zero-confusion native surface purification */
[data-conversation-content] div:has(> button):has(.dsha-hero-wrap) > button {
  display:none;
}

[data-composer-card]:has([data-testid="dsha-input-depth-toggle"]) button[aria-haspopup="menu"][aria-busy] > span + span {
  display:none;
}

[data-composer-dock] > span {
  display:none;
}

nav:has(+ div > [data-slot="sidebar.workspaces"]),
nav:has(+ div .dsha-board) {
  display:none;
}

[data-slot="settings.action"] > * {
  display:none;
}

[data-turn-tail] [data-clock="end"] > button ~ button {
  display:none;
}

[data-conversation-content][data-content-phase="hero"] [data-conversation-scroll]:has([data-testid="dsha-hero-brand"]) {
  justify-content:safe center;
  padding-block:12px;
  box-sizing:border-box;
}

@media (max-height:540px) {
  .dsha-hero-wrap {
    gap:6px;
  }

  .dsha-hero-card {
    padding:7px 10px;
  }
}

header[data-window-drag] [data-conversation-tabs] [role="tab"] > span {
  max-width:148px;
}

@media (max-width:680px) {
  header[data-window-drag] [data-conversation-tabs] [role="tab"] > span {
    max-width:112px;
  }
}

.dsha-right-guide {
  display:flex;
  flex-direction:column;
  gap:12px;
  padding:14px;
}

.dsha-right-guide-foot {
  margin-top:4px;
  padding-top:10px;
  border-top:1px solid var(--dsw-alias-border-l3);
  display:flex;
  justify-content:flex-start;
}

.dsha-turn-growth {
  display:flex;
  flex-direction:column;
  gap:8px;
  margin-top:6px;
}

.dsha-attr-bar {
  display:flex;
  align-items:center;
  flex-wrap:wrap;
  gap:6px;
  font-size:12px;
}

.dsha-attr-pill {
  border:1px solid var(--dsw-alias-border-l2);
  background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-secondary);
  border-radius:999px;
  padding:2px 8px;
  font-size:11.5px;
  cursor:pointer;
}
`
export const ALL_CABINET_THEME_CSS = [
  SEMANTIC_VARS,
  READER_CSS,
  PAGE_AND_CARD_CSS,
  MD_AND_SHELL_CSS,
  LEGACY_AND_DOCK_CSS,
  COMPANION_AND_PROVENANCE_CSS,
  ACTION_BOARD_AND_SURFACE_CSS,
].join('\n')
