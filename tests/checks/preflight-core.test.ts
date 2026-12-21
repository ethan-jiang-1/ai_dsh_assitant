/**
 * Unit + negative-control checks for the boot-theme extraction in `probes/cdp/preflight-core.ts` (BUG-440).
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { inspectLocaleSettings, inspectPluginInventory, inspectThemeBoot } from '../../probes/cdp/preflight-core.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

const LIGHT = ':root{color-scheme:light}body{background-color:#fff;--dsh-boot-bg:#fff}'
const DARK = ':root{color-scheme:dark}body{background-color:#151517;--dsh-boot-bg:#151517}'

/**
 * Rebuild the two index fragments the Host injects for one preference.
 */
function indexFor(
  preference: string,
  { media = preference === 'system', script = true, style = true }: { readonly media?: boolean; readonly script?: boolean; readonly style?: boolean } = {},
): string {
  const base = preference === 'dark' ? DARK : LIGHT
  const css = media ? `${base}@media(prefers-color-scheme:dark){${DARK}}` : base
  return [
    '<!doctype html><html><head>',
    style ? `<style>${css}</style>` : '',
    '</head><body>',
    script ? `<script>(() => {\n  const preference = "${preference}"\n})()</script>` : '',
    '</body></html>',
  ].join('')
}

describe('inspectThemeBoot', () => {
  it('reads the system preference and the dark media query it depends on', () => {
    expect(inspectThemeBoot(indexFor('system'))).toEqual({ preference: 'system', followsBrowser: true, problems: [] })
  })

  it('reads a fixed light preference as not following the browser', () => {
    const result = inspectThemeBoot(indexFor('light'))
    expect(result.preference).toBe('light')
    expect(result.followsBrowser).toBe(false)
    expect(result.problems).toEqual([])
  })

  it('reads a fixed dark preference as not following the browser', () => {
    const result = inspectThemeBoot(indexFor('dark'))
    expect(result.preference).toBe('dark')
    expect(result.followsBrowser).toBe(false)
    expect(result.problems).toEqual([])
  })

  it('rejects system without the media query it needs', () => {
    const result = inspectThemeBoot(indexFor('system', { media: false }))
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toContain('prefers-color-scheme:dark')
  })

  it('rejects a fixed preference that still carries the media query', () => {
    const result = inspectThemeBoot(indexFor('light', { media: true }))
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toContain('fixed palette')
  })

  it('rejects an index without the boot script', () => {
    const result = inspectThemeBoot(indexFor('system', { script: false }))
    expect(result.preference).toBeNull()
    expect(result.problems[0]).toContain('theme bootstrap contract changed')
  })

  it('rejects an unknown preference value', () => {
    const result = inspectThemeBoot(indexFor('sepia'))
    expect(result.preference).toBeNull()
    expect(result.problems[0]).toContain('unknown preference "sepia"')
  })

  it('rejects an index without the boot style', () => {
    const result = inspectThemeBoot(indexFor('system', { style: false }))
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toContain('--dsh-boot-bg')
  })
})

describe('inspectPluginInventory', () => {
  it('passes when cabinet-host and cabinet-roster are enabled and active with healthy presets', () => {
    const result = inspectPluginInventory({
      entries: [
        { entryId: 'cabinet-host', moduleName: 'dsh-smart-assistant', enabled: true, fiberPhase: 'active' },
        { entryId: 'cabinet-roster', moduleName: 'dsh-smart-assistant/roster', enabled: true, fiberPhase: 'active' },
      ],
      agentPresets: [
        { id: 'cabinet-general', isDefault: true, rows: [] },
        { id: 'cabinet-sealed', isDefault: false, rows: [] },
      ],
    })
    expect(result.problems).toEqual([])
    expect(result.activeCount).toBe(2)
    expect(result.inactiveEnabled).toEqual([])
    expect(result.brokenPresets).toEqual([])

    // Cordis Loader prefixes nested group entry IDs with `EntryTree.sep` (`:`)
    const scoped = inspectPluginInventory({
      entries: [
        { entryId: 'root:cabinet-host', moduleName: 'dsh-smart-assistant', enabled: true, fiberPhase: 'active' },
        { entryId: 'root:cabinet-roster', moduleName: 'dsh-smart-assistant/roster', enabled: true, fiberPhase: 'active' },
      ],
    })
    expect(scoped.problems).toEqual([])
  })

  it('negative-control: flags pending/failed required entries, failed siblings, broken presets, and malformed snapshots', () => {
    expect(inspectPluginInventory(null).problems[0]).toContain('malformed snapshot')
    const res = inspectPluginInventory({
      entries: [
        { entryId: 'cabinet-host', moduleName: 'dsh-smart-assistant', enabled: true, fiberPhase: 'pending' },
        { entryId: 'other-plugin', moduleName: 'other', enabled: true, fiberPhase: 'failed', diagnostic: 'init crash' },
      ],
      agentPresets: [
        { id: 'cabinet-external', isDefault: false, broken: 'missing plugin', rows: [] },
      ],
    })
    expect(res.problems.some(p => p.includes('cabinet-host') && p.includes('pending'))).toBe(true)
    expect(res.problems.some(p => p.includes('cabinet-roster') && p.includes('missing'))).toBe(true)
    expect(res.problems.some(p => p.includes('other-plugin') && p.includes('init crash'))).toBe(true)
    expect(res.problems.some(p => p.includes('cabinet-external') && p.includes('missing plugin'))).toBe(true)
  })

  it('PROVE-IT-RED: webui-preflight.ts fails loud on HTTP 404 from /api/pluginInventory/list', async () => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/' && url.searchParams.get('token') === 'tok') {
        res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'dsh_auth=ok; Path=/' })
        res.end('ok')
        return
      }
      if (url.pathname === '/') {
        const boot = {
          rev: 1,
          entries: [
            { id: 'dsh-smart-assistant', url: '/plugins/dsh-smart-assistant.js', inject: [] },
            { id: '@deepseek-ai/dsh-api-remotes', url: '/plugins/remotes.js', inject: [] },
          ],
        }
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end([
          '<!doctype html><html><head>',
          '<style>:root{color-scheme:light}body{background-color:#fff;--dsh-boot-bg:#fff}@media(prefers-color-scheme:dark){:root{color-scheme:dark}body{background-color:#151517;--dsh-boot-bg:#151517}}</style>',
          '</head><body>',
          '<script>(() => {\n  const preference = "system"\n})()</script>',
          '<script src="/plugins/dsh-smart-assistant.js"></script>',
          `<script>globalThis["__DSH_BOOT__"] = ${JSON.stringify(boot)};</script>`,
          '<script>/* __ModuleLoader__ */</script>',
          '</body></html>',
        ].join(''))
        return
      }
      if (url.pathname === '/plugins/dsh-smart-assistant.js') {
        res.writeHead(200, { 'content-type': 'application/javascript' })
        res.end('__ModuleLoader__.load({ id: "dsh-smart-assistant" });')
        return
      }
      if (url.pathname === '/plugins/remotes.js') {
        res.writeHead(200, { 'content-type': 'application/javascript' })
        res.end('const r = { "cabinet/state": {} };')
        return
      }
      res.writeHead(404)
      res.end('not found')
    })
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', () => { resolve() }) })
    const addr = server.address()
    const port = typeof addr === 'object' && addr !== null ? addr.port : 0
    try {
      const result = await new Promise<{
        readonly code: number | null
        readonly stdout: string
        readonly stderr: string
      }>((resolve, reject) => {
        const child = spawn(process.execPath, [
          join(REPO_ROOT, 'probes', 'cdp', 'webui-preflight.ts'),
          `http://127.0.0.1:${port}/?token=tok`,
        ], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (d) => { stdout += String(d) })
        child.stderr.on('data', (d) => { stderr += String(d) })
        child.once('error', reject)
        child.once('close', (code) => { resolve({ code, stdout, stderr }) })
      })
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('pluginInventory/list returned HTTP 404')
    } finally {
      await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    }
  })
})

describe('inspectLocaleSettings', () => {
  it('detects shipped zh default without override', () => {
    const res = inspectLocaleSettings({
      namespaces: [{ ns: 'locale', value: { preference: 'zh' }, base: { preference: 'zh' } }],
    })
    expect(res).toEqual({
      preference: 'zh',
      basePreference: 'zh',
      userPreference: null,
      overriddenFromBase: false,
      problems: [],
    })
  })

  it('flags a user override when profile switches preference away from base zh', () => {
    const res = inspectLocaleSettings({
      namespaces: [{ ns: 'locale', value: { preference: 'en' }, base: { preference: 'zh' }, user: { preference: 'en' } }],
    })
    expect(res.preference).toBe('en')
    expect(res.basePreference).toBe('zh')
    expect(res.userPreference).toBe('en')
    expect(res.overriddenFromBase).toBe(true)
    expect(res.problems).toEqual([])
  })

  it('handles unset preference and negative-controls malformed or missing namespace snapshots', () => {
    expect(inspectLocaleSettings({ namespaces: [{ ns: 'locale', value: {} }] })).toEqual({
      preference: null,
      basePreference: null,
      userPreference: null,
      overriddenFromBase: false,
      problems: [],
    })
    expect(inspectLocaleSettings(null).problems[0]).toContain('malformed snapshot')
    expect(inspectLocaleSettings({ namespaces: [{ ns: 'theme', value: {} }] }).problems[0]).toContain('missing locale namespace')
  })
})
