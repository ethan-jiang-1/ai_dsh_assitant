/**
 * Rung 2 structural-defense tests for `host-fs-gateway.ts` (Slice 2):
 * - `verify_deliverable` persists a host-owned receipt in `<cabinetHome>/shared/verification-receipts.json`
 *   (outside `<deskDir>`), earning `host-recomputed` on `/api/cabinet.deliverable` without trusting any
 *   seat-writable `verification.json`;
 * - Post-verification tampering of the deliverable Markdown immediately invalidates the host receipt via
 *   SHA-256 mismatch (never leaves a stale green tick);
 * - Symlinked `verification.json` or symlinked deliverable paths are deterministically refused.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { discoverKnowledgeDirectory, fileTrustForCollection } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { registerCabinetRoutes } from '../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts'
import {
  ingestFileIntoKnowledgeDir,
  isSafeRegularFileInDir,
  migrateDeskContents,
  readHostDeliverableProvenance,
  readHostVerificationReceiptMeta,
  recordHostDeliverableProvenance,
  rollbackIngestedKnowledgeFile,
  rollbackSeatArtifactsOnDisk,
  stageSeatArtifacts,
} from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { selectMemoryProposalView } from '../../packages/dsh-smart-assistant/src/host/routes/shared.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

type RouteEntry = { readonly path: string; readonly fetch: (req: Request) => Promise<Response> | Response }

function mountCabinetRoutes(h: RealCabinetHarness): Map<string, RouteEntry> {
  const routes = new Map<string, RouteEntry>()
  const connection = {
    fetch: {
      register: (route: RouteEntry) => {
        routes.set(route.path, route)
        return async () => { routes.delete(route.path) }
      },
    },
  }
  const provide = Reflect.get(h.ctx, 'provide') as (name: string, value: unknown) => unknown
  Reflect.apply(provide, h.ctx, ['connection', connection])
  registerCabinetRoutes(h.ctx, h.host, h.roster!)
  return routes
}

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Host FS gateway & host-owned verification receipts (Slice 2)', () => {
  it('issues host-owned receipt outside deskDir, honors it without verification.json, and invalidates on post-edit tampering', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const routes = mountCabinetRoutes(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)

    // Create a clean deliverable bundle with NO verification.json written by the seat
    const relDir = 'deliverables/host-receipt-demo'
    const absDir = join(h.deskDir, relDir)
    mkdirSync(absDir, { recursive: true })
    const mdPath = join(absDir, 'README.md')
    writeFileSync(mdPath, '# 预算核验\n\n- 研发费用 12,000 元\n- 市场费用 8,000 元\n- 合计 20,000 元\n', 'utf8')

    // Run real verify_deliverable tool with computable arithmetic expressions
    const vRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-receipt-1'),
      name: 'verify_deliverable',
      arguments: {
        file_path: relDir,
        figures: [
          { label: '研发费用', value: 12000, script: '6000 * 2' },
          { label: '市场费用', value: 8000, script: '4000 * 2' },
        ],
        totals: [
          { label: '合计', over: ['研发费用', '市场费用'], value: 20000, script: '12000 + 8000' },
        ],
      },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect(vRes.isError).toBe(false)
    expect((vRes.value as { ok?: boolean }).ok).toBe(true)

    // Host-owned receipt exists OUTSIDE deskDir under <cabinetHome>/shared/verification-receipts.json
    expect(existsSync(join(h.dataDir, 'shared', 'verification-receipts.json'))).toBe(true)
    expect(existsSync(join(h.dataDir, 'shared', 'deliverable-provenance.json'))).toBe(true)
    expect(existsSync(join(absDir, 'verification.json'))).toBe(false)

    // Record an explicit author separately from verifier and confirm attribution stays decoupled from SHA-256 invalidation
    recordHostDeliverableProvenance(h.dataDir, h.deskDir, relDir, { seatId: 'finance', sessionId: 'sess-fin', role: 'author' })
    const provSnap = readHostDeliverableProvenance(h.dataDir, relDir)
    expect(provSnap?.creatorSeatId).toBe('finance')
    expect(provSnap?.verifierSeatIds).toContain('chief')
    expect(provSnap?.contributorSeatIds).toEqual(expect.arrayContaining(['chief', 'finance']))

    // `/api/cabinet.deliverable` returns `host-recomputed` purely from the host-owned receipt
    const getDeliverable = routes.get('/api/cabinet.deliverable')!.fetch
    const res1 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body1 = await res1.json() as {
      verification?: { trust?: string; rows?: Array<{ label: string; ok?: boolean }> }
      attribution?: { authorSeatId?: string; verifierSeatId?: string; contributorSeatIds?: string[] }
    }
    expect(body1.verification?.trust).toBe('host-recomputed')
    expect(body1.verification?.rows?.length).toBe(3)
    expect(body1.verification?.rows?.every(r => r.ok === true)).toBe(true)
    expect(body1.attribution?.authorSeatId).toBe('finance')
    expect(body1.attribution?.verifierSeatId).toBe('chief')
    expect(body1.attribution?.contributorSeatIds).toEqual(expect.arrayContaining(['finance', 'chief']))

    // Post-verification tampering of README.md invalidates SHA-256 receipt immediately, while authorship survives
    writeFileSync(mdPath, '# 预算核验\n\n- 研发费用 99,999 元\n- 市场费用 8,000 元\n- 合计 20,000 元\n', 'utf8')
    const res2 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body2 = await res2.json() as {
      verification?: { trust?: string; trustReason?: string; receiptStale?: boolean }
      attribution?: { authorSeatId?: string; verifierSeatId?: string; receiptStale?: boolean }
    }
    // F4=A stale receipt: fail closed to seat-declared with an explicit stale warning, never green.
    expect(body2.verification?.trust).toBe('seat-declared')
    expect(body2.verification?.receiptStale).toBe(true)
    expect(body2.verification?.trustReason).toContain('正文已变动，原宿主核验回执已失效')
    expect(body2.attribution?.receiptStale).toBe(true)
    expect(body2.attribution?.authorSeatId).toBe('finance')
    expect(body2.attribution?.verifierSeatId).toBe('chief')

    // Corrupt deliverable-provenance.json refuses overwrite (fail-closed)
    const provPath = join(h.dataDir, 'shared', 'deliverable-provenance.json')
    writeFileSync(provPath, '{"__proto__": {}}', 'utf8')
    expect(() => recordHostDeliverableProvenance(h.dataDir, h.deskDir, relDir, { seatId: 'research', role: 'author' }))
      .toThrow(/deliverable-provenance\.json is corrupt/)

    // Symlinked verification.json inside bundle is never followed (dropped by bundle listing AND refused by gateway)
    const outsideJson = join(h.tempRoot, 'outside-verify.json')
    writeFileSync(outsideJson, JSON.stringify({ figures: [{ label: '合计', value: 20000, script: '12000 + 8000' }] }), 'utf8')
    symlinkSync(outsideJson, join(absDir, 'verification.json'))
    expect(isSafeRegularFileInDir(absDir, 'verification.json')).toBe(false)
    const res3 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body3 = await res3.json() as { verification?: { trust?: string; receiptStale?: boolean } }
    // The symlinked verification.json is ignored; the stale host receipt still fails closed.
    expect(body3.verification?.trust).toBe('seat-declared')
    expect(body3.verification?.receiptStale).toBe(true)
  })

  it('hardens deliverable provenance against non-receipt verifies, stale sibling flags, bad keys, and symlinks', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const routes = mountCabinetRoutes(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)
    const getDeliverable = routes.get('/api/cabinet.deliverable')!.fetch

    // 1. Qualitative 0-figure verify_deliverable passes without recording verifierSeatIds or receiptStale
    const qualDir = 'deliverables/qualitative-only'
    mkdirSync(join(h.deskDir, qualDir), { recursive: true })
    writeFileSync(join(h.deskDir, qualDir, 'README.md'), '# Qualitative Report\n\nAll facts cited.\n', 'utf8')
    recordHostDeliverableProvenance(h.dataDir, h.deskDir, qualDir, { seatId: 'research', sessionId: 'sess-res', role: 'author' })
    const qRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-qual-1'),
      name: 'verify_deliverable',
      arguments: { file_path: qualDir },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect(qRes.isError).toBe(false)
    expect((qRes.value as { ok?: boolean }).ok).toBe(true)
    expect(readHostDeliverableProvenance(h.dataDir, qualDir)?.verifierSeatIds).toEqual([])
    const qBody = await (await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(qualDir)}`))).json() as {
      attribution?: { authorSeatId?: string; verifierSeatId?: string; receiptStale?: boolean }
    }
    expect(qBody.attribution?.authorSeatId).toBe('research')
    expect(qBody.attribution?.verifierSeatId).toBeUndefined()
    expect(qBody.attribution?.receiptStale).toBeUndefined()

    // 2. Script-file verify_deliverable (BUG-682 withheld receipt) & failing verify_deliverable never stamp verifierSeatIds
    const scriptDir = 'deliverables/script-withheld'
    mkdirSync(join(h.deskDir, scriptDir), { recursive: true })
    writeFileSync(join(h.deskDir, scriptDir, 'calc.py'), 'print(100)\n', 'utf8')
    writeFileSync(join(h.deskDir, scriptDir, 'README.md'), '# Script Report\n\n- Total 100\n', 'utf8')
    const sRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-script-1'),
      name: 'verify_deliverable',
      arguments: { file_path: scriptDir, figures: [{ label: 'Total', value: 100, script: 'calc.py' }] },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect((sRes.value as { ok?: boolean }).ok).toBe(true)
    expect(readHostDeliverableProvenance(h.dataDir, scriptDir)?.verifierSeatIds ?? []).toEqual([])
    const fRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-fail-1'),
      name: 'verify_deliverable',
      arguments: { file_path: scriptDir, figures: [{ label: 'Bad', value: 99, script: '1 + 1' }] },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect((fRes.value as { ok?: boolean }).ok).toBe(false)
    expect(readHostDeliverableProvenance(h.dataDir, scriptDir)?.verifierSeatIds ?? []).toEqual([])

    // 3. Normalized ?dir=./deliverables//..., sibling appendix.md, and self-verified edited README.md
    const selfDir = 'deliverables/self-verify-demo'
    mkdirSync(join(h.deskDir, selfDir), { recursive: true })
    writeFileSync(join(h.deskDir, selfDir, 'README.md'), '# Self Verify\n\n- Sum 10 元\n', 'utf8')
    writeFileSync(join(h.deskDir, selfDir, 'appendix.md'), '# Appendix\n\nQualitative notes.\n', 'utf8')
    recordHostDeliverableProvenance(h.dataDir, h.deskDir, selfDir, { seatId: 'chief', sessionId: chiefSid, role: 'author' })
    const selfVerify = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-self-1'),
      name: 'verify_deliverable',
      arguments: { file_path: join(h.deskDir, selfDir, 'README.md'), figures: [{ label: 'Sum', value: 10, script: '5 + 5' }] },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect((selfVerify.value as { ok?: boolean }).ok).toBe(true)

    const normBody = await (await getDeliverable(
      new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(' deliverables/self-verify-demo/ ')}&file=README.md`),
    )).json() as {
      verification?: { trust?: string }
      attribution?: { authorSeatId?: string; verifierSeatId?: string; receiptStale?: boolean }
    }
    expect(normBody.verification?.trust).toBe('host-recomputed')
    expect(normBody.attribution?.authorSeatId).toBe('chief')
    expect(normBody.attribution?.verifierSeatId).toBe('chief')
    expect(normBody.attribution?.receiptStale).toBeUndefined()
    // B4-P2-1: an explicit `?file=` that is not a bundle member (even an unnormalized spelling)
    // must 404 instead of silently falling back to primaryFile.
    const slashFileRes = await getDeliverable(
      new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(selfDir)}&file=${encodeURIComponent('././README.md')}`),
    )
    expect(slashFileRes.status).toBe(404)
    const slashFileBody = await slashFileRes.json() as { ok?: boolean; errorCode?: string }
    expect(slashFileBody.ok).toBe(false)
    expect(slashFileBody.errorCode).toBe('not_found')
    // F-06: host /api/cabinet.deliverable keeps raw primaryFile parity when ?file= is omitted (R6-909 / BUG-409),
    // while /api/cabinet.state bundle listing represents the bundle via receipt-covered README.md.
    const defaultBody = await (await getDeliverable(
      new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(selfDir)}`),
    )).json() as {
      bundle?: { primaryFile?: string }
      verification?: { trust?: string }
    }
    expect(defaultBody.bundle?.primaryFile).toBe('appendix.md')
    expect(defaultBody.verification).toBeUndefined()
    const getState = routes.get('/api/cabinet.state')!.fetch
    const listedBundles = await (await getState(new Request('http://local/api/cabinet.state'))).json() as {
      deliverables?: ReadonlyArray<{ dir: string; title: string; defaultFile?: string; verified: boolean; verificationTrust?: string }>
    }
    const selfListed = listedBundles.deliverables?.find(d => d.dir === selfDir)
    expect(selfListed?.title).toBe('Self Verify')
    expect(selfListed?.defaultFile).toBe('README.md')
    expect(selfListed?.verified).toBe(true)
    expect(selfListed?.verificationTrust).toBe('host-recomputed')
    expect(readHostDeliverableProvenance(h.dataDir, './deliverables//self-verify-demo/')?.creatorSeatId).toBe('chief')
    expect(readHostVerificationReceiptMeta(h.dataDir, './deliverables//self-verify-demo/')?.seatId).toBe('chief')

    const sibBody = await (await getDeliverable(
      new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(selfDir)}&file=appendix.md`),
    )).json() as {
      verification?: { trust?: string }
      attribution?: { authorSeatId?: string; verifierSeatId?: string; receiptStale?: boolean }
    }
    expect(sibBody.verification).toBeUndefined()
    expect(sibBody.attribution?.verifierSeatId).toBeUndefined()
    expect(sibBody.attribution?.receiptStale).toBeUndefined()

    writeFileSync(join(h.deskDir, selfDir, 'README.md'), '# Self Verify\n\n- Sum 999 元\n', 'utf8')
    const staleBody = await (await getDeliverable(
      new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(selfDir)}&file=README.md`),
    )).json() as {
      verification?: { trust?: string; receiptStale?: boolean; trustReason?: string }
      attribution?: { authorSeatId?: string; verifierSeatId?: string; receiptStale?: boolean }
    }
    expect(staleBody.verification?.trust).toBe('seat-declared')
    expect(staleBody.attribution?.authorSeatId).toBe('chief')
    expect(staleBody.attribution?.verifierSeatId).toBe('chief')
    expect(staleBody.attribution?.receiptStale).toBe(true)

    // 4. Relative symlink escape & brace glob refused by recordHostDeliverableProvenance
    const outsideDir = join(h.tempRoot, 'outside-deliv')
    mkdirSync(outsideDir, { recursive: true })
    symlinkSync(outsideDir, join(h.deskDir, 'deliverables', 'rel-escape'))
    expect(
      recordHostDeliverableProvenance(h.dataDir, h.deskDir, 'deliverables/rel-escape/README.md', { seatId: 'chief', role: 'author' }),
    ).toBeUndefined()
    expect(
      recordHostDeliverableProvenance(h.dataDir, h.deskDir, 'deliverables/{a,b}/README.md', { seatId: 'chief', role: 'author' }),
    ).toBeUndefined()

    // 5. Forbidden keys, mismatched entry.dir, and symlinked provenance file fail closed on read & write
    const provPath = join(h.dataDir, 'shared', 'deliverable-provenance.json')
    const baseEntry = {
      dir: 'deliverables/self-verify-demo',
      creatorSeatId: 'chief',
      contributorSeatIds: ['chief'],
      verifierSeatIds: [],
      sourceSessionIds: [],
      matterIds: [],
      updatedAt: '2026-12-28T00:00:00.000Z',
    }
    for (const badJson of [
      JSON.stringify({ constructor: baseEntry }),
      JSON.stringify({ prototype: baseEntry }),
      JSON.stringify({ 'deliverables/other': baseEntry }),
    ]) {
      writeFileSync(provPath, badJson, 'utf8')
      expect(readHostDeliverableProvenance(h.dataDir, selfDir)).toBeUndefined()
      expect(() => recordHostDeliverableProvenance(h.dataDir, h.deskDir, selfDir, { seatId: 'research', role: 'author' }))
        .toThrow(/deliverable-provenance\.json is corrupt/)
    }
    const outsideProv = join(h.tempRoot, 'outside-prov.json')
    writeFileSync(outsideProv, JSON.stringify({ [selfDir]: baseEntry }), 'utf8')
    rmSync(provPath)
    symlinkSync(outsideProv, provPath)
    expect(readHostDeliverableProvenance(h.dataDir, selfDir)).toBeUndefined()
    expect(() => recordHostDeliverableProvenance(h.dataDir, h.deskDir, selfDir, { seatId: 'research', role: 'author' }))
      .toThrow(/deliverable-provenance\.json is corrupt/)
    // Non-regular file (directory) at deliverable-provenance.json also fails closed on read & write.
    rmSync(provPath)
    mkdirSync(provPath)
    expect(readHostDeliverableProvenance(h.dataDir, selfDir)).toBeUndefined()
    expect(() => recordHostDeliverableProvenance(h.dataDir, h.deskDir, selfDir, { seatId: 'research', role: 'author' }))
      .toThrow(/deliverable-provenance\.json is corrupt/)
  })

  it('& BUG-660: ratchets classification on the collection and trust PER DOCUMENT without downgrading', async () => {
    const h = await createRealCabinetHarness()
    harnesses.push(h)

    const srcUntrusted = join(h.tempRoot, 'untrusted.md')
    const srcCurated = join(h.tempRoot, 'curated.md')
    writeFileSync(srcUntrusted, '# Untrusted note\n', 'utf8')
    writeFileSync(srcCurated, '# Curated note\n', 'utf8')

    // 1. Single-collection index.yaml: (internal, curated) -> (confidential, external-untrusted), never downgraded afterward
    const singleDir = join(h.tempRoot, 'kb-single')
    mkdirSync(singleDir, { recursive: true })
    writeFileSync(join(singleDir, 'index.yaml'), [
      'id: handbook',
      'title: Handbook',
      'description: Notes',
      'classification: internal',
      'trust: curated',
      '',
    ].join('\n'), 'utf8')
    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: srcUntrusted,
      targetDir: singleDir,
      fileName: 'untrusted.md',
      indexMeta: { id: 'handbook', title: 'Handbook', description: 'Notes', classification: 'confidential', trust: 'external-untrusted' },
    })
    const singleAfterUp = readFileSync(join(singleDir, 'index.yaml'), 'utf8')
    expect(singleAfterUp).toContain('classification: confidential')
    // BUG-660: the untrusted document is registered individually; the collection stays curated.
    expect(singleAfterUp).toContain('trust: curated')
    expect(singleAfterUp).toContain('untrustedFiles:')
    expect(singleAfterUp).toContain('untrusted.md')
    const afterUp = discoverKnowledgeDirectory(h.tempRoot, {
      defaultId: 'fallback',
      defaultTitle: 'Fallback',
      defaultDescription: '',
      scope: 'shared',
      relDir: 'kb-single',
      defaultClassification: 'internal',
      defaultTrust: 'curated',
    })[0]
    expect(afterUp).toBeDefined()
    if (afterUp !== undefined) {
      expect(fileTrustForCollection(afterUp, join(singleDir, 'untrusted.md'))).toBe('external-untrusted')
      expect(fileTrustForCollection(afterUp, join(singleDir, 'curated.md'))).toBe('curated')
    }

    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: srcCurated,
      targetDir: singleDir,
      fileName: 'curated.md',
      indexMeta: { id: 'handbook', title: 'Handbook', description: 'Notes', classification: 'public', trust: 'curated' },
    })
    const singleAfterDownAttempt = readFileSync(join(singleDir, 'index.yaml'), 'utf8')
    expect(singleAfterDownAttempt).toContain('classification: confidential')
    // A curated ingest never un-registers an existing untrusted document (monotonic).
    expect(singleAfterDownAttempt).toContain('untrusted.md')

    // 2. Multi-collection index.yaml: ratchets entries mounted at path `.` while leaving sibling subdirs untouched
    const multiDir = join(h.tempRoot, 'kb-multi')
    mkdirSync(multiDir, { recursive: true })
    writeFileSync(join(multiDir, 'index.yaml'), [
      'collections:',
      '  - id: root-col',
      '    title: Root',
      '    path: .',
      '    classification: internal',
      '    trust: curated',
      '  - id: sub-col',
      '    title: Sub',
      '    path: sub',
      '    classification: public',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: srcUntrusted,
      targetDir: multiDir,
      indexEntryId: 'root-col',
      fileName: 'untrusted.md',
      indexMeta: { id: 'root-col', title: 'Root', description: 'Root', classification: 'confidential', trust: 'external-untrusted' },
    })
    const multiAfter = readFileSync(join(multiDir, 'index.yaml'), 'utf8')
    // Classification still ratchets on the OWNING entry (BUG-645); neither entry's trust is rewritten,
    // because the untrusted document is registered individually (BUG-660).
    expect(multiAfter).toMatch(/id: root-col[\s\S]*?classification: confidential/)
    expect(multiAfter).toMatch(/id: sub-col[\s\S]*?classification: public/)
    expect(multiAfter.match(/trust: curated/gu)?.length).toBe(2)
    expect(multiAfter).toContain('untrusted.md')
  })

  it('refuses symlink targets in stageSeatArtifacts, rolls back cleanly, and flags corrupt memory-proposals ledgers', async () => {
    const h = await createRealCabinetHarness()
    harnesses.push(h)

    // 1. stageSeatArtifacts + rollbackSeatArtifactsOnDisk removes newly staged dir cleanly AND restores prior bytes
    const staged = stageSeatArtifacts(h.dataDir, 'new-advisor', { 'SOUL.md': '# Soul\n', 'MEMORY.md': '# Mem\n' })
    const advisorDir = join(h.dataDir, 'advisors', 'new-advisor')
    expect(existsSync(join(advisorDir, 'SOUL.md'))).toBe(true)
    rollbackSeatArtifactsOnDisk(h.dataDir, staged)
    expect(existsSync(advisorDir)).toBe(false)

    mkdirSync(advisorDir, { recursive: true })
    writeFileSync(join(advisorDir, 'SOUL.md'), 'PRIOR_SOUL', 'utf8')
    const overwriteSnap = stageSeatArtifacts(h.dataDir, 'new-advisor', { 'SOUL.md': 'NEXT_SOUL', 'MEMORY.md': 'NEXT_MEM' })
    expect(readFileSync(join(advisorDir, 'SOUL.md'), 'utf8')).toBe('NEXT_SOUL')
    rollbackSeatArtifactsOnDisk(h.dataDir, overwriteSnap)
    expect(readFileSync(join(advisorDir, 'SOUL.md'), 'utf8')).toBe('PRIOR_SOUL')
    expect(existsSync(join(advisorDir, 'MEMORY.md'))).toBe(false)

    // 2. stageSeatArtifacts refuses symlinked leaf without leaving partial files on disk
    const outsideSecret = join(h.tempRoot, 'outside-soul.md')
    writeFileSync(outsideSecret, 'ORIGINAL_OUTSIDE_SECRET', 'utf8')
    const symAdvisorDir = join(h.dataDir, 'advisors', 'sym-advisor')
    mkdirSync(symAdvisorDir, { recursive: true })
    symlinkSync(outsideSecret, join(symAdvisorDir, 'MEMORY.md'))
    expect(() => stageSeatArtifacts(h.dataDir, 'sym-advisor', { 'seat.yaml': 'partial', 'MEMORY.md': 'OVERWRITTEN' })).toThrow(/symbolic link|escaped/i)
    expect(readFileSync(outsideSecret, 'utf8')).toBe('ORIGINAL_OUTSIDE_SECRET')
    expect(existsSync(join(symAdvisorDir, 'seat.yaml'))).toBe(false)

    // 3. stageSeatArtifacts refuses a symlinked `advisors/` parent dir without creating directories outside dataDir
    const outsideAdvisorsRoot = join(h.tempRoot, 'outside-advisors')
    const symDataDir = join(h.tempRoot, 'sym-data-dir')
    mkdirSync(outsideAdvisorsRoot, { recursive: true })
    mkdirSync(symDataDir, { recursive: true })
    symlinkSync(outsideAdvisorsRoot, join(symDataDir, 'advisors'))
    expect(() => stageSeatArtifacts(symDataDir, 'escaped-seat', { 'SOUL.md': 'x' })).toThrow(/symbolic link|escaped/i)
    expect(existsSync(join(outsideAdvisorsRoot, 'escaped-seat'))).toBe(false)

    // 4. rollbackIngestedKnowledgeFile works via symlinked ancestor dir (e.g. macOS /tmp -> /private/tmp)
    //    AND refuses deleting an outside file pointed to by a symlinked leaf
    const realKbParent = join(h.tempRoot, 'real-kb-parent')
    const symlinkedParent = join(h.tempRoot, 'sym-kb-parent')
    const kbDirReal = join(realKbParent, 'kb-rollback')
    const archiveDirReal = join(kbDirReal, '.archive')
    mkdirSync(archiveDirReal, { recursive: true })
    symlinkSync(realKbParent, symlinkedParent)
    const kbDirViaLink = join(symlinkedParent, 'kb-rollback')
    const stagedFileViaLink = join(kbDirViaLink, 'policy.md')
    const archivedFileViaLink = join(kbDirViaLink, '.archive', '2026-policy.md')
    writeFileSync(join(kbDirReal, 'policy.md'), 'NEW_VERSION', 'utf8')
    writeFileSync(join(archiveDirReal, '2026-policy.md'), 'OLD_VERSION', 'utf8')
    rollbackIngestedKnowledgeFile({
      targetDir: kbDirViaLink,
      writtenAbsPath: stagedFileViaLink,
      archivedAbsPath: archivedFileViaLink,
      supersededFileName: 'policy.md',
    })
    expect(readFileSync(join(kbDirReal, 'policy.md'), 'utf8')).toBe('OLD_VERSION')
    expect(existsSync(join(archiveDirReal, '2026-policy.md'))).toBe(false)

    // Outside file linked into kbDir must NOT be deleted by rollbackIngestedKnowledgeFile
    const outsideVictim = join(h.tempRoot, 'victim.md')
    writeFileSync(outsideVictim, 'MUST_SURVIVE', 'utf8')
    symlinkSync(outsideVictim, join(kbDirReal, 'sym-leaf.md'))
    rollbackIngestedKnowledgeFile({
      targetDir: kbDirReal,
      writtenAbsPath: join(kbDirReal, 'sym-leaf.md'),
    })
    expect(readFileSync(outsideVictim, 'utf8')).toBe('MUST_SURVIVE')

    // 5. selectMemoryProposalView reports memoryProposalsError: false on valid/absent ledger and true on corrupt ledger
    const cleanView = selectMemoryProposalView(h.dataDir)
    expect(cleanView.memoryProposalsError).toBe(false)
    const proposalsPath = join(h.dataDir, 'shared', 'memory-proposals.json')
    writeFileSync(proposalsPath, '{corrupt json', 'utf8')
    const corruptView = selectMemoryProposalView(h.dataDir)
    expect(corruptView.memoryProposalsError).toBe(true)
    expect(corruptView.memoryProposals).toEqual([])
    expect(corruptView.memoryProposalHistory).toEqual([])
  })
})

describe('Desk migration destination containment (BUG-1038)', () => {
  it('never follows a pre-existing destination symlink when migrating desk contents', () => {
    const root = mkdtempSync(join(tmpdir(), 'cabinet-migrate-'))
    try {
      const oldDesk = join(root, 'old-desk')
      const newDesk = join(root, 'new-desk')
      const outside = join(root, 'outside')
      mkdirSync(join(oldDesk, 'deliverables'), { recursive: true })
      mkdirSync(newDesk, { recursive: true })
      mkdirSync(outside, { recursive: true })
      writeFileSync(join(oldDesk, 'deliverables', 'secret.md'), 'CONFIDENTIAL DELIVERABLE', 'utf8')
      writeFileSync(join(oldDesk, 'top.md'), 'TOP SECRET', 'utf8')
      writeFileSync(join(oldDesk, 'clean.md'), 'ok', 'utf8')
      symlinkSync(outside, join(newDesk, 'deliverables'))
      symlinkSync(join(outside, 'victim.md'), join(newDesk, 'top.md'))

      const result = migrateDeskContents(oldDesk, newDesk)
      expect(existsSync(join(outside, 'secret.md'))).toBe(false)
      expect(existsSync(join(outside, 'victim.md'))).toBe(false)
      expect(result.migratedFiles).toBe(1)
      expect(result.skippedConflicts).toBeGreaterThanOrEqual(2)
      expect(readFileSync(join(newDesk, 'clean.md'), 'utf8')).toBe('ok')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('counts unreadable dirs and un-stat-able source entries as skippedConflicts without creating empty destination dirs', () => {
    const root = mkdtempSync(join(tmpdir(), 'cabinet-migrate-statfail-'))
    const oldDesk = join(root, 'old-desk')
    const newDesk = join(root, 'new-desk')
    const lockedSub = join(oldDesk, 'locked')
    const noExecSub = join(oldDesk, 'no-exec')
    mkdirSync(lockedSub, { recursive: true })
    mkdirSync(noExecSub, { recursive: true })
    mkdirSync(newDesk, { recursive: true })
    writeFileSync(join(lockedSub, 'secret.md'), 'cannot readdir', 'utf8')
    writeFileSync(join(noExecSub, 'secret.md'), 'cannot lstat', 'utf8')
    writeFileSync(join(oldDesk, 'ok.md'), 'ok', 'utf8')
    try {
      if (process.getuid?.() !== 0) {
        // 0o000 fails readdirSync on lockedSub; 0o400 (+r-x) lets readdirSync pass and fails lstatSync on its child.
        chmodSync(lockedSub, 0o000)
        chmodSync(noExecSub, 0o400)
        const result = migrateDeskContents(oldDesk, newDesk)
        chmodSync(lockedSub, 0o755)
        chmodSync(noExecSub, 0o755)
        expect(result.migratedFiles).toBe(1)
        expect(result.skippedConflicts).toBeGreaterThanOrEqual(2)
        expect(existsSync(join(newDesk, 'locked'))).toBe(false)
        expect(existsSync(join(newDesk, 'no-exec', 'secret.md'))).toBe(false)
      }
    } finally {
      try { chmodSync(lockedSub, 0o755) } catch { /* ignore */ }
      try { chmodSync(noExecSub, 0o755) } catch { /* ignore */ }
      rmSync(root, { recursive: true, force: true })
    }
  })
})
