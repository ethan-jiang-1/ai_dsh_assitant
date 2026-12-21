/**
 * Round-4 R4b / BUG-847 regression: the evidence-heading splitter recognises the same compound
 * spellings as the memo gate — English `and` and commas (`## Evidence and Sources`).
 */
import { describe, expect, it } from 'vitest'
import { citationsFromRecord } from 'cabinet-core'

describe('Round-4 R4b BUG-847 evidence heading compound spellings', () => {
  it('BUG-847: English "and" and comma compound evidence headings are recognized', () => {
    const body = '- data/q3.csv — Q3\n'
    expect(citationsFromRecord(`## Evidence and Sources\n${body}`)).toHaveLength(1)
    expect(citationsFromRecord(`## Evidence, Sources\n${body}`)).toHaveLength(1)
    expect(citationsFromRecord(`## 证据 and 来源\n${body}`)).toHaveLength(1)
  })

  it('BUG-847: a non-evidence heading is still not read as an evidence section', () => {
    expect(citationsFromRecord('## Options and Sources\n- data/q3.csv — Q3\n')).toHaveLength(0)
    expect(citationsFromRecord('## Evidence & Sources\n- data/q3.csv — Q3\n')).toHaveLength(1)
  })
})
