/**
 * Platform-aware keyboard hints shared by the global keydown handler (`board/brand-and-home`) and
 * the UI that advertises its chords (BUG-776). The handler early-returns unless Ctrl/Cmd is held,
 * so the advertised chord must be one of the chords that actually reaches it.
 */
export type DesktopPlatform = 'darwin' | 'other'

/** `data-platform` is marked by the Electron preload; plain web never sets it. */
export function desktopPlatform(): DesktopPlatform | null {
  if (typeof document === 'undefined') return null
  const platform = document.documentElement.dataset.platform
  if (platform == null) return null
  return platform === 'darwin' ? 'darwin' : 'other'
}

export function isDesktopShell(): boolean {
  return desktopPlatform() !== null
}

/** Web: Ctrl+Alt+K · macOS desktop: ⌘K · other desktop shells: Ctrl+K. */
export function searchShortcutHint(): string {
  const platform = desktopPlatform()
  return platform === null ? 'Ctrl+Alt+K' : platform === 'darwin' ? '⌘K' : 'Ctrl+K'
}
