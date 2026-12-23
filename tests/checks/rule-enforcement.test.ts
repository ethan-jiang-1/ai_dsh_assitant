/**
 * Negative controls for `_backlog/ledgers/rule-enforcement.md` and its audit.
 *
 * The table is only worth keeping if its two iron rules are enforceable: a rule that is both
 * unenforced and already recurring must be upgraded or deleted, and a rule an enforcement layer has
 * made impossible must leave the table rather than linger as a second source of truth.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { auditRuleEnforcement, parseMustHandle, parseRuleTable } from '../../tools/maintenance/rule-enforcement.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/rule-enforcement', import.meta.url))
const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function table(body: string): string {
  rmSync(TMP_BASE, { recursive: true, force: true })
  mkdirSync(TMP_BASE, { recursive: true })
  const root = mkdtempSync(join(TMP_BASE, 'case-'))
  roots.push(root)
  const path = join(root, 'rule-enforcement.md')
  writeFileSync(path, body, 'utf8')
  return path
}

describe('rule table parsing', () => {
  it('reads both the ordinal hard-rule table and the four-column contract tables', () => {
    const rows = parseRuleTable([
      '## 根 `AGENTS.md` 十二条硬规则',
      '',
      '| # | 规则 | 强制手段 | 层 | 已知缺口 / 复发 |',
      '|---|---|---|---|---|',
      '| 1 | 绝不碰 vendor | Gate 5 | L2 | BUG-1012 fail-open |',
      '| 6 | 先立卡 | **无** | — | 没有任何机制要求动源码前先有卡 |',
      '',
      '## `docs/testing.md` 关键条文',
      '',
      '| 条文 | 强制手段 | 层 | 已知缺口 / 复发 |',
      '|---|---|---|---|',
      '| §七 负控是义务 | **无** | — | 新增 Gate 17 只需改 baseline |',
      '',
    ].join('\n'))
    expect(rows).toHaveLength(3)
    expect(rows[0]?.rule).toBe('绝不碰 vendor')
    expect(rows[1]?.enforcement).toBe('无')
    expect(rows[2]?.rule).toBe('§七 负控是义务')
  })

  it('skips the layer legend and the enforcement-inventory tables, which are not rule rows', () => {
    const rows = parseRuleTable([
      '## 强制层',
      '',
      '| 层 | 含义 |',
      '|---|---|',
      '| L1 | 架构与边界重切 |',
      '',
      '## 本轮新增的强制器（2026-12-23）',
      '',
      '| 强制器 | 封死的错误类别 | 提交 | 形态 |',
      '|---|---|---|---|',
      '| rawFsImportRatchetProblems | M3 | 37718cd | Gate 2 棘轮 |',
      '',
    ].join('\n'))
    expect(rows).toEqual([])
  })

  it('reads the must-handle section as the authoritative list, not the per-row gap column', () => {
    const must = parseMustHandle([
      '## 无强制且已翻车 —— 必须处理',
      '',
      '| 规则 | 复发证据 | 建议方向 |',
      '|---|---|---|',
      '| 硬规则 6 | 七轮每轮先改源码后补卡 | 降级为指南或加 pre-push 检查 |',
      '',
      '## 下一节',
      '',
      '| 规则 | 复发证据 | 建议方向 |',
      '|---|---|---|',
      '| 不该被读到 | x | y |',
      '',
    ].join('\n'))
    expect(must).toHaveLength(1)
    expect(must[0]?.rule).toBe('硬规则 6')
  })
})

describe('rule enforcement audit', () => {
  it('separates unenforced-and-recurring from unenforced-quiet and partial', () => {
    const report = auditRuleEnforcement(table([
      '## 根 `AGENTS.md` 十二条硬规则',
      '',
      '| # | 规则 | 强制手段 | 层 | 已知缺口 / 复发 |',
      '|---|---|---|---|---|',
      '| 1 | 有守卫 | Gate 5 | L2 | BUG-1012 |',
      '| 2 | 部分守卫 | Gate 9 | L2 部分 | 取样只喂 tools/ |',
      '| 3 | 无守卫且已翻车 | **无** | — | BUG-711 绕过 |',
      '| 4 | 无守卫但没翻车 | **无** | — | 暂无记录 |',
      '',
      '## 无强制且已翻车 —— 必须处理',
      '',
      '| 规则 | 复发证据 | 建议方向 |',
      '|---|---|---|',
      '| 无守卫且已翻车 | BUG-711 绕过 | 升维到 L2 |',
      '',
    ].join('\n')))
    expect(report.total).toBe(4)
    expect(report.mustHandle.map(row => row.rule)).toEqual(['无守卫且已翻车'])
    expect(report.unenforcedQuiet.map(row => row.rule)).toEqual(['无守卫但没翻车'])
    expect(report.partial.map(row => row.rule)).toEqual(['部分守卫'])
  })

  it('reports nothing to handle when every unenforced rule has no recurrence', () => {
    const report = auditRuleEnforcement(table([
      '## 根 `AGENTS.md` 十二条硬规则',
      '',
      '| # | 规则 | 强制手段 | 层 | 已知缺口 / 复发 |',
      '|---|---|---|---|---|',
      '| 1 | 无守卫但没翻车 | **无** | — | 暂无记录 |',
      '',
      '## 无强制且已翻车 —— 必须处理',
      '',
      '| 规则 | 复发证据 | 建议方向 |',
      '|---|---|---|',
      '',
    ].join('\n')))
    expect(report.mustHandle).toEqual([])
    expect(report.unenforcedQuiet).toHaveLength(1)
  })
})
