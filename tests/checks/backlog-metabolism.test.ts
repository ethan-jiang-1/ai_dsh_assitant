/**
 * Contract & end-to-end tests for `_backlog/_archive/` three-tier metabolism:
 *  - L1 ledger schema v1, interval compression, cross-field invariants & mutual exclusion (`checks/gates/backlog-ledger.ts`)
 *  - Gate 15 monotonic watermark, `triggers.md` & archive README link integrity (`checks/gates/docs-collab.ts`)
 *  - Gate 16 `OFF_LIMITS_ALLOWED` exception for `_backlog/_archive/ledger.json` (`checks/gates/notes.ts`)
 *  - Deterministic GC planner, live-reference pins, dirty-tree guard & idempotency (`tools/maintenance/backlog-gc.ts`)
 *  - L0/L2 history lookup & real Git repository end-to-end restore (`tools/maintenance/backlog-history.ts`)
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  backlogLedgerProblems,
  bugIntervalsContain,
  countBugIntervals,
  derivePrunedIds,
  emptyBacklogArchiveLedger,
  mergeBugIntervals,
  normalizeBugIntervals,
  parseBacklogArchiveLedger,
  renderBacklogArchiveLedger,
  type BacklogArchiveLedger,
} from '../../checks/gates/backlog-ledger.ts'
import { backlogConsistencyProblems } from '../../checks/gates/docs-collab.ts'
import { noteBodyProblems } from '../../checks/gates/notes.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  applyBacklogGc,
  collectLiveArchivePins,
  degradePrunedCrossPoolLinks,
  planBacklogGc,
  renderArchivePoolReadme,
  runGit,
  syncArchiveReadmes,
} from '../../tools/maintenance/backlog-gc.ts'
import {
  listBacklogEpochs,
  lookupBacklogHistory,
  normalizeHistoryQuery,
} from '../../tools/maintenance/backlog-history.ts'

const tempRoots: string[] = []

function makeTempRepo(): string {
  const dir = mkTmpDir('scratch/backlog-metabolism-test', 'repo-')
  tempRoots.push(dir)
  return dir
}

function writeText(root: string, rel: string, text: string): string {
  const full = join(root, rel)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, text, 'utf8')
  return full
}

function initGitRepo(root: string): void {
  expect(runGit(root, ['init']).status).toBe(0)
  expect(runGit(root, ['config', 'user.name', 'Test Maintainer']).status).toBe(0)
  expect(runGit(root, ['config', 'user.email', 'test@example.com']).status).toBe(0)
}

function commitAll(root: string, message: string): string {
  expect(runGit(root, ['add', '-A']).status).toBe(0)
  expect(runGit(root, ['commit', '-m', message]).status).toBe(0)
  const sha = runGit(root, ['rev-parse', 'HEAD'])
  expect(sha.status).toBe(0)
  return sha.stdout.trim()
}

afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const VALID_SHA_A = 'a'.repeat(40)
const VALID_SHA_B = 'b'.repeat(40)

describe('backlog-ledger: intervals, schema v1 & cross-field invariants', () => {
  it('merges and queries closed bug intervals deterministically', () => {
    const merged = mergeBugIntervals([[10, 12]], [13, 5, 7, 6, 15, 14])
    expect(merged).toEqual([[5, 7], [10, 15]])
    expect(countBugIntervals(merged)).toBe(9)
    expect(bugIntervalsContain(merged, 6)).toBe(true)
    expect(bugIntervalsContain(merged, 8)).toBe(false)
    expect(bugIntervalsContain(merged, 15)).toBe(true)
    expect(normalizeBugIntervals([[3, 5], [1, 2]])).toEqual([[1, 5]])
  })

  it('validates multi-epoch v1 ledgers and rejects malformed/inconsistent schemas', () => {
    const valid: BacklogArchiveLedger = {
      version: 1,
      watermark: { maxPrunedBugId: 120 },
      epochs: [
        {
          id: 'epoch-001',
          date: '2026-12-12',
          parentSha: VALID_SHA_A,
          counts: { fixed_bugs: 3, settled_issues: 1, research: 0 },
          bugIntervals: [[1, 3]],
          settledIssues: ['261128-alpha'],
          researchSummaries: [],
        },
        {
          id: 'epoch-002',
          date: '2026-12-13',
          parentSha: VALID_SHA_B,
          counts: { fixed_bugs: 21, settled_issues: 1, research: 1 },
          bugIntervals: [[100, 120]],
          settledIssues: ['261129-beta'],
          researchSummaries: [{ slug: '261127-topic', archivedDate: '2026-12-01', summary: 'Done' }],
        },
      ],
    }

    const rendered = renderBacklogArchiveLedger(valid)
    expect(rendered).toContain('[1, 3]')
    const parsed = parseBacklogArchiveLedger(rendered)
    expect(parsed.errors).toEqual([])
    expect(parsed.ledger).toEqual(valid)
    expect(derivePrunedIds(valid)).toEqual({
      fixed_bugs: [[1, 3], [100, 120]],
      settled_issues: ['261128-alpha', '261129-beta'],
      research: ['261127-topic'],
    })
    expect(parseBacklogArchiveLedger(renderBacklogArchiveLedger(emptyBacklogArchiveLedger())).errors).toEqual([])

    const mutate = (fn: (draft: Record<string, unknown>) => void) => {
      const clone = JSON.parse(renderBacklogArchiveLedger(valid)) as Record<string, unknown>
      fn(clone)
      return parseBacklogArchiveLedger(JSON.stringify(clone)).errors
    }

    expect(parseBacklogArchiveLedger('{bad').errors[0]).toContain('invalid JSON')
    expect(mutate((d) => { d.extra = 1 })[0]).toContain('unexpected field')
    expect(mutate((d) => { d.prunedIds = {} })[0]).toContain('unexpected field')
    expect(mutate((d) => { d.version = 2 })[0]).toContain('unsupported version')
    expect(mutate((d) => { (d.watermark as { maxPrunedBugId: number }).maxPrunedBugId = 119 }).some(e => e.includes('cannot be below highest pruned bug id'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[0]!.bugIntervals = [[1, 2], [3, 3]]
    }).some(e => e.includes('strictly sorted and merged'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[0]!.settledIssues = ['261128-alpha.md']
    }).some(e => e.includes('invalid slug'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[1]!.id = 'epoch-001'
    }).some(e => e.includes('duplicate epoch id'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[1]!.date = '2026-02-31'
    }).some(e => e.includes('YYYY-MM-DD'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[1]!.parentSha = 'deadbeef'
    }).some(e => e.includes('40-char lowercase git SHA'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      epochs[1]!.bugIntervals = [[2, 2], [100, 120]]
    }).some(e => e.includes('already pruned in an earlier epoch'))).toBe(true)
    expect(mutate((d) => {
      const epochs = d.epochs as Array<Record<string, unknown>>
      (epochs[0]!.counts as { fixed_bugs: number }).fixed_bugs = 99
    }).some(e => e.includes('counts.fixed_bugs'))).toBe(true)
  })
})

describe('Gate 15 & Gate 16 backlog ledger integration', () => {
  it('enforces monotonic BUG ID watermark, mutual exclusion, triggers.md links, and archive README integrity', () => {
    const root = makeTempRepo()
    const backlogRoot = join(root, '_backlog')
    writeText(root, '_backlog/issues/README.md', '# issues\n')
    writeText(root, '_backlog/research/README.md', '# research\n')
    writeText(root, '_backlog/bugs/README.md', '**下一个缺陷号**：已分配到 BUG-600，Next BUG ID = 601。\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-600-keep.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-10\n---\n# BUG-600：ok\n')
    writeText(root, '_backlog/_archive/fixed_bugs/README.md', '# fb\n\n| Bug | 标题 | 日期 |\n|---|---|---|\n| [BUG-600](BUG-600-keep.md) | ok | 2026-12-10 |\n')
    writeText(root, '_backlog/_archive/settled_issues/README.md', '# si\n\n| 卡 | 结论 | 日期 |\n|---|---|---|\n')
    writeText(root, '_backlog/_archive/research/README.md', '# rs\n\n| 名头 | 结论 | 日期 |\n|---|---|---|\n\n| `261101-cold` | 结论 | 2026-11-01 |\n')
    writeText(root, '_backlog/triggers.md', '| 对象 | 裁决 | 触发 | 家 |\n|---|---|---|---|\n| x | y | z | [BUG-600](_archive/fixed_bugs/BUG-600-keep.md) |\n')

    const ledger: BacklogArchiveLedger = {
      version: 1,
      watermark: { maxPrunedBugId: 619 },
      epochs: [{
        id: 'epoch-001',
        date: '2026-12-13',
        parentSha: VALID_SHA_A,
        counts: { fixed_bugs: 476, settled_issues: 1, research: 1 },
        bugIntervals: [[75, 550]],
        settledIssues: ['261128-gone'],
        researchSummaries: [{ slug: '261101-cold', archivedDate: '2026-11-01', summary: '结论' }],
      }],
    }
    writeText(root, '_backlog/_archive/ledger.json', renderBacklogArchiveLedger(ledger))

    // Watermark 619 beats disk max 600 -> declaring 600/601 MUST FAIL
    const lowCounter = backlogConsistencyProblems(backlogRoot)
    expect(lowCounter.some(p => p.includes('已分配到 BUG-600') && p.includes('BUG-619'))).toBe(true)
    expect(lowCounter.some(p => p.includes('Next BUG ID = 601') && p.includes('expected 620'))).toBe(true)

    // Updating counter to 619 / 620 makes Gate 15 green (cold research row without dir link is allowed)
    writeText(root, '_backlog/bugs/README.md', '**下一个缺陷号**：已分配到 BUG-619，Next BUG ID = 620。\n')
    expect(backlogConsistencyProblems(backlogRoot)).toEqual([])

    // Reintroducing pruned bug/issue/research on disk, breaking triggers.md, and stale archive README link ALL FAIL
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-reborn.md', '# reborn\n')
    writeText(root, '_backlog/_archive/settled_issues/261128-gone.md', '# reborn\n')
    writeText(root, '_backlog/_archive/research/261101-cold/README.md', '# reborn\n')
    writeText(root, '_backlog/triggers.md', '| a | b | c | [dead](_archive/fixed_bugs/BUG-075-gone.md) |\n')
    writeText(root, '_backlog/_archive/fixed_bugs/README.md', '| [BUG-999](BUG-999-missing.md) | missing | 2026-12-13 |\n')

    const errs = backlogConsistencyProblems(backlogRoot)
    expect(errs.some(p => p.includes('pruned BUG-100 still exists on disk'))).toBe(true)
    expect(errs.some(p => p.includes('pruned settled issue "261128-gone" still exists on disk'))).toBe(true)
    expect(errs.some(p => p.includes('pruned research topic "261101-cold" still exists on disk'))).toBe(true)
    expect(errs.some(p => p.includes('_backlog/triggers.md: broken relative link'))).toBe(true)
    expect(errs.some(p => p.includes('_backlog/_archive/fixed_bugs/README.md: index lists an entry that does not exist'))).toBe(true)
    expect(backlogLedgerProblems(backlogRoot).errors).toHaveLength(3)
  })

  it('allows implemented notes to cite _backlog/_archive/AGENTS.md and ledger.json while still blocking individual archived cards', () => {
    const root = makeTempRepo()
    writeText(root, '_backlog/_archive/AGENTS.md', '# archive charter\n')
    writeText(root, '_backlog/_archive/ledger.json', renderBacklogArchiveLedger(emptyBacklogArchiveLedger()))
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-old.md', '# old\n')
    const okNote = writeText(
      root,
      'notes/implemented/process/2026-12-13-ok.md',
      '# Agent Note: Ok\n\nStatus: implemented\n\n## Problem\n\np\n\n## Decision\n\nSee `_backlog/_archive/AGENTS.md` and `_backlog/_archive/ledger.json`.\n\n## Alternatives considered\n\na\n\n## Consequences\n\nc\n',
    )
    expect(noteBodyProblems({ notesRoot: join(root, 'notes'), repoRoot: root })).toEqual([])

    writeText(
      root,
      'notes/implemented/process/2026-12-13-ok.md',
      `${readFileSync(okNote, 'utf8')}\nBad \`_backlog/_archive/fixed_bugs/BUG-100-old.md\`.\n`,
    )
    const errs = noteBodyProblems({ notesRoot: join(root, 'notes'), repoRoot: root })
    expect(errs.some(p => p.includes('BUG-100-old.md'))).toBe(true)
  })
})

describe('backlog-gc & backlog-history: planning, fail-closed guards & real Git L2 restore', () => {
  it('plans count caps, live pins, suspended exemption, and research opt-in without mutating on dry-run', () => {
    const root = makeTempRepo()
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-009-nine.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-11-28\n---\n# BUG-009：nine\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-099-ninety-nine.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-01\n---\n# BUG-099：99\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-hundred.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-05\n---\n# BUG-100：100\n')
    writeText(root, '_backlog/_archive/settled_issues/261128-a.md', '---\nstatus: 已结\nopened: 2026-11-28\n---\n# A\n')
    writeText(root, '_backlog/_archive/settled_issues/261205-b.md', '---\nstatus: 已结\nopened: 2026-12-05\n---\n# B\n')
    writeText(root, '_backlog/_archive/suspended_bugs/BUG-001-keep.md', '# suspended\n')
    writeText(root, '_backlog/_archive/suspended_issues/261127-keep.md', '# suspended\n')
    writeText(root, '_backlog/_archive/research/261101-old-unpinned/README.md', '---\nstatus: 已定性\nopened: 2026-11-01\n---\n# Old\n\n> 归档：2026-11-05\n> 结论：旧结论\n')
    writeText(root, '_backlog/_archive/research/261102-old-pinned/README.md', '---\nstatus: 已定性\nopened: 2026-11-02\n---\n# OldPinned\n\n> 归档：2026-11-06\n> 结论：置顶结论\n')
    writeText(root, '_backlog/_archive/research/261210-fresh/README.md', '---\nstatus: 已定性\nopened: 2026-12-10\n---\n# Fresh\n\n> 归档：2026-12-10\n> 结论：新结论\n')

    // Live references: triggers.md pins BUG-009 (link) and 261102-old-pinned (backtick)
    // Frozen archive & notes/archived references MUST NOT pin anything; placeholders like <topic> must be ignored
    writeText(root, '_backlog/triggers.md', '| a | b | c | [9](_archive/fixed_bugs/BUG-009-nine.md) `_archive/research/261102-old-pinned/README.md` |\n')
    writeText(root, '_backlog/research/README.md', '# research\n\nTemplate path: `_archive/research/<topic>/`\n')
    writeText(root, 'notes/archived/process/2026-11-30-old.md', 'See `../../_backlog/_archive/settled_issues/261128-a.md`.\n')
    writeText(root, '_backlog/_archive/fixed_bugs/README.md', '# fb\n| [BUG-099](BUG-099-ninety-nine.md) | 99 | 2026-12-01 |\n')

    const pins = collectLiveArchivePins(root)
    expect(pins.get('fixed_bugs/BUG-009-nine.md')).toEqual(['_backlog/triggers.md'])
    expect(pins.get('research/261102-old-pinned')).toEqual(['_backlog/triggers.md'])
    expect(pins.has('settled_issues/261128-a.md')).toBe(false)
    expect(pins.has('research/<topic>')).toBe(false)

    // Without --include-research: research items require opt-in
    const planNoResearch = planBacklogGc({
      repoRoot: root,
      keepBugs: 1,
      keepIssues: 1,
      researchDays: 30,
      includeResearch: false,
      today: '2026-12-13',
    })
    const bugMap = new Map(planNoResearch.items.filter(i => i.pool === 'fixed_bugs').map(i => [i.name, i]))
    // Numeric sort ensures BUG-100 > BUG-099 > BUG-009 (not lexicographical)
    expect(bugMap.get('BUG-100-hundred.md')?.reason).toBe('hot-window')
    expect(bugMap.get('BUG-099-ninety-nine.md')?.action).toBe('prune')
    expect(bugMap.get('BUG-009-nine.md')?.reason).toBe('pinned')
    expect(planNoResearch.items.filter(i => i.pool === 'research').every(i => i.reason === 'research-opt-in-required')).toBe(true)

    // With --include-research: >30d unpinned pruned, >30d pinned kept, <=30d hot-window kept
    const planWithResearch = planBacklogGc({
      repoRoot: root,
      keepBugs: 1,
      keepIssues: 1,
      researchDays: 30,
      includeResearch: true,
      today: '2026-12-13',
    })
    const rsMap = new Map(planWithResearch.items.filter(i => i.pool === 'research').map(i => [i.name, i]))
    expect(rsMap.get('261101-old-unpinned')?.action).toBe('prune')
    expect(rsMap.get('261101-old-unpinned')?.summary).toBe('旧结论')
    expect(rsMap.get('261102-old-pinned')?.reason).toBe('pinned')
    expect(rsMap.get('261210-fresh')?.reason).toBe('hot-window')

    // Dry-run untouched disk
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-099-ninety-nine.md'))).toBe(true)
    expect(existsSync(join(root, '_backlog/_archive/ledger.json'))).toBe(false)
  })

  it('refuses dirty _archive, applies atomically, is idempotent, preserves README rows, and restores L2 from Git', () => {
    const root = makeTempRepo()
    initGitRepo(root)

    writeText(root, '_backlog/issues/README.md', '# issues\n')
    writeText(root, '_backlog/research/README.md', '# research\n')
    writeText(root, '_backlog/bugs/README.md', '**下一个缺陷号**：已分配到 BUG-102，Next BUG ID = 103。\n')
    writeText(root, '_backlog/triggers.md', '| x | y | z | [pinned](_archive/fixed_bugs/BUG-075-pin.md) |\n')

    const bug75 = '---\nstatus: 已修\nseverity: P2\nopened: 2026-11-28\n---\n# BUG-075：置顶缺陷\n\npinned body\n'
    const bug99 = '---\nstatus: 已修\nseverity: P1\nopened: 2026-11-29\n---\n# BUG-099：九十九号\n\nexact bug 99 body\n'
    const bug100 = '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-01\n---\n# BUG-100：一百号\n\nexact bug 100 body\n'
    const bug101 = '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-10\n---\n# BUG-101：热窗一百零一\n'
    const bug102 = '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-11\n---\n# BUG-102：热窗一百零二\n'

    writeText(root, '_backlog/_archive/fixed_bugs/BUG-075-pin.md', bug75)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-099-mid.md', bug99)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-mid.md', bug100)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-101-hot.md', bug101)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-102-hot.md', bug102)
    writeText(
      root,
      '_backlog/_archive/fixed_bugs/README.md',
      [
        '# `_backlog/_archive/fixed_bugs/`',
        '',
        '摘要。',
        '',
        '| Bug | 标题与修复关联 | 归档日期 |',
        '|---|---|---|',
        '| [BUG-075](BUG-075-pin.md) | 置顶老摘要 | 2026-11-28 |',
        '| [BUG-099](BUG-099-mid.md) | 九十九 | 2026-11-29 |',
        '| [BUG-101](BUG-101-hot.md) | 人工精修过的摘要 | 2026-12-10 |',
        '',
      ].join('\n'),
    )

    const issueA = '---\nstatus: 已结\nopened: 2026-11-28\n---\n# 结案：老问题 A\n\nissue A body\n'
    const issueB = '---\nstatus: 已结\nopened: 2026-12-10\n---\n# 结案：新问题 B\n'
    writeText(root, '_backlog/_archive/settled_issues/261128-issue-a.md', issueA)
    writeText(root, '_backlog/_archive/settled_issues/261210-issue-b.md', issueB)
    writeText(
      root,
      '_backlog/_archive/settled_issues/README.md',
      '# `_backlog/_archive/settled_issues/`\n\n摘要。\n\n| 卡 | 结论与去向 | 结案日期 |\n|---|---|---|\n| [261210-issue-b.md](261210-issue-b.md) | 保留 B | 2026-12-10 |\n| [261128-issue-a.md](261128-issue-a.md) | 淘汰 A | 2026-11-28 |\n',
    )

    const rsOldReadme = '---\nstatus: 已定性\nopened: 2026-11-01\n---\n# 旧调研\n\n> 状态：已定性 ｜ 立题：2026-11-01\n> 结论：已晋升为常青合同\n> 归档：2026-11-02\n'
    const rsOldExtra = '# 补充材料\n\nverbatim extra material\n'
    writeText(root, '_backlog/_archive/research/261101-old-rs/README.md', rsOldReadme)
    writeText(root, '_backlog/_archive/research/261101-old-rs/extra.md', rsOldExtra)
    writeText(root, '_backlog/_archive/research/261211-new-rs/README.md', '---\nstatus: 已定性\nopened: 2026-12-11\n---\n# 新调研\n\n> 归档：2026-12-11\n> 结论：仍在热窗\n')
    writeText(root, '_backlog/_archive/research/README.md', '# `_backlog/_archive/research/`\n\n摘要。\n\n| 名头 | 结论摘要 | 归档日期 |\n|---|---|---|\n| [261211-new-rs](261211-new-rs/README.md) | 仍在热窗 | 2026-12-11 |\n| [261101-old-rs](261101-old-rs/README.md) | 表格中的旧摘要 | 2026-11-02 |\n')

    writeText(root, '_backlog/_archive/suspended_bugs/BUG-010-hold.md', '# hold\n')
    writeText(root, '_backlog/_archive/suspended_issues/261127-hold.md', '# hold\n')

    const parentSha = commitAll(root, 'chore: baseline archive')

    // Dirty _archive must refuse fail-closed
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-102-hot.md', `${bug102}\nuncommitted edit\n`)
    const refused = applyBacklogGc({ repoRoot: root, keepBugs: 2, keepIssues: 1, includeResearch: true, researchDays: 30, today: '2026-12-13' })
    expect(refused.applied).toBe(false)
    if (!refused.applied && 'refused' in refused) expect(refused.refused).toBe('dirty-archive')
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-099-mid.md'))).toBe(true)
    expect(runGit(root, ['checkout', '--', '_backlog/_archive/fixed_bugs/BUG-102-hot.md']).status).toBe(0)

    // Real apply
    const applied = applyBacklogGc({ repoRoot: root, keepBugs: 2, keepIssues: 1, includeResearch: true, researchDays: 30, today: '2026-12-13' })
    expect(applied.applied).toBe(true)
    if (!applied.applied) throw new Error('expected applied')
    expect(applied.epoch.parentSha).toBe(parentSha)
    expect(applied.epoch.bugIntervals).toEqual([[99, 100]])
    expect(applied.epoch.settledIssues).toEqual(['261128-issue-a'])
    expect(applied.epoch.researchSummaries).toEqual([{ slug: '261101-old-rs', archivedDate: '2026-11-02', summary: '表格中的旧摘要' }])
    expect(applied.ledger.watermark.maxPrunedBugId).toBe(100)

    // Kept files & exempt suspended pools survive; pruned files removed
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-075-pin.md'))).toBe(true)
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-101-hot.md'))).toBe(true)
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-102-hot.md'))).toBe(true)
    expect(existsSync(join(root, '_backlog/_archive/fixed_bugs/BUG-099-mid.md'))).toBe(false)
    expect(existsSync(join(root, '_backlog/_archive/settled_issues/261128-issue-a.md'))).toBe(false)
    expect(existsSync(join(root, '_backlog/_archive/research/261101-old-rs'))).toBe(false)
    expect(existsSync(join(root, '_backlog/_archive/suspended_bugs/BUG-010-hold.md'))).toBe(true)
    expect(existsSync(join(root, '_backlog/_archive/suspended_issues/261127-hold.md'))).toBe(true)

    // Rewritten READMEs preserve BUG-101 custom summary, backfill BUG-102, drop pruned rows, and pass Gate 15
    const fbReadme = readFileSync(join(root, '_backlog/_archive/fixed_bugs/README.md'), 'utf8')
    expect(fbReadme).toContain('人工精修过的摘要')
    expect(fbReadme).toContain('BUG-102-hot.md')
    expect(fbReadme).not.toContain('BUG-099-mid.md')
    const rsReadme = readFileSync(join(root, '_backlog/_archive/research/README.md'), 'utf8')
    expect(rsReadme).toContain('`261101-old-rs`')
    expect(rsReadme).not.toContain('(261101-old-rs/README.md)')
    expect(backlogConsistencyProblems(join(root, '_backlog'))).toEqual([])

    // Commit GC and prove idempotency + L1 overview + L2 Git history restore
    commitAll(root, 'chore: apply archive gc')
    const secondRun = applyBacklogGc({ repoRoot: root, keepBugs: 2, keepIssues: 1, includeResearch: true, researchDays: 30, today: '2026-12-13' })
    expect(secondRun.applied).toBe(false)
    if (!secondRun.applied && 'reason' in secondRun) expect(secondRun.reason).toBe('nothing-to-prune')

    // Re-rendering README twice is identical
    const currentFbReadme = readFileSync(join(root, '_backlog/_archive/fixed_bugs/README.md'), 'utf8')
    expect(renderArchivePoolReadme('fixed_bugs', currentFbReadme, join(root, '_backlog/_archive/fixed_bugs'), applied.ledger)).toBe(currentFbReadme)

    expect(normalizeHistoryQuery('bug-099')).toEqual({ kind: 'bug', bugId: 99 })
    expect(normalizeHistoryQuery('99')).toEqual({ kind: 'bug', bugId: 99 })
    expect(normalizeHistoryQuery('261128-issue-a.md')).toEqual({ kind: 'slug', slug: '261128-issue-a' })
    expect(normalizeHistoryQuery('_backlog/_archive/fixed_bugs/BUG-099-mid.md')).toEqual({ kind: 'bug', bugId: 99 })
    expect(normalizeHistoryQuery('_backlog/_archive/settled_issues/261128-issue-a.md')).toEqual({
      kind: 'slug',
      slug: '261128-issue-a',
    })
    expect(normalizeHistoryQuery('_backlog/_archive/research/261101-old-rs/extra.md')).toEqual({
      kind: 'slug',
      slug: '261101-old-rs',
      subfile: 'extra.md',
    })

    const overview = listBacklogEpochs(join(root, '_backlog'))
    expect(overview.watermarkBugId).toBe(100)
    expect(overview.prunedCounts).toEqual({ fixed_bugs: 2, settled_issues: 1, research: 1 })

    const hotPin = lookupBacklogHistory({ repoRoot: root, query: 'BUG-075' })
    expect(hotPin.found).toBe(true)
    if (hotPin.found) {
      expect(hotPin.location).toBe('working-tree')
      expect(hotPin.content).toBe(bug75)
    }

    const restoredBug = lookupBacklogHistory({ repoRoot: root, query: '99' })
    expect(restoredBug.found).toBe(true)
    if (restoredBug.found) {
      expect(restoredBug.location).toBe('git-history')
      expect(restoredBug.content).toBe(bug99)
    }

    const restoredByPath = lookupBacklogHistory({ repoRoot: root, query: '_backlog/_archive/fixed_bugs/BUG-099-mid.md' })
    expect(restoredByPath.found).toBe(true)
    if (restoredByPath.found) expect(restoredByPath.content).toBe(bug99)

    const restoredIssue = lookupBacklogHistory({ repoRoot: root, query: '_backlog/_archive/settled_issues/261128-issue-a.md' })
    expect(restoredIssue.found).toBe(true)
    if (restoredIssue.found) {
      expect(restoredIssue.location).toBe('git-history')
      expect(restoredIssue.content).toBe(issueA)
    }

    const restoredResearch = lookupBacklogHistory({ repoRoot: root, query: '_backlog/_archive/research/261101-old-rs/extra.md' })
    expect(restoredResearch.found).toBe(true)
    if (restoredResearch.found) {
      expect(restoredResearch.location).toBe('git-history')
      expect(restoredResearch.files).toEqual(['README.md', 'extra.md'])
      expect(restoredResearch.content).toBe(rsOldExtra)
    }

    // Recursive L0 research file listing includes nested subdirectories
    writeText(root, '_backlog/_archive/research/261211-new-rs/nested/sub.md', 'nested ok\n')
    const l0Nested = lookupBacklogHistory({ repoRoot: root, query: '_backlog/_archive/research/261211-new-rs/nested/sub.md' })
    expect(l0Nested.found).toBe(true)
    if (l0Nested.found) {
      expect(l0Nested.location).toBe('working-tree')
      expect(l0Nested.files).toEqual(['README.md', 'nested/sub.md'])
      expect(l0Nested.content).toBe('nested ok\n')
    }

    expect(lookupBacklogHistory({ repoRoot: root, query: '261101-old-rs', file: '../secret' }).found).toBe(false)
    expect(lookupBacklogHistory({ repoRoot: root, query: 'BUG-777' }).found).toBe(false)

    // Shallow-clone / missing-parentSha failure produces an explicit actionable message
    const shallowLedger: BacklogArchiveLedger = {
      ...applied.ledger,
      epochs: applied.ledger.epochs.map(ep => ({ ...ep, parentSha: 'f'.repeat(40) })),
    }
    writeText(root, '_backlog/_archive/ledger.json', renderBacklogArchiveLedger(shallowLedger))
    const missingSha = lookupBacklogHistory({ repoRoot: root, query: 'BUG-099' })
    expect(missingSha.found).toBe(false)
    if (!missingSha.found) {
      expect(missingSha.reason).toContain('not present in local git history')
    }
  })

  it('bridges intervals across multiple unpin epochs and degrades pruned cross-pool links without masking real typos', () => {
    const root = makeTempRepo()
    initGitRepo(root)

    writeText(root, '_backlog/issues/README.md', '# issues\n')
    writeText(root, '_backlog/research/README.md', '# research\n')
    writeText(root, '_backlog/bugs/README.md', '**下一个缺陷号**：已分配到 BUG-102，Next BUG ID = 103。\n')
    writeText(root, '_backlog/triggers.md', '| a | b | c | [pin 99](_archive/fixed_bugs/BUG-099-pin.md) |\n')

    writeText(root, '_backlog/_archive/fixed_bugs/BUG-098-a.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-01\n---\n# BUG-098：a\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-099-pin.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-02\n---\n# BUG-099：b\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-c.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-03\n---\n# BUG-100：c\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-101-d.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-04\n---\n# BUG-101：d\n')
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-102-e.md', '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-05\n---\n# BUG-102：e\n')
    writeText(root, '_backlog/_archive/fixed_bugs/README.md', '# fb\n\n| Bug | 标题 | 日期 |\n|---|---|---|\n')

    writeText(root, '_backlog/_archive/settled_issues/261210-keep.md', '---\nstatus: 已结\nopened: 2026-12-10\n---\n# 保留\n')
    writeText(
      root,
      '_backlog/_archive/settled_issues/README.md',
      [
        '# si',
        '',
        '| 卡 | 结论与去向 | 结案日期 |',
        '|---|---|---|',
        '| [261210-keep.md](261210-keep.md) | 关联 [BUG-098](../fixed_bugs/BUG-098-a.md) 与 [九十九](../fixed_bugs/BUG-099-pin.md) | 2026-12-10 |',
        '',
      ].join('\n'),
    )
    writeText(
      root,
      '_backlog/_archive/research/261210-rs/README.md',
      '---\nstatus: 已定性\nopened: 2026-12-10\n---\n# RS\n\n> 归档：2026-12-10\n> 结论：ok\n',
    )
    writeText(
      root,
      '_backlog/_archive/research/README.md',
      '# rs\n\n| 名头 | 结论摘要 | 归档日期 |\n|---|---|---|\n| [261210-rs](261210-rs/README.md) | 见 [BUG-100](../fixed_bugs/BUG-100-c.md) | 2026-12-10 |\n',
    )

    const sha1 = commitAll(root, 'epoch 1 base')
    const ep1 = applyBacklogGc({ repoRoot: root, keepBugs: 2, keepIssues: 1, today: '2026-12-13' })
    expect(ep1.applied).toBe(true)
    if (!ep1.applied) throw new Error('expected ep1')
    expect(ep1.epoch.parentSha).toBe(sha1)
    expect(derivePrunedIds(ep1.ledger).fixed_bugs).toEqual([[98, 98], [100, 100]])

    // Cross-pool links in settled_issues & research READMEs degrade for pruned BUG-098 & BUG-100 while pinned BUG-099 stays linked
    const siAfter1 = readFileSync(join(root, '_backlog/_archive/settled_issues/README.md'), 'utf8')
    expect(siAfter1).toContain('`BUG-098`')
    expect(siAfter1).toContain('[九十九](../fixed_bugs/BUG-099-pin.md)')
    const rsAfter1 = readFileSync(join(root, '_backlog/_archive/research/README.md'), 'utf8')
    expect(rsAfter1).toContain('`BUG-100`')
    expect(backlogConsistencyProblems(join(root, '_backlog'))).toEqual([])

    // Unpin BUG-099 in triggers.md, commit, and run epoch-002 GC -> bridges [[98, 98], [100, 100]] + [99, 99] into [[98, 100]]
    writeText(root, '_backlog/triggers.md', '| a | b | c | — |\n')
    const sha2 = commitAll(root, 'unpin bug 99')
    const ep2 = applyBacklogGc({ repoRoot: root, keepBugs: 2, keepIssues: 1, today: '2026-12-13' })
    expect(ep2.applied).toBe(true)
    if (!ep2.applied) throw new Error('expected ep2')
    expect(ep2.epoch.id).toBe('epoch-002')
    expect(ep2.epoch.parentSha).toBe(sha2)
    expect(derivePrunedIds(ep2.ledger).fixed_bugs).toEqual([[98, 100]])
    expect(backlogConsistencyProblems(join(root, '_backlog'))).toEqual([])

    const siAfter2 = readFileSync(join(root, '_backlog/_archive/settled_issues/README.md'), 'utf8')
    expect(siAfter2).toContain('九十九（`BUG-99`）')

    const fromEp1 = lookupBacklogHistory({ repoRoot: root, query: 'BUG-098' })
    const fromEp2 = lookupBacklogHistory({ repoRoot: root, query: 'BUG-099' })
    expect(fromEp1.found && fromEp1.location === 'git-history' && fromEp1.epoch.id === 'epoch-001').toBe(true)
    expect(fromEp2.found && fromEp2.location === 'git-history' && fromEp2.epoch.id === 'epoch-002').toBe(true)

    // Genuine non-pruned broken cross-pool link is NOT degraded by syncArchiveReadmes and MUST fail Gate 15
    writeText(
      root,
      '_backlog/_archive/settled_issues/README.md',
      siAfter2.replace('`BUG-098`', '[typo](../fixed_bugs/BUG-888-typo.md)'),
    )
    const synced = syncArchiveReadmes(root)
    expect(synced.ok).toBe(true)
    expect(degradePrunedCrossPoolLinks('[typo](../fixed_bugs/BUG-888-typo.md)', join(root, '_backlog/_archive/settled_issues'), join(root, '_backlog/_archive'), ep2.ledger))
      .toBe('[typo](../fixed_bugs/BUG-888-typo.md)')
    expect(backlogConsistencyProblems(join(root, '_backlog')).some(p => p.includes('BUG-888-typo.md'))).toBe(true)
  })

  it('BUG-1005: pins percent-encoded archive links and ./-prefixed or relative backtick references', () => {
    const root = makeTempRepo()
    const bugHead = '---\nstatus: 已修\nseverity: P1\nopened: 2026-12-01\n---\n'
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-100-中文缺陷.md', `${bugHead}# BUG-100：中文\n`)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-101-ascii.md', `${bugHead}# BUG-101：ascii\n`)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-102-rel.md', `${bugHead}# BUG-102：rel\n`)
    writeText(
      root,
      'docs/live.md',
      [
        '# Live doc',
        '',
        'See [encoded](../_backlog/_archive/fixed_bugs/BUG-100-%E4%B8%AD%E6%96%87%E7%BC%BA%E9%99%B7.md)',
        'and `./_backlog/_archive/fixed_bugs/BUG-101-ascii.md`',
        'and `../_backlog/_archive/fixed_bugs/BUG-102-rel.md`.',
        'Bad encoding [raw](../_backlog/_archive/fixed_bugs/BUG-103-%E0%A4%A.md) does not throw.',
      ].join('\n'),
    )

    const pins = collectLiveArchivePins(root)
    expect(pins.get('fixed_bugs/BUG-100-中文缺陷.md')).toEqual(['docs/live.md'])
    expect(pins.get('fixed_bugs/BUG-101-ascii.md')).toEqual(['docs/live.md'])
    expect(pins.get('fixed_bugs/BUG-102-rel.md')).toEqual(['docs/live.md'])

    const plan = planBacklogGc({ repoRoot: root, pools: ['fixed_bugs'], keepBugs: 0, today: '2026-12-23' })
    expect(plan.items.every(i => i.action === 'keep' && i.reason === 'pinned')).toBe(true)

    // Query string, line+fragment suffix, percent-encoded backtick, and degradePrunedCrossPoolLinks
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-104-qs.md', `${bugHead}# BUG-104：qs\n`)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-105-frag.md', `${bugHead}# BUG-105：frag\n`)
    writeText(root, '_backlog/_archive/fixed_bugs/BUG-106-中文.md', `${bugHead}# BUG-106：中文\n`)
    writeText(
      root,
      'docs/live-extra.md',
      [
        'Query [qs](../_backlog/_archive/fixed_bugs/BUG-104-qs.md?ref=1)',
        'Line+frag `_backlog/_archive/fixed_bugs/BUG-105-frag.md:12#sec`',
        'Encoded backtick `_backlog/_archive/fixed_bugs/BUG-106-%E4%B8%AD%E6%96%87.md`',
      ].join('\n'),
    )
    const pins2 = collectLiveArchivePins(root)
    expect(pins2.get('fixed_bugs/BUG-104-qs.md')).toEqual(['docs/live-extra.md'])
    expect(pins2.get('fixed_bugs/BUG-105-frag.md')).toEqual(['docs/live-extra.md'])
    expect(pins2.get('fixed_bugs/BUG-106-中文.md')).toEqual(['docs/live-extra.md'])

    const prunedLedger: BacklogArchiveLedger = {
      version: 1,
      watermark: { maxPrunedBugId: 10 },
      epochs: [{
        id: 'epoch-001',
        date: '2026-12-23',
        parentSha: VALID_SHA_A,
        counts: { fixed_bugs: 1, settled_issues: 0, research: 0 },
        bugIntervals: [[10, 10]],
        settledIssues: [],
        researchSummaries: [],
      }],
    }
    const degraded = degradePrunedCrossPoolLinks(
      '[old](../fixed_bugs/BUG-010-%E4%B8%AD%E6%96%87.md?ref=1#sec)',
      join(root, '_backlog/_archive/settled_issues'),
      join(root, '_backlog/_archive'),
      prunedLedger,
    )
    expect(degraded).toBe('old（`BUG-10`）')
  })
})
