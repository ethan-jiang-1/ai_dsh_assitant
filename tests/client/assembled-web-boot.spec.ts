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
import { fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  installCabinetAssembledBootEnv,
  mountCabinetAssembledApp,
} from './helpers/assembled-web-boot'

installCabinetAssembledBootEnv()
// Loaded full-corpus runs can starve this 66-module assembled boot (same suite: ~16s alone, ~88s
// while the queue is busy on 2026-12-20). The assertions stay strict; only the wait headroom is
// raised so a loaded CPU cannot turn a pass into a false-timeout failure.

describe('Built classic-script assembled Web boot with real dsh-web-app (Rung 4 Client)', () => {
  it('activates every composed plugin with zero web boot warnings, mounts Cabinet shell over real AppFrame, and uses document-relative api/cabinet.state', async () => {
    const app = mountCabinetAssembledApp({ locale: 'en' })
    expect(app.pluginIds).toContain('dsh-smart-assistant')
    expect(app.pluginIds).toContain('@deepseek-ai/dsh-client-ui-sidebar')
    expect(app.pluginIds).toContain('@deepseek-ai/dsh-client-ui-layout')
    // Disabled by packages/dsh-smart-assistant/patches/executive-shell.patch.yml
    expect(app.pluginIds).not.toContain('@deepseek-ai/dsh-client-ui-brand-official')
    expect(app.pluginIds).not.toContain('@deepseek-ai/dsh-client-ui-plugin-manager')

    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-footer-utils"]')).not.toBeNull()
    }, { timeout: 30_000 })

    // Every client fetch emitted by our bundle stays document-relative (`api/cabinet.*`, never `/api/cabinet.*`)
    const cabinetCalls = app.fetchCalls.filter(c => c.url.includes('cabinet.'))
    expect(cabinetCalls.length).toBeGreaterThan(0)
    for (const call of cabinetCalls) {
      expect(call.url.startsWith('/'), `expected document-relative URL, got ${call.url}`).toBe(false)
    }

    // Native purification stylesheet & 7 CSS Module stylesheets injected by dsh-smart-assistant
    const themeStyle = document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')
    expect(themeStyle).not.toBeNull()
    expect(themeStyle?.textContent).toContain('--dsha-')
    expect(document.head.querySelectorAll('style[data-plugin="dsh-smart-assistant"][data-plugin-css]').length).toBe(7)
  })

  it('mounts cleanly under zh-CN locale, opens real Settings dialog with developer-tools shadowed (BUG-454), and survives Remote stream failure', async () => {
    const app = mountCabinetAssembledApp({ locale: 'zh-CN' })

    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-footer-utils"]')).not.toBeNull()
    }, { timeout: 30_000 })

    // Open real dsh-web-app Settings modal via Account menu -> Settings (BUG-454)
    const accountBtn = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(b => (b.getAttribute('aria-label') ?? '').includes('账号菜单') || (b.getAttribute('aria-label') ?? '').includes('Account menu'))
    expect(accountBtn).toBeDefined()
    fireEvent.click(accountBtn!)
    await waitFor(() => {
      const settingsItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find(el => (el.textContent ?? '').includes('设置') || (el.textContent ?? '').includes('Settings'))
      expect(settingsItem).toBeDefined()
      settingsItem!.click()
    }, { timeout: 30_000 })
    await waitFor(() => {
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(dialog?.textContent ?? '').not.toMatch(/Developer tools|开发者工具/i)
    }, { timeout: 30_000 })

    const rootSlot = document.querySelector('[data-slot="root"]')
    expect(rootSlot).not.toBeNull()

    // Inject a transient stream failure on workspace/follow and verify the assembled shell stays mounted
    app.mock.streams.fail('workspace/follow', new Error('simulated mux reset'))
    await waitFor(() => {
      expect(rootSlot?.isConnected).toBe(true)
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
    }, { timeout: 30_000 })
  })

  it('enforces a closed-set audit over live DSH client slots, shortcuts, context-menu kinds, and theme tokens', async () => {
    const app = mountCabinetAssembledApp({ locale: 'en' })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      const ctx = app.ctx()
      expect(ctx?.get?.('slots')).toBeDefined()
      expect(ctx?.get?.('shortcuts')).toBeDefined()
      expect(ctx?.get?.('contextMenus')).toBeDefined()
      expect(ctx?.get?.('theme')).toBeDefined()
    }, { timeout: 30_000 })

    const ctx = app.ctx()!
    const slots = ctx.get!('slots') as {
      snapshot(): Array<{ name: string; occupants?: Array<{ id?: string; key?: string }>; children?: unknown[] }>
    }
    const flattenSlots = (
      nodes: ReturnType<typeof slots.snapshot>,
    ): Array<{ name: string; occupants: Array<{ id?: string; key?: string }> }> => {
      const out: Array<{ name: string; occupants: Array<{ id?: string; key?: string }> }> = []
      const walk = (arr: unknown[]) => {
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue
          const rec = item as { name?: string; occupants?: Array<{ id?: string; key?: string }>; children?: unknown[] }
          if (typeof rec.name === 'string') out.push({ name: rec.name, occupants: rec.occupants ?? [] })
          if (Array.isArray(rec.children)) walk(rec.children)
        }
      }
      walk(nodes)
      return out
    }
    const allSlots = flattenSlots(slots.snapshot())
    const settingsGeneral = allSlots.find(s => s.name === 'settings.general.group.display.item')
    expect(settingsGeneral?.occupants.some(o => o.id === 'developer-tools')).toBe(true)
    const msgActions = allSlots.find(s => s.name === 'conversation.message.actions')
    expect((msgActions?.occupants ?? []).some(o => (o.id ?? '').includes('feedback'))).toBe(false)

    // Closed-set shortcut radar: catches newly added DSH shortcuts (like BUG-465 KeyP) before they ship unchecked.
    const shortcuts = ctx.get!('shortcuts') as {
      catalog: { getSnapshot(): ReadonlyArray<{ id: string }> }
      fixedCatalog: { getSnapshot(): ReadonlyArray<{ id: string }> }
    }
    const knownEditableShortcuts = new Set([
      'browser.new',
      'page.close',
      'page.refresh',
      'pane.fullscreen.toggle',
      'pane.split',
      'session.archive',
      'session.fork',
      'session.new',
      'session.rename',
      'session.search',
      'session.toggleRead',
      'settings.open',
      'sidebar.left.toggle',
      'sidebar.right.toggle',
      'workspace.add',
      'workspace.files',
    ])
    const actualShortcutIds = shortcuts.catalog.getSnapshot().map(e => e.id).sort()
    const unexpectedShortcuts = actualShortcutIds.filter(id => !knownEditableShortcuts.has(id))
    expect(unexpectedShortcuts, `untriaged upstream shortcuts: ${unexpectedShortcuts.join(', ')}`).toEqual([])
    expect(actualShortcutIds).toContain('workspace.files')
    expect(shortcuts.fixedCatalog.getSnapshot().length).toBeGreaterThanOrEqual(0)

    const contextMenus = ctx.get!('contextMenus') as {
      registeredKinds: { getSnapshot(): readonly string[] }
    }
    const knownMenuKinds = new Set([
      'file',
      'image',
      'link',
      'message',
      'pluginDocument',
      'session',
      'sessionHeader',
      'settingsSection',
      'sidebarTab',
      'tab',
      'workspace',
    ])
    const actualMenuKinds = [...contextMenus.registeredKinds.getSnapshot()].sort()
    const unexpectedMenus = actualMenuKinds.filter(k => !knownMenuKinds.has(k))
    expect(unexpectedMenus, `untriaged upstream context-menu target kinds: ${unexpectedMenus.join(', ')}`).toEqual([])

    const theme = ctx.get!('theme') as {
      exportInspectTokens(): ReadonlyArray<{ name: string }>
    }
    const tokenNames = new Set(theme.exportInspectTokens().map(t => t.name))
    expect(tokenNames.has('--dsw-alias-bg-overlay')).toBe(true)
    expect(tokenNames.has('--dsw-alias-border-l2')).toBe(true)
    expect(tokenNames.has('--dsw-alias-label-primary')).toBe(true)
  })

  it.each(['en', 'de', 'ja', 'fr', 'es', 'ru', 'pt'] as const)(
    'renders international English cabinet chrome with zero CJK leaks under DSH locale %s (BUG-454/455)',
    async (locale) => {
      mountCabinetAssembledApp({ locale })
      await waitFor(() => {
        expect(document.querySelector('[data-testid="dsha-brand-name"]')?.textContent).toBe('Executive Cabinet')
        expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
        expect(document.querySelector('[data-testid="dsha-footer-utils"]')).not.toBeNull()
      }, { timeout: 30_000 })

      const cabinetText = [...document.querySelectorAll('[data-testid^="dsha-"]')]
        .map(el => el.textContent ?? '')
        .join('\n')
      expect(cabinetText, `CJK characters leaked into ${locale} Cabinet chrome`).not.toMatch(/[\u4e00-\u9fff]/)
    },
  )

  it('keeps document-relative api/cabinet.* fetches under a /dsh/ reverse-proxy sub-path and cleans up on dispose()', async () => {
    const app = mountCabinetAssembledApp({ locale: 'en', basePath: '/dsh/' })
    await waitFor(() => {
      expect(document.querySelector('[data-slot="root"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
      expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).not.toBeNull()
    }, { timeout: 30_000 })

    const cabinetCalls = app.fetchCalls.filter(c => c.url.includes('cabinet.'))
    expect(cabinetCalls.length).toBeGreaterThan(0)
    for (const call of cabinetCalls) {
      expect(call.url.startsWith('/'), `expected document-relative URL under /dsh/, got ${call.url}`).toBe(false)
    }

    await app.dispose()
    expect(document.head.querySelector('style#dsha-theme-vars[data-plugin="dsh-smart-assistant"]')).toBeNull()
  })
})
