/**
 * Round-1 retro S6: closing a bug card touches frontmatter, the visible status line, the file
 * location and both indexes in one call. The negative controls pin the guard: 修复就绪 is not a
 * closable state, and a missing 审查/去向 record stays open.
 *
 * The 2026-12-23 mistake-class work added three more preconditions to the same chokepoint, because
 * a card that closes without naming its class or without saying why a higher layer could not have
 * prevented the defect is how a class keeps recurring as local patches:
 * frontmatter `classes:`, the fifth `升维` axis, and no `时序` exemption on a timing-sensitive class.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { checkCircuitBreakerForCloseout, closeBug } from '../../tools/maintenance/backlog-close-bug.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/backlog-close-bug', import.meta.url))
const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

const VALID_DEFINITION = [
  '## 修好定义',
  '- 值域：undefined → 拒绝',
  '- 表示：同义写法同判',
  '- 时序：`tests/core/sample.spec.ts :: keeps state on retry`',
  '- 相反证据：无既有断言冲突',
  '- 升维：Gate 2 无法表达「同路径第二次写入」这一语义，只能在 spec 层断言',
  '',
].join('\n')

interface FixtureOptions {
  readonly status?: string
  readonly tail?: string
  readonly classes?: string | null
  readonly definition?: string
}

function makeFixture(options: FixtureOptions = {}): { root: string; card: string; archive: string } {
  const status = options.status ?? '修复落地'
  const tail = options.tail ?? ' ｜ 审查：agent — test ｜ 去向：none'
  const classes = options.classes === undefined ? 'classes: [M4]' : options.classes
  const definition = options.definition ?? VALID_DEFINITION
  mkdirSync(TMP_BASE, { recursive: true })
  const root = mkdtempSync(join(TMP_BASE, 'case-'))
  roots.push(root)
  const bugs = join(root, '_backlog', 'bugs')
  const archive = join(root, '_backlog', '_archive', 'fixed_bugs')
  mkdirSync(bugs, { recursive: true })
  mkdirSync(archive, { recursive: true })
  writeFileSync(join(bugs, 'README.md'), '| 卡 | 严重级 | 来源 | 状态 | 一句话 |\n|---|---|---|---|---|\n| [BUG-900](./BUG-900-sample.md) | P2 | audit | 修复落地 | sample bug summary |\n', 'utf8')
  writeFileSync(join(archive, 'README.md'), '| Bug | 标题与修复关联 | 归档日期 |\n|---|---|---|\n| [BUG-899](BUG-899-old.md) | old | 2026-12-19 |\n', 'utf8')
  const frontmatter = [
    '---',
    `status: ${status}`,
    'severity: P2',
    'opened: 2026-12-20',
    'source: audit',
    ...(classes === null ? [] : [classes]),
    '---',
  ].join('\n')
  writeFileSync(
    join(bugs, 'BUG-900-sample.md'),
    `${frontmatter}\n\n# BUG-900：sample\n\n> 严重级别：P2（test）｜发现：2026-12-20（test）｜状态：${status}${tail}\n\n${definition}`,
    'utf8',
  )
  return { root, card: join(bugs, 'BUG-900-sample.md'), archive: join(archive, 'BUG-900-sample.md') }
}

describe('Round-1 retro backlog close-bug helper', () => {
  it('flips frontmatter + status line, moves the card and rewrites both indexes in one call', () => {
    const f = makeFixture()
    const res = closeBug({ repoRoot: f.root, bugId: 'BUG-900', date: '2026-12-20' })
    expect(res.changed).toBe(true)
    expect(existsSync(f.card)).toBe(false)
    expect(readFileSync(f.archive, 'utf8')).toContain('status: 已修')
    expect(readFileSync(f.archive, 'utf8')).toContain('状态：已修')
    expect(readFileSync(join(f.root, '_backlog', 'bugs', 'README.md'), 'utf8')).not.toContain('BUG-900')
    expect(readFileSync(join(f.root, '_backlog', '_archive', 'fixed_bugs', 'README.md'), 'utf8'))
      .toContain('| [BUG-900](BUG-900-sample.md) | sample bug summary | 2026-12-20 |')
    expect(closeBug({ repoRoot: f.root, bugId: 'BUG-900' }).alreadyArchived).toBe(true)
  })

  it('refuses a card in 修复就绪 and a card without 审查/去向', () => {
    const notReady = makeFixture({ status: '修复就绪', tail: '' })
    expect(() => closeBug({ repoRoot: notReady.root, bugId: 'BUG-900' })).toThrow('修复落地')
    expect(existsSync(notReady.card)).toBe(true)
    const unreviewed = makeFixture({ tail: '' })
    expect(() => closeBug({ repoRoot: unreviewed.root, bugId: 'BUG-900' })).toThrow('审查：')
    expect(existsSync(unreviewed.card)).toBe(true)
  })
})

describe('mistake-class preconditions on closeout', () => {
  it('refuses a card that does not declare which mistake class it belongs to', () => {
    const missing = makeFixture({ classes: null })
    expect(() => closeBug({ repoRoot: missing.root, bugId: 'BUG-900' })).toThrow('classes:')
    expect(existsSync(missing.card)).toBe(true)

    const empty = makeFixture({ classes: 'classes: []' })
    expect(() => closeBug({ repoRoot: empty.root, bugId: 'BUG-900' })).toThrow('classes:')
  })

  it('accepts the explicit 未归类 escape hatch, so an unclassifiable card is not forced into a wrong bucket', () => {
    const f = makeFixture({ classes: 'classes: [未归类]' })
    expect(closeBug({ repoRoot: f.root, bugId: 'BUG-900', date: '2026-12-20' }).changed).toBe(true)
  })

  it('refuses a 修好定义 without the fifth 升维 axis, and an axis that is present but empty', () => {
    const noAxis = makeFixture({ definition: VALID_DEFINITION.replace(/^- 升维：.*$/mu, '') })
    expect(() => closeBug({ repoRoot: noAxis.root, bugId: 'BUG-900' })).toThrow('为什么更高一层行不通')
    expect(existsSync(noAxis.card)).toBe(true)

    const emptyAxis = makeFixture({ definition: VALID_DEFINITION.replace(/^- 升维：.*$/mu, '- 升维：') })
    expect(() => closeBug({ repoRoot: emptyAxis.root, bugId: 'BUG-900' })).toThrow('为什么更高一层行不通')
  })

  it('accepts the long-form wording of the fifth axis', () => {
    const f = makeFixture({ definition: VALID_DEFINITION.replace('- 升维：', '- 为什么更高一层行不通：') })
    expect(closeBug({ repoRoot: f.root, bugId: 'BUG-900', date: '2026-12-20' }).changed).toBe(true)
  })

  it('refuses a 时序 exemption on a timing-sensitive class, and allows it elsewhere', () => {
    const exemptDefinition = VALID_DEFINITION.replace(/^- 时序：.*$/mu, '- 时序：不适用（纯解析）')
    const concurrency = makeFixture({ classes: 'classes: [M7]', definition: exemptDefinition })
    expect(() => closeBug({ repoRoot: concurrency.root, bugId: 'BUG-900' })).toThrow('时序')
    expect(existsSync(concurrency.card)).toBe(true)

    const lifecycle = makeFixture({ classes: 'classes: [M9]', definition: exemptDefinition })
    expect(() => closeBug({ repoRoot: lifecycle.root, bugId: 'BUG-900' })).toThrow('时序')

    // M4 is not timing-sensitive, so an exemption there is a judgement call, not a contradiction.
    const parseOnly = makeFixture({ classes: 'classes: [M4]', definition: exemptDefinition })
    expect(closeBug({ repoRoot: parseOnly.root, bugId: 'BUG-900', date: '2026-12-20' }).changed).toBe(true)
  })

  it('dry-run validates every precondition without touching disk', () => {
    const f = makeFixture()
    expect(closeBug({ repoRoot: f.root, bugId: 'BUG-900', dryRun: true }).changed).toBe(false)
    expect(existsSync(f.card)).toBe(true)
    expect(existsSync(f.archive)).toBe(false)
  })

  it('trips the mechanical circuit breaker end-to-end via closeBug() at threshold 3 unless 修好定义 records a non-exempt L1 refactor', () => {
    // End-to-end fixture with 2 prior post-watermark archived cards in M6 (BUG-1014, BUG-1015)
    // and a 3rd active card (BUG-1016) to prove closeBug() wiring + collectPostWatermarkClassCounts().
    const makePostWatermarkFixture = (definition: string, bugId = 'BUG-1016'): { root: string; card: string; archive: string } => {
      const f = makeFixture({ classes: 'classes: [M6]', definition })
      const bugsDir = join(f.root, '_backlog', 'bugs')
      const archDir = join(f.root, '_backlog', '_archive', 'fixed_bugs')
      const ledgersDir = join(f.root, '_backlog', 'ledgers')
      mkdirSync(ledgersDir, { recursive: true })
      writeFileSync(join(ledgersDir, 'mistake-classes.md'), '| M6 | ParseGap | 62 | L3 | gap | 3 |\n', 'utf8')
      for (const priorId of ['BUG-1014', 'BUG-1015']) {
        writeFileSync(
          join(archDir, `${priorId}-prior.md`),
          `---\nstatus: 已修\nseverity: P1\nopened: 2026-12-24\nsource: audit\nclasses: [M6, M6]\n---\n# ${priorId}\n`,
          'utf8',
        )
      }
      writeFileSync(
        join(bugsDir, 'README.md'),
        `| 卡 | 严重级 | 来源 | 状态 | 一句话 |\n|---|---|---|---|---|\n| [${bugId}](./${bugId}-sample.md) | P1 | audit | 修复落地 | third M6 bug |\n`,
        'utf8',
      )
      writeFileSync(
        join(bugsDir, `${bugId}-sample.md`),
        `---\nstatus: 修复落地\nseverity: P1\nopened: 2026-12-24\nsource: audit\nclasses: [M6, M6]\n---\n\n# ${bugId}：sample\n\n> 严重级别：P1（test）｜发现：2026-12-24（test）｜状态：修复落地 ｜ 审查：agent — test ｜ 去向：none\n\n${definition}`,
        'utf8',
      )
      return { root: f.root, card: join(bugsDir, `${bugId}-sample.md`), archive: join(archDir, `${bugId}-sample.md`) }
    }

    // Without L1重构 -> closeBug() refuses and leaves card open
    const blocked = makePostWatermarkFixture(VALID_DEFINITION)
    expect(() => closeBug({ repoRoot: blocked.root, bugId: 'BUG-1016', date: '2026-12-24' })).toThrow(/circuit breaker tripped.*M6/u)
    expect(existsSync(blocked.card)).toBe(true)

    // Exemption placeholders (`无`, `不适用`, `N/A`) must NOT bypass the circuit breaker
    for (const placeholder of ['- L1重构：无\n', '- L1重构：不适用\n', '- L1重构：N/A\n']) {
      const f = makePostWatermarkFixture(`${VALID_DEFINITION}${placeholder}`)
      expect(() => closeBug({ repoRoot: f.root, bugId: 'BUG-1016', date: '2026-12-24' }), placeholder).toThrow('circuit breaker tripped')
    }

    // Real L1 refactor passes even if preceded by an empty L1重构 line
    const allowed = makePostWatermarkFixture(`${VALID_DEFINITION}- L1重构：\n- 结构根治：合并三处私有 JSON fence 解析至 core/safety/parse.ts 单源\n`)
    expect(closeBug({ repoRoot: allowed.root, bugId: 'BUG-1016', date: '2026-12-24' }).changed).toBe(true)
    expect(existsSync(allowed.archive)).toBe(true)

    // Pre-watermark cards (<= 1013) remain exempt even when post-watermark M6 count >= 2
    const preWatermark = makePostWatermarkFixture(VALID_DEFINITION, 'BUG-900')
    expect(closeBug({ repoRoot: preWatermark.root, bugId: 'BUG-900', date: '2026-12-24' }).changed).toBe(true)

    // Pure check deduplicates repeated class tags and exempts 未归类
    expect(checkCircuitBreakerForCloseout({
      classes: ['未归类'],
      definition: VALID_DEFINITION,
      priorCountsByClass: { 未归类: 10 },
    })).toBeUndefined()
  })
})
