/**
 * Authentic DSH-native token refinement + minimal structural CSS using `--dsw-*` tokens,
 * 0.5px hairlines, R12/R16/R20 unified radius scale, centered 960px first-level page layout,
 * and `PresentedFileCard`-aligned deliverable cards.
 *
 * Stylesheet rules live in human-reviewable `./theme-styles` (Slice 3).
 * @module dsh-smart-assistant/client/chrome/theme
 */
import type { ThemeRegistrySurface, ThemeTokenPair } from './contracts'
import { ALL_CABINET_THEME_CSS } from './theme-styles'

/** Subtle neutral surface refinement; preserves DSH's native monochrome primary button & DeepSeek blue accent. */
export const GROK_BOT_DSW_TOKENS: Readonly<Record<string, ThemeTokenPair>> = Object.freeze({
  '--dsw-alias-bg-base': { light: '#f8f9fb', dark: '#09090b' },
  '--dsw-specific-sidebar-fill': { light: '#f1f3f6', dark: '#0e0e12' },
  '--dsw-alias-bg-layer-1': { light: '#ffffff', dark: '#141419' },
  '--dsw-alias-bg-layer-2': { light: '#f3f5f8', dark: '#1b1b22' },
  '--dsw-alias-bg-overlay': { light: '#ffffff', dark: '#18181f' },
  '--dsw-alias-border-l1': { light: 'rgba(15, 23, 42, 0.08)', dark: 'rgba(255, 255, 255, 0.07)' },
  '--dsw-alias-border-l2': { light: 'rgba(15, 23, 42, 0.13)', dark: 'rgba(255, 255, 255, 0.12)' },
})

/** Collapse source-formatting indentation/newlines from human-readable `theme-styles.ts` before DOM injection. */
function compactThemeCss(css: string): string {
  return css.replace(/\s*\n\s*/gu, '').replace(/\s+\{/gu, '{')
}

export function installThemeVars(ctx: { effect: (run: () => () => void, label?: string) => void; theme?: ThemeRegistrySurface }): void {
  if (ctx.theme !== undefined && typeof ctx.theme.overrideTokens === 'function') {
    const themeSvc = ctx.theme
    ctx.effect(() => themeSvc.overrideTokens('dsh-smart-assistant', GROK_BOT_DSW_TOKENS), 'assistant-theme: dsw tokens')
  }
  if (typeof document === 'undefined') return
  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = 'dsha-theme-vars'
    style.dataset.plugin = 'dsh-smart-assistant'
    style.textContent = compactThemeCss(ALL_CABINET_THEME_CSS)
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'assistant-theme: vars')
}
