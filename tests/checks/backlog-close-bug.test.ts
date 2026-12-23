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
import { closeBug } from '../../tools/maintenance/backlog-close-bug.ts'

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
})
