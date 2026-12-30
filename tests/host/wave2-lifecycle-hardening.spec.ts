/**
 * Wave 2 lifecycle hardening (B1-P0-2 / B1-P0-3 / B1-P1-1).
 *
 * - F1=A: an archived matter whose session still points at the old desk is transparently moved
 *   onto a fresh session in the relocated desk on reopen, keeping prior session ids as history.
 * - F2=A: specialist child signatures persist in `matters.json`, survive `agent/disposed`, and let
 *   a second dispatch cold-resume the same child through the native `subagents.sendMessage`.
 * - B1-P0-3: a lazy seat whose work runs in a bound dispatch child counts as busy, so disabling it
 *   mid-flight is refused instead of letting the child keep writing under a revoked seat.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  seedTestMatter,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Wave 2 lifecycle hardening', () => {
  it('transparently migrates an archived matter onto the relocated desk on reopen (F1=A)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const primary = harness.host.getManifest().seats.find(s => s.primary === true)!
    const replay = harness.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('matter ack') }] })
    const { matter } = await harness.roster!.openMatter({
      title: '搬家重开验证',
      brief: '跨搬家的长期事项，请保留上下文',
      originSessionId: primary.currentSessionId!,
    })
    const matterAgent = harness.ctx.agents.get(SessionId(matter.sessionId))!
    await matterAgent.whenIdle()
    replay.dispose()
    const originalSid = matter.sessionId
    expect(harness.host.getMatterById(matter.matterId)?.deskDir).toBe(harness.deskDir)

    const archived = await harness.roster!.closeAndArchiveMatter(matter.matterId)
    expect(archived.status).toBe('archived')

    const newDesk = join(harness.tempRoot, 'moved-desk-f1')
    mkdirSync(newDesk, { recursive: true })
    await harness.roster!.relocateDeskDir(newDesk)
    expect(harness.host.deskDir).toBe(newDesk)

    const reopened = await harness.roster!.reopenMatter(matter.matterId)
    expect(reopened.status).not.toBe('archived')
    expect(reopened.sessionId).not.toBe(originalSid)
    expect(reopened.deskDir).toBe(newDesk)
    expect(reopened.previousSessionIds).toContain(originalSid)
    expect(harness.host.getMatterBySessionId(reopened.sessionId)?.matterId).toBe(matter.matterId)

    const resolved = await harness.ctx.sessionController.resolveAgent(SessionId(reopened.sessionId))
    expect('error' in resolved).toBe(false)
    if (!('error' in resolved)) {
      expect(resolved.agent.session.header.cwd).toBe(newDesk)
    }
    expect(harness.ctx.workspaceRegistry.archivedSessionIds.map(String)).toContain(originalSid)
  }, 30_000)

  it('persists specialist child signatures and cold-resumes via subagents.sendMessage (F2=A)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const secretarySeat = manifest.seats.find(s => s.preset === 'cabinet-general' && s.primary !== true)!

    const matterSid = 'w2-f2-matter'
    seedTestMatter(harness.host, {
      matterId: 'mtr-w2-f2',
      title: 'F2 续聊验证',
      status: 'active',
      originSessionId: primarySeat.currentSessionId!,
      sessionId: matterSid,
      summary: 'Test matter',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      deskDir: harness.deskDir,
    })
    const matterAgent = await harness.createAgent({
      sessionId: matterSid,
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })

    const realSubagents = harness.ctx.get('subagents') as {
      startActivation: ((...args: unknown[]) => unknown) | undefined
      sendMessage: ((...args: unknown[]) => unknown) | undefined
    }
    const origStart = realSubagents.startActivation
    const origSend = realSubagents.sendMessage
    let spawnCount = 0
    let childSid = ''
    realSubagents.startActivation = (...args: unknown[]) => {
      spawnCount += 1
      const opts = args[0] as { childId: SessionId }
      childSid = String(opts.childId)
      return {
        childId: opts.childId,
        result: Promise.resolve({ stopReason: 'completed', output: [{ type: 'text', text: 'first pass' }] }),
      }
    }
    let sentTo = ''
    let sendCount = 0
    realSubagents.sendMessage = async (...args: unknown[]) => {
      sendCount += 1
      sentTo = String(args[1])
    }
    try {
      const first = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('w2-f2-ask-1'),
        name: 'cabinet_ask',
        arguments: { to: secretarySeat.id, title: 'first', brief: 'First pass', wait: false },
        agent: matterAgent,
        signal: new AbortController().signal,
      })
      expect(first.isError).toBe(false)
      const firstDid = (first.value as { dispatchId: string }).dispatchId
      await vi.waitFor(() => {
        const matterNow = harness.host.getMatterById('mtr-w2-f2')
        expect(matterNow?.specialistChildren?.[secretarySeat.id]).toBe(childSid)
        expect(matterNow?.specialistChildSignatures?.[childSid]).toBeTruthy()
        expect(harness.roster!.getDispatches().find(d => d.dispatchId === firstDid)?.status).toBe('done')
      }, { timeout: 3_000 })

      // DSH 0.3.0 finishes/disposes the child agent before `activation.result` resolves. The
      // persisted signature must survive, otherwise the continuation branch is permanently dead.
      harness.ctx.emit('agent/disposed', { agent: { id: SessionId(childSid) } as Agent })
      expect(harness.host.getMatterById('mtr-w2-f2')?.specialistChildSignatures?.[childSid]).toBeTruthy()

      const second = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('w2-f2-ask-2'),
        name: 'cabinet_ask',
        arguments: { to: secretarySeat.id, title: 'second', brief: 'Continue the thread', wait: false },
        agent: matterAgent,
        signal: new AbortController().signal,
      })
      expect(second.isError).toBe(false)
      expect((second.value as { status: string }).status).toBe('dispatched')
      expect(sendCount).toBe(1)
      expect(sentTo).toBe(childSid)
      expect(spawnCount).toBe(1)
    } finally {
      realSubagents.startActivation = origStart
      realSubagents.sendMessage = origSend
    }
  }, 30_000)

  it('treats in-flight dispatches of a lazy seat as seat busy and refuses disable (B1-P0-3)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const financeSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')!

    const matterSid = 'w2-busy-matter'
    seedTestMatter(harness.host, {
      matterId: 'mtr-w2-busy',
      title: 'Busy 验证',
      status: 'active',
      originSessionId: primarySeat.currentSessionId!,
      sessionId: matterSid,
      summary: 'Test matter',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      deskDir: harness.deskDir,
    })
    const matterAgent = await harness.createAgent({
      sessionId: matterSid,
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })
    const realSubagents = harness.ctx.get('subagents') as {
      startActivation: ((...args: unknown[]) => unknown) | undefined
    }
    const origStart = realSubagents.startActivation
    let childSid = ''
    realSubagents.startActivation = (...args: unknown[]) => {
      const opts = args[0] as { childId: SessionId }
      childSid = String(opts.childId)
      return { childId: opts.childId, result: new Promise(() => {}) }
    }
    try {
      const ask = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('w2-busy-ask'),
        name: 'cabinet_ask',
        arguments: { to: financeSeat.id, title: 'long task', brief: 'Long task', wait: false },
        agent: matterAgent,
        signal: new AbortController().signal,
      })
      expect(ask.isError).toBe(false)
      expect(childSid).not.toBe('')
      expect(harness.roster!.isSeatBusy(financeSeat.id).busy).toBe(true)

      await expect(harness.roster!.toggleSeatDisabled({ seatId: financeSeat.id })).rejects.toThrow(/正在执行任务|seat_busy|正在/)
      expect(harness.host.getSeatById(financeSeat.id)?.disabled).not.toBe(true)

      await expect(harness.roster!.updateSeat({
        seatId: financeSeat.id,
        hasCapabilities: true,
        capabilities: { tools: { fsMode: 'read-only' } },
      })).rejects.toThrow(/正在执行任务|seat_busy|正在/)
      expect(harness.host.getSeatById(financeSeat.id)?.capabilities?.tools?.fsMode).not.toBe('read-only')
    } finally {
      realSubagents.startActivation = origStart
    }
  }, 30_000)

  it('keeps a dispatch interrupted even when its activation later resolves with an error (B1-P1-3)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary === true)!
    const secretarySeat = manifest.seats.find(s => s.preset === 'cabinet-general' && s.primary !== true)!

    const matterSid = 'w2-term-matter'
    seedTestMatter(harness.host, {
      matterId: 'mtr-w2-term',
      title: '归档中断态',
      status: 'active',
      originSessionId: primarySeat.currentSessionId!,
      sessionId: matterSid,
      summary: 'Test matter',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      deskDir: harness.deskDir,
    })
    const matterAgent = await harness.createAgent({
      sessionId: matterSid,
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })
    const realSubagents = harness.ctx.get('subagents') as {
      startActivation: ((...args: unknown[]) => unknown) | undefined
    }
    const origStart = realSubagents.startActivation
    let resolveActivation: ((value: { readonly stopReason: string; readonly output: readonly unknown[] }) => void) | undefined
    let childSid = ''
    realSubagents.startActivation = (...args: unknown[]) => {
      const opts = args[0] as { childId: SessionId }
      childSid = String(opts.childId)
      return {
        childId: opts.childId,
        result: new Promise<{ readonly stopReason: string; readonly output: readonly unknown[] }>(
          (resolve) => { resolveActivation = resolve },
        ),
      }
    }
    try {
      const pending = executeSingleTool(harness.ctx, {
        callId: ToolCallId('w2-term-ask'),
        name: 'cabinet_ask',
        arguments: { to: secretarySeat.id, title: 'interrupt me', brief: 'interrupt me', wait: true },
        agent: matterAgent,
        signal: new AbortController().signal,
      })
      await vi.waitFor(() => {
        expect(harness.roster!.getDispatches().some(d => d.title === 'interrupt me')).toBe(true)
      }, { timeout: 3_000 })
      const rec = harness.roster!.getDispatches().find(d => d.title === 'interrupt me')!
      expect(rec.status).toBe('running')
      expect(childSid).not.toBe('')
      const archived = await harness.roster!.closeAndArchiveMatter('mtr-w2-term')
      expect(archived.status).toBe('archived')
      expect(harness.roster!.getDispatches().find(d => d.dispatchId === rec.dispatchId)?.status).toBe('interrupted')

      resolveActivation!({ stopReason: 'aborted', output: [] })
      await pending
      const after = harness.roster!.getDispatches().find(d => d.dispatchId === rec.dispatchId)!
      expect(after.status).toBe('interrupted')
      expect(harness.host.getMatterById('mtr-w2-term')?.status).toBe('archived')
    } finally {
      realSubagents.startActivation = origStart
    }
  }, 30_000)

  it('rejects a lazy seat wake during an in-flight relocation and then completes the move (B1-P0-2 path C)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const research = harness.host.getManifest().seats.find(s => s.preset === 'cabinet-external')!

    const wsReg = harness.ctx.workspaceRegistry
    const origCreate = wsReg.create.bind(wsReg)
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    let entered!: () => void
    const enteredP = new Promise<void>((r) => { entered = r })
    let paused = false
    let createCalls = 0
    wsReg.create = async (...args: Parameters<typeof origCreate>) => {
      createCalls += 1
      if (!paused) {
        paused = true
        entered()
        await gate
      }
      return origCreate(...args)
    }
    try {
      const newDesk = join(harness.tempRoot, 'relocate-gate-desk')
      mkdirSync(newDesk, { recursive: true })
      const move = harness.roster!.relocateDeskDir(newDesk)
      await enteredP
      await expect(harness.roster!.ensureSeatSession(research.id)).rejects.toThrow(/搬家/)
      // Rejected at the entry gate before `workspaceRegistry.create` could run for the lazy wake.
      expect(createCalls).toBe(1)
      release()
      await move
      expect(harness.host.deskDir).toBe(newDesk)
      expect(harness.host.getSeatById(research.id)?.currentSessionId).toBeUndefined()
    } finally {
      release()
      wsReg.create = origCreate
    }
  }, 30_000)

  it('does not let historical interrupted dispatches block a desk relocation (B1-P0-2)', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      seedCabinetFiles: {
        'dispatches.json': JSON.stringify([{
          dispatchId: 'dsp-stale-interrupted',
          fromSeatId: 'chief',
          fromSessionId: 'sess-chief',
          toSeatId: 'research',
          toDisplayName: '研究专席',
          title: 'stale',
          status: 'running',
          queuedAt: '2026-12-28T00:00:00.000Z',
        }]),
      },
    })
    harnesses.push(harness)
    expect(harness.roster!.getDispatches().find(d => d.dispatchId === 'dsp-stale-interrupted')?.status).toBe('interrupted')
    const newDesk = join(harness.tempRoot, 'relocate-after-interrupt')
    mkdirSync(newDesk, { recursive: true })
    await expect(harness.roster!.relocateDeskDir(newDesk)).resolves.toBeDefined()
    expect(harness.host.deskDir).toBe(newDesk)
  }, 30_000)

  it('reloads a stale manifest after out-of-band revision bump so rotate and the next updateSeat succeed (B1-P1-6)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const research = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const updateSeat = manifest.seats.find(s => s.preset === 'cabinet-general' && s.primary !== true)!
    await harness.roster!.ensureSeatSession(research.id)

    const bumpManifestOnDisk = (): number => {
      const path = join(harness.dataDir, 'cabinet.yaml')
      const parsed = parseYaml(readFileSync(path, 'utf8')) as { revision: number }
      parsed.revision += 1
      writeFileSync(path, stringifyYaml(parsed), 'utf8')
      return parsed.revision
    }

    bumpManifestOnDisk()
    const rotated = await harness.roster!.rotateSeat(research.id)
    expect(rotated.seatId).toBe(research.id)
    expect(rotated.oldSessionId).not.toBe(rotated.newSessionId)
    expect(harness.host.getManifest().revision).toBeGreaterThan(manifest.revision)

    bumpManifestOnDisk()
    await expect(harness.roster!.updateSeat({ seatId: updateSeat.id, displayName: '改名后重读' })).rejects.toThrow()
    const updated = await harness.roster!.updateSeat({ seatId: updateSeat.id, displayName: '改名后重读' })
    expect(updated.seat?.displayName).toBe('改名后重读')
  }, 30_000)
})
