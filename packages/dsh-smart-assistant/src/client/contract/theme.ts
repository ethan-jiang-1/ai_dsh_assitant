/**
 * Authentic DSH-native token refinement + minimal structural surface stylesheet using `--dsw-*` tokens,
 * 0.5px hairlines, R12/R16/R20 unified radius scale, and dual Lobby/Matter surface tokens.
 *
 * Scoped component rules live alongside their components in CSS Modules (`*.module.css`), while
 * global `--dsha-*` custom properties and host-chrome purification rules live in `./theme-surface.css`.
 * @module dsh-smart-assistant/client/contract/theme
 */
import type { ThemeRegistrySurface, ThemeTokenPair } from './contracts'
import themeSurfaceCss from './theme-surface.css?inline'

/** Global surface tokens and host purification CSS compiled by lightningcss. */
export const THEME_SURFACE_CSS: string = themeSurfaceCss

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

/** Install global `--dsw-*` overrides and surface CSS with effect-scoped disposal. */
export function installThemeVars(
  ctx: { effect: (run: () => () => void, label?: string) => void; theme?: ThemeRegistrySurface },
): void {
  if (ctx.theme != null && typeof ctx.theme.overrideTokens === 'function') {
    const themeSvc = ctx.theme
    ctx.effect(() => themeSvc.overrideTokens('dsh-smart-assistant', GROK_BOT_DSW_TOKENS), 'assistant-theme: dsw tokens')
  }
  if (typeof document === 'undefined') return
  ctx.effect(() => {
    const style = document.createElement('style')
    style.id = 'dsha-theme-vars'
    style.dataset.plugin = 'dsh-smart-assistant'
    style.textContent = themeSurfaceCss
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'assistant-theme: vars')
}
