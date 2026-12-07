/**
 * Rung 5 — assembled transcript, multi-turn edition (`docs/testing.md` §五).
 *
 * `prompt-and-schema-snapshot.spec.ts` freezes what ONE assembled request looks like per preset. This
 * spec freezes what a whole cabinet JOURNEY looks like: every model call, every tool round trip, every
 * subagent spawn, as three persisted Session logs (Lobby → Matter → sealed specialist). The committed
 * `tests/fixtures/scenarios/<name>/session[.N].v4.jsonl` files are the `dsh-llm-replay` input AND the
 * expected output — the vendor `snapshots/` normalization fixed point (see `vendor/dsh/snapshots/AGENTS.md`).
 *
 * Mode: `DSH_SNAPSHOT=replay` (default; CI) compares read-only. `DSH_SNAPSHOT=refresh` rewrites the
 * committed logs from a fresh harvest and every diff is reviewed by a human in the same PR.
 * Run refresh twice: the second run must produce zero diff, or the fixed point is broken.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { parseSessionLog } from '@deepseek-ai/dsh-llm-replay'
import { loadMatters } from 'cabinet-core'
import {
  createRealCabinetHarness,
  serializeRawSessionLog,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'
import {
  assertNoUnknownToolInTranscript,
  loadScenarioDirectory,
  normalizeTranscript,
  readCommittedTranscript,
  userMessages,
} from './helpers/scenario-transcript.ts'

/** `CABINET_UPDATE_SNAPSHOTS=1` is the legacy alias kept for parity with the prompt golden spec. */
const SNAPSHOT_MODE = process.env.DSH_SNAPSHOT ?? (process.env.CABINET_UPDATE_SNAPSHOTS === '1' ? 'refresh' : 'replay')
if (SNAPSHOT_MODE !== 'replay' && SNAPSHOT_MODE !== 'refresh') {
  throw new Error(`DSH_SNAPSHOT must be "replay" or "refresh", received "${SNAPSHOT_MODE}"`)
}
const UPDATE = SNAPSHOT_MODE === 'refresh'

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

function finalAssistantText(session: { deriveMessages(): readonly { role: string; content: unknown }[] }): string {
  const last = session.deriveMessages().at(-1)
  if (last === undefined || last.role !== 'assistant' || !Array.isArray(last.content)) return ''
  return last.content
    .filter((b): b is { type: string; text: string } => typeof b === 'object' && b !== null && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string')
    .map(b => b.text)
    .join('')
}

describe('Committed scenario transcripts replay through the real AgentLoop (rung 5)', () => {
  it('open-matter-ask-sealed: Lobby opens a Matter, the Matter asks the sealed finance seat, and all three logs land byte-identical', async () => {
    const scenario = loadScenarioDirectory('open-matter-ask-sealed')
    const committed = readCommittedTranscript(scenario)
    expect(committed).toHaveLength(3)
    const [lobbyPrompt] = userMessages(committed[0]!)
    const [matterPrompt] = userMessages(committed[1]!)
    expect(lobbyPrompt, 'primary fixture carries the Lobby user turn').toBeTypeOf('string')
    expect(matterPrompt, 'first child fixture carries the Matter user turn').toBeTypeOf('string')
    /** World oracle — the title the real `cabinet_open_matter` must leave on disk. */
    const MATTER_TITLE = 'Q4 投资回报测算'

    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    // ONE mount for the whole journey: llm-replay binds the three committed scripts to the live
    // sessions by first model call — Lobby (primary), then Matter (child 1), then the sealed
    // specialist (child 2) — and each cursor advances across both user turns.
    const replay = harness.installScenarioReplay(scenario.dir)

    // Phase 1 — Lobby calls cabinet_open_matter; the spawned Matter thread greets on its own.
    const primarySeat = harness.host.getManifest().seats.find(s => s.primary)!
    const lobby = harness.ctx.agents.get(primarySeat.currentSessionId as never)!
    expect(lobby).toBeDefined()
    lobby.followup(createUserMessage({
      content: [{ type: 'text', text: lobbyPrompt! }],
      source: { kind: 'user' },
    }))
    await lobby.whenIdle()
    const matters = loadMatters(harness.dataDir)
    expect(matters.kind).toBe('ok')
    const matterRecord = (matters.kind === 'ok' ? matters.value : []).find(m => m.title === MATTER_TITLE)
    expect(matterRecord, 'cabinet_open_matter persisted the matter record').toBeDefined()
    const matterAgent = harness.ctx.agents.get(matterRecord!.sessionId as never)!
    expect(matterAgent).toBeDefined()
    await matterAgent.whenIdle()

    // Phase 2 — the Matter dispatches to the sealed finance seat (wait: true); the spawned
    // specialist runs a real cabinet_calc and never sees cabinet_ask inside the child.
    const financeSeat = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')!
    matterAgent.followup(createUserMessage({
      content: [{ type: 'text', text: matterPrompt! }],
      source: { kind: 'user' },
    }))
    await matterAgent.whenIdle()
    replay.assertConsumed()

    expect(finalAssistantText(matterAgent.session)).toContain('1259.712')
    const updatedMatter = harness.host.getMatterById(matterRecord!.matterId)!
    const childSessionId = updatedMatter.specialistChildren?.[financeSeat.id]
    expect(childSessionId, 'matter records its sealed specialist child').toBeDefined()

    // Harvest all three roles while the harness is still alive: live sessions via the in-memory
    // log, the settled (disposed) specialist via SessionPersistence.
    const lobbyRaw = serializeRawSessionLog(lobby.session)
    const matterRaw = serializeRawSessionLog(matterAgent.session)
    const sealedRaw = await harness.readPersistedSessionJsonl(childSessionId!)
    const sealedEvents = parseSessionLog(sealedRaw)
    const sealedToolCalls = sealedEvents.flatMap(e => (e.type === 'tool/call' ? [e.data.name] : []))
    expect(sealedToolCalls).toContain('cabinet_calc')
    expect(sealedToolCalls).not.toContain('cabinet_ask')
    // The real `cabinet_calc` must actually compute, not merely be called: the committed transcript
    // exposed that the legacy hand-coded chunk passed `{ mode, expression }` where the tool wants
    // `{ code }`, so the call errored while the scripted prose still claimed a result.
    const calcResults = sealedEvents.flatMap(e => (e.type === 'tool/result' ? [e.data.message] : []))
      .filter(message => message.toolCallId.startsWith('call-calc'))
    expect(calcResults).toHaveLength(1)
    expect(calcResults[0]!.isError).toBe(false)
    const calcText = calcResults[0]!.content[0]
    expect(calcText?.type).toBe('text')
    if (calcText?.type === 'text') expect(calcText.text).toMatch(/^CALC RESULT:\n/)

    const rawLogs = [lobbyRaw, matterRaw, sealedRaw]
    const paths = [scenario.primary, ...scenario.children]
    assertNoUnknownToolInTranscript(rawLogs, paths)

    const actual = normalizeTranscript(rawLogs, {
      dshHome: harness.dshHome,
      tempRoot: harness.tempRoot,
      cwd: harness.deskDir,
    })
    if (UPDATE) {
      for (const [index, path] of paths.entries()) writeFileSync(path, actual[index]!, 'utf8')
      return
    }
    // Soft assertions report every drifted role with its own diff — a Lobby drift must not hide a child drift.
    for (const [index, path] of paths.entries()) {
      expect.soft(existsSync(path), `missing committed fixture ${path}`).toBe(true)
      if (existsSync(path)) expect.soft(actual[index], `transcript drift in ${path}`).toBe(readFileSync(path, 'utf8'))
    }
  })

  it('negative control: assertNoUnknownToolInTranscript rejects poisoned tool/result logs before refresh or replay', () => {
    const scenario = loadScenarioDirectory('open-matter-ask-sealed')
    const committed = readCommittedTranscript(scenario)
    expect(() => assertNoUnknownToolInTranscript(committed)).not.toThrow()

    const poisonedLines = committed[0]!.trimEnd().split('\n').map((line) => {
      const parsed = JSON.parse(line) as { type?: string; data?: { message?: Record<string, unknown> } }
      if (parsed.type === 'tool/result' && parsed.data?.message !== undefined) {
        return JSON.stringify({
          ...parsed,
          data: {
            ...parsed.data,
            message: {
              ...parsed.data.message,
              isError: true,
              content: [{ type: 'text', text: 'Error: Unknown tool: cabinet_nonexistent' }],
              error: { message: 'Unknown tool: cabinet_nonexistent', info: { name: 'ToolNotFoundError', code: 'UNKNOWN_TOOL' } },
            },
          },
        })
      }
      return line
    })
    const poisonedLog = `${poisonedLines.join('\n')}\n`
    expect(() => assertNoUnknownToolInTranscript([poisonedLog], ['synthetic.v4.jsonl']))
      .toThrow(/UNKNOWN_TOOL/)
  })
})
