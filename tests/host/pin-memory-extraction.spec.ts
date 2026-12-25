/**
 * Pin-memory extraction invariant: only unfenced prose may become a memory candidate.
 *
 * CommonMark fences come in tilde and variable-length backtick forms; a code example (even a
 * 3-backtick block nested inside a 4-backtick outer fence) must never be pinned into memory, and
 * a reply made only of fenced code must fail closed as `empty_extract`.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { handlePinMemory } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function setup(): Promise<RealCabinetHarness> {
  const h = await createRealCabinetHarness({ reconcileRoster: true })
  harnesses.push(h)
  return h
}

async function primarySessionId(h: RealCabinetHarness): Promise<string> {
  const seat = h.host.getManifest().seats.find(s => s.primary) ?? h.host.getManifest().seats[0]
  if (seat === undefined) throw new Error('default pack has no seat to pin memory from')
  return seat.currentSessionId ?? await h.roster!.ensureSeatSession(seat.id)
}

function pin(h: RealCabinetHarness, sessionId: string, text: string): Promise<Response> {
  return handlePinMemory(h.ctx, h.host, new Request('http://cabinet.local/api/cabinet.pin-memory', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, text }),
  }))
}

describe('pin-memory fenced-code extraction', () => {
  it('drops tilde fences and 4+ backtick outer fences while keeping the surrounding prose', async () => {
    const h = await setup()
    const sessionId = await primarySessionId(h)

    const tilde = await pin(h, sessionId, '结论：保留这一行\n~~~json\n{"secret":"do-not-pin"}\n~~~\n结尾也保留')
    expect(tilde.status).toBe(200)
    const tildeJson = await tilde.json() as { proposal?: { bullet?: string } }
    expect(tildeJson.proposal?.bullet).toContain('结论：保留这一行')
    expect(tildeJson.proposal?.bullet).toContain('结尾也保留')
    expect(tildeJson.proposal?.bullet).not.toContain('do-not-pin')

    // A 3-backtick block nested inside a 4-backtick outer fence is still the outer block's content.
    const nested = await pin(
      h,
      sessionId,
      '先看这个例子：\n````md\n```js\nconst leaked = 1\n```\n````\n真正的结论在此',
    )
    expect(nested.status).toBe(200)
    const nestedJson = await nested.json() as { proposal?: { bullet?: string } }
    expect(nestedJson.proposal?.bullet).toContain('真正的结论在此')
    expect(nestedJson.proposal?.bullet).not.toContain('leaked')
    expect(nestedJson.proposal?.bullet).not.toContain('js')
  }, 120_000)

  it('fails closed as empty_extract when the reply contains only fenced code', async () => {
    const h = await setup()
    const sessionId = await primarySessionId(h)

    for (const text of [
      '~~~json\n{"a":1}\n~~~',
      '````\n```js\nleak()\n```\n````',
    ]) {
      const res = await pin(h, sessionId, text)
      expect(res.status).toBe(422)
      const json = await res.json() as { errorCode?: string }
      expect(json.errorCode).toBe('empty_extract')
    }
  }, 120_000)
})
