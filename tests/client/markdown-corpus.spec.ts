/**
 * Rung 2 — Client `MarkdownSafe` rendering fidelity & performance invariants against the shared
 * executive corpus (`tests/core/helpers/executive-corpus.ts`) — prevents BUG-170 regressions.
 */
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import { MarkdownSafe, stripUnsafeHtml } from '../../packages/dsh-smart-assistant/src/client/chrome/markdown-safe'
import { EXECUTIVE_MEMO_CORPUS } from '../core/helpers/executive-corpus'

bindClientRequire((spec: string) => {
  if (spec === 'react') return React
  throw new Error(`unexpected require(${spec})`)
})

describe('MarkdownSafe executive corpus fidelity & backtracking safety', () => {
  it('renders financial inequalities, emails, TS generics, and on*= identifiers intact while neutralizing XSS tags', () => {
    const html = renderToStaticMarkup(MarkdownSafe({ content: EXECUTIVE_MEMO_CORPUS }) as React.ReactElement)
    // Financial inequality survives (HTML-escaped in markup, never stripped).
    expect(html).toContain('0 &lt; margin &amp;&amp; margin &gt; 0.15')
    // Email angle brackets survive.
    expect(html).toContain('&lt;cfo@example.com&gt;')
    // Code block TS generic & `one =` / `online =` survive intact.
    expect(html).toContain('Map&lt;string, number&gt;()')
    expect(html).toContain('const one = 1800000')
    expect(html).toContain('const online = true')

    // Hostile HTML tags / script / event handlers are stripped cleanly.
    const hostile = stripUnsafeHtml('<script>alert(1)</script><svg onload="alert(2)">ok</svg><img src=x onerror=alert(3)>')
    expect(hostile).not.toContain('<script')
    expect(hostile).not.toContain('<svg')
    expect(hostile).not.toContain('<img')
    expect(hostile).not.toMatch(/on(?:load|error)\s*=/i)
    expect(hostile).toContain('ok')
  })

  it('stays linear-time on thousands of unclosed `<` characters (no quadratic backtracking)', () => {
    const evil = `${'<'.repeat(10_000)}a`
    const t0 = performance.now()
    const out = stripUnsafeHtml(evil)
    const elapsed = performance.now() - t0
    expect(out.length).toBe(evil.length)
    expect(elapsed).toBeLessThan(100)
  })
})
