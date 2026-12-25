/**
 * Deliverable preview truncation invariants: the 262,144-char cut never splits a UTF-16
 * surrogate pair (BUG-1051), and a truncated bundle `primaryContent` says so through the
 * projection type (BUG-1054).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readDeliverableBundle, readDeliverableFile } from 'cabinet-core'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function workspace(): string {
  const ws = mkdtempSync(join(tmpdir(), 'reader-truncation-'))
  dirs.push(ws)
  return ws
}

describe('deliverable reader: UTF-16 safe truncation', () => {
  it('backs off one code unit rather than returning a lone high surrogate before the marker', () => {
    const ws = workspace()
    mkdirSync(join(ws, 'deliverables', '2026-01-01-probe'), { recursive: true })
    writeFileSync(
      join(ws, 'deliverables', '2026-01-01-probe', 'report.md'),
      `${'a'.repeat(262_143)}😀TAIL`,
      'utf8',
    )

    const file = readDeliverableFile(ws, 'deliverables/2026-01-01-probe', 'report.md')
    expect(file.ok).toBe(true)
    if (file.ok) {
      expect(file.truncated).toBe(true)
      expect(file.content).toContain('[truncated at 262144 chars]')
      const markerIndex = file.content.indexOf('\n\n[truncated at')
      expect(markerIndex).toBeGreaterThan(0)
      const beforeMarker = file.content.slice(0, markerIndex)
      expect(beforeMarker.length).toBe(262_143)
      const lastUnit = beforeMarker.charCodeAt(beforeMarker.length - 1)
      expect(lastUnit >= 0xd800 && lastUnit <= 0xdbff).toBe(false)
      expect(beforeMarker.endsWith('a')).toBe(true)
    }
  })

  it('keeps a code-point boundary that does not split a surrogate pair unchanged', () => {
    const ws = workspace()
    mkdirSync(join(ws, 'deliverables', '2026-01-01-emoji'), { recursive: true })
    writeFileSync(join(ws, 'deliverables', '2026-01-01-emoji', 'report.md'), 'a'.repeat(262_142) + '😀TAIL', 'utf8')
    const file = readDeliverableFile(ws, 'deliverables/2026-01-01-emoji', 'report.md')
    expect(file.ok).toBe(true)
    if (file.ok) {
      expect(file.truncated).toBe(true)
      // The emoji's two code units end exactly at the cut, so the full pair is kept.
      expect(file.content.startsWith('a'.repeat(262_142) + '😀')).toBe(true)
    }
  })
})

describe('deliverable bundle: primaryContent truncation is a first-class flag', () => {
  it('sets truncated when primaryContent is cut and clears it for a small bundle', () => {
    const ws = workspace()
    mkdirSync(join(ws, 'deliverables', '2026-01-01-big'), { recursive: true })
    writeFileSync(
      join(ws, 'deliverables', '2026-01-01-big', 'report.md'),
      `# Big\n\n## 事实\n- fact\n\n${'x'.repeat(300_000)}`,
      'utf8',
    )

    const big = readDeliverableBundle(ws, 'deliverables/2026-01-01-big')
    expect(big.ok).toBe(true)
    if (big.ok) {
      expect(big.primaryFile).toBe('report.md')
      expect(big.primaryContent.length).toBeGreaterThan(262_144)
      expect(big.primaryContent.endsWith('[truncated at 262144 chars]')).toBe(true)
      expect(big.truncated).toBe(true)
    }

    mkdirSync(join(ws, 'deliverables', '2026-01-01-small'), { recursive: true })
    writeFileSync(join(ws, 'deliverables', '2026-01-01-small', 'report.md'), '# Small\n', 'utf8')
    const small = readDeliverableBundle(ws, 'deliverables/2026-01-01-small')
    expect(small.ok).toBe(true)
    if (small.ok) {
      expect(small.truncated).toBe(false)
    }
  })
})
