/**
 * The built-in citation gate must use the same complete HardGuardContext as the host tool:
 * a citation into another seat's confidential authorizedDir is denied before the file is read.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(harness => harness.dispose()))
})

describe('verify_deliverable citation hard guard', () => {
  it('refuses another seat confidential citation before reading while keeping an own-workspace citation green', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)

    const manifest = h.host.getManifest()
    const sealed = manifest.seats.find(seat => seat.preset === 'cabinet-sealed')
    const external = manifest.seats.find(seat => seat.preset === 'cabinet-external')
    if (sealed === undefined || external === undefined) throw new Error('fixture: missing sealed/external seats')

    const bundle = join(h.deskDir, 'deliverables', 'citation-guard')
    const vault = join(bundle, 'vault')
    mkdirSync(vault, { recursive: true })
    writeFileSync(join(vault, 'secret.md'), '# Vault\n\nCONFIDENTIAL_CITATION_GUARD_PAYLOAD\n', 'utf8')
    writeFileSync(join(bundle, 'own.md'), '# Own\n\nALLOWED_CITATION_PAYLOAD\n', 'utf8')
    writeFileSync(
      join(bundle, 'README.md'),
      '# Citation guard\n\n## Evidence\n- `deliverables/citation-guard/own.md`\n- `deliverables/citation-guard/vault/secret.md`\n',
      'utf8',
    )

    // A sealed seat's confidential authorizedDir nested inside the external seat's workspace is
    // still a cross-seat sensitive root. The top-level guard only sees file_path/workspace; the
    // citation target lives in Markdown and must be caught by the built-in citation guard.
    h.host.commitManifest({
      ...manifest,
      seats: manifest.seats.map(seat => seat.id === sealed.id
        ? { ...seat, authorizedDirs: [...seat.authorizedDirs, { path: vault, mode: 'read' as const, classification: 'confidential' as const }] }
        : seat),
    }, manifest.revision)

    const agent = await h.createAgent({
      sessionId: 'verify-citation-guard',
      cwd: h.deskDir,
      presetId: 'cabinet-external',
      seatId: external.id,
    })

    const res = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-citation-guard'),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/citation-guard/README.md' },
      agent,
      signal: new AbortController().signal,
    })
    expect(res.isError).toBe(false)
    const value = res.value as { ok: boolean; issues: string[] }
    expect(value.ok).toBe(false)
    expect(value.issues.some(issue => issue.includes('citation "deliverables/citation-guard/vault/secret.md" refused by hard guard'))).toBe(true)
    expect(value.issues.some(issue => issue.includes('own.md'))).toBe(false)
    expect(h.host.taint.effective(String(agent.id)).confidentialRead).toBe(false)
  })
})
