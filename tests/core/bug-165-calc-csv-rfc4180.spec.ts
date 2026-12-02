/**
 * BUG-165: `cabinet_calc`'s `readCsv` must parse RFC 4180 quoted fields — quoted commas, doubled
 * quotes (`""`) and cell-internal newlines — instead of splitting on physical line breaks first and
 * silently shifting the amount column into the next row.
 *
 * Rung 2 behaviour spec: every case goes through the public `runOfflineCalc` entry with a real file
 * on disk, because the CSV parser deliberately lives inside the calc realm bootstrap (the realm
 * receives no host helper functions, only strings over the bridge).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runOfflineCalc } from 'cabinet-core'

const dirs: string[] = []
function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'calc-csv-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function csvFile(dir: string, name: string, content: string): void {
  writeFileSync(join(dir, name), content, 'utf8')
}

function readCsv(dir: string, file: string) {
  return runOfflineCalc(`return readCsv(${JSON.stringify(file)})`, [dir], dir)
}

describe('BUG-165: cabinet_calc readCsv parses RFC 4180 quoted fields', () => {
  it('keeps a quoted cell with an embedded newline on ONE row and preserves the amount after it', () => {
    const dir = workspace()
    // Excel exports CRLF; the reported probe had `"Alice","line1\nline2","1,234.56"`.
    csvFile(dir, 'data.csv', [
      'name,note,amount',
      '"Alice","line1',
      'line2","1,234.56"',
      '"Bob","ok","500"',
      '',
    ].join('\r\n'))

    const res = readCsv(dir, 'data.csv')
    expect(res.ok).toBe(true)
    expect(res.result).toEqual([
      { name: 'Alice', note: 'line1\nline2', amount: '1,234.56' },
      { name: 'Bob', note: 'ok', amount: '500' },
    ])
    // The read is still fenced and recorded exactly like a `readText`.
    expect(res.filesRead).toHaveLength(1)
    expect(res.filesRead[0]?.endsWith('/data.csv')).toBe(true)
  })

  it('feeds downstream deterministic arithmetic with the whole quoted amount (no NaN, no under-count)', () => {
    const dir = workspace()
    csvFile(dir, 'purchases.csv', [
      'item,note,amount',
      '"Desk","urgent,',
      'see note","1,234.56"',
      '"Lamp","ok","500"',
      '',
    ].join('\r\n'))

    const res = runOfflineCalc(
      'const rows = readCsv("purchases.csv");'
      + ' const amounts = rows.map(r => Number(r.amount.replace(/,/g, "")));'
      + ' return { count: rows.length, total: round(sum(amounts), 2), bad: amounts.filter(n => isNaN(n)).length };',
      [dir],
      dir,
    )
    expect(res.ok).toBe(true)
    expect(res.result).toEqual({ count: 2, total: 1734.56, bad: 0 })
  })

  it('unescapes doubled quotes and keeps a lone closing quote literal', () => {
    const dir = workspace()
    csvFile(dir, 'quotes.csv', 'id,label\n1,"He said ""hi"" twice"\n2,"tail: """\n')
    expect(readCsv(dir, 'quotes.csv').result).toEqual([
      { id: '1', label: 'He said "hi" twice' },
      { id: '2', label: 'tail: "' },
    ])
  })

  it('composes embedded newlines, quoted commas and doubled quotes inside one cell', () => {
    const dir = workspace()
    csvFile(dir, 'mixed.csv', 'k,v\n1,"a, b\nc ""d""\ne"\n2,"plain"\n')
    expect(readCsv(dir, 'mixed.csv').result).toEqual([
      { k: '1', v: 'a, b\nc "d"\ne' },
      { k: '2', v: 'plain' },
    ])
  })

  it('still tolerates CR-only line endings, blank lines and a trailing newline', () => {
    const dir = workspace()
    csvFile(dir, 'cr.csv', 'a,b\r1,2\r3,4\r')
    expect(readCsv(dir, 'cr.csv').result).toEqual([{ a: '1', b: '2' }, { a: '3', b: '4' }])

    csvFile(dir, 'blank.csv', 'a,b\n\n1,2\n\n3,4\n\n')
    expect(readCsv(dir, 'blank.csv').result).toEqual([{ a: '1', b: '2' }, { a: '3', b: '4' }])
  })

  it('trims unquoted cells while keeping quoted whitespace and a quoted empty cell', () => {
    const dir = workspace()
    csvFile(dir, 'pad.csv', 'a, b ,c\n x ," y ",""\n')
    expect(readCsv(dir, 'pad.csv').result).toEqual([{ a: 'x', b: ' y ', c: '' }])
  })

  it('keeps the existing return shape for empty, header-only and one-row files', () => {
    const dir = workspace()
    csvFile(dir, 'empty.csv', '')
    csvFile(dir, 'header.csv', 'a,b\n')
    csvFile(dir, 'one-row.csv', 'a,b\n1,2')

    expect(readCsv(dir, 'empty.csv').result).toEqual([])
    expect(readCsv(dir, 'header.csv').result).toEqual([])
    expect(readCsv(dir, 'one-row.csv').result).toEqual([{ a: '1', b: '2' }])
  })

  it('treats a quote inside an unquoted cell as literal data instead of a quoting toggle', () => {
    const dir = workspace()
    csvFile(dir, 'inch.csv', 'item,size\npipe,5" NPS\n')
    expect(readCsv(dir, 'inch.csv').result).toEqual([{ item: 'pipe', size: '5" NPS' }])
  })

  it('refuses an unterminated quoted field instead of silently truncating the rest of the file', () => {
    const dir = workspace()
    csvFile(dir, 'broken.csv', 'name,note\nAlice,"never closed\nBob,ok\n')

    const res = readCsv(dir, 'broken.csv')
    expect(res.ok).toBe(false)
    expect(res.error).toContain('unterminated quoted field')
  })
})
