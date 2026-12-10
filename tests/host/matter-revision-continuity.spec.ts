/**
 * Revision continuity: one Matter = one card = one native session.
 *
 * The model-facing `cabinet_open_matter` path must ask the model to compare against existing
 * Matters before opening a duplicate, continue by explicit `matterId` (renaming through the
 * native accepted title, reopening a recent archive), and create only when it confirms `asNew`.
 * Direct callers — the principal's `POST /api/cabinet.matter create` and host tests — bypass the
 * gate; that boundary is pinned here (A7) and in `tests/host/cabinet-routes.spec.ts`.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const SECRET = 'SECRET_GUEST_LIST_7731'
const activeHarnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

interface OpenMatterValue {
  readonly ok: boolean
  readonly needsChoice?: boolean
  readonly candidates?: ReadonlyArray<{
    readonly matterId: string
    readonly title: string
    readonly status: string
    readonly updatedAt: string
    readonly archived?: boolean
  }>
  readonly matterId?: string
  readonly title?: string
  readonly sessionId?: string
  readonly reused?: boolean
  readonly error?: string
}

function resultText(result: { readonly content?: unknown }): string {
  const blocks = Array.isArray(result.content) ? result.content : []
  return blocks
    .map((b: unknown) => (b !== null && typeof b === 'object' && 'text' in b && typeof (b as { text?: unknown }).text === 'string'
      ? (b as { text: string }).text
      : ''))
    .join('\n')
}

async function setup(): Promise<{ harness: RealCabinetHarness; chief: Agent }> {
  const harness = await createRealCabinetHarness({ reconcileRoster: true })
  activeHarnesses.push(harness)
  const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)
  if (chiefSeat === undefined) throw new Error('test harness has no primary seat')
  const chief = await harness.createAgent({
    sessionId: `lobby-revision-${String(activeHarnesses.length)}`,
    cwd: harness.deskDir,
    presetId: 'cabinet-general',
    seatId: chiefSeat.id,
  })
  return { harness, chief }
}

async function openTool(
  harness: RealCabinetHarness,
  chief: Agent,
  args: Record<string, unknown>,
  callId: string,
): Promise<{ value: OpenMatterValue; text: string }> {
  const result = await executeSingleTool(harness.ctx, {
    callId: ToolCallId(callId),
    name: 'cabinet_open_matter',
    arguments: args,
    agent: chief,
    signal: new AbortController().signal,
  })
  const value = result.value
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value.ok !== 'boolean') {
    throw new Error('cabinet_open_matter returned no structured ok value')
  }
  const candidates = Array.isArray(value.candidates)
    ? value.candidates.flatMap((candidate) => {
      if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return []
      const record: Record<string, unknown> = candidate
      return [{
        matterId: typeof record.matterId === 'string' ? record.matterId : '',
        title: typeof record.title === 'string' ? record.title : '',
        status: typeof record.status === 'string' ? record.status : '',
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
        ...(typeof record.archived === 'boolean' ? { archived: record.archived } : {}),
      }]
    })
    : undefined
  return {
    value: {
      ok: value.ok,
      ...(typeof value.needsChoice === 'boolean' ? { needsChoice: value.needsChoice } : {}),
      ...(candidates !== undefined ? { candidates } : {}),
      ...(typeof value.matterId === 'string' ? { matterId: value.matterId } : {}),
      ...(typeof value.title === 'string' ? { title: value.title } : {}),
      ...(typeof value.sessionId === 'string' ? { sessionId: value.sessionId } : {}),
      ...(typeof value.reused === 'boolean' ? { reused: value.reused } : {}),
      ...(typeof value.error === 'string' ? { error: value.error } : {}),
    },
    text: resultText(result),
  }
}

/** Run the shipping `tools/pre-execute` chain and observe the Lite-IFC gate's own decision. */
async function preExecute(
  harness: RealCabinetHarness,
  agent: Agent,
  args: Record<string, unknown>,
  callId: string,
): Promise<PreToolDecision> {
  return harness.ctx.waterfall(
    'tools/pre-execute',
    {
      callId: ToolCallId(callId),
      rootCallId: ToolCallId(callId),
      token: Symbol(callId),
      name: 'cabinet_open_matter',
      arguments: args,
      agent,
      signal: new AbortController().signal,
    } as never,
    async (): Promise<PreToolDecision> => ({ kind: 'allow' }),
  )
}

/** Drive the real turn boundary the roster bridge installs (the private coordinator is the unit under test). */
function startTurn(harness: RealCabinetHarness, agent: Agent): void {
  if (harness.roster === undefined) throw new Error('test harness did not mount cabinet-roster')
  const matters = Reflect.get(harness.roster, 'matters') as { onTurnStart(sessionId: string): void }
  matters.onTurnStart(String(agent.id))
}

async function settle(harness: RealCabinetHarness, sessionId: string): Promise<void> {
  const agent = harness.ctx.agents.get(SessionId(sessionId))
  if (agent !== undefined) await agent.whenIdle()
}

/** Create one pre-existing Matter directly through the coordinator (bypasses the tool gate). */
async function seedMatter(
  harness: RealCabinetHarness,
  chief: Agent,
  title: string,
  brief: string,
): Promise<{ matterId: string; sessionId: string }> {
  const roster = harness.roster
  if (roster === undefined) throw new Error('test harness did not mount cabinet-roster')
  const { matter } = await roster.openMatter({ title, brief, originSessionId: String(chief.id) })
  await settle(harness, matter.sessionId)
  return { matterId: matter.matterId, sessionId: matter.sessionId }
}

describe('matter revision continuity: gate before opening a duplicate', () => {
  it('A1/A1b: a comparable Matter returns needs_choice and creates nothing; an empty ledger opens directly', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到，太太的聚会先从 BBQ 做起。') },
      ],
    })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备太太的周末 BBQ 派对')

      const gated = await openTool(harness, chief, { title: '太太聚会改川菜大餐厅', brief: '改成 60 人川菜餐厅' }, 'rev-gate-1')
      expect(gated.value.ok).toBe(true)
      expect(gated.value.needsChoice).toBe(true)
      expect(gated.value.candidates?.map(c => c.title)).toContain('太太的聚会')
      expect(gated.value.candidates?.some(c => c.matterId === seeded.matterId)).toBe(true)
      expect(gated.text).toContain('[cabinet_open_matter needs_choice')
      expect(gated.text).toContain(seeded.matterId)
      expect(harness.host.getMatters()).toHaveLength(1)
      expect(harness.ctx.agents.list().some(a => String(a.id) === seeded.sessionId)).toBe(true)

      // A1b: an empty-ledger harness never gates.
      const empty = await createRealCabinetHarness({ reconcileRoster: true })
      activeHarnesses.push(empty)
      const emptyChiefSeat = empty.host.getManifest().seats.find(s => s.primary)
      if (emptyChiefSeat === undefined) throw new Error('empty-ledger harness has no primary seat')
      const emptyChief = await empty.createAgent({
        sessionId: 'lobby-empty-ledger',
        cwd: empty.deskDir,
        presetId: 'cabinet-general',
        seatId: emptyChiefSeat.id,
      })
      const emptyReplay = empty.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('新事项已接手。') }] })
      try {
        const opened = await openTool(empty, emptyChief, { title: '全新的一件事', brief: '从零开始的新事项' }, 'rev-empty-1')
        expect(opened.value.ok).toBe(true)
        expect(opened.value.needsChoice).toBeUndefined()
        expect(empty.host.getMatters()).toHaveLength(1)
        expect(opened.value.reused).toBeUndefined()
        await settle(empty, opened.value.sessionId ?? '')
      } finally {
        emptyReplay.dispose()
      }

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A2: continuation by matterId reuses the same session, forwards the brief, and inherits origin taint', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到，太太的聚会先从 BBQ 做起。') },
        { kind: 'chunks', chunks: textStreamChunks('已按川菜大餐厅的口径更新。') },
      ],
    })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备太太的周末 BBQ 派对')
      harness.host.taint.markConfidential(String(chief.id), 'shared/confidential/guest-list.txt')

      const continued = await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '太太的聚会',
        brief: '改成 60 人川菜大餐厅，保留原宾客名单',
      }, 'rev-continue-1')
      expect(continued.value.ok).toBe(true)
      expect(continued.value.reused).toBe(true)
      expect(continued.value.matterId).toBe(seeded.matterId)
      expect(continued.value.sessionId).toBe(seeded.sessionId)
      expect(harness.host.getMatters()).toHaveLength(1)
      expect(harness.host.taint.effective(seeded.sessionId).confidentialRead).toBe(true)
      await settle(harness, seeded.sessionId)

      const persisted = await harness.readPersistedSessionJsonl(seeded.sessionId)
      expect(persisted).toContain('保留原宾客名单')

      const unknown = await openTool(harness, chief, { matterId: 'mtr-does-not-exist', title: '太太的聚会', brief: '不存在的事项' }, 'rev-unknown-1')
      expect(unknown.value.ok).toBe(false)
      expect(unknown.value.error).toContain('未找到事项')
      expect(unknown.value.error).toContain('太太的聚会')
      expect(harness.host.getMatters()).toHaveLength(1)

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A3/A3b: continuation renames through the accepted native title and skips a no-op rename', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到。') },
        { kind: 'chunks', chunks: textStreamChunks('已更新标题。') },
        { kind: 'chunks', chunks: textStreamChunks('原标题不变。') },
        { kind: 'chunks', chunks: textStreamChunks('标题由原生清洗。') },
      ],
    })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备周末 BBQ')
      const controller = harness.ctx.sessionController
      const originalRename = controller.rename.bind(controller)
      let renameCalls = 0
      Reflect.set(controller, 'rename', async (req: { sessionId: SessionId; title: string }) => {
        renameCalls += 1
        return originalRename(req)
      })

      await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '太太的聚会（川菜大餐厅）',
        brief: '改成 60 人川菜大餐厅',
      }, 'rev-rename-1')
      await settle(harness, seeded.sessionId)
      expect(renameCalls).toBe(1)
      expect(harness.host.getMatterById(seeded.matterId)?.title).toBe('太太的聚会（川菜大餐厅）')

      // Same title after whitespace normalization → no rename call.
      await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '  太太的聚会（川菜大餐厅）  ',
        brief: '再补一条宾客偏好',
      }, 'rev-rename-2')
      await settle(harness, seeded.sessionId)
      expect(renameCalls).toBe(1)

      // The coordinator writes the title returned by the native rename, not its raw argument.
      controller.rename = async () => ({ title: '被原生截断后的标题', seq: 9 })
      await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '一个会被原生改写的超长标题\u0001 带控制字符',
        brief: '标题由原生清洗',
      }, 'rev-rename-3')
      await settle(harness, seeded.sessionId)
      expect(harness.host.getMatterById(seeded.matterId)?.title).toBe('被原生截断后的标题')

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A4/A4b: a recent archive is reopened and continued; a >30-day archive is refused and never offered', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到。') },
        { kind: 'chunks', chunks: textStreamChunks('已恢复并继续。') },
      ],
    })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备周末 BBQ')
      const roster = harness.roster
      if (roster === undefined) throw new Error('test harness did not mount cabinet-roster')
      await roster.closeAndArchiveMatter(seeded.matterId)
      expect(harness.host.getMatterById(seeded.matterId)?.status).toBe('archived')
      expect(harness.ctx.workspaceRegistry.archivedSessionIds.map(String)).toContain(seeded.sessionId)

      const reopened = await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '太太的聚会',
        brief: '恢复后继续按川菜推进',
      }, 'rev-reopen-1')
      expect(reopened.value.ok).toBe(true)
      expect(reopened.value.reused).toBe(true)
      expect(harness.host.getMatterById(seeded.matterId)?.status).not.toBe('archived')
      expect(harness.ctx.workspaceRegistry.archivedSessionIds.map(String)).not.toContain(seeded.sessionId)
      expect(harness.host.getMatters()).toHaveLength(1)
      await settle(harness, seeded.sessionId)

      // A4b: an archive older than 30 days leaves the candidate list and cannot be continued.
      const old = { ...harness.host.getMatterById(seeded.matterId)!, status: 'archived' as const, updatedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString() }
      harness.host.commitMatter(old)
      const gate = roster.wouldGateOpenMatter({
        title: '一个全新的标题',
        originSessionId: String(chief.id),
      })
      expect(gate.candidates.some(c => c.matterId === seeded.matterId)).toBe(false)

      const refused = await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '太太的聚会',
        brief: '试图复活很久以前的事',
      }, 'rev-old-1')
      expect(refused.text).toContain('[cabinet_open_matter error]')
      expect(refused.text).toContain('30')
      expect(harness.host.getMatterById(seeded.matterId)?.status).toBe('archived')

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A5: asNew opens a genuinely new Matter; an exact title still wins and reuses instead of duplicating', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到。') },
        { kind: 'chunks', chunks: textStreamChunks('已续在原事项里。') },
      ],
      childEntries: [[textStreamChunks('新事项已接手。')]],
    })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备周末 BBQ')

      const fresh = await openTool(harness, chief, {
        title: 'Q4 供应商合规核查',
        brief: '梳理 Q4 供应商合规清单',
        asNew: true,
      }, 'rev-asnew-1')
      expect(fresh.value.ok).toBe(true)
      expect(fresh.value.needsChoice).toBeUndefined()
      expect(fresh.value.reused).toBeUndefined()
      expect(harness.host.getMatters()).toHaveLength(2)
      await settle(harness, fresh.value.sessionId ?? '')

      // A5b: the exact-title reuse has precedence over asNew (no silent duplicate).
      const same = await openTool(harness, chief, {
        matterId: undefined,
        title: '太太的聚会',
        brief: '再加一条口味偏好',
        asNew: true,
      }, 'rev-asnew-2')
      expect(same.value.ok).toBe(true)
      expect(same.value.reused).toBe(true)
      expect(same.value.matterId).toBe(seeded.matterId)
      expect(same.text).toContain('existing Matter already uses this title')
      expect(harness.host.getMatters()).toHaveLength(2)
      await settle(harness, seeded.sessionId)

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A6: a same-turn sibling is not a candidate; the next turn offers both siblings', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('第一件事已接手。') },
      ],
      childEntries: [[textStreamChunks('第二件事已接手。')]],
    })
    try {
      startTurn(harness, chief)
      const first = await openTool(harness, chief, { title: '周六家庭晚宴', brief: '筹备周六晚宴' }, 'rev-sibling-1')
      expect(first.value.ok).toBe(true)
      expect(first.value.needsChoice).toBeUndefined()
      await settle(harness, first.value.sessionId ?? '')

      const second = await openTool(harness, chief, { title: 'Q4 供应商合规核查', brief: '梳理 Q4 合规清单' }, 'rev-sibling-2')
      expect(second.value.ok).toBe(true)
      expect(second.value.needsChoice).toBeUndefined()
      await settle(harness, second.value.sessionId ?? '')
      expect(harness.host.getMatters()).toHaveLength(2)

      // A new turn clears the sibling set: both Matters are now candidates.
      startTurn(harness, chief)
      const nextTurn = await openTool(harness, chief, { title: '全新的第三件事', brief: '第三件事的简报' }, 'rev-sibling-3')
      expect(nextTurn.value.needsChoice).toBe(true)
      expect(nextTurn.value.candidates?.map(c => c.title).sort()).toEqual(['Q4 供应商合规核查', '周六家庭晚宴'])
      expect(harness.host.getMatters()).toHaveLength(2)

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A1c: a gated or continuation open skips cross-seat approval; an asNew retry asks exactly once', async () => {
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
      confidentialSeed: { relPath: 'guests.txt', content: SECRET },
    })
    activeHarnesses.push(harness)
    const manifest = harness.host.getManifest()
    const chiefSeat = manifest.seats.find(s => s.primary)
    const externalSeat = manifest.seats.find(s => s.preset === 'cabinet-external')
    if (chiefSeat === undefined || externalSeat === undefined) throw new Error('test harness is missing primary/external seats')
    if (chiefSeat.currentSessionId === undefined) throw new Error('primary seat has no session')
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId))
    if (chief === undefined) throw new Error('primary session is not live')
    const roster = harness.roster
    if (roster === undefined) throw new Error('test harness did not mount cabinet-roster')
    const replay = harness.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks('收到。') }] })
    try {
      const seeded = await seedMatter(harness, chief, '太太的聚会', '筹备周末 BBQ')
      const readRes = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('rev-ifc-read'),
        name: 'read',
        arguments: { file_path: join(harness.host.confidentialDir, 'guests.txt') },
        agent: chief,
        signal: new AbortController().signal,
      })
      expect(readRes.isError).toBe(false)
      harness.host.taint.markUntrusted(String(chief.id), 'web_fetch')

      const gatedArgs = { title: '太太聚会改川菜', brief: '改成 60 人川菜', initialSeat: externalSeat.id }
      const gatedProbe = await preExecute(harness, chief, gatedArgs, 'rev-ifc-gated')
      expect(gatedProbe.kind).toBe('allow')
      const gated = await openTool(harness, chief, gatedArgs, 'rev-ifc-gated-exec')
      expect(gated.value.needsChoice).toBe(true)
      expect(harness.host.getMatters()).toHaveLength(1)

      const asNewProbe = await preExecute(harness, chief, { ...gatedArgs, asNew: true }, 'rev-ifc-asnew')
      expect(asNewProbe.kind).toBe('ask')

      const continueProbe = await preExecute(harness, chief, {
        matterId: seeded.matterId,
        title: '太太的聚会',
        brief: '补充一条宾客偏好',
        initialSeat: externalSeat.id,
      }, 'rev-ifc-continue')
      expect(continueProbe.kind).toBe('allow')

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('A7: the manual-create path through roster.openMatter is never gated', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('收到。') },
      ],
      childEntries: [[textStreamChunks('主人亲手新建的专事已就位。')]],
    })
    try {
      await seedMatter(harness, chief, '太太的聚会', '筹备周末 BBQ')
      const roster = harness.roster
      if (roster === undefined) throw new Error('test harness did not mount cabinet-roster')
      const manual = await roster.openMatter({
        title: '主人亲手新建的事',
        brief: '主人从左侧新建，不该被模型门控拦',
        originSessionId: String(chief.id),
      })
      expect(manual.reused).toBeUndefined()
      expect(harness.host.getMatters()).toHaveLength(2)
      await settle(harness, manual.matter.sessionId)
      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })

  it('S3: followup handoff banner uses primary seat displayName (byte-identical default and dynamic rename)', async () => {
    const { harness, chief } = await setup()
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks('已立项。') },
        { kind: 'chunks', chunks: textStreamChunks('收到默认主理人补充。') },
        { kind: 'chunks', chunks: textStreamChunks('收到改名主理人补充。') },
      ],
    })
    try {
      const seeded = await seedMatter(harness, chief, '项目复盘', '汇总阶段成果')

      await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '项目复盘',
        brief: '补充第一条指标',
      }, 's3-default-followup')
      await settle(harness, seeded.sessionId)
      const persistedDefault = await harness.readPersistedSessionJsonl(seeded.sessionId)
      expect(persistedDefault).toContain('【从私人主理人转来的补充要求】\\n补充第一条指标')

      const manifest = harness.host.getManifest()
      harness.host.commitManifest({
        ...manifest,
        seats: manifest.seats.map(s => (s.primary ? { ...s, displayName: '总参谋长' } : s)),
      }, manifest.revision)

      await openTool(harness, chief, {
        matterId: seeded.matterId,
        title: '项目复盘',
        brief: '补充第二条指标',
      }, 's3-renamed-followup')
      await settle(harness, seeded.sessionId)
      const persistedRenamed = await harness.readPersistedSessionJsonl(seeded.sessionId)
      expect(persistedRenamed).toContain('【从总参谋长转来的补充要求】\\n补充第二条指标')

      replay.assertConsumed()
    } finally {
      replay.dispose()
    }
  })
})
