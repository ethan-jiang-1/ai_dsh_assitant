/**
 * Shared cold-start readiness boundary for the CDP probes.
 *
 * DSH's first-run preview notice (`OnboardingSurface`) keeps `#root` inert through its 180ms exit
 * fade. While `#root` is inert a CDP mouse click does not focus the composer (BUG-1086), and a
 * native Menu closes itself when its anchor is inside `[inert]` (BUG-1085). Wait for the root to
 * leave inert before any interaction after dismissing the notice.
 */
export interface AppRootEvaluator {
  evaluate(expression: string, awaitPromise?: boolean): Promise<unknown>
}

export async function waitForAppInteractive(page: AppRootEvaluator, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready = await page.evaluate(
      '(() => { const root = document.getElementById(\'root\'); return root !== null && !root.hasAttribute(\'inert\') })()',
    )
    if (ready === true) return
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error(`app root still inert after ${timeoutMs}ms`)
}
