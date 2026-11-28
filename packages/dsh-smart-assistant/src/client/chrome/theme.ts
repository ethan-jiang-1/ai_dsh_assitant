/**
 * Semantic light/dark CSS tokens (`--dsha-*`), Source-Linked Reader, MarkdownSafe,
 * sidebar decorations, and Cabinet panel styles injected once via `ctx.effect`.
 * @module dsh-smart-assistant/client/chrome/theme
 */
export const MARK_TEAL = 'var(--dsha-accent)'

const LIGHT_VARS = 'body{--dsha-warn:#92400e;--dsha-warn-tint:#fff7e6;--dsha-warn-line:rgba(146,64,14,.28);--dsha-accent:#0f766e;--dsha-accent-tint:#ecf9f7;--dsha-on-accent:#fff;--dsha-accent-line:rgba(15,118,110,.24);--dsha-success:#15803d;--dsha-success-tint:#ecfdf3;--dsha-info:#1d4ed8;--dsha-info-tint:#eff6ff;--dsha-neg:#be123c;--dsha-font:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC",sans-serif;--dsha-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;}'
const DARK_VARS = 'body[data-ds-dark-theme]{--dsha-warn:var(--dsw-static-amber-400);--dsha-warn-tint:rgba(251,191,36,.14);--dsha-warn-line:rgba(251,191,36,.3);--dsha-accent:#2dd4bf;--dsha-accent-tint:rgba(45,212,191,.12);--dsha-on-accent:#091312;--dsha-accent-line:rgba(45,212,191,.28);--dsha-success:var(--dsw-static-green-400);--dsha-success-tint:rgba(74,222,128,.13);--dsha-info:#60a5fa;--dsha-info-tint:rgba(96,165,250,.14);--dsha-neg:#fb7185;}'

const UI_RULES = [
  '.dsha-reader{display:flex;flex-direction:column;height:100%;width:100%;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dsha-font);font-size:13px;line-height:1.55;}',
  '.dsha-reader-head{padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l2);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}',
  '.dsha-reader-tabs{display:flex;gap:4px;padding:8px 14px 0;border-bottom:1px solid var(--dsw-alias-border-l2);}',
  '.dsha-reader-tab{border:none;border-bottom:2px solid transparent;background:transparent;padding:6px 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);cursor:pointer;font-family:inherit;}',
  '.dsha-reader-tab.on{color:var(--dsha-accent);border-bottom-color:var(--dsha-accent);}',
  '.dsha-reader-body{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:14px;}',
  '.dsha-reader-label{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-tertiary);margin-bottom:5px;}',
  '.dsha-reader-item{padding:7px 9px;border-radius:7px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary);border:none;background:transparent;width:100%;box-sizing:border-box;text-align:left;cursor:pointer;font-family:inherit;display:block;}',
  '.dsha-reader-item:hover{background:var(--dsw-alias-interactive-bg-hover);}',
  '.dsha-reader-item.linked{background:var(--dsha-accent-tint);}',
  '.dsha-reader-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:var(--dsha-success-tint);color:var(--dsha-success);font-size:11px;font-weight:600;}',
  '.dsha-reader-cite{display:inline-block;white-space:nowrap;font-family:var(--dsha-mono);font-size:11px;color:var(--dsha-accent);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsha-accent-line);padding:1px 5px;border-radius:4px;margin-left:6px;}',
  '.dsha-reader-table{width:100%;border-collapse:collapse;font-size:12px;}',
  '.dsha-reader-table td{padding:6px 4px;border-bottom:1px solid var(--dsw-alias-border-l2);}',
  '.dsha-reader-table tr:last-child td{border-bottom:none;}',
  '.dsha-reader-mono{font-family:var(--dsha-mono);font-weight:600;}',
  '.dsha-reader-code{background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:9px 10px;font-family:var(--dsha-mono);font-size:11.5px;line-height:1.55;margin:0;white-space:pre;overflow-x:auto;}',
  '.dsha-reader-hl{background:var(--dsha-accent-tint);color:var(--dsha-accent);font-weight:700;padding:1px 3px;border-radius:3px;}',
  '.dsha-reader-btn{border:1px solid var(--dsw-alias-border-l3);border-radius:7px;padding:4px 9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;font-weight:500;cursor:pointer;font-family:inherit;}',
  '.dsha-reader-btn:hover{background:var(--dsw-alias-interactive-bg-hover);}',
  '.dsha-reader-btn.pri{background:var(--dsha-accent);color:var(--dsha-on-accent);border-color:var(--dsha-accent);}',
  '.dsha-md-pre{margin:8px 0;padding:9px 11px;border-radius:7px;background:var(--dsw-alias-bg-base);border:.5px solid var(--dsw-alias-border-l2);overflow-x:auto;font-size:12px;line-height:1.5;}',
  '.dsha-md-q{margin:8px 0;padding:6px 10px;border-left:3px solid var(--dsha-accent);background:var(--dsha-accent-tint);color:var(--dsw-alias-label-secondary);font-size:13px;}',
  '.dsha-md-cite{border:.5px solid var(--dsha-accent);border-radius:4px;padding:0 5px;margin:0 2px;background:var(--dsha-accent-tint);color:var(--dsha-accent);font-size:12px;cursor:pointer;}',
  '.dsha-md-code{padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-base);font-size:12px;}',
  '.dsha-md-tbl{width:100%;border-collapse:collapse;font-size:12px;line-height:1.5;}',
  '.dsha-md-tbl th,.dsha-md-tbl td{text-align:left;padding:5px 8px;border-bottom:.5px solid var(--dsw-alias-border-l2);}',
  '.dsha-seat-dot{width:16px;height:16px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;flex-shrink:0;}',
  '.dsha-seat-hover{display:flex;flex-direction:column;gap:4px;padding:6px 0;border-top:1px solid var(--dsw-alias-border-l2);font-size:12px;color:var(--dsw-alias-label-secondary);}',
  '.dsha-menu-btn{display:flex;align-items:center;gap:8px;width:100%;border:none;background:transparent;padding:7px 10px;border-radius:6px;text-align:left;font-size:13px;color:var(--dsw-alias-label-primary);cursor:pointer;font-family:inherit;}',
  '.dsha-menu-btn:hover{background:var(--dsw-alias-interactive-bg-hover);}',
  '.dsha-cab{display:flex;flex-direction:column;height:100%;overflow:hidden;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dsha-font);}',
  '.dsha-cab-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;border-bottom:1px solid var(--dsw-alias-border-l2);flex-wrap:wrap;}',
  '.dsha-cab-body{flex:1;overflow-y:auto;padding:16px 20px;display:flex;flex-direction:column;gap:14px;max-width:1080px;width:100%;box-sizing:border-box;}',
  '.dsha-cab-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px;}',
  '.dsha-cab-card{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px 14px;background:var(--dsw-alias-bg-base);display:flex;flex-direction:column;gap:8px;}',
  '.dsha-cab-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
  '.dsha-cab-in{border:1px solid var(--dsw-alias-border-l3);border-radius:7px;padding:6px 9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12.5px;font-family:inherit;}',
  '.dsha-cab-ta{width:100%;min-height:240px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l3);border-radius:8px;padding:10px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsha-mono);font-size:12px;line-height:1.55;}',
  '.dsha-cab-tag{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;background:var(--dsha-accent-tint);color:var(--dsha-accent);}',
  '.dsha-cab-warn{padding:8px 10px;border-radius:8px;background:var(--dsha-warn-tint);border:1px solid var(--dsha-warn-line);color:var(--dsha-warn);font-size:12px;}',
].join('')

export function installThemeVars(ctx: { effect: (run: () => () => void, label?: string) => void }): void {
  if (typeof document === 'undefined') return
  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = 'dsha-theme-vars'
    style.dataset.plugin = 'dsh-smart-assistant'
    style.textContent = `${LIGHT_VARS}${DARK_VARS}${UI_RULES}`
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'assistant-theme: vars')
}
