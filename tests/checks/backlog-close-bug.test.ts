/**
 * Round-1 retro S6: closing a bug card touches frontmatter, the visible status line, the file
 * location and both indexes in one call. The negative controls pin the guard: 修复就绪 is not a
 * closable state, and a missing 审查/去向 record stays open.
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

function makeFixture(status = '修复落地', tail = ' ｜ 审查：agent — test ｜ 去向：none'): { root: string; card: string; archive: string } {
  mkdirSync(TMP_BASE, { recursive: true })
  const root = mkdtempSync(join(TMP_BASE, 'case-'))
  roots.push(root)
  const bugs = join(root, '_backlog', 'bugs')
  const archive = join(root, '_backlog', '_archive', 'fixed_bugs')
  mkdirSync(bugs, { recursive: true })
  mkdirSync(archive, { recursive: true })
  writeFileSync(join(bugs, 'README.md'), '| 卡 | 严重级 | 来源 | 状态 | 一句话 |\n|---|---|---|---|---|\n| [BUG-900](./BUG-900-sample.md) | P2 | audit | 修复落地 | sample bug summary |\n', 'utf8')
  writeFileSync(join(archive, 'README.md'), '| Bug | 标题与修复关联 | 归档日期 |\n|---|---|---|\n| [BUG-899](BUG-899-old.md) | old | 2026-12-19 |\n', 'utf8')
  writeFileSync(join(bugs, 'BUG-900-sample.md'), `---\nstatus: ${status}\nseverity: P2\nopened: 2026-12-20\nsource: audit\n---\n\n# BUG-900：sample\n\n> 严重级别：P2（test）｜发现：2026-12-20（test）｜状态：${status}${tail}\n\n## 修好定义\n- 值域：undefined → 拒绝\n`, 'utf8')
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
    const notReady = makeFixture('修复就绪', '')
    expect(() => closeBug({ repoRoot: notReady.root, bugId: 'BUG-900' })).toThrow('修复落地')
    expect(existsSync(notReady.card)).toBe(true)
    const unreviewed = makeFixture('修复落地', '')
    expect(() => closeBug({ repoRoot: unreviewed.root, bugId: 'BUG-900' })).toThrow('审查：')
    expect(existsSync(unreviewed.card)).toBe(true)
  })
})
