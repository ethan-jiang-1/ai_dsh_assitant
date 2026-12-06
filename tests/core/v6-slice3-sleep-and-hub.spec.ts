/**
 * V6 Slice 3a pure-core contract tests (`cabinet-core/growth/sleep` & `proposals` pruning):
 * - Cross-matter escalation promotes repeated user corrections across >= 2 sessions while emitting 0 on single-session noise.
 * - Anti-pattern patch queues `+ Known Failure Mode` when negativeCount >= 2 (0 on <= 1).
 * - Active pruning flags stale (>= 60d unused) or heavily downvoted learned skills, skips bundled skills, and supports reversible prune/revert on disk.
 * - Zero-noise discipline deduplicates against dismissed proposals and produces `[]` on quiet workspaces.
 * - Desensitized skill export strips local paths, API keys, and emails.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  analyzeActivePruning,
  analyzeAntiPatternPatches,
  analyzeCrossMatterEscalation,
  exportDesensitizedSkillsBundle,
  pruneLearnedSkillOnDisk,
  revertSkillProposalOnDisk,
  runSleepSynthesis,
  SKILL_NAME_RE,
  type GrowthTelemetryStore,
  type MemoryProposalRecord,
  type SleepExistingSkill,
} from '../../packages/cabinet-core/src/index.ts'

const temps: string[] = []
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
})

const EMPTY_TEL: GrowthTelemetryStore = {
  schemaVersion: 1,
  skills: {},
  knowledge: {},
  memories: {},
  goldenDeliverables: [],
  knowledgeGaps: [],
}

describe('V6 Slice 3a sleep synthesis pure kernel', () => {
  it('escalates repeated procedural corrections across >= 2 sessions and stays silent on single-session noise', () => {
    const singleSession: MemoryProposalRecord[] = [
      {
        id: 'mp-1',
        sessionId: 'sess-1',
        targetFile: 'USER.md',
        bullet: '今后所有周报必须先写三行结论再附风险表格',
        sourceQuote: '今后所有周报必须先写三行结论再附风险表格',
        origin: 'user-explicit',
        status: 'applied',
        untrustedContext: false,
        createdAt: '2026-12-01T10:00:00Z',
      },
    ]
    expect(analyzeCrossMatterEscalation({
      existingSkills: [],
      existingProposals: [],
      memoryProposals: singleSession,
      telemetry: EMPTY_TEL,
    })).toHaveLength(0)

    const twoSessions: MemoryProposalRecord[] = [
      ...singleSession,
      {
        id: 'mp-2',
        sessionId: 'sess-2',
        targetFile: 'USER.md',
        bullet: '以后每次写周报必须先写三行结论再附风险表格',
        sourceQuote: '以后每次写周报必须先写三行结论再附风险表格',
        origin: 'user-explicit',
        status: 'applied',
        untrustedContext: false,
        createdAt: '2026-12-05T10:00:00Z',
      },
    ]
    const esc = analyzeCrossMatterEscalation({
      existingSkills: [],
      existingProposals: [],
      memoryProposals: twoSessions,
      telemetry: EMPTY_TEL,
    })
    expect(esc).toHaveLength(1)
    expect(esc[0]!.origin).toBe('sleep-escalation')
    expect(esc[0]!.status).toBe('pending')
    expect(SKILL_NAME_RE.test(esc[0]!.skillSlug!)).toBe(true)
    expect(esc[0]!.skillDescription!.length).toBeLessThanOrEqual(500)
    expect(esc[0]!.evidence!.length).toBe(2)

    // Dismissed proposal must never be re-proposed
    const reRun = runSleepSynthesis({
      existingSkills: [],
      existingProposals: [{ ...esc[0]!, status: 'dismissed' }],
      memoryProposals: twoSessions,
      telemetry: EMPTY_TEL,
    })
    expect(reRun).toHaveLength(0)
  })

  it('queues anti-pattern failure-mode patches only when negativeCount >= 2 on non-bundled skills', () => {
    const skills: SleepExistingSkill[] = [
      {
        slug: 'board-brief',
        title: '董事会纪要打法',
        description: 'Format board memos with executive summary and risk matrix.',
        scope: 'shared',
        body: '# Board Brief\n\n1. Start with 3-bullet summary.',
      },
      {
        slug: 'bundled-core',
        title: 'Bundled Skill',
        description: 'Bundled skill should not be patched by sleep.',
        scope: 'bundled',
        body: '# Bundled',
      },
    ]

    expect(analyzeAntiPatternPatches({
      existingSkills: skills,
      existingProposals: [],
      memoryProposals: [],
      telemetry: { ...EMPTY_TEL, skills: { 'board-brief': { hits: 4, negativeCount: 1 } } },
    })).toHaveLength(0)

    const patches = analyzeAntiPatternPatches({
      existingSkills: skills,
      existingProposals: [],
      memoryProposals: [],
      telemetry: {
        ...EMPTY_TEL,
        skills: {
          'board-brief': { hits: 4, negativeCount: 2, lastNote: 'Do not trigger on quick travel chats' },
          'bundled-core': { hits: 1, negativeCount: 5 },
        },
      },
    })
    expect(patches).toHaveLength(1)
    expect(patches[0]!.skillMode).toBe('patch')
    expect(patches[0]!.origin).toBe('sleep-patch')
    expect(patches[0]!.patchFailureMode).toContain('Do not trigger on quick travel chats')
  })

  it('flags stale or heavily downvoted learned skills for pruning and supports reversible disk prune/revert', () => {
    const dir = join(tmpdir(), `v6-sleep-prune-${Date.now()}`)
    temps.push(dir)
    const relPath = 'skills/old-habit/SKILL.md'
    const absPath = join(dir, relPath)
    mkdirSync(join(dir, 'skills', 'old-habit'), { recursive: true })
    const original = '---\nname: old-habit\ndescription: Old test playbook.\n---\n\n# Old Habit\n'
    writeFileSync(absPath, original, 'utf8')

    const staleMs = Date.parse('2026-09-01T00:00:00Z')
    const recentMs = Date.parse('2026-12-01T00:00:00Z')
    const skills: SleepExistingSkill[] = [
      { slug: 'old-habit', title: '旧打法', description: 'Old', scope: 'shared', body: '# Old', updatedAtMs: staleMs, relPath },
      { slug: 'fresh-habit', title: '常用打法', description: 'Fresh', scope: 'shared', body: '# Fresh', updatedAtMs: recentMs },
    ]
    const prunes = analyzeActivePruning({
      nowIso: '2026-12-06T00:00:00Z',
      staleDays: 60,
      existingSkills: skills,
      existingProposals: [],
      memoryProposals: [],
      telemetry: {
        ...EMPTY_TEL,
        skills: { 'fresh-habit': { hits: 5, lastHitAt: '2026-12-05T00:00:00Z', negativeCount: 0 } },
      },
    })
    expect(prunes).toHaveLength(1)
    expect(prunes[0]!.kind).toBe('prune')
    expect(prunes[0]!.skillSlug).toBe('old-habit')

    const pruned = pruneLearnedSkillOnDisk(dir, prunes[0]!)
    expect(pruned.ok).toBe(true)
    expect(existsSync(absPath)).toBe(false)

    if (pruned.ok) {
      const restored = revertSkillProposalOnDisk(dir, pruned.record)
      expect(restored.ok).toBe(true)
      expect(readFileSync(absPath, 'utf8')).toBe(original)
    }
  })

  it('redacts machine paths, secrets, and emails during desensitized skill export', () => {
    const macSample = ['', 'Users', 'alice', 'private', 'q4.csv'].join('/')
    const linuxSample = ['', 'home', 'bob', 'data.xlsx'].join('/')
    const md = exportDesensitizedSkillsBundle([
      {
        slug: 'bundled-skip',
        title: 'Bundled',
        description: 'Should be skipped',
        scope: 'bundled',
        body: 'Bundled body',
      },
      {
        slug: 'memo-check',
        title: '备忘核验',
        description: `Read ${macSample} and mail ceo@acme.example`,
        scope: 'shared',
        body: `Use token sk-supersecret1234567890 when testing ${linuxSample}.`,
      },
    ])
    expect(md).not.toContain('bundled-skip')
    expect(md).not.toContain(macSample)
    expect(md).not.toContain(linuxSample)
    expect(md).not.toContain('ceo@acme.example')
    expect(md).not.toContain('sk-supersecret1234567890')
    expect(md).toContain('[REDACTED_PATH]')
    expect(md).toContain('[REDACTED_EMAIL]')
    expect(md).toContain('[REDACTED_SECRET]')
  })
})
