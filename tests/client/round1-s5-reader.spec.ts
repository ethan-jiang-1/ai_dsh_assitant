/**
 * BUG-709 regression: SourceLinkedReader must only show the green host-recomputed trust state
 * when `verificationTrust === 'host-recomputed'`; undefined trust renders the warning, and row.ok
 * cannot light up without that host verdict.
 */
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader'

function readerWithTrust(trust: 'host-recomputed' | 'seat-declared' | undefined): React.ReactElement {
  return React.createElement(SourceLinkedReader, {
    reader: {
      title: 'Verify',
      facts: [],
      assumptions: [],
      recommendations: [],
      verificationTrust: trust,
      verificationRows: [{ label: 'Total', value: '100', ok: true }],
      scriptLines: [],
      sourceLines: [],
      onSelectFact: () => {},
    },
    wide: true,
  })
}

describe('Round-1 S5 reader trust', () => {
  it('BUG-709 / BUG-1003: undefined trust fails closed with 未复算 (never green pass or false 失败)', () => {
    const html = renderToStaticMarkup(readerWithTrust(undefined))
    expect(html).toContain('幕僚自报')
    expect(html).not.toContain('系统复算结果')
    expect(html).toContain('未复算')
    expect(html).not.toContain('失败')
    const host = renderToStaticMarkup(readerWithTrust('host-recomputed'))
    expect(host).toContain('系统复算结果')
    expect(host).toContain('通过')
  })
})
