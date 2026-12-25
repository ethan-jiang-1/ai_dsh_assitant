/**
 * BUG-1070: `pnpm mistake:classes` must reject a post-watermark card whose `classes:` is present
 * but empty (`classes: []`), not just a missing field.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { auditRegistry } from '../../tools/maintenance/mistake-classes.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/mistake-classes-audit', import.meta.url))
const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function makeRoot(classesLine: string | undefined): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const root = mkdtempSync(join(TMP_BASE, 'case-'))
  roots.push(root)
  mkdirSync(join(root, '_backlog', 'ledgers'), { recursive: true })
  mkdirSync(join(root, '_backlog', 'bugs'), { recursive: true })
  mkdirSync(join(root, '_backlog', '_archive', 'fixed_bugs'), { recursive: true })
  writeFileSync(
    join(root, '_backlog', 'ledgers', 'mistake-classes.md'),
    readFileSync(fileURLToPath(new URL('../../_backlog/ledgers/mistake-classes.md', import.meta.url)), 'utf8'),
    'utf8',
  )
  writeFileSync(
    join(root, '_backlog', 'bugs', 'BUG-1014-empty.md'),
    [
      '---',
      'status: 排查中',
      'severity: P1',
      'opened: 2026-12-25',
      'source: gate',
      ...(classesLine === undefined ? [] : [classesLine]),
      '---',
      '',
      '# BUG-1014: empty classes fixture',
      '',
    ].join('\n'),
    'utf8',
  )
  return root
}

describe('mistake:classes audit rejects empty class declarations (BUG-1070)', () => {
  it('reports classes: [] on a post-watermark card', () => {
    const report = auditRegistry(makeRoot('classes: []'), { recount: false })
    expect(report.problems.some(p => p.includes('empty') && p.includes('classes'))).toBe(true)
  })

  it('still reports a missing classes field and accepts a real class', () => {
    expect(auditRegistry(makeRoot(undefined), { recount: false }).problems.some(p => p.includes('has no `classes:`'))).toBe(true)
    expect(auditRegistry(makeRoot('classes: [M1]'), { recount: false }).problems).toEqual([])
  })
})
