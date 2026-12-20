/** Round-2 R4 (BUG-732, BUG-733): recall lexical snippet offset mapping and CJK ranges. */
import { describe, expect, it } from 'vitest'
import {
  extractLexicalSnippet,
  queryHasCjk,
  scoreLexicalText,
  tokenizeLexical,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'

describe('Round-2 R4: recall lexical helpers', () => {
  it('BUG-732 extractLexicalSnippet maps lowercased matches back to original code points', () => {
    const text = 'İ'.repeat(150) + '无关填充'.repeat(80) + '这里才是关键结论：冷链关税暂定 6.5%' + '后续说明'.repeat(80)
    const snippet = extractLexicalSnippet(text, '冷链关税', 240)
    expect(snippet).toContain('冷链关税')
    expect(Array.from(snippet).length).toBeLessThanOrEqual(242)

    const short = 'İ'.repeat(100) + 'x'.repeat(300) + '供应链' + 'y'.repeat(300)
    expect(extractLexicalSnippet(short, '供应链', 240)).toContain('供应链')
  })

  it('BUG-733 queryHasCjk and tokenizeLexical agree on CJK Ext-A / compatibility ideographs', () => {
    expect(queryHasCjk('㐀')).toBe(true)
    expect(tokenizeLexical('㐀')).toContain('㐀')
    expect(scoreLexicalText('x㐀y', '㐀')).toBeGreaterThan(0)
    expect(queryHasCjk('豈')).toBe(true)
    expect(tokenizeLexical('豈')).toContain('豈')
    expect(scoreLexicalText('x豈y', '豈')).toBeGreaterThan(0)
    // Existing ranges still work.
    expect(tokenizeLexical('冷链')).toEqual(['冷链'])
    expect(queryHasCjk('冷链')).toBe(true)
  })
})
