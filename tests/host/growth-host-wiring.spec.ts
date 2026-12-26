/**
 * V6 Slice 1 real-stack host wiring tests (`BUG-442`, `BUG-444`, P1-1):
 * - BUG-442: live session hot-reload via `host.invalidateSkillCatalog()` for seat-private
 *   `advisors/<id>/skills/` & shared `<dataDir>/skills/`; invalid Chinese `name` skipped without
 *   crashing seat catalog; `<dataDir>/skills/` enforces `tiers` / `requires-tools` / `seats`.
 * - BUG-444: V5 pre-bound specialist subagent (`origin === 'subagent'` with `subagentSeatBinding`)
 *   receives subsequent B8 deltas without duplicating pre-birth revisions, while anonymous subagents
 *   stay excluded from `bindPreStepDelta`.
 * - P1-1: reading an uncurated `<dshHome>/attachments/` or `<deskDir>/inbox/` file marks
 *   `untrustedInput = true` so subsequent `remember_preference` queues `pending` instead of silently
 *   mutating `USER.md`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe('V6 Slice 1 host wiring on the real stack', () => {
  it('hot-reloads new seat-private and shared skills on a live session, isolates invalid SKILL_NAME, and enforces tiers on <dataDir>/skills (BUG-442)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!
    const agent = await harness.createAgent({
      sessionId: 'v6-skill-hot-reload',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      seatId: primarySeat.id,
    })
    const beforeNames = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: agent })).map(s => s.name)
    expect(beforeNames).toContain('workspace-discovery')
    expect(beforeNames).not.toContain('live-hot-skill')

    const seatSkillsDir = join(harness.dataDir, 'advisors', primarySeat.id, 'skills')
    const sharedSkillsDir = join(harness.dataDir, 'skills')
    mkdirSync(join(seatSkillsDir, 'live-hot-skill'), { recursive: true })
    writeFileSync(
      join(seatSkillsDir, 'live-hot-skill', 'SKILL.md'),
      '---\nname: live-hot-skill\ndescription: Hot reloaded seat playbook.\nmetadata:\n  title: 热生效打法\n---\n# Steps\n1. Check cashflow first.\n',
      'utf8',
    )
    mkdirSync(join(seatSkillsDir, 'broken-zh'), { recursive: true })
    writeFileSync(
      join(seatSkillsDir, 'broken-zh', 'SKILL.md'),
      '---\nname: 非法中文技能\ndescription: Must be skipped safely.\n---\nbody\n',
      'utf8',
    )
    mkdirSync(join(sharedSkillsDir, 'external-only-skill'), { recursive: true })
    writeFileSync(
      join(sharedSkillsDir, 'external-only-skill', 'SKILL.md'),
      '---\nname: external-only-skill\ndescription: External only.\nmetadata:\n  tiers:\n    - cabinet-external\n---\nbody\n',
      'utf8',
    )
    mkdirSync(join(sharedSkillsDir, 'shared-general-skill'), { recursive: true })
    writeFileSync(
      join(sharedSkillsDir, 'shared-general-skill', 'SKILL.md'),
      '---\nname: shared-general-skill\ndescription: Shared general skill.\nmetadata:\n  tiers:\n    - cabinet-general\n---\nbody\n',
      'utf8',
    )

    harness.host.invalidateSkillCatalog(primarySeat.id)

    const afterNames = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: agent })).map(s => s.name)
    expect(afterNames).toContain('workspace-discovery')
    expect(afterNames).toContain('live-hot-skill')
    expect(afterNames).toContain('shared-general-skill')
    expect(afterNames).not.toContain('external-only-skill')
  })

  it('delivers subsequent B8 memory deltas to V5 pre-bound specialist subagents without duplicating pre-birth deltas, while skipping anonymous subagents (BUG-444)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    // Pre-birth memory change: must NOT be duplicated on Turn 1 of a newly spawned specialist subagent.
    harness.host.recordMemoryChange('Pre-birth standing preference')

    const specialistSeat = harness.host.getManifest().seats.find(s => s.primary !== true)!
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!
    const primaryAgent = await harness.createAgent({
      sessionId: 'v6-b8-parent',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      seatId: primarySeat.id,
    })

    // Pre-bind V5 specialist subagent session BEFORE agent/created fires (matches `dispatch-coordinator.ts`).
    const boundSid = 'v6-b8-bound-specialist'
    harness.host.bindSubagentSeat(boundSid, specialistSeat.id)
    const boundAgent = await harness.createAgent({
      sessionId: boundSid,
      cwd: harness.deskDir,
      presetId: specialistSeat.preset,
      meta: { origin: 'subagent', parentSessionId: primaryAgent.id },
    })

    // Turn 1: pre-birth delta must NOT be injected because baseline rev was initialized on bind.
    const replay1 = harness.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('First specialist answer') }],
    })
    boundAgent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Initial analysis' }],
      source: { kind: 'user' },
    }))
    await boundAgent.whenIdle()
    replay1.assertConsumed()
    replay1.dispose()

    const afterTurn1Notices = boundAgent.session.ownEvents().filter(
      ev => ev.type === 'user/message' && (ev.data.source as { kind?: string })?.kind === '系统通知',
    )
    expect(afterTurn1Notices.length).toBe(0)

    // Record a NEW memory change after Turn 1 -> Turn 2 on the same V5 specialist subagent MUST receive B8 delta!
    harness.host.recordMemoryChange('Post-turn-1 margin rule: exclude one-off subsidies')
    const replay2 = harness.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('Updated specialist answer') }],
    })
    boundAgent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Follow-up check' }],
      source: { kind: 'user' },
    }))
    await boundAgent.whenIdle()
    replay2.assertConsumed()
    replay2.dispose()

    const afterTurn2Notices = boundAgent.session.ownEvents().filter(
      ev => ev.type === 'user/message' && (ev.data.source as { kind?: string })?.kind === '系统通知',
    )
    expect(afterTurn2Notices.length).toBe(1)
    expect(JSON.stringify(afterTurn2Notices[0]!.data)).toContain('exclude one-off subsidies')

    // Complementary negative control: anonymous subagent (no subagentSeatBinding) must stay excluded.
    const anonAgent = await harness.createAgent({
      sessionId: 'v6-b8-anon-subagent',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      meta: { origin: 'subagent', parentSessionId: primaryAgent.id },
    })
    harness.host.recordMemoryChange('Should not reach anonymous subagent')
    const replay3 = harness.installReplay({
      entries: [{ kind: 'chunks', chunks: textStreamChunks('Anon answer') }],
    })
    anonAgent.followup(createUserMessage({
      content: [{ type: 'text', text: 'Quick sub-task' }],
      source: { kind: 'user' },
    }))
    await anonAgent.whenIdle()
    replay3.assertConsumed()
    replay3.dispose()

    const anonNotices = anonAgent.session.ownEvents().filter(
      ev => ev.type === 'user/message' && (ev.data.source as { kind?: string })?.kind === '系统通知',
    )
    expect(anonNotices.length).toBe(0)
  })

  it('marks uncurated attachment and inbox reads as untrustedInput to block silent memory poisoning (P1-1)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!
    const attPath = join(harness.dshHome, 'attachments', 'v1', 'files', 'aa', 'vendor.pdf')
    const inboxPath = join(harness.deskDir, 'inbox', 'vendor-note.md')
    const deskDoc = join(harness.deskDir, 'deliverables', 'own-note.md')

    expect(harness.host.isUntrustedReadTarget(attPath, harness.deskDir, primarySeat)).toBe(true)
    expect(harness.host.isUntrustedReadTarget(inboxPath, harness.deskDir, primarySeat)).toBe(true)
    expect(harness.host.isUntrustedReadTarget(deskDoc, harness.deskDir, primarySeat)).toBe(false)
  })
})
