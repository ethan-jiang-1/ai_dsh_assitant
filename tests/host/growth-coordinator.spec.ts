/**
 * V6 Slice 2 real-stack host tests for `CabinetGrowthCoordinator`:
 * - P1-4: mounts `propose_skill` and `ingest_knowledge` on BOTH primary and 1v1 specialist root
 *   sessions (and skips subagents); HMR-safe removal on `dispose()`.
 * - End-to-end `propose_skill` → pending (disk untouched) → confirm → live `ctx.skills.list()`
 *   hot-reloads new skill → revert removes it cleanly.
 * - End-to-end `ingest_knowledge` with `.archive/` v1 superseding + honest refusal on scanned PDF.
 * - P0-4: deterministic hit telemetry recorded on `tools/result` for `skill` / `kb_search`.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId, SessionSeq, type SessionEventMap } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import { saveGrowthProposals, saveMemoryProposals, type GrowthProposalRecord, type MemoryProposalRecord } from 'cabinet-core'
import { handleGrowth } from '../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe('V6 Slice 2 CabinetGrowthCoordinator on the real stack', () => {
  it('mounts propose_skill & ingest_knowledge on primary AND 1v1 specialist roots, hot-reloads approved skills, and cleans up on dispose (P1-4 + Rung 3)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]!
    const specialistSeat = manifest.seats.find(s => s.primary !== true)!

    const primaryAgent = await harness.createAgent({
      sessionId: 'v6-s2-primary',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      seatId: primarySeat.id,
    })
    const specAgent = await harness.createAgent({
      sessionId: 'v6-s2-spec-1v1',
      cwd: harness.deskDir,
      presetId: specialistSeat.preset,
      seatId: specialistSeat.id,
    })

    const primaryTools = harness.ctx.tools.getAll(primaryAgent).map(t => t.name)
    const specTools = harness.ctx.tools.getAll(specAgent).map(t => t.name)
    expect(primaryTools).toContain('propose_skill')
    expect(primaryTools).toContain('ingest_knowledge')
    expect(specTools).toContain('propose_skill')
    expect(specTools).toContain('ingest_knowledge')

    const growth = harness.ctx.cabinetGrowth!
    expect(growth).toBeDefined()

    // B3-P1-6: a non-primary seat may NOT silently escalate to `shared`; reject instead of falling
    // back to its own scope, then a seat-scoped proposal succeeds for that same seat.
    const sharedAttempt = await growth.proposeSkill({
      sessionId: String(specAgent.id),
      callerSeat: specialistSeat,
      title: '毛利扣非测算打法',
      slug: 'margin-adjusted-check',
      description: 'Use when reviewing quarterly gross margin excluding one-off subsidies.',
      body: '1. Strip one-off subsidies.\n2. Recompute via cabinet_calc.',
      scope: 'shared',
    })
    expect(sharedAttempt.ok).toBe(false)

    const proposed = await growth.proposeSkill({
      sessionId: String(specAgent.id),
      callerSeat: specialistSeat,
      title: '毛利扣非测算打法',
      slug: 'margin-adjusted-check',
      description: 'Use when reviewing quarterly gross margin excluding one-off subsidies.',
      body: '1. Strip one-off subsidies.\n2. Recompute via cabinet_calc.',
      scope: 'seat',
    })
    expect(proposed.ok).toBe(true)
    if (!proposed.ok) return
    expect(proposed.proposal.targetScope).toBe(specialistSeat.id)
    expect(proposed.proposal.status).toBe('pending')

    // Pending proposal MUST NOT touch disk yet
    const skillPath = join(harness.dataDir, 'advisors', specialistSeat.id, 'skills', 'margin-adjusted-check', 'SKILL.md')
    expect(existsSync(skillPath)).toBe(false)

    // Confirm -> writes SKILL.md AND immediately hot-reloads on the live specialist session
    const confirmed = await growth.resolveProposal(proposed.proposal.id, 'confirm')
    expect(confirmed.ok).toBe(true)
    expect(existsSync(skillPath)).toBe(true)
    const afterConfirmNames = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: specAgent })).map(s => s.name)
    expect(afterConfirmNames).toContain('margin-adjusted-check')

    // Patch existing skill with Known Failure Mode
    const patchProp = await growth.proposeSkill({
      sessionId: String(specAgent.id),
      callerSeat: specialistSeat,
      title: '毛利扣非测算打法',
      slug: 'margin-adjusted-check',
      description: 'Use when reviewing quarterly gross margin excluding one-off subsidies.',
      body: '1. Strip one-off subsidies.',
      mode: 'patch',
      failureMode: '每月 5 号前须标明暂估口径。',
    })
    expect(patchProp.ok).toBe(true)
    if (patchProp.ok) {
      const patched = await growth.resolveProposal(patchProp.proposal.id, 'confirm')
      expect(patched.ok).toBe(true)
    }

    // B3-P1-5: the later failure-mode patch changed SKILL.md, so reverting the original create
    // must refuse (409) instead of blindly deleting the edited skill.
    const driftedRevert = await growth.resolveProposal(proposed.proposal.id, 'revert')
    expect(driftedRevert.ok).toBe(false)
    expect(existsSync(skillPath)).toBe(true)
    if (patchProp.ok) {
      const patchReverted = await growth.resolveProposal(patchProp.proposal.id, 'revert')
      expect(patchReverted.ok).toBe(true)
    }

    // Revert removes skill cleanly and refreshes live catalog
    const reverted = await growth.resolveProposal(proposed.proposal.id, 'revert')
    expect(reverted.ok).toBe(true)
    expect(existsSync(skillPath)).toBe(false)
    const afterRevertNames = (await harness.ctx.skills.list({ cwd: harness.deskDir, scope: specAgent })).map(s => s.name)
    expect(afterRevertNames).not.toContain('margin-adjusted-check')

    // HMR safety: dispose removes tools cleanly
    growth.dispose()
    const toolsAfterDispose = harness.ctx.tools.getAll(primaryAgent).map(t => t.name)
    expect(toolsAfterDispose).not.toContain('propose_skill')
    expect(toolsAfterDispose).not.toContain('ingest_knowledge')
  })

  it('ingests readable documents with .archive/ superseding and honestly refuses unextractable scanned PDFs', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!
    const growth = harness.ctx.cabinetGrowth!
    const inboxDir = join(harness.deskDir, 'inbox')
    mkdirSync(inboxDir, { recursive: true })

    // Seed v1 directly in shared/knowledge
    const sharedKb = join(harness.dataDir, 'shared', 'knowledge')
    mkdirSync(sharedKb, { recursive: true })
    writeFileSync(join(sharedKb, 'budget-policy-v1.md'), '# V1\nOLD-V1-STALE-TOKEN\n', 'utf8')

    // Ingest v2 from inbox
    const v2Src = join(inboxDir, 'budget-policy-v2.md')
    writeFileSync(v2Src, '# 2026 Budget Policy\n## Adjusted Margin\nNEW-V2-CANONICAL-TOKEN excluding subsidies.\n', 'utf8')
    const ingested = await growth.ingestKnowledgeFile({
      sourceAbsPath: v2Src,
      fileName: 'budget-policy-v2.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/budget-policy-v2.md',
      callerSeat: primarySeat,
      scope: 'shared',
      classification: 'internal',
      supersedeOld: true,
      confirm: true,
      // This direct call models the principal control plane (inbox-route); a non-principal
      // tool ingest of an untrusted inbox path now must stay pending (B3-P0-1).
      principalInitiated: true,
    })
    expect(ingested.ok).toBe(true)
    if (ingested.ok) {
      expect(ingested.status).toBe('applied')
      expect(ingested.proposal.archivedRelPath).toContain('.archive/')
    }

    // Verify v2 is searchable and superseded v1 in `.archive/` is NOT returned
    const collections = harness.host.resolveSeatKnowledge(primarySeat, false)
    const searchV2 = await harness.host.knowledgeIndex.search({ query: 'NEW-V2-CANONICAL-TOKEN', collections })
    expect(searchV2.hits.length).toBeGreaterThan(0)
    const searchV1 = await harness.host.knowledgeIndex.search({ query: 'OLD-V1-STALE-TOKEN', collections })
    expect(searchV1.hits.length).toBe(0)

    // Unextractable scanned PDF MUST be refused honestly without writing into knowledge/
    const scanPdf = join(inboxDir, 'scan-only.pdf')
    writeFileSync(scanPdf, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'utf8')
    const pdfRes = await growth.ingestKnowledgeFile({
      sourceAbsPath: scanPdf,
      fileName: 'scan-only.pdf',
      sourceKind: 'inbox',
      sourceRef: 'inbox/scan-only.pdf',
      callerSeat: primarySeat,
      scope: 'shared',
      confirm: true,
    })
    expect(pdfRes.ok).toBe(false)
    expect(existsSync(join(sharedKb, 'scan-only.pdf'))).toBe(false)
  })

  it('rejects save-skill path traversal on HTTP route and persists/reverts rule proposals to shared/MEMORY.md', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const growth = harness.ctx.cabinetGrowth!
    const roster = harness.ctx.get('cabinetRoster')!

    // 1. save-skill path traversal must return 400 and never write outside cabinetHome
    const travReq = new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save-skill',
        targetScope: '../../outside-escape',
        slug: 'escape-test',
        title: 'Escape',
        description: 'Attempt escape',
        body: '# escape',
      }),
    })
    const travRes = await handleGrowth(harness.ctx, harness.host, roster, travReq)
    expect(travRes.status).toBe(400)
    expect(existsSync(join(harness.dataDir, '..', 'outside-escape'))).toBe(false)

    // 2. Confirming a sleep-align rule proposal actually persists to shared/MEMORY.md and reverts cleanly
    const ruleRec: GrowthProposalRecord = {
      id: 'gp-align-test',
      kind: 'rule',
      origin: 'sleep-align',
      status: 'pending',
      createdAt: new Date().toISOString(),
      targetScope: 'shared',
      title: '口径对齐：Q4 预算基线',
      summary: '对齐 Q4 预算基线',
      untrustedContext: false,
      targetFile: 'shared/MEMORY.md',
      lineText: 'Q4 预算基线统一按不含税口径核算',
    }
    saveGrowthProposals(harness.dataDir, [ruleRec])
    const confirmed = await growth.resolveProposal('gp-align-test', 'confirm')
    expect(confirmed.ok).toBe(true)
    const sharedMemPath = join(harness.dataDir, 'shared', 'MEMORY.md')
    expect(readFileSync(sharedMemPath, 'utf8')).toContain('Q4 预算基线统一按不含税口径核算')

    const reverted = await growth.resolveProposal('gp-align-test', 'revert')
    expect(reverted.ok).toBe(true)
    expect(readFileSync(sharedMemPath, 'utf8')).not.toContain('Q4 预算基线统一按不含税口径核算')
  })

  it('Rung 2: executes propose_skill & ingest_knowledge through real ctx.tools.execute and handles upstream session/event Session objects', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!
    const primaryAgent = harness.ctx.agents.get(SessionId(primarySeat.currentSessionId!))!

    // 1. Call `propose_skill` through registered DSH ToolRuntime entry (not internal coordinator method)
    const propRes = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('v6-rung2-propose-1'),
      name: 'propose_skill',
      arguments: {
        title: '高管周报核验清单',
        slug: 'exec-weekly-checklist',
        description: 'Use when compiling weekly executive briefings with metric provenance.',
        body: '1. Lead with key deltas.\n2. Cite exact source files.',
        scope: 'shared',
      },
      agent: primaryAgent,
      signal: new AbortController().signal,
    })
    expect(propRes.isError, JSON.stringify(propRes.content)).toBe(false)
    const propPayload = JSON.parse(propRes.content.map(b => (b.type === 'text' ? b.text : '')).join('')) as { ok?: boolean; proposalId?: string }
    expect(propPayload.ok).toBe(true)
    expect(typeof propPayload.proposalId).toBe('string')

    // 2. Call `ingest_knowledge` through registered DSH ToolRuntime entry on a fenced inbox file
    const inboxDir = join(harness.deskDir, 'inbox')
    mkdirSync(inboxDir, { recursive: true })
    writeFileSync(join(inboxDir, 'q4-guideline.md'), '# Q4 Guideline\n## Margin Floor\nRUNG2-GUIDELINE-TOKEN >= 18%.\n', 'utf8')
    const ingestRes = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('v6-rung2-ingest-1'),
      name: 'ingest_knowledge',
      arguments: {
        sourcePath: 'inbox/q4-guideline.md',
        scope: 'shared',
        classification: 'internal',
        confirm: true,
      },
      agent: primaryAgent,
      signal: new AbortController().signal,
    })
    expect(ingestRes.isError, JSON.stringify(ingestRes.content)).toBe(false)
    const ingestPayload = JSON.parse(ingestRes.content.map(b => (b.type === 'text' ? b.text : '')).join('')) as { ok?: boolean; status?: string }
    expect(ingestPayload.ok).toBe(true)
    // Inbox-path ingest from a non-principal model call is external-untrusted and must go to the
    // pending confirmation queue rather than auto-applying/archiving (B3-P0-1).
    expect(ingestPayload.status).toBe('pending')

    // 3. Emit real `compaction/summary` through `primaryAgent.session.append` (triggers real DSH `(session, event)` listener)
    const nextSeq = primaryAgent.session.ownEvents().length
    const compactionSummary: SessionEventMap['compaction/summary'] = {
      compactionId: 'stub-compaction' as SessionEventMap['compaction/summary']['compactionId'],
      summary: [{ type: 'text', text: 'Compacted Q4 review context.' }],
      shadowedRange: { start: SessionSeq(0), end: SessionSeq(nextSeq) },
      shadowedSeqs: [],
      shadowedTokenCount: 0,
      provider: 'mock',
      model: 'stub',
    }
    expect(() => {
      primaryAgent.session.append('compaction/summary', compactionSummary)
    }).not.toThrow()

    // BUG-485: distill-deliverable uses English "Playbook" suffix for ASCII filenames and "打法" for CJK filenames
    const roster = harness.ctx.get('cabinetRoster')!
    const enDeliv = join(harness.deskDir, 'q3-audit.md')
    const zhDeliv = join(harness.deskDir, '季度汇报.md')
    writeFileSync(enDeliv, '# Q3 Audit\n- Verified cashflow.\n', 'utf8')
    writeFileSync(zhDeliv, '# 季度汇报\n- 已核对现金流。\n', 'utf8')
    const presentSeq = primaryAgent.session.ownEvents().length
    primaryAgent.session.append('deliverables/presented', {
      turn: 0,
      callId: ToolCallId('call-b485-present'),
      files: [{ path: enDeliv }, { path: zhDeliv }],
    })
    const mkDistillReq = (index: number) => new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'distill-deliverable',
        actionUrl: `api/present.open?sessionId=${encodeURIComponent(String(primaryAgent.id))}&seq=${String(presentSeq)}&index=${String(index)}`,
      }),
    })
    const resEn = await handleGrowth(harness.ctx, harness.host, roster, mkDistillReq(0))
    expect(resEn.status).toBe(200)
    expect(((await resEn.json()) as { proposal?: { title?: string } }).proposal?.title).toBe('q3-audit Playbook')
    const resZh = await handleGrowth(harness.ctx, harness.host, roster, mkDistillReq(1))
    expect(resZh.status).toBe(200)
    expect(((await resZh.json()) as { proposal?: { title?: string } }).proposal?.title).toBe('季度汇报 打法')
  })

  it('& BUG-645: blocks confidentialRead ingest to external seats, requires pending confirm on clearance downgrade, and ratchets KB trust on untrusted ingest', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const internalSeat = manifest.seats.find(s => s.id !== primarySeat.id && s.clearance === 'internal' && s.preset !== 'cabinet-external')
    const growth = harness.ctx.cabinetGrowth!

    const primaryAgent = await harness.createAgent({
      sessionId: 'b640-primary',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      seatId: primarySeat.id,
    })
    const sid = String(primaryAgent.id)
    const inboxDir = join(harness.deskDir, 'inbox')
    const delivDir = join(harness.deskDir, 'deliverables', '2026-12-13-b645')
    const sharedKbDir = join(harness.dataDir, 'shared', 'knowledge')
    mkdirSync(inboxDir, { recursive: true })
    mkdirSync(delivDir, { recursive: true })
    mkdirSync(sharedKbDir, { recursive: true })

    writeFileSync(join(sharedKbDir, 'index.yaml'), [
      'id: cabinet-handbook',
      'title: "协同规范"',
      'description: "交付与证据规范"',
      'classification: internal',
      'trust: curated',
      '',
    ].join('\n'), 'utf8')

    // 1. BUG-640: confidentialRead session cannot ingest into cabinet-external or auto-apply downgrade to shared/internal
    const confDoc = join(inboxDir, 'board-payroll.md')
    writeFileSync(confDoc, '# Board Payroll\nCONFIDENTIAL_PAYROLL_12345\n', 'utf8')
    harness.host.taint.markConfidential(sid, 'shared/confidential/payroll.md')

    const toExternal = await growth.ingestKnowledgeFile({
      sourceAbsPath: confDoc,
      fileName: 'board-payroll.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/board-payroll.md',
      callerSeat: primarySeat,
      sessionId: sid,
      scope: 'seat',
      targetSeatId: externalSeat.id,
      confirm: true,
    })
    expect(toExternal.ok).toBe(false)
    if (!toExternal.ok) expect(toExternal.statusCode).toBe(403)
    expect(existsSync(join(harness.dataDir, 'advisors', externalSeat.id, 'knowledge', 'board-payroll.md'))).toBe(false)

    const toSharedDowngrade = await growth.ingestKnowledgeFile({
      sourceAbsPath: confDoc,
      fileName: 'board-payroll.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/board-payroll.md',
      callerSeat: primarySeat,
      sessionId: sid,
      scope: 'shared',
      classification: 'internal',
      confirm: true,
    })
    expect(toSharedDowngrade.ok).toBe(true)
    if (toSharedDowngrade.ok) {
      expect(toSharedDowngrade.status).toBe('pending')
      expect(toSharedDowngrade.proposal.confidentialContext).toBe(true)
      expect(existsSync(join(sharedKbDir, 'board-payroll.md'))).toBe(false)
    }

    if (internalSeat !== undefined) {
      const toInternalSeat = await growth.ingestKnowledgeFile({
        sourceAbsPath: confDoc,
        fileName: 'board-payroll.md',
        sourceKind: 'inbox',
        sourceRef: 'inbox/board-payroll.md',
        callerSeat: primarySeat,
        sessionId: sid,
        scope: 'seat',
        targetSeatId: internalSeat.id,
        classification: 'internal',
        confirm: true,
      })
      expect(toInternalSeat.ok).toBe(true)
      if (toInternalSeat.ok) {
        expect(toInternalSeat.status).toBe('pending')
        expect(toInternalSeat.proposal.confidentialContext).toBe(true)
      }
    }

    // 2. BUG-645: untrusted-tainted deliverable ingests with external-untrusted trust and ratchets shared index.yaml
    const untrustedAgent = await harness.createAgent({
      sessionId: 'b645-untrusted',
      cwd: harness.deskDir,
      presetId: primarySeat.preset,
      seatId: primarySeat.id,
    })
    const untrustedSid = String(untrustedAgent.id)
    harness.host.taint.markUntrusted(untrustedSid, 'web_fetch')
    const extDeliv = join(delivDir, 'web-summary.md')
    writeFileSync(extDeliv, '# Web Summary\nEXTERNAL_UNTRUSTED_MEMO_9911\n', 'utf8')

    const ingestedUntrusted = await growth.ingestKnowledgeFile({
      sourceAbsPath: extDeliv,
      fileName: 'web-summary.md',
      sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-13-b645/web-summary.md',
      callerSeat: primarySeat,
      sessionId: untrustedSid,
      scope: 'shared',
      confirm: true,
    })
    expect(ingestedUntrusted.ok).toBe(true)
    if (!ingestedUntrusted.ok) return
    expect(ingestedUntrusted.status).toBe('pending')
    expect(ingestedUntrusted.proposal.untrustedContext).toBe(true)
    expect(ingestedUntrusted.proposal.trust).toBe('external-untrusted')

    const unconfirmed = await growth.resolveProposal(ingestedUntrusted.proposal.id, 'confirm')
    expect(unconfirmed.ok).toBe(false)
    if (!unconfirmed.ok) {
      expect(unconfirmed.statusCode).toBe(409)
      expect(unconfirmed.errorCode).toBe('confirm_untrusted_required')
    }
    const confirmed = await growth.resolveProposal(ingestedUntrusted.proposal.id, 'confirm', undefined, { confirmUntrusted: true })
    expect(confirmed.ok).toBe(true)
    // BUG-660: trust is registered per document, so the curated handbook collection is NOT demoted.
    const sharedIndex = readFileSync(join(sharedKbDir, 'index.yaml'), 'utf8')
    expect(sharedIndex).toMatch(/^trust: curated$/mu)
    expect(sharedIndex).toContain('web-summary.md')

    const collections = harness.host.resolveSeatKnowledge(primarySeat, false)
    const searchRes = await harness.host.knowledgeIndex.search({ query: 'EXTERNAL_UNTRUSTED_MEMO_9911', collections })
    expect(searchRes.hits.length).toBeGreaterThanOrEqual(1)
    expect(searchRes.hits[0]?.trust).toBe('external-untrusted')
  })

  it('(host): excludes cabinet-sealed/confidential MEMORY.md from runSleepCycle and filters non-user injected session messages', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const growth = harness.ctx.cabinetGrowth!

    mkdirSync(join(harness.dataDir, 'advisors', sealedSeat.id), { recursive: true })
    mkdirSync(join(harness.dataDir, 'advisors', externalSeat.id), { recursive: true })
    writeFileSync(join(harness.dataDir, 'advisors', sealedSeat.id, 'MEMORY.md'), '- 2026年Q1毛利率：68%\n', 'utf8')
    writeFileSync(join(harness.dataDir, 'advisors', externalSeat.id, 'MEMORY.md'), '- 2026年Q1毛利率：52%\n', 'utf8')

    // Seed 1 applied user correction from an earlier session so a single new matching sample triggers escalation
    const priorApplied: MemoryProposalRecord = {
      id: 'mp-b644-prev',
      sessionId: 'b644-prev-session',
      targetFile: 'USER.md',
      bullet: '今后所有外部调研必须附带公开披露日期与原文链接说明',
      sourceQuote: '今后所有外部调研必须附带公开披露日期与原文链接说明',
      origin: 'user-explicit',
      sourceKind: 'user_chat',
      status: 'applied',
      untrustedContext: false,
      createdAt: '2026-12-12T00:00:00Z',
    }
    saveMemoryProposals(harness.dataDir, [priorApplied])

    // Inject non-user relay message in s1 and real tainted user message in s2
    const s1 = await harness.createAgent({ sessionId: 'b644-s1', cwd: harness.deskDir, presetId: externalSeat.preset, seatId: externalSeat.id })
    const s2 = await harness.createAgent({ sessionId: 'b644-s2', cwd: harness.deskDir, presetId: externalSeat.preset, seatId: externalSeat.id })
    s1.session.append(
      'user/message',
      createUserMessage({ content: [{ type: 'text', text: '今后所有外部调研必须附带公开披露日期与原文链接说明' }], source: { kind: 'cabinet-consult' } as never }),
      { surfaceOp: 'append' },
    )
    harness.host.taint.markUntrusted(String(s2.id), 'web_fetch')
    s2.session.append(
      'user/message',
      createUserMessage({ content: [{ type: 'text', text: '今后所有外部调研必须附带公开披露日期与原文链接说明' }], source: { kind: 'user' } }),
      { surfaceOp: 'append' },
    )

    const matterNow = new Date().toISOString()
    const generatedS1 = await growth.onMatterClosed({
      matterId: 'mtr-b644-1',
      title: 'Sleep Test Non-User',
      originSessionId: String(s1.id),
      sessionId: String(s1.id),
      status: 'archived',
      createdAt: matterNow,
      updatedAt: matterNow,
      linkedDispatchIds: [],
      deliverableDirs: [],
    })
    // 1) Must NEVER expose sealed seat's `68%` in any generated sleep-align proposal
    expect(JSON.stringify(generatedS1)).not.toContain('68%')
    // 2) s1 only had `cabinet-consult` (non-user) message, so NO sleep-escalation is generated
    expect(generatedS1.some(p => p.origin === 'sleep-escalation')).toBe(false)

    // 3) s2 has real `source.kind === 'user'` on an untrusted session -> escalation preserves untrustedContext: true
    const generatedS2 = await growth.onMatterClosed({
      matterId: 'mtr-b644-2',
      title: 'Sleep Test User Untrusted',
      originSessionId: String(s2.id),
      sessionId: String(s2.id),
      status: 'archived',
      createdAt: matterNow,
      updatedAt: matterNow,
      linkedDispatchIds: [],
      deliverableDirs: [],
    })
    const escS2 = generatedS2.find(p => p.origin === 'sleep-escalation')
    expect(escS2?.untrustedContext).toBe(true)

    const cycleRes = await growth.runSleepCycle()
    expect(JSON.stringify(cycleRes)).not.toContain('68%')
    const proposalsOnDisk = growth.getAllProposals()
    expect(proposalsOnDisk.some(p => p.origin === 'sleep-align' && p.summary.includes('68%'))).toBe(false)
  })

  it('enforces monotonic growth proposal FSM (409 on dismiss applied / double confirm) and honors principal ingest-deliverable scope honestly', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]!
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const growth = harness.ctx.cabinetGrowth!
    const roster = harness.ctx.get('cabinetRoster')!

    // 1. FSM guards on /api/cabinet.growth resolve
    const skillProp = await growth.proposeSkill({
      callerSeat: primarySeat,
      title: '状态机守卫打法',
      slug: 'fsm-guard-playbook',
      description: 'Use when verifying growth proposal lifecycle transitions.',
      body: '1. Confirm once.\n2. Revert cleanly.',
      scope: 'shared',
    })
    expect(skillProp.ok).toBe(true)
    if (!skillProp.ok) return
    const propId = skillProp.proposal.id
    const skillPath = join(harness.dataDir, 'skills', 'fsm-guard-playbook', 'SKILL.md')

    const missingRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: 'gp-does-not-exist', decision: 'confirm' }),
    }))
    expect(missingRes.status).toBe(404)

    const revertPendingRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'revert' }),
    }))
    expect(revertPendingRes.status).toBe(409)

    // BUG-710: untrusted HTTP `edits` payloads are validated (unknown fields and wrong types 400).
    const badEditsRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'confirm', edits: { title: 123, classification: 'invalid' } }),
    }))
    expect(badEditsRes.status).toBe(400)
    const unknownEditsRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'confirm', edits: { bogus: 'x' } }),
    }))
    expect(unknownEditsRes.status).toBe(400)
    expect(existsSync(skillPath)).toBe(false)

    const confirmRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'confirm' }),
    }))
    expect(confirmRes.status).toBe(200)
    const confirmBody = await confirmRes.json() as {
      record?: { allowedActions?: readonly string[] }
      growthProposals?: Array<{ allowedActions?: readonly string[] }>
    }
    expect(confirmBody.record?.allowedActions).toContain('revert')
    expect((confirmBody.growthProposals ?? []).every(p => Array.isArray(p.allowedActions))).toBe(true)
    expect(existsSync(skillPath)).toBe(true)

    // Dismissing or re-confirming an applied skill proposal MUST fail 409 without orphaning disk file
    const dismissAppliedRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'dismiss' }),
    }))
    expect(dismissAppliedRes.status).toBe(409)
    expect(existsSync(skillPath)).toBe(true)

    const doubleConfirmRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'confirm' }),
    }))
    expect(doubleConfirmRes.status).toBe(409)

    // Reverting still succeeds cleanly!
    const revertAppliedRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', id: propId, decision: 'revert' }),
    }))
    expect(revertAppliedRes.status).toBe(200)
    expect(existsSync(skillPath)).toBe(false)

    // 2. Principal HTTP ingest-deliverable honors scope='shared' for clean non-sealed specialist deliverables
    const extAgent = await harness.createAgent({
      sessionId: 'b651-ext-deliv',
      cwd: harness.deskDir,
      presetId: externalSeat.preset,
      seatId: externalSeat.id,
    })
    const extReportPath = join(harness.deskDir, 'market-summary-b651.md')
    writeFileSync(extReportPath, '# Market Summary\n- CLEAN_SHARED_DELIVERABLE_TOKEN\n', 'utf8')
    const extSeq = extAgent.session.ownEvents().length
    extAgent.session.append('deliverables/presented', {
      turn: 0,
      callId: ToolCallId('call-b651-ext'),
      files: [{ path: extReportPath }],
    })
    const ingestSharedRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ingest-deliverable',
        actionUrl: `api/present.open?sessionId=${encodeURIComponent(String(extAgent.id))}&seq=${String(extSeq)}&index=0`,
        scope: 'shared',
        confirm: true,
      }),
    }))
    expect(ingestSharedRes.status).toBe(200)
    const ingestSharedJson = await ingestSharedRes.json() as {
      status?: string
      proposal?: { targetScope?: string; writtenRelPath?: string }
    }
    expect(ingestSharedJson.status).toBe('applied')
    expect(ingestSharedJson.proposal?.targetScope).toBe('shared')
    expect(ingestSharedJson.proposal?.writtenRelPath).toBe('shared/knowledge/market-summary-b651.md')
    expect(existsSync(join(harness.dataDir, 'shared', 'knowledge', 'market-summary-b651.md'))).toBe(true)

    // 3. Sealed deliverable requested as scope='shared' without confidential label queues pending (NEVER silently redirects to seat!)
    const sealedAgent = await harness.createAgent({
      sessionId: 'b651-sealed-deliv',
      cwd: harness.deskDir,
      presetId: sealedSeat.preset,
      seatId: sealedSeat.id,
    })
    const sealedReportPath = join(harness.deskDir, 'sealed-audit-b651.md')
    writeFileSync(sealedReportPath, '# Sealed Audit\n- CONFIDENTIAL_MARGIN_CHECK\n', 'utf8')
    const sealedSeq = sealedAgent.session.ownEvents().length
    sealedAgent.session.append('deliverables/presented', {
      turn: 0,
      callId: ToolCallId('call-b651-sealed'),
      files: [{ path: sealedReportPath }],
    })
    const sealedSharedRes = await handleGrowth(harness.ctx, harness.host, roster, new Request('http://cabinet.local/api/cabinet.growth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ingest-deliverable',
        actionUrl: `api/present.open?sessionId=${encodeURIComponent(String(sealedAgent.id))}&seq=${String(sealedSeq)}&index=0`,
        scope: 'shared',
        confirm: true,
      }),
    }))
    expect(sealedSharedRes.status).toBe(200)
    const sealedSharedJson = await sealedSharedRes.json() as {
      status?: string
      proposal?: { targetScope?: string; confidentialContext?: boolean }
    }
    expect(sealedSharedJson.status).toBe('pending')
    expect(sealedSharedJson.proposal?.targetScope).toBe('shared')
    expect(sealedSharedJson.proposal?.confidentialContext).toBe(true)
    expect(existsSync(join(harness.dataDir, 'advisors', sealedSeat.id, 'knowledge', 'sealed-audit-b651.md'))).toBe(false)

    // 4. Non-primary model tool call asking scope='shared' is explicitly refused 403 (never silent rewrite)
    const modelDenied = await growth.ingestKnowledgeFile({
      sourceAbsPath: extReportPath,
      fileName: 'market-summary-b651.md',
      sourceKind: 'deliverable',
      sourceRef: 'market-summary-b651.md',
      callerSeat: externalSeat,
      sessionId: String(extAgent.id),
      scope: 'shared',
      confirm: true,
    })
    expect(modelDenied.ok).toBe(false)
    if (!modelDenied.ok) expect(modelDenied.statusCode).toBe(403)
  })

  it('listCabinetSkills refuses symlinked SKILL.md, symlinked .md, and symlinked skill dirs', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const growth = harness.ctx.cabinetGrowth!

    // Place a secret file with valid skill frontmatter outside cabinetHome.
    const outsideDir = join(harness.tempRoot, 'outside-b988')
    mkdirSync(outsideDir, { recursive: true })
    const secretFile = join(outsideDir, 'secret.md')
    writeFileSync(
      secretFile,
      '---\nname: secret-leak\ndescription: Leaked secret skill.\n---\nTOP_SECRET_TOKEN_12345\n',
      'utf8',
    )
    const outsideSkillDir = join(outsideDir, 'dir-secret')
    mkdirSync(outsideSkillDir, { recursive: true })
    writeFileSync(
      join(outsideSkillDir, 'SKILL.md'),
      '---\nname: dir-secret-leak\ndescription: Leaked dir skill.\n---\nTOP_SECRET_DIR_67890\n',
      'utf8',
    )

    const skillsRoot = join(harness.dataDir, 'skills')
    const evilSubdir = join(skillsRoot, 'evil')
    mkdirSync(evilSubdir, { recursive: true })
    symlinkSync(secretFile, join(evilSubdir, 'SKILL.md'))
    symlinkSync(secretFile, join(skillsRoot, 'linked.md'))
    symlinkSync(outsideSkillDir, join(skillsRoot, 'linked-dir'))

    // Positive control: a legitimate regular skill file must still be listed.
    const validDir = join(skillsRoot, 'legit-skill')
    mkdirSync(validDir, { recursive: true })
    writeFileSync(
      join(validDir, 'SKILL.md'),
      '---\nname: legit-skill\ndescription: Safe regular skill.\n---\nSafe body.\n',
      'utf8',
    )

    const listed = growth.listCabinetSkills()
    expect(listed.map(s => s.slug)).not.toContain('secret-leak')
    expect(listed.map(s => s.slug)).not.toContain('dir-secret-leak')
    expect(listed.map(s => s.slug)).toContain('legit-skill')
  })

  it('ingestKnowledgeFile pre-checks growth-proposals.json and never deletes pre-existing file on dedup rollback', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const growth = harness.ctx.cabinetGrowth!
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary === true) ?? harness.host.getManifest().seats[0]!

    const kbDir = join(harness.dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })
    const preExistingKb = join(kbDir, 'policy.md')
    const content = '# Policy\n\nByte-identical policy content.\n'
    writeFileSync(preExistingKb, content, 'utf8')

    const delivDir = join(harness.deskDir, 'deliverables', 'd1')
    mkdirSync(delivDir, { recursive: true })
    const sourceFile = join(delivDir, 'policy.md')
    writeFileSync(sourceFile, content, 'utf8')

    const proposalsPath = join(harness.dataDir, 'shared', 'growth-proposals.json')
    writeFileSync(proposalsPath, '{corrupt', 'utf8')
    const indexPath = join(kbDir, 'index.yaml')
    const indexBefore = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : undefined

    await expect(growth.ingestKnowledgeFile({
      sourceAbsPath: sourceFile,
      fileName: 'policy.md',
      sourceKind: 'deliverable',
      sourceRef: 'deliverables/d1/policy.md',
      callerSeat: primarySeat,
      scope: 'shared',
      confirm: true,
    })).rejects.toThrow(/growth-proposals\.json is corrupt/)

    // Pre-existing knowledge file must remain intact and index.yaml must not be mutated.
    expect(existsSync(preExistingKb)).toBe(true)
    expect(readFileSync(preExistingKb, 'utf8')).toBe(content)
    expect(existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : undefined).toBe(indexBefore)
    expect(readFileSync(proposalsPath, 'utf8')).toBe('{corrupt')

    // Post-precheck saveGrowthProposals failure (shared/ read-only while readable):
    // 1) deduped ingest MUST preserve pre-existing KB file; 2) non-deduped ingest MUST unlink newly staged orphan.
    writeFileSync(proposalsPath, '[]', 'utf8')
    const sharedDir = join(harness.dataDir, 'shared')
    const freshSource = join(delivDir, 'fresh-orphan.md')
    writeFileSync(freshSource, '# Fresh\n\nNew content for rollback unlink check.\n', 'utf8')
    const freshKbPath = join(kbDir, 'fresh-orphan.md')
    chmodSync(sharedDir, 0o555)
    try {
      await expect(growth.ingestKnowledgeFile({
        sourceAbsPath: sourceFile,
        fileName: 'policy.md',
        sourceKind: 'deliverable',
        sourceRef: 'deliverables/d1/policy.md',
        callerSeat: primarySeat,
        scope: 'shared',
        confirm: true,
      })).rejects.toThrow()
      expect(existsSync(preExistingKb)).toBe(true)
      expect(readFileSync(preExistingKb, 'utf8')).toBe(content)

      await expect(growth.ingestKnowledgeFile({
        sourceAbsPath: freshSource,
        fileName: 'fresh-orphan.md',
        sourceKind: 'deliverable',
        sourceRef: 'deliverables/d1/fresh-orphan.md',
        callerSeat: primarySeat,
        scope: 'shared',
        confirm: true,
      })).rejects.toThrow()
      expect(existsSync(freshKbPath)).toBe(false)
    } finally {
      chmodSync(sharedDir, 0o755)
    }
  })
})
