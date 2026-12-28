/**
 * With-key real-model smoke (rung 4 on the live provider): the highest-value evidence DSH testing
 * policy names — "boot a shipped profile, send one prompt, check the world" — adapted to this repo's
 * in-process harness. It proves the assembled request reaches a real model via DSH's native
 * `@deepseek-ai/dsh-credentials-local` store (supporting both `deepseek-official` API keys and
 * `deepseek-account` OAuth grants) and that the turn produces a durable effect the test can re-read.
 *
 * Credential resolution (`tools/dev/lib/dev-credentials.ts`):
 * 1. Explicit `DEEPSEEK_API_KEY` env var (CI `.github/workflows/e2e.yml` or one-off override)
 * 2. DSH native `<devHome>/.credentials.yaml` (`runtime/harness-home` or `$ASSISTANT_DSH_HOME`)
 * 3. Legacy `<repo>/.env.local` fallback
 *
 * Keyless / opt-out behaviour: `describe.skipIf(...)` self-skips when no DSH credential is present
 * (or `ASSISTANT_SKIP_LIVE=1`), the `live` lane allows that skip, and `checks/test/run.ts` prints
 * how many suites were skipped. CI owns the credential preflight (`.github/workflows/e2e.yml`).
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createRealCabinetHarness, REPO_ROOT, type RealCabinetHarness } from '../host/helpers/real-cabinet-harness.ts'
import { describeCredentialSource, resolveDshLiveCredentials } from '../../tools/dev/lib/dev-credentials.ts'

const LIVE_CREDS = process.env.ASSISTANT_SKIP_LIVE === '1'
  ? undefined
  : resolveDshLiveCredentials({ repoRoot: REPO_ROOT })

if (LIVE_CREDS === undefined && process.env.ASSISTANT_SKIP_LIVE !== '1') {
  const blocked = {
    status: 'BLOCKED',
    suite: 'tests/live/advisor-smoke.live.e2e.ts',
    reason: 'No DSH credential found in DEEPSEEK_API_KEY, runtime/harness-home/.credentials.yaml, '
      + '$ASSISTANT_DSH_HOME/.credentials.yaml, or .env.local',
    runnableCommand: 'DEEPSEEK_API_KEY=<key> pnpm tdd tests/live/advisor-smoke.live.e2e.ts',
    alternative: 'Sign in via pnpm start to populate DSH native .credentials.yaml',
  }
  process.stderr.write(`${JSON.stringify(blocked)}\n`)
}

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

describe.skipIf(LIVE_CREDS === undefined)(`live advisor smoke (${LIVE_CREDS ? describeCredentialSource(LIVE_CREDS) : 'no DSH credentials'})`, () => {
  it('answers one prompt through the sealed tier via DSH native credentials and leaves a durable, independently readable effect', async () => {
    const creds = LIVE_CREDS!
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      realProvider: true,
      liveCredentials: creds,
    })
    activeHarnesses.push(harness)

    const sealedSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    const agent = await harness.createAgent({
      sessionId: 'live-sealed-smoke',
      cwd: harness.deskDir,
      presetId: 'cabinet-sealed',
      seatId: sealedSeat.id,
      provider: creds.provider,
      model: creds.defaultModel,
    })

    agent.followup(createUserMessage({
      content: [{ type: 'text', text: '只用一句话回答：把 1000 按 8% 年化复利 3 年，终值约是多少？' }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()

    // 1. The model produced an assistant message at all (plumbing + DSH credentials + transport).
    const events = agent.session.snapshotEvents()
    const assistant = events.filter(e => e.type === 'assistant/message')
    expect(assistant.length, 'no assistant/message — the live turn never completed').toBeGreaterThan(0)
    const text = JSON.stringify(assistant.at(-1)?.data)
    expect(text.length).toBeGreaterThan(0)

    // 2. The world, not the self-report: the session log is on disk and re-readable independently.
    const persistedJsonl = await harness.readPersistedSessionJsonl(String(agent.id))
    expect(persistedJsonl.length).toBeGreaterThan(0)
    expect(existsSync(join(harness.dshHome, '.credentials.yaml'))).toBe(true)

    // 3. Usage was metered (a real call costs tokens; a stub cannot fabricate this measurement).
    expect(text).toContain('usage')
  }, 180_000)
})
