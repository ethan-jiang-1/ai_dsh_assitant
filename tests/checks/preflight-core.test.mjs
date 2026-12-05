/**
 * Unit + negative-control checks for the boot-theme extraction in `probes/cdp/preflight-core.mjs` (BUG-440).
 */
import { describe, expect, it } from 'vitest'
import { inspectThemeBoot } from '../../probes/cdp/preflight-core.mjs'

const LIGHT = ':root{color-scheme:light}body{background-color:#fff;--dsh-boot-bg:#fff}'
const DARK = ':root{color-scheme:dark}body{background-color:#151517;--dsh-boot-bg:#151517}'

/**
 * Rebuild the two index fragments the Host injects for one preference.
 * @param {string} preference - value written into the boot script.
 * @param {{ media?: boolean, script?: boolean, style?: boolean }} [shaping] - contract deviations for negative controls.
 * @returns {string} a minimal served index.
 */
function indexFor(preference, { media = preference === 'system', script = true, style = true } = {}) {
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
