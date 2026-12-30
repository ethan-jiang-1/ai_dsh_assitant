/**
 * Wave 3 T8 + T9 regression matrix: memory taint preservation, confidential conflicts, conflict
 * freezing, pure-deletion undo anchors, skill drift, boot recovery, DREAM atomic ordering /
 * retention, and bounded telemetry.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyFailureModePatch,
  applyInverseLinePatch,
  applySkillProposalOnDisk,
  computeLinePatch,
  createMemoryProposal,
  detectCrossSeatAlignmentIssues,
  lintSkillProposal,
  loadConflicts,
  loadDreamRun,
  loadDreamSuppressions,
  loadGrowthTelemetry,
  loadMemoryProposals,
  parseAndApplyConsolidation,
  pruneDreamRetention,
  pruneLearnedSkillOnDisk,
  rebuildDreamStateFromDisk,
  recordGrowthHit,
  recordGrowthHits,
  revertSkillProposalOnDisk,
  saveConflicts,
  saveDreamRun,
  saveGrowthProposals,
  saveMemoryApply,
  saveMemoryProposals,
  sha256TextHex,
  writeDreamSnapshot,
  type DreamRunRecord,
  type GrowthProposalRecord,
  type MemoryApplyRecord,
  type MemoryProposalRecord,
  type RuleGrowthProposalRecord,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { handleConflict } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { MemoryWriteFacade } from '../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { postMemoryItem } from './helpers/route-test-calls.ts'

const activeHarnesses: RealCabinetHarness[] = []
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function validRun(runId: string, overrides: Partial<DreamRunRecord> = {}): DreamRunRecord {
  return {
    version: 1,
    runId,
    trigger: 'manual',
    status: 'completed',
    stage: 'done',
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:01:00.000Z',
    completedAt: '2026-12-20T00:01:00.000Z',
    attempts: { model: 1, restart: 0 },
    lease: { owner: 'owner-1', generation: 1, expiresAt: '2026-12-20T01:00:00.000Z' },
    sourceFingerprint: 'fp-1',
    ...overrides,
  }
}

describe('Wave 3 T8.3: consolidation conflict freezing', () => {
  it('freezes delete as a [delete] conflict and blocks the [delete, append] overwrite bypass', () => {
    const current = '# P\n- **口径**：旧规则 A\n- 其他\n'
    const deleted = parseAndApplyConsolidation({
      rawOutput: JSON.stringify({ operations: [{ op: 'delete', targetText: '**口径**：旧规则 A', importance: 3 }] }),
      currentMemory: current,
      untrustedInput: false,
      targetFile: 'USER.md',
      sessionId: 's-del',
    })
    expect(deleted.nextMemory).toBe(current)
    expect(deleted.appliedCount).toBe(0)
    expect(deleted.newConflicts).toHaveLength(1)
    expect(deleted.newConflicts[0]?.existingClaim).toBe('**口径**：旧规则 A')
    expect(deleted.newConflicts[0]?.proposedClaim).toBe('[delete] **口径**：旧规则 A')

    const bypass = parseAndApplyConsolidation({
      rawOutput: JSON.stringify({
        operations: [
          { op: 'delete', targetText: '- **口径**：旧规则 A', importance: 3 },
          { op: 'append', text: '**口径**：新规则 B', importance: 3 },
        ],
      }),
      currentMemory: current,
      untrustedInput: false,
      targetFile: 'USER.md',
      sessionId: 's-bypass',
    })
    expect(bypass.nextMemory).toBe(current)
    expect(bypass.appliedCount).toBe(0)
    expect(bypass.newConflicts).toHaveLength(2)
    expect(bypass.newConflicts.some(c => c.proposedClaim === '**口径**：新规则 B')).toBe(true)
  })

  it('untrusted rounds only freeze contradicts claims that really exist on disk', () => {
    const current = '- **口径**：旧规则 A\n'
    const fabricated = parseAndApplyConsolidation({
      rawOutput: JSON.stringify({
        operations: [{ op: 'append', text: '**口径**：新规则 B', importance: 2, contradicts: '**口径**：不存在的规则' }],
      }),
      currentMemory: current,
      untrustedInput: true,
      targetFile: 'USER.md',
      sessionId: 's-fake',
    })
    expect(fabricated.nextMemory).toBe(current)
    expect(fabricated.newConflicts).toHaveLength(0)
    expect(fabricated.pendingDrafts).toHaveLength(1)
    expect(fabricated.pendingDrafts[0]?.importance).toBeLessThanOrEqual(2)

    const verified = parseAndApplyConsolidation({
      rawOutput: JSON.stringify({
        operations: [{ op: 'append', text: '**口径**：新规则 B', importance: 5, contradicts: '**口径**：旧规则 A' }],
      }),
      currentMemory: current,
      untrustedInput: true,
      targetFile: 'USER.md',
      sessionId: 's-real',
    })
    expect(verified.newConflicts).toHaveLength(1)
    expect(verified.newConflicts[0]?.untrusted).toBe(true)
    expect(verified.newConflicts[0]?.existingClaim).toBe('**口径**：旧规则 A')
  })
})

describe('Wave 3 T8.4: pure-deletion undo anchors', () => {
  it('restores EOF/BOF deletions after a top-of-file edit, reports noop when restored, and escalates lost anchors', () => {
    const beforeEof = '# P\n- keep A\n- tail rule\n'
    const afterEof = '# P\n- keep A\n'
    const eofPatch = computeLinePatch(beforeEof, afterEof)
    const shifted = '# New top\n# P\n- keep A\n'
    const restoredEof = applyInverseLinePatch(shifted, eofPatch, 'USER.md')
    expect(restoredEof.ok).toBe(true)
    if (restoredEof.ok) {
      expect(restoredEof.nextText).toBe('# New top\n# P\n- keep A\n- tail rule\n')
      const again = applyInverseLinePatch(restoredEof.nextText, eofPatch, 'USER.md')
      expect(again.ok).toBe(false)
      if (!again.ok) expect(again.reason).toBe('noop')
    }
    const driftedEof = applyInverseLinePatch('# New top\n# P\n- keep A edited\n', eofPatch, 'USER.md')
    expect(driftedEof.ok).toBe(false)
    if (!driftedEof.ok) expect(driftedEof.reason).toBe('target_line_modified')

    const beforeBof = '- first rule\n# P\n- keep A\n'
    const afterBof = '# P\n- keep A\n'
    const bofPatch = computeLinePatch(beforeBof, afterBof)
    const restoredBof = applyInverseLinePatch('- prepended\n# P\n- keep A\n', bofPatch, 'USER.md')
    expect(restoredBof.ok).toBe(true)
    if (restoredBof.ok) {
      expect(restoredBof.nextText).toBe('- prepended\n- first rule\n# P\n- keep A\n')
      const again = applyInverseLinePatch(restoredBof.nextText, bofPatch, 'USER.md')
      expect(again.ok).toBe(false)
      if (!again.ok) expect(again.reason).toBe('noop')
    }
    const lostAnchor = applyInverseLinePatch('- prepended\n- keep A\n', bofPatch, 'USER.md')
    expect(lostAnchor.ok).toBe(false)
    if (!lostAnchor.ok) expect(lostAnchor.reason).toBe('target_line_modified')
  })
})

describe('Wave 3 T8.5 / T9.1: skill lint caps and drift checks', () => {
  it('enforces body/description/title/failure-mode caps', () => {
    const base = { name: 'ok-slug', title: 'T', description: 'Use when testing.', body: '1. step.', untrustedContext: false }
    expect(lintSkillProposal({ ...base, body: 'a'.repeat(8_001) }).ok).toBe(false)
    expect(lintSkillProposal({ ...base, description: 'a'.repeat(301) }).ok).toBe(false)
    expect(lintSkillProposal({ ...base, title: 't'.repeat(81) }).ok).toBe(false)
    expect(lintSkillProposal({ ...base, failureMode: 'f'.repeat(601) }).ok).toBe(false)
    expect(lintSkillProposal({ ...base, body: 'a'.repeat(8_000), description: 'a'.repeat(300), title: 't'.repeat(80) }).ok).toBe(true)
    expect(applyFailureModePatch('---\nname: s\ndescription: d\n---\n\n# S\n', 'x'.repeat(601)).ok).toBe(false)
  })

  it('refuses skill revert and prune when SKILL.md drifted', () => {
    const root = makeTempDir('wave3-skill-drift-')
    const proposal: GrowthProposalRecord = {
      id: 'gp-drift-1',
      kind: 'skill',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: new Date().toISOString(),
      targetScope: 'shared',
      title: 'Drift Skill',
      summary: 's',
      untrustedContext: false,
      skillSlug: 'drift-skill',
      skillDescription: 'Use when testing drift.',
      skillBody: '1. step.',
    }
    const applied = applySkillProposalOnDisk(root, proposal)
    expect(applied.ok).toBe(true)
    if (!applied.ok) return
    const skillPath = join(root, 'skills', 'drift-skill', 'SKILL.md')
    const written = readFileSync(skillPath, 'utf8')
    writeFileSync(skillPath, `${written}\n## Manual Edit\n`, 'utf8')
    const drifted = revertSkillProposalOnDisk(root, applied.record)
    expect(drifted.ok).toBe(false)
    expect(readFileSync(skillPath, 'utf8')).toContain('Manual Edit')
    writeFileSync(skillPath, written, 'utf8')
    const reverted = revertSkillProposalOnDisk(root, applied.record)
    expect(reverted.ok).toBe(true)

    const oldPath = join(root, 'skills', 'old-skill', 'SKILL.md')
    mkdirSync(join(root, 'skills', 'old-skill'), { recursive: true })
    const oldContent = '---\nname: old-skill\ndescription: Old.\n---\n\n# Old\n'
    writeFileSync(oldPath, oldContent, 'utf8')
    const prune: GrowthProposalRecord = {
      id: 'gp-prune-drift',
      kind: 'prune',
      origin: 'sleep-prune',
      status: 'pending',
      createdAt: new Date().toISOString(),
      targetScope: 'shared',
      title: 'Old Skill',
      summary: 'stale',
      untrustedContext: false,
      skillSlug: 'old-skill',
      targetFile: 'skills/old-skill/SKILL.md',
      expectedSha256: sha256Hex(oldContent),
    }
    writeFileSync(oldPath, `${oldContent}\n- manual edit\n`, 'utf8')
    const blocked = pruneLearnedSkillOnDisk(root, prune)
    expect(blocked.ok).toBe(false)
    writeFileSync(oldPath, oldContent, 'utf8')
    const pruned = pruneLearnedSkillOnDisk(root, prune)
    expect(pruned.ok).toBe(true)
    if (pruned.ok) {
      const restored = revertSkillProposalOnDisk(root, pruned.record)
      expect(restored.ok).toBe(true)
      expect(readFileSync(oldPath, 'utf8')).toBe(oldContent)
    }
  })
})

describe('Wave 3 T9.2 / T9.3: DREAM schema guards and bounded telemetry', () => {
  it('rejects non-finite lease expiry, does not bind interrupted runs, and prunes interrupted runs without staging', () => {
    const badDir = makeTempDir('wave3-dream-lease-')
    const runsDir = join(badDir, 'shared', 'dream', 'runs')
    mkdirSync(runsDir, { recursive: true })
    const bad = validRun('drm-bad-lease', {
      lease: { owner: 'o', generation: 1, expiresAt: 'not-a-timestamp' },
    })
    writeFileSync(join(runsDir, 'drm-bad-lease.json'), JSON.stringify(bad), 'utf8')
    expect(loadDreamRun(badDir, 'drm-bad-lease').kind).toBe('corrupt')

    const rebuildDir = makeTempDir('wave3-dream-rebuild-')
    saveDreamRun(rebuildDir, validRun('drm-interrupted', {
      status: 'interrupted',
      stage: 'publish',
      lease: { owner: 'o', generation: 2, expiresAt: '2026-12-20T01:00:00.000Z' },
    }))
    const rebuilt = rebuildDreamStateFromDisk(rebuildDir, '2026-12-30T00:00:00.000Z')
    expect(rebuilt.activeRunId).toBeUndefined()

    const pruneDir = makeTempDir('wave3-dream-prune-')
    for (let i = 0; i < 20; i += 1) {
      saveDreamRun(pruneDir, validRun(`drm-done-${String(i)}`, {
        createdAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
        updatedAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:01:00.000Z`,
        completedAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:01:00.000Z`,
      }))
    }
    saveDreamRun(pruneDir, validRun('drm-dead-interrupted', {
      status: 'interrupted',
      stage: 'publish',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }))
    pruneDreamRetention(pruneDir, '2026-12-30T00:00:00.000Z')
    expect(loadDreamRun(pruneDir, 'drm-dead-interrupted').kind).toBe('absent')
  })

  it('marks cross-seat claims from cabinet-external seats untrusted and bounds telemetry counters', () => {
    const align = detectCrossSeatAlignmentIssues([
      { seatId: 'general', displayName: 'General', preset: 'cabinet-general', clearance: 'internal', memoryMarkdown: '- 2026年Q1毛利率: 28%\n' },
      { seatId: 'research', displayName: 'Research', preset: 'cabinet-external', clearance: 'internal', memoryMarkdown: '- 2026年Q1毛利率: 32%\n' },
    ], [], '2026-12-30T00:00:00.000Z')
    expect(align).toHaveLength(1)
    expect(align[0]?.untrustedContext).toBe(true)

    const dir = makeTempDir('wave3-telemetry-')
    for (let i = 0; i < 300; i += 1) {
      recordGrowthHit(dir, 'skills', `skill-${String(i)}`, '2026-12-30T00:00:00.000Z')
    }
    const loaded = loadGrowthTelemetry(dir)
    expect(Object.keys(loaded.skills)).toHaveLength(256)
    expect(loaded.skills['skill-0']).toBeUndefined()
    expect(loaded.skills['skill-299']?.hits).toBe(1)

    recordGrowthHit(dir, 'skills', 'k'.repeat(200), '2026-12-30T00:01:00.000Z')
    expect(Object.keys(loadGrowthTelemetry(dir).skills).some(key => key.length === 160)).toBe(true)

    recordGrowthHits(dir, 'knowledge', ['doc-a', 'doc-b', 'doc-a'], '2026-12-30T00:02:00.000Z')
    const afterHits = loadGrowthTelemetry(dir).knowledge
    expect(afterHits['doc-a']?.hits).toBe(2)
    expect(afterHits['doc-b']?.hits).toBe(1)
  })
})

describe('Wave 3 T8.1 / T8.2 / T8.6 / T8.7 / T9.1 / T9.2 host invariants', () => {
  it('memory-item edit keeps prior taint/provenance and confidential conflicts need confirmConfidential', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(h)
    await h.ctx.cabinetMemoryWrites!.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# P\n- **称呼偏好**：叫我陈总\n', 'utf8')
    const prior = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**称呼偏好**：叫我陈总',
      origin: 'user-explicit',
      untrustedContext: true,
      confidentialContext: true,
      status: 'applied',
      sessionId: 's-tainted',
      sourceKind: 'user_chat',
      sourceQuote: '机密原话',
      synthesis: '机密引申',
    })
    saveMemoryProposals(h.dataDir, [prior])

    const edit = await postMemoryItem(h, {
      action: 'edit',
      targetFile: 'USER.md',
      targetLine: '- **称呼偏好**：叫我陈总',
      bullet: '**称呼偏好**：请直接叫我老陈',
    })
    expect(edit.status).toBe(200)
    const editJson = edit.json as { readonly memoryProposalHistory?: readonly MemoryProposalRecord[] }
    const edited = editJson.memoryProposalHistory?.find(p => p.bullet.includes('请直接叫我老陈'))
    expect(edited?.confidentialContext).toBe(true)
    expect(edited?.untrustedContext).toBe(true)
    expect(edited?.sourceQuote).toBe('机密原话')
    expect(edited?.synthesis).toBe('机密引申')

    const conflict = {
      id: 'cfl-conf-1',
      targetFile: 'USER.md',
      existingClaim: '**称呼偏好**：请直接叫我老陈',
      proposedClaim: '**称呼偏好**：叫我老陈先生',
      sourceSessionId: 's-tainted',
      untrusted: false,
      confidential: true,
      detectedAt: '2026-12-30T00:00:00.000Z',
      status: 'pending' as const,
    }
    saveConflicts(h.dataDir, [conflict])
    const postConflict = (body: unknown) => handleConflict(h.ctx, h.host, new Request('http://local/api/cabinet.conflict', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
    const blocked = await postConflict({ id: conflict.id, resolution: 'accept_proposed' })
    expect(blocked.status).toBe(409)
    expect((await blocked.json() as { readonly errorCode?: string }).errorCode).toBe('confirm_confidential_required')
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('请直接叫我老陈')

    const accepted = await postConflict({ id: conflict.id, resolution: 'accept_proposed', confirmConfidential: true })
    expect(accepted.status).toBe(200)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('叫我老陈先生')

    // T8.1 regression: accepted-conflict lines have no MemoryProposalRecord; editing one must still
    // inherit the conflict's confidential taint instead of laundering it into a clean proposal.
    const editAccepted = await postMemoryItem(h, {
      action: 'edit',
      targetFile: 'USER.md',
      targetLine: '- **称呼偏好**：叫我老陈先生',
      bullet: '**称呼偏好**：叫我老王先生',
    })
    expect(editAccepted.status).toBe(200)
    const editAcceptedJson = editAccepted.json as { readonly memoryProposalHistory?: readonly MemoryProposalRecord[] }
    const editedAccepted = editAcceptedJson.memoryProposalHistory?.find(p => p.bullet.includes('叫我老王先生'))
    expect(editedAccepted?.confidentialContext).toBe(true)
  })

  it('boot recovery finalizes committed applies whose linked proposal/conflict is still pending', async () => {
    const h = await createRealCabinetHarness({})
    activeHarnesses.push(h)
    await h.ctx.cabinetMemoryWrites!.whenReady()
    const before = '# P\n- old\n'
    const after = '# P\n- old\n- new bullet\n'
    writeFileSync(join(h.dataDir, 'USER.md'), after, 'utf8')
    const snap = writeDreamSnapshot(h.dataDir, before)
    const apply: MemoryApplyRecord = {
      version: 1,
      opId: 'op-recover-committed',
      proposalId: 'mp-recover-pending',
      conflictId: 'cfl-recover-pending',
      sourceKind: 'dream_apply',
      targetFile: 'USER.md',
      status: 'committed',
      beforeHash: sha256TextHex(before),
      afterHash: sha256TextHex(after),
      beforeSnapshot: snap.relPath,
      linePatch: computeLinePatch(before, after),
      createdAt: '2026-12-30T00:00:00.000Z',
      updatedAt: '2026-12-30T00:00:00.000Z',
    }
    saveMemoryApply(h.dataDir, apply)
    const pendingProposal = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: 'new bullet',
      origin: 'reflection',
      untrustedContext: false,
      status: 'pending',
      sessionId: 's-recover',
    })
    saveMemoryProposals(h.dataDir, [{ ...pendingProposal, id: 'mp-recover-pending' }])
    saveConflicts(h.dataDir, [{
      id: 'cfl-recover-pending',
      targetFile: 'USER.md',
      existingClaim: 'old',
      proposedClaim: 'new bullet',
      sourceSessionId: 's-recover',
      untrusted: false,
      detectedAt: '2026-12-30T00:00:00.000Z',
      status: 'pending',
    }])

    const facade = new MemoryWriteFacade(h.host)
    await facade.whenReady()
    const props = loadMemoryProposals(h.dataDir)
    expect(props.kind === 'ok' && props.value.find(p => p.id === 'mp-recover-pending')?.status).toBe('applied')
    const conflicts = loadConflicts(h.dataDir)
    expect(conflicts.kind === 'ok' && conflicts.value.find(c => c.id === 'cfl-recover-pending')?.status).toBe('accept_proposed')
  })

  it('propose_skill rejects bundled collisions / cross-tier requests and keeps preset taint', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(h)
    const growth = h.ctx.cabinetGrowth!
    const manifest = h.host.getManifest()
    const primary = manifest.seats.find(s => s.primary)!
    const external = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const sealed = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const bundled = growth.listCabinetSkills().find(skill => skill.scope === 'bundled')!
    const base = {
      callerSeat: primary,
      title: 'Guard Test',
      description: 'Use when testing propose_skill guards.',
      body: '1. Step.',
    }
    expect((await growth.proposeSkill({ ...base, slug: bundled.slug })).ok).toBe(false)
    expect((await growth.proposeSkill({ ...base, slug: 'bad-scope', scope: 'bogus' })).ok).toBe(false)
    expect((await growth.proposeSkill({ ...base, slug: 'bad-target', targetSeatId: 'no-such-seat' })).ok).toBe(false)

    const externalProposal = await growth.proposeSkill({
      ...base,
      callerSeat: external,
      slug: 'external-guard-test',
    })
    expect(externalProposal.ok).toBe(true)
    if (externalProposal.ok) {
      expect(externalProposal.proposal.targetScope).toBe(external.id)
      expect(externalProposal.proposal.untrustedContext).toBe(true)
    }
    const sealedProposal = await growth.proposeSkill({
      ...base,
      callerSeat: sealed,
      slug: 'sealed-guard-test',
    })
    expect(sealedProposal.ok).toBe(true)
    if (sealedProposal.ok) {
      expect(sealedProposal.proposal.targetScope).toBe(sealed.id)
      expect(sealedProposal.proposal.confidentialContext).toBe(true)
    }
  })

  it('routes rule proposals through the facade, rejects conflicts, and records DREAM suppression on dismiss/revert', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(h)
    await h.ctx.cabinetMemoryWrites!.whenReady()
    const growth = h.ctx.cabinetGrowth!
    const ruleBase = {
      kind: 'rule' as const,
      origin: 'sleep-align' as const,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
      targetScope: 'shared',
      title: '跨席口径对齐',
      summary: 's',
      untrustedContext: false,
      targetFile: 'shared/MEMORY.md',
    }
    writeFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), '# Shared\n- **口径**：28%\n', 'utf8')
    const conflictProposal: RuleGrowthProposalRecord = {
      ...ruleBase,
      id: 'gp-rule-conflict',
      lineText: '**口径**：32%',
    }
    saveGrowthProposals(h.dataDir, [conflictProposal])
    const conflictRes = await growth.resolveProposal(conflictProposal.id, 'confirm')
    expect(conflictRes.ok).toBe(false)
    expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toContain('**口径**：28%')

    const ruleProposal: RuleGrowthProposalRecord = {
      ...ruleBase,
      id: 'gp-rule-ok',
      title: '新增对齐口径',
      lineText: 'RULE_ALIGN_BULLET_2026',
    }
    const dismissProposal: RuleGrowthProposalRecord = {
      ...ruleBase,
      id: 'gp-rule-dream-dismiss',
      title: 'DREAM 规则',
      lineText: 'RULE_DISMISS_2026',
      dreamRunId: 'drm-test-run',
      opKey: 'dk-rule-dismiss-1',
    }
    const dreamRule: RuleGrowthProposalRecord = {
      ...ruleBase,
      id: 'gp-rule-dream-revert',
      title: 'DREAM 规则二',
      lineText: 'RULE_DREAM_REVERT_2026',
      dreamRunId: 'drm-test-run',
      opKey: 'dk-rule-revert-1',
    }
    saveGrowthProposals(h.dataDir, [ruleProposal, dismissProposal, dreamRule])

    const confirmed = await growth.resolveProposal(ruleProposal.id, 'confirm')
    expect(confirmed.ok).toBe(true)
    const applies = h.ctx.cabinetMemoryWrites!.listAllApplies()
    expect(applies.some(a => a.sourceKind === 'manual_edit' && a.targetFile === 'shared/MEMORY.md'
      && a.summary?.includes('RULE_ALIGN_BULLET_2026') === true)).toBe(true)
    expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).toContain('RULE_ALIGN_BULLET_2026')

    const reverted = await growth.resolveProposal(ruleProposal.id, 'revert')
    expect(reverted.ok).toBe(true)
    expect(readFileSync(join(h.dataDir, 'shared', 'MEMORY.md'), 'utf8')).not.toContain('RULE_ALIGN_BULLET_2026')

    await growth.resolveProposal(dismissProposal.id, 'dismiss')
    const dreamRevertConfirm = await growth.resolveProposal(dreamRule.id, 'confirm')
    expect(dreamRevertConfirm.ok).toBe(true)
    const dreamRevert = await growth.resolveProposal(dreamRule.id, 'revert')
    expect(dreamRevert.ok).toBe(true)
    const sup = loadDreamSuppressions(h.dataDir)
    const suppressedKeys = sup.kind === 'ok' ? sup.value.map(e => e.opKey) : []
    expect(suppressedKeys).toContain('dk-rule-dismiss-1')
    expect(suppressedKeys).toContain('dk-rule-revert-1')

    // dismissRunProposals must fail closed on a corrupt growth ledger instead of reporting success.
    writeFileSync(join(h.dataDir, 'shared', 'growth-proposals.json'), '{broken', 'utf8')
    const dream = h.ctx.get('cabinetDream')
    expect(dream).toBeDefined()
    if (dream === undefined) return
    await expect(dream.dismissRunProposals('drm-test-run')).rejects.toThrow(/growth-proposals\.json/)
  })
})
