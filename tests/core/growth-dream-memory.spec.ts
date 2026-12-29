/**
 * Round-4 R5 growth / dream / memory core regressions (BUG-806, BUG-807, BUG-812).
 *
 * Each `it()` id is referenced verbatim by the bug card's `## 修好定义` / `## 修复落地`.
 * Every test was observed RED on the pre-fix tree before the corresponding minimal fix.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDreamReconciliationPrompt,
  computeDreamSourceFingerprint,
  createMemoryProposal,
  loadGrowthProposals,
  loadMemoryProposals,
  runSleepSynthesis,
  saveGrowthProposals,
  saveMemoryProposals,
  validateDreamModelOutput,
  type GrowthProposalRecord,
  type GrowthTelemetryStore,
  type MemoryProposalRecord,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'

const temps: string[] = []
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

const EMPTY_TEL: GrowthTelemetryStore = {
  schemaVersion: 1,
  skills: {},
  knowledge: {},
  memories: {},
  goldenDeliverables: [],
  knowledgeGaps: [],
}

const SECRET = 'CONFIDENTIAL_SALARY_FLOOR_7X'
const CONFIDENTIAL_RULE = '以后所有财务复核必须标注暂估税率与现金流口径'
const CONFIDENTIAL_RULE_B = '今后所有财务复核必须标注暂估税率与现金流口径'

function confidentialProposal(over: Partial<Parameters<typeof createMemoryProposal>[0]> = {}): MemoryProposalRecord {
  return createMemoryProposal({
    targetFile: 'USER.md',
    bullet: `**薪酬底线**：${SECRET}`,
    origin: 'user-explicit',
    untrustedContext: false,
    confidentialContext: true,
    attention: 'decision',
    status: 'pending',
    sessionId: 'sess-conf',
    sourceQuote: `${SECRET} 仅限保密会话`,
    nowIso: '2026-12-21T00:00:00.000Z',
    ...over,
  })
}

function cleanProposal(over: Partial<Parameters<typeof createMemoryProposal>[0]> = {}): MemoryProposalRecord {
  return createMemoryProposal({
    targetFile: 'USER.md',
    bullet: '**汇报格式**：先给结论再给依据',
    origin: 'user-explicit',
    untrustedContext: false,
    attention: 'decision',
    status: 'pending',
    sessionId: 'sess-clean',
    sourceQuote: '以后汇报一律先给结论再给依据',
    nowIso: '2026-12-21T00:00:00.000Z',
    ...over,
  })
}

function escalationProposal(over: Partial<Parameters<typeof createMemoryProposal>[0]> = {}): MemoryProposalRecord {
  return createMemoryProposal({
    targetFile: 'USER.md',
    bullet: CONFIDENTIAL_RULE,
    origin: 'user-explicit',
    untrustedContext: false,
    confidentialContext: true,
    attention: 'decision',
    status: 'applied',
    sessionId: 'sess-a',
    sourceKind: 'user_chat',
    sourceQuote: CONFIDENTIAL_RULE,
    nowIso: '2026-12-21T00:00:00.000Z',
    ...over,
  })
}

function fingerprintOf(proposals: readonly MemoryProposalRecord[]): string {
  return computeDreamSourceFingerprint({
    userMd: '# Principal\n',
    sharedMd: '# Shared\n',
    primarySeatMemoryMd: '',
    memoryProposals: proposals,
    skills: [],
    telemetry: EMPTY_TEL,
  })
}

describe('Round-4 R5 core: DREAM confidentialContext isolation (BUG-806)', () => {
  it('value: confidentialContext memory proposals never enter the DREAM prompt', () => {
    const confidential = confidentialProposal()
    const control = cleanProposal()
    const prompt = buildDreamReconciliationPrompt({
      userMd: '# Principal\n',
      sharedMd: '# Shared\n',
      primarySeatDisplayName: 'Chief',
      primarySeatMemoryMd: '',
      cleanProposals: [confidential, control],
    })

    expect(prompt).not.toContain(SECRET)
    expect(prompt).not.toContain('仅限保密会话')
    expect(prompt).toContain(control.bullet)

    // Value domain: undefined/false keep participating, `true` alone is excluded.
    const explicitFalse = cleanProposal({ confidentialContext: false, bullet: '**公开偏好**：先列来源', sourceQuote: '先列来源' })
    const promptWithFalse = buildDreamReconciliationPrompt({
      userMd: '# Principal\n',
      sharedMd: '# Shared\n',
      primarySeatDisplayName: 'Chief',
      primarySeatMemoryMd: '',
      cleanProposals: [explicitFalse, confidentialProposal({ status: 'applied' })],
    })
    expect(promptWithFalse).toContain('先列来源')
    expect(promptWithFalse).not.toContain(SECRET)
  })

  it('representation: validateDreamModelOutput refuses evidence that only a confidential proposal supplies', () => {
    const rawOutput = JSON.stringify({
      operations: [{
        targetFile: 'USER.md',
        operation: 'append',
        bullet: '**补充**：记录公开事项',
        evidence: [SECRET],
        reason: 'probe',
      }],
    })
    const validated = validateDreamModelOutput({
      rawOutput,
      userMd: '# Principal\n',
      sharedMd: '# Shared\n',
      primarySeatMemoryMd: '',
      cleanProposals: [confidentialProposal()],
      suppressions: [],
      runId: 'drm-r5-806',
      nowIso: '2026-12-21T00:00:00.000Z',
    })

    expect(validated.validJson).toBe(true)
    expect(validated.memoryOps).toHaveLength(0)
    expect(validated.degraded).toBe(true)

    // Control: the same evidence is grounded when a clean proposal carries it.
    const control = validateDreamModelOutput({
      rawOutput: JSON.stringify({
        operations: [{
          targetFile: 'USER.md',
          operation: 'append',
          bullet: '**补充**：记录公开事项',
          evidence: ['先给结论再给依据'],
          reason: 'probe',
        }],
      }),
      userMd: '# Principal\n',
      sharedMd: '# Shared\n',
      primarySeatMemoryMd: '',
      cleanProposals: [cleanProposal()],
      suppressions: [],
      runId: 'drm-r5-806-control',
      nowIso: '2026-12-21T00:00:00.000Z',
    })
    expect(control.memoryOps).toHaveLength(1)
  })

  it('representation: the DREAM source fingerprint ignores confidential proposals like the prompt does', () => {
    const confidential = confidentialProposal()
    const changedConfidential = confidentialProposal({ bullet: `**薪酬底线**：${SECRET}_CHANGED`, sourceQuote: `${SECRET}_CHANGED 仅限保密会话` })

    expect(fingerprintOf([confidential])).toBe(fingerprintOf([]))
    expect(fingerprintOf([changedConfidential])).toBe(fingerprintOf([confidential]))
    // Control: a clean proposal still moves the fingerprint.
    expect(fingerprintOf([cleanProposal()])).not.toBe(fingerprintOf([]))
  })
})

describe('Round-4 R5 core: sleep escalation keeps confidentialContext (BUG-807)', () => {
  it('value: confidentialContext memory proposals cannot escalate into a shared sleep skill', () => {
    const proposals = [
      escalationProposal({ sessionId: 'sess-a', bullet: CONFIDENTIAL_RULE, sourceQuote: CONFIDENTIAL_RULE }),
      escalationProposal({ sessionId: 'sess-b', bullet: CONFIDENTIAL_RULE_B, sourceQuote: CONFIDENTIAL_RULE_B }),
    ]
    expect(runSleepSynthesis({
      nowIso: '2026-12-21T00:00:00.000Z',
      existingSkills: [],
      existingProposals: [],
      memoryProposals: proposals,
      telemetry: EMPTY_TEL,
    })).toHaveLength(0)
    expect(runSleepSynthesis({
      nowIso: '2026-12-21T00:00:00.000Z',
      existingSkills: [],
      existingProposals: [],
      memoryProposals: proposals,
      telemetry: EMPTY_TEL,
    })).toHaveLength(0)
  })

  it('representation: confidential memoryProposals and confidential extraCorrections get the same suppression', () => {
    const fromProposals = runSleepSynthesis({
      nowIso: '2026-12-21T00:00:00.000Z',
      existingSkills: [],
      existingProposals: [],
      memoryProposals: [
        escalationProposal({ sessionId: 'sess-a', bullet: CONFIDENTIAL_RULE, sourceQuote: CONFIDENTIAL_RULE }),
        escalationProposal({ sessionId: 'sess-b', bullet: CONFIDENTIAL_RULE_B, sourceQuote: CONFIDENTIAL_RULE_B }),
      ],
      telemetry: EMPTY_TEL,
    }).filter(p => p.origin === 'sleep-escalation')
    const fromExtra = runSleepSynthesis({
      nowIso: '2026-12-21T00:00:00.000Z',
      existingSkills: [],
      existingProposals: [],
      memoryProposals: [],
      extraCorrections: [
        { sessionId: 'sess-a', scope: 'shared', text: CONFIDENTIAL_RULE, confidentialContext: true },
        { sessionId: 'sess-b', scope: 'shared', text: CONFIDENTIAL_RULE_B, confidentialContext: true },
      ],
      telemetry: EMPTY_TEL,
    }).filter(p => p.origin === 'sleep-escalation')
    expect(fromProposals).toHaveLength(0)
    expect(fromExtra).toHaveLength(0)

    // Control: the identical rule WITHOUT the confidential flag still escalates.
    const control = runSleepSynthesis({
      nowIso: '2026-12-21T00:00:00.000Z',
      existingSkills: [],
      existingProposals: [],
      memoryProposals: [
        escalationProposal({ sessionId: 'sess-a', bullet: CONFIDENTIAL_RULE, sourceQuote: CONFIDENTIAL_RULE, confidentialContext: false }),
        escalationProposal({ sessionId: 'sess-b', bullet: CONFIDENTIAL_RULE_B, sourceQuote: CONFIDENTIAL_RULE_B, confidentialContext: false }),
      ],
      telemetry: EMPTY_TEL,
    }).filter(p => p.origin === 'sleep-escalation')
    expect(control).toHaveLength(1)
    expect(control[0]?.targetScope).toBe('shared')
  })

  it('timing: a confidential proposal stays suppressed before and after apply while a clean applied pair still escalates', () => {
    const pending = [
      escalationProposal({ sessionId: 'sess-a', status: 'pending' }),
      escalationProposal({ sessionId: 'sess-b', status: 'pending', bullet: CONFIDENTIAL_RULE_B, sourceQuote: CONFIDENTIAL_RULE_B }),
    ]
    const applied = pending.map(p => ({ ...p, status: 'applied' as const }))
    const input = { nowIso: '2026-12-21T00:00:00.000Z', existingSkills: [], existingProposals: [], telemetry: EMPTY_TEL }
    expect(runSleepSynthesis({ ...input, memoryProposals: pending }).filter(p => p.origin === 'sleep-escalation')).toHaveLength(0)
    expect(runSleepSynthesis({ ...input, memoryProposals: applied }).filter(p => p.origin === 'sleep-escalation')).toHaveLength(0)

    const cleanApplied = [
      escalationProposal({ sessionId: 'sess-a', confidentialContext: false }),
      escalationProposal({ sessionId: 'sess-b', confidentialContext: false, bullet: CONFIDENTIAL_RULE_B, sourceQuote: CONFIDENTIAL_RULE_B }),
    ]
    expect(runSleepSynthesis({ ...input, memoryProposals: cleanApplied }).filter(p => p.origin === 'sleep-escalation')).toHaveLength(1)
  })
})

describe('Round-4 R5 core: proposal save trim protects pending (BUG-812)', () => {
  it('value: 401 pending memory proposals all survive saveMemoryProposals', () => {
    const dir = tempDir('r5-812-mem-')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const pending = Array.from({ length: 401 }, (_, i) => createMemoryProposal({
      targetFile: 'USER.md',
      bullet: `**待裁决规则_${i}**：编号 ${i} 的待决记忆`,
      origin: 'user-explicit',
      untrustedContext: false,
      attention: 'decision',
      status: 'pending',
      sessionId: `sess-${i}`,
    }))
    saveMemoryProposals(dir, pending)
    const after = loadMemoryProposals(dir)
    expect(after.kind).toBe('ok')
    if (after.kind !== 'ok') return
    expect(after.value).toHaveLength(401)
    expect(after.value[0]?.id).toBe(pending[0]?.id)
    expect(after.value.some(p => p.id === pending[0]?.id)).toBe(true)
  })

  it('value: 201 pending growth proposals all survive saveGrowthProposals', () => {
    const dir = tempDir('r5-812-growth-')
    const pending: GrowthProposalRecord[] = Array.from({ length: 201 }, (_, i) => ({
      id: `gp-${i}`,
      kind: 'skill',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: '2026-12-21T00:00:00.000Z',
      targetScope: 'shared',
      title: `待决打法 ${i}`,
      summary: 'x',
      untrustedContext: false,
    }))
    saveGrowthProposals(dir, pending)
    const afterRes = loadGrowthProposals(dir)
    expect(afterRes.kind).toBe('ok')
    const after = afterRes.kind === 'ok' ? afterRes.value : []
    expect(after).toHaveLength(201)
    expect(after[0]?.id).toBe('gp-0')
  })

  it('representation: trim still caps only non-protected history while pending records are retained', () => {
    const dir = tempDir('r5-812-mixed-')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const pending = Array.from({ length: 2 }, (_, i) => createMemoryProposal({
      targetFile: 'USER.md',
      bullet: `**待裁决规则_${i}**：编号 ${i} 的待决记忆`,
      origin: 'user-explicit',
      untrustedContext: false,
      attention: 'decision',
      status: 'pending',
      sessionId: `sess-p-${i}`,
    }))
    const dismissed = Array.from({ length: 100 }, (_, i) => createMemoryProposal({
      targetFile: 'USER.md',
      bullet: `**已忽略规则_${i}**：编号 ${i}`,
      origin: 'user-explicit',
      untrustedContext: false,
      attention: 'decision',
      status: 'dismissed',
      sessionId: `sess-d-${i}`,
    }))
    saveMemoryProposals(dir, [...pending, ...dismissed])
    const after = loadMemoryProposals(dir)
    expect(after.kind).toBe('ok')
    if (after.kind !== 'ok') return
    expect(after.value).toHaveLength(2 + 40)
    expect(after.value.filter(p => p.status === 'pending')).toHaveLength(2)

    const growthPending: GrowthProposalRecord[] = Array.from({ length: 2 }, (_, i) => ({
      id: `gp-p-${i}`, kind: 'skill', origin: 'user-explicit', status: 'pending',
      createdAt: '2026-12-21T00:00:00.000Z', targetScope: 'shared', title: `待决 ${i}`, summary: 'x', untrustedContext: false,
    }))
    const growthDismissed: GrowthProposalRecord[] = Array.from({ length: 100 }, (_, i) => ({
      id: `gp-d-${i}`, kind: 'skill', origin: 'user-explicit', status: 'dismissed',
      createdAt: '2026-12-21T00:00:00.000Z', targetScope: 'shared', title: `已忽略 ${i}`, summary: 'x', untrustedContext: false,
    }))
    saveGrowthProposals(dir, [...growthPending, ...growthDismissed])
    const growthAfterRes = loadGrowthProposals(dir)
    expect(growthAfterRes.kind).toBe('ok')
    const growthAfter = growthAfterRes.kind === 'ok' ? growthAfterRes.value : []
    expect(growthAfter).toHaveLength(2 + 60)
    expect(growthAfter.filter(p => p.status === 'pending')).toHaveLength(2)
  })

  it('timing: repeated save/load cycles never lose the oldest pending record', () => {
    const dir = tempDir('r5-812-cycles-')
    mkdirSync(join(dir, 'shared'), { recursive: true })
    const pending = Array.from({ length: 401 }, (_, i) => createMemoryProposal({
      targetFile: 'USER.md',
      bullet: `**待裁决规则_${i}**：编号 ${i} 的待决记忆`,
      origin: 'user-explicit',
      untrustedContext: false,
      attention: 'decision',
      status: 'pending',
      sessionId: `sess-${i}`,
    }))
    saveMemoryProposals(dir, pending)
    const first = loadMemoryProposals(dir)
    expect(first.kind).toBe('ok')
    if (first.kind !== 'ok') return
    saveMemoryProposals(dir, first.value)
    const second = loadMemoryProposals(dir)
    expect(second.kind).toBe('ok')
    if (second.kind !== 'ok') return
    expect(second.value).toHaveLength(401)
    expect(second.value[0]?.id).toBe(pending[0]?.id)
  })
})
