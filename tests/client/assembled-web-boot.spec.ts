// @vitest-environment happy-dom
/**
 * Rung 4 (Client) — Built classic-script assembled Web boot against real `dsh-web-app` + `RemoteMock`.
 *
 * Boots the REAL built `packages/dsh-smart-assistant/lib/client/index.js` alongside all enabled
 * built `vendor/dsh/packages/client/*\/lib/client.js` plugins through production `AppWebEntry` and
 * `orderByModuleGraph`, enforcing:
 * - zero `web boot: warning` (every enabled plugin activates cleanly);
 * - zero unmatched Remote calls (`RemoteMock.assertNoUnmatched()` at teardown);
 * - real document-relative `api/cabinet.state` hydration & brand/sidebar mount inside `AppFrame`;
 * - resilience to `$events` stream loss without unmounting `[data-slot="root"]`.
 */
import { waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  installCabinetAssembledBootEnv,
  mountCabinetAssembledApp,
} from './helpers/assembled-web-boot'

installCabinetAssembledBootEnv()

describe('Built classic-script assembled Web boot with real dsh-web-app (Rung 4 Client)', () => {
  it('activates every composed plugin with zero web boot warnings, mounts Cabinet shell over real AppFrame, and uses document-relative api/cabinet.state', async () => {
    const app = mountCabinetAssembledApp({ locale: 'en' })
    expect(app.pluginIds).toContain('dsh-smart-assistant')
    expect(app.pluginIds).toContain('@deepseek-ai/dsh-client-ui-sidebar')
    expect(app.pluginIds).toContain('@deepseek-ai/dsh-client-ui-layout')
    // Disabled by packages/dsh-smart-assistant/cordis.patch.yml
    expect(app.pluginIds).not.toContain('@deepseek-ai/dsh-client-ui-brand-official')
    expect(app.pluginIds).not.toContain('@deepseek-ai/dsh-client-ui-plugin-manager')

    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-footer-utils"]')).not.toBeNull()
    }, { timeout: 10_000 })

    // Every client fetch emitted by our bundle stays document-relative (`api/cabinet.*`, never `/api/cabinet.*`)
    const cabinetCalls = app.fetchCalls.filter(c => c.url.includes('cabinet.'))
    expect(cabinetCalls.length).toBeGreaterThan(0)
    for (const call of cabinetCalls) {
      expect(call.url.startsWith('/'), `expected document-relative URL, got ${call.url}`).toBe(false)
    }

    // Native purification stylesheet injected by dsh-smart-assistant
    const themeStyle = document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')
    expect(themeStyle).not.toBeNull()
    expect(themeStyle?.textContent).toContain('--dsha-')
  })

  it('mounts cleanly under zh-CN locale, opens real Settings dialog with developer-tools shadowed (BUG-454), and survives Remote stream failure', async () => {
    const app = mountCabinetAssembledApp({ locale: 'zh-CN' })

    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-footer-utils"]')).not.toBeNull()
    }, { timeout: 10_000 })

    // Open real dsh-web-app Settings modal via Account menu -> Settings (BUG-454)
    const accountBtn = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(b => (b.getAttribute('aria-label') ?? '').includes('账号菜单') || (b.getAttribute('aria-label') ?? '').includes('Account menu'))
    expect(accountBtn).toBeDefined()
    accountBtn!.click()
    await waitFor(() => {
      const settingsItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find(el => (el.textContent ?? '').includes('设置') || (el.textContent ?? '').includes('Settings'))
      expect(settingsItem).toBeDefined()
      settingsItem!.click()
    }, { timeout: 5_000 })
    await waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(dialog?.textContent ?? '').not.toMatch(/Developer tools|开发者工具/i)
    }, { timeout: 5_000 })

    const rootSlot = document.querySelector('[data-slot="root"]')
    expect(rootSlot).not.toBeNull()

    // Inject a transient stream failure on workspace/follow and verify the assembled shell stays mounted
    app.mock.streams.fail('workspace/follow', new Error('simulated mux reset'))
    await waitFor(() => {
      expect(rootSlot?.isConnected).toBe(true)
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
    }, { timeout: 5_000 })
  })
})
