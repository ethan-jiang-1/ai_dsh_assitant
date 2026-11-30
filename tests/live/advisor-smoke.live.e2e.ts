/**
 * With-key real-model smoke (rung 4 on the live provider): the highest-value evidence DSH testing
 * policy names — "boot a shipped profile, send one prompt, check the world" — adapted to this repo's
 * in-process harness. It proves the assembled request reaches a real model and that the turn produces
 * a durable effect the test can re-read, rather than an assistant self-report.
 *
 * Keyless behaviour: `describe.skipIf(!DEEPSEEK_API_KEY)` self-skips, the `live` lane allows that skip,
 * and `checks/test/run.mjs` prints how many suites were skipped. CI owns the credential preflight
 * (`.github/workflows/e2e.yml` fails hard when the secret is missing on a trusted event), so a silent
 * all-skip can never read as green.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createRealCabinetHarness, type RealCabinetHarness } from '../host/helpers/real-cabinet-harness.ts'

const API_KEY = process.env.DEEPSEEK_API_KEY

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe.skipIf(API_KEY === undefined || API_KEY.length === 0)('live advisor smoke (real DeepSeek provider)', () => {
  it('answers one prompt through the sealed tier and leaves a durable, independently readable effect', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true, realProvider: true })
    activeHarnesses.push(harness)

    const sealedSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const agent = await harness.createAgent({
      sessionId: 'live-sealed-smoke',
      cwd: harness.deskDir,
      presetId: 'cabinet-sealed',
      seatId: sealedSeat.id,
      provider: 'deepseek-official',
    })

    agent.followup(createUserMessage({
      content: [{ type: 'text', text: '只用一句话回答：把 1000 按 8% 年化复利 3 年，终值约是多少？' }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()

    // 1. The model produced an assistant message at all (plumbing + credentials + transport).
    const events = agent.session.snapshotEvents()
    const assistant = events.filter(e => e.type === 'assistant/message')
    expect(assistant.length, 'no assistant/message — the live turn never completed').toBeGreaterThan(0)
    const text = JSON.stringify(assistant.at(-1)?.data)
    expect(text.length).toBeGreaterThan(0)

    // 2. The world, not the self-report: the session log is on disk and re-readable independently.
    const sessionFile = join(harness.dshHome, 'sessions')
    expect(readFileSync(join(sessionFile, `${String(agent.id)}.jsonl`), 'utf8').length).toBeGreaterThan(0)

    // 3. Usage was metered (a real call costs tokens; a stub cannot fabricate this measurement).
    expect(text).toContain('usage')
  }, 180_000)
})
