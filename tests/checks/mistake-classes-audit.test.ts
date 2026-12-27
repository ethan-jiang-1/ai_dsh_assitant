/**
 * BUG-1070: `pnpm mistake:classes` must reject a post-watermark card whose `classes:` is present
 * but empty (`classes: []`), not just a missing field.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { auditRegistry, ratchetBaselineDriftProblems, readRegistry } from '../../tools/maintenance/mistake-classes.ts'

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

function seedBaselineFiles(
  root: string,
  overrides: {
    readonly rawFs?: Record<string, unknown>
    readonly failOpen?: Record<string, unknown>
    readonly assetDiscipline?: { readonly roundFiles: string[]; readonly bugTitledTests: Record<string, number> }
    readonly registryText?: string
  } = {},
): void {
  mkdirSync(join(root, 'checks', 'gates'), { recursive: true })
  mkdirSync(join(root, 'checks', 'test'), { recursive: true })
  writeFileSync(join(root, 'checks', 'gates', 'raw-fs-imports.baseline.json'), JSON.stringify(overrides.rawFs ?? {}), 'utf8')
  writeFileSync(join(root, 'checks', 'gates', 'fail-open-collapses.baseline.json'), JSON.stringify(overrides.failOpen ?? {}), 'utf8')
  writeFileSync(
    join(root, 'checks', 'test', 'asset-discipline.baseline.json'),
    JSON.stringify(overrides.assetDiscipline ?? { roundFiles: [], bugTitledTests: {} }),
    'utf8',
  )
  if (overrides.registryText !== undefined) {
    writeFileSync(join(root, '_backlog', 'ledgers', 'mistake-classes.md'), overrides.registryText, 'utf8')
  }
}

describe('mistake:classes ratchet baseline drift guard', () => {
  it('detects stale numeric claims for M3, M4, and M12 against real baseline JSON files', () => {
    const staleRoot = makeRoot('classes: [M3]')
    const baseRegistry = readFileSync(join(staleRoot, '_backlog', 'ledgers', 'mistake-classes.md'), 'utf8')
    const driftedRegistry = baseRegistry
      .replace(/\| M3 \|[^\n]+/u, '| M3 | 路径围栏 | 108 | L2 | 37 个历史文件仍在棘轮里 | 3 |')
      .replace(/\| M4 \|[^\n]+/u, '| M4 | fail-open | 69 | L2 | 47 个历史站点仍在棘轮里 | 3 |')
      .replace(/\| M12 \|[^\n]+/u, '| M12 | 测试自身 | 30 | L2 | 2 round 文件 / 5 BUG 标题 | 3 |')
    seedBaselineFiles(staleRoot, { registryText: driftedRegistry })

    const report = auditRegistry(staleRoot, { recount: false })
    expect(report.problems.some(p => p.includes('M3 claims 37 文件') && p.includes('has 0'))).toBe(true)
    expect(report.problems.some(p => p.includes('M4 claims 47 站点') && p.includes('has 0'))).toBe(true)
    expect(report.problems.some(p => p.includes('M12 claims 2 round 文件') && p.includes('has 0'))).toBe(true)
    expect(report.problems.some(p => p.includes('M12 claims 5 BUG 标题') && p.includes('has 0'))).toBe(true)
  })

  it('detects non-zero baselines when the ledger still claims zero', () => {
    const grownRoot = makeRoot('classes: [M3]')
    seedBaselineFiles(grownRoot, {
      rawFs: { _meta: { owner: 'x' }, 'src/foo.ts': { fp1: 1 } },
      assetDiscipline: { roundFiles: ['tests/core/round9.spec.ts'], bugTitledTests: { 'tests/a.spec.ts': 2 } },
    })

    const classes = readRegistry(join(grownRoot, '_backlog', 'ledgers', 'mistake-classes.md'))
    const problems = ratchetBaselineDriftProblems(grownRoot, classes)
    expect(problems.some(p => p.includes('M3 claims 0 文件') && p.includes('has 1'))).toBe(true)
    expect(problems.some(p => p.includes('M12 claims 0 round 文件') && p.includes('has 1'))).toBe(true)
    expect(problems.some(p => p.includes('M12 claims 0 BUG 标题') && p.includes('has 2'))).toBe(true)
  })

  it('passes when baseline counts match disk or when the ledger omits copied numbers', () => {
    const okRoot = makeRoot('classes: [M3]')
    seedBaselineFiles(okRoot)
    expect(auditRegistry(okRoot, { recount: false }).problems).toEqual([])

    const pointerOnly = readFileSync(join(okRoot, '_backlog', 'ledgers', 'mistake-classes.md'), 'utf8')
      .replace(/\| M3 \|[^\n]+/u, '| M3 | 路径围栏 | 108 | L2 | 见 raw-fs-imports.baseline.json | 3 |')
      .replace(/\| M4 \|[^\n]+/u, '| M4 | fail-open | 69 | L2 | 见 fail-open-collapses.baseline.json | 3 |')
      .replace(/\| M12 \|[^\n]+/u, '| M12 | 测试自身 | 30 | L2 | 见 asset-discipline.baseline.json | 3 |')
    seedBaselineFiles(okRoot, { registryText: pointerOnly })
    expect(auditRegistry(okRoot, { recount: false }).problems).toEqual([])
  })
})
