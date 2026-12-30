/**
 * Rung 2 — BUG-668 / S4: the three knowledge-ingest entry points must agree.
 *
 * The same delivered file, ingested by the SAME author seat, must land in the same place with the same
 * classification and the same trust whether it went through the principal's HTTP control plane
 * (`ingest-deliverable`) or through the model tool (`ingest_knowledge`). The only licensed difference
 * is `principalInitiated`, which lets the human plane target another scope.
 *
 * This is the entry-point axis of the fence matrix: BUG-657/661/665 were each "one entry point learned
 * a rule the others did not", so the assertion is equality across entry points, not a per-entry
 * expectation.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { handleGrowth } from '../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts'
import {
  createRealCabinetHarness,
  textStreamChunks,
  toolCallStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

interface IngestOutcome {
  readonly id?: unknown
  readonly status?: unknown
  readonly trust?: unknown
  readonly classification?: unknown
  readonly targetScope?: unknown
  readonly writtenRelPath?: unknown
  readonly collectionId?: unknown
  readonly sourceKind?: unknown
}

/** The most recent growth proposal written by an ingress, read back from disk. */
function latestProposal(harness: RealCabinetHarness): IngestOutcome {
  const raw = JSON.parse(readFileSync(join(harness.dataDir, 'shared', 'growth-proposals.json'), 'utf8')) as IngestOutcome[]
  const last = raw[raw.length - 1]
  if (last === undefined) throw new Error('no growth proposal was recorded')
  return last
}

describe('S4 knowledge ingest entry points agree', () => {
  it('deliverable ingest by the same external author is identical through HTTP and through the tool', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
    harnesses.push(harness)
    const external = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-external')
    expect(external).toBeDefined()
    if (external === undefined) return

    const bundleDir = join(harness.deskDir, 'deliverables', '2026-12-14-entry-parity')
    mkdirSync(bundleDir, { recursive: true })
    writeFileSync(join(bundleDir, 'README.md'), '# Parity bundle\n\none payload, two doors\n', 'utf8')

    // 1) Author a deliverable through the real `present` tool so the HTTP coordinate resolves.
    const sessionId = 'sess-entry-parity'
    const agent = await harness.createAgent({
      sessionId,
      presetId: 'cabinet-external',
      seatId: external.id,
      cwd: harness.deskDir,
    })
    const replay = harness.installReplay({
      entries: [
        {
          kind: 'chunks',
          chunks: toolCallStreamChunks('call-present', 'present', {
            files: [{ path: 'deliverables/2026-12-14-entry-parity/README.md', description: 'parity bundle' }],
          }),
        },
        { kind: 'chunks', chunks: textStreamChunks('presented') },
      ],
    })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'deliver it' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    replay.dispose()

    const presented = agent.session.snapshotEvents()
      .find(event => event.type === 'deliverables/presented') as { seq: number } | undefined
    expect(presented, 'the present tool must record a deliverables/presented event').toBeDefined()
    if (presented === undefined) return

    // 2) Principal plane: POST /api/cabinet.growth ingest-deliverable.
    const httpRes = await handleGrowth(harness.ctx, harness.host, harness.roster!, new Request(
      'http://cabinet.local/api/cabinet.growth',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'ingest-deliverable',
          actionUrl: `api/present.open?sessionId=${sessionId}&seq=${presented.seq}&index=0`,
          scope: 'seat',
          confirm: true,
        }),
      },
    ))
    const httpBody = await httpRes.json() as { ok?: boolean; status?: string; proposal?: IngestOutcome }
    expect(httpRes.status, JSON.stringify(httpBody)).toBe(200)
    expect(httpBody.status).toBe('applied')
    const viaHttp = latestProposal(harness)
    expect(viaHttp.writtenRelPath).toBeTruthy()

    // 3) Model tool: the same author, the same file.
    const toolRes = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('call-ingest'),
      name: 'ingest_knowledge',
      arguments: { sourcePath: 'deliverables/2026-12-14-entry-parity/README.md', scope: 'seat', confirm: true },
      agent,
      signal: AbortSignal.timeout(20_000),
    })
    expect(toolRes.isError, JSON.stringify(toolRes.content)).toBe(false)
    const viaTool = latestProposal(harness)

    // 4) Parity: the same destination, classification and trust.
    expect(viaTool.targetScope).toBe(viaHttp.targetScope)
    expect(viaTool.classification).toBe(viaHttp.classification)
    expect(viaTool.collectionId).toBe(viaHttp.collectionId)
    // Provenance is part of the answer: a wrapper that mislabels where the bytes came from is the
    // failure BUG-665 fixed, so the parity assertion has to include it.
    expect(viaTool.sourceKind).toBe('deliverable')
    expect(viaHttp.sourceKind).toBe('deliverable')
    expect(viaTool.trust).toBe('external-untrusted')
    expect(viaHttp.trust).toBe('external-untrusted')
    // B3-P0-1: the non-principal model door must queue an external-untrusted deliverable pending,
    // while the human HTTP door (principalInitiated) applies it directly. After explicit human
    // confirmation the tool proposal lands in the same place as the HTTP path.
    expect(viaHttp.status).toBe('applied')
    expect(viaTool.status).toBe('pending')
    expect(viaTool.writtenRelPath).toBeUndefined()
    const confirmed = await harness.ctx.cabinetGrowth!.resolveProposal(
      String(viaTool.id),
      'confirm',
      undefined,
      { confirmUntrusted: true },
    )
    expect(confirmed.ok).toBe(true)
    const viaToolAfterConfirm = latestProposal(harness)
    expect(viaToolAfterConfirm.writtenRelPath).toBe(viaHttp.writtenRelPath)

    // 5) World: the file really is in the seat library and indexed as untrusted.
    expect(existsSync(join(harness.dataDir, String(viaHttp.writtenRelPath)))).toBe(true)
    const indexYaml = readFileSync(join(harness.dataDir, 'advisors', external.id, 'knowledge', 'index.yaml'), 'utf8')
    expect(indexYaml).toContain('trust:')
    // A second ingest of the same content is idempotent on the collection, not a new collection id.
    expect(String(viaToolAfterConfirm.collectionId)).toBe(String(viaHttp.collectionId))
  }, 60_000)
})
