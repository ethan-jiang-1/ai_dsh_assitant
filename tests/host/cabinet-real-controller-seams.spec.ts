/**
 * Rung 4 / Rung 2 real-controller host seam spec:
 *
 * Boots a real Web-plane Cordis Loader with real `@deepseek-ai/dsh-api-session-controller`,
 * `@deepseek-ai/dsh-workspace`, `@deepseek-ai/dsh-session-query-sqlite`, `@deepseek-ai/dsh-schedule`,
 * and the shipped `dsh-smart-assistant` bundle patches (`cabinet-host` + `cabinet-roster`) —
 * ZERO `ctx.provide('sessionController'|'workspaceRegistry'|'sessionQuery'|'schedule', ...)` stubs.
 *
 * Proves real end-to-end host seams against real DSH services:
 * 1. `cabinet-roster` activates alongside real `sessionController`, `workspaceRegistry`, `sessionQuery`, `schedule`;
 * 2. Seat provisioning (`reconcileSeats` / `ensureSeatSession`) creates real persisted JSONL sessions
 *    bound to a real `workspaceRegistry` workspace, and `rotateSeat` retires the old session onto a new one;
 * 3. Dedicated Matter lifecycle (`openMatter` -> `closeAndArchiveMatter` -> `reopenMatter`) propagates
 *    to real `sessionController` and real `workspaceRegistry` archive state;
 * 4. Cross-seat `session_recall` enforces confidential-seat isolation over real `sessionQuery` SQLite FTS.
 */
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { boot, bundlePatchPaths, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-route.ts'
import { createScheduleForSession, listLiveSchedulesForSession } from '../../packages/dsh-smart-assistant/src/host/schedule-helpers.ts'
import type {} from '../../packages/dsh-smart-assistant/src/host/service.ts'
import type {} from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { waitForCondition } from './helpers/wait-for-condition.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const BUNDLE_DIR = join(REPO_ROOT, 'packages', 'dsh-smart-assistant')
const BUNDLE_MANIFEST = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8')) as {
  readonly dsh: { readonly bundle: { readonly patch: string | string[] } }
}
const SHIPPED_PATCH_PATHS = bundlePatchPaths(BUNDLE_DIR, BUNDLE_MANIFEST.dsh.bundle)
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')
const resolveFromWebBundle = createRequire(
  pathToFileURL(join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'web-app', 'package.json')),
)
const resolveFromBaseBundle = createRequire(
  pathToFileURL(join(REPO_ROOT, 'vendor', 'dsh', 'packages', 'bundle', 'base', 'package.json')),
)

function resolveVendorModuleUrl(pkg: string): string {
  for (const resolver of [resolveFromWebBundle, resolveFromBaseBundle]) {
    try {
      return pathToFileURL(resolver.resolve(pkg)).href
    } catch {
      // try next bundle resolver
    }
  }
  return pkg
}

function linkProfilePackage(home: string, name: string, target: string): void {
  const link = join(home, 'node_modules', ...name.split('/'))
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(target, link, 'dir')
}

function installProfileClosure(home: string): void {
  const resolveFromBundle = createRequire(pathToFileURL(join(BUNDLE_DIR, 'package.json')))
  linkProfilePackage(home, 'dsh-smart-assistant', BUNDLE_DIR)
  linkProfilePackage(home, '@deepseek-ai/dsh-home-paths', dirname(resolveFromBundle.resolve('@deepseek-ai/dsh-home-paths/package.json')))
  linkProfilePackage(home, '@deepseek-ai/dsh-skill-filesystem', dirname(resolveFromBundle.resolve('@deepseek-ai/dsh-skill-filesystem/package.json')))
}

type PlaneRow = readonly [id: string, name: string, config?: string]

function buildRealWebPlane(home: string): ReadonlyArray<PlaneRow> {
  const deskDir = join(home, 'cabinet', 'desk')
  mkdirSync(deskDir, { recursive: true })
  return [
    ['typert', '@deepseek-ai/dsh-typert-registry'],
    ['remote-access', '@deepseek-ai/dsh-api-remote-access'],
    ['typert-gateway', '@deepseek-ai/dsh-api-gateway'],
    ['connection', '@deepseek-ai/dsh-client-connection'],
    ['tools', '@deepseek-ai/dsh-tools'],
    ['tool-registry-native', '@deepseek-ai/dsh-tool-registry-native'],
    ['system-prompt', '@deepseek-ai/dsh-system-prompt'],
    ['storage', '@deepseek-ai/dsh-storage'],
    ['storage-json', '@deepseek-ai/dsh-storage-json', `  config:\n    root: '${join(home, 'storages')}'`],
    ['storage-domain', '@deepseek-ai/dsh-storage-domain', '  config:\n    backend: json'],
    ['session-persistence-jsonl', '@deepseek-ai/dsh-session-persistence-jsonl', `  config:\n    root: '${join(home, 'sessions')}'`],
    ['session', '@deepseek-ai/dsh-session-store'],
    ['session-data-persisted', '@deepseek-ai/dsh-session-data-persisted'],
    ['session-projection', '@deepseek-ai/dsh-session-projection'],
    ['session-title', '@deepseek-ai/dsh-session-title', '  config:\n    fallbackMaxWords: 5\n    fallbackMaxBytes: 40\n    maxTitleBytes: 80'],
    ['attachment-local', '@deepseek-ai/dsh-attachment-local', `  config:\n    root: '${join(home, 'attachments')}'`],
    ['llm', '@deepseek-ai/dsh-llm'],
    ['agent-default-model', '@deepseek-ai/dsh-agent-default-model', "  config:\n    provider: 'mock'\n    model: 'mock'"],
    ['agents', '@deepseek-ai/dsh-agent'],
    ['agent-loop', '@deepseek-ai/dsh-agent-loop'],
    ['agent-preset-registry', '@deepseek-ai/dsh-agent-preset-registry'],
    ['commands', '@deepseek-ai/dsh-commands'],
    ['fs', '@deepseek-ai/dsh-fs-local', `  config:\n    cwd: '${deskDir}'`],
    ['working-directory', '@deepseek-ai/dsh-working-directory'],
    ['working-directory-context', '@deepseek-ai/dsh-working-directory-context'],
    ['subprocess', '@deepseek-ai/dsh-subprocess-local'],
    ['user-questions', '@deepseek-ai/dsh-user-questions'],
    ['subagent', '@deepseek-ai/dsh-subagent'],
    ['subagent-spawn-in-process', '@deepseek-ai/dsh-subagent-spawn-in-process'],
    ['token-meter', '@deepseek-ai/dsh-token-meter'],
    ['web', '@deepseek-ai/dsh-web'],
    ['skill', '@deepseek-ai/dsh-skill'],
    ['tool-skill', '@deepseek-ai/dsh-tool-skill'],
    ['tool-fs', '@deepseek-ai/dsh-tool-fs'],
    ['time-context', '@deepseek-ai/dsh-time-context'],
    ['session-query-sqlite', '@deepseek-ai/dsh-session-query-sqlite', "  config:\n    path: ':memory:'\n    openAt: startup"],
    ['workspace', '@deepseek-ai/dsh-workspace'],
    ['file-upload', '@deepseek-ai/dsh-client-file-upload'],
    ['session-controller', '@deepseek-ai/dsh-api-session-controller'],
    ['schedule', '@deepseek-ai/dsh-schedule'],
  ]
}

const booted: Array<{ dispose(): Promise<void> }> = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const ctx of booted.splice(0)) await ctx.dispose().catch(() => {})
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function bootRealWebStack(label: string) {
  const home = join(TMP_ROOT, `real-ctrl-${label}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(home, { recursive: true })
  tempDirs.push(home)
  installProfileClosure(home)

  const configPath = join(home, 'cordis.yml')
  const rows = buildRealWebPlane(home).map(([id, name, config]) =>
    `- id: ${id}\n  name: '${resolveVendorModuleUrl(name)}'${config === undefined ? '' : `\n${config}`}`)
  writeFileSync(configPath, `${rows.join('\n')}\n`, 'utf8')

  const patches = SHIPPED_PATCH_PATHS.flatMap(file => loadOverlayPatches('cabinet-real-controller', file))
  const savedHome = process.env.DSH_HOME
  const savedAgentsHome = process.env.DSH_AGENTS_HOME
  process.env.DSH_HOME = home
  process.env.DSH_AGENTS_HOME = join(home, 'agents-home')
  mkdirSync(join(home, 'agents-home'), { recursive: true })
  try {
    const ctx = await boot(
      'cabinet-real-controller',
      configPath,
      patches,
      () => {},
      pathToFileURL(join(BUNDLE_DIR, 'package.json')).href,
    )
    booted.push({ dispose: () => ctx.fiber.dispose() })
    return { ctx, home }
  } finally {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = savedHome
    if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
    else process.env.DSH_AGENTS_HOME = savedAgentsHome
  }
}

describe('real DSH Web-plane controller seams (zero sessionController/workspaceRegistry/sessionQuery stubs)', () => {
  it('activates cabinet-roster over real sessionController, workspaceRegistry, sessionQuery, and schedule, and provisions & rotates real persisted seat sessions', async () => {
    const { ctx } = await bootRealWebStack('seat-lifecycle')

    expect(ctx.get('sessionController')).toBeDefined()
    expect(ctx.get('workspaceRegistry')).toBeDefined()
    expect(ctx.get('sessionQuery')).toBeDefined()
    expect(ctx.get('schedule')).toBeDefined()
    expect(ctx.get('cabinetHost')).toBeDefined()
    expect(ctx.get('cabinetRoster')).toBeDefined()

    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()
    expect(roster.getReconcileError()).toBeUndefined()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    expect(primarySid).toBeTruthy()

    // Session exists in real workspaceRegistry under the cabinet desk workspace
    const deskWs = ctx.workspaceRegistry.list().find(w => w.path === host.deskDir)
    expect(deskWs).toBeDefined()
    expect(deskWs?.sessionIds).toContain(primarySid)

    // Real sessionQuery lists the provisioned session
    const listed = await ctx.sessionQuery.listSessions()
    expect(listed.some(s => String(s.header.id) === primarySid)).toBe(true)

    // Rotating the seat creates a fresh real session and retires the previous one
    const rotated = await roster.rotateSeat(primarySeat!.id)
    expect(rotated.newSessionId).toBeTruthy()
    expect(rotated.newSessionId).not.toBe(primarySid)
    const updatedSeat = host.getSeatById(primarySeat!.id)
    expect(updatedSeat?.currentSessionId).toBe(rotated.newSessionId)
    expect(updatedSeat?.retiredSessionIds ?? []).toContain(primarySid)
    expect(ctx.workspaceRegistry.list().find(w => w.path === host.deskDir)?.sessionIds).toContain(rotated.newSessionId)
  }, 30_000)

  it('propagates Matter open -> archive -> reopen cleanly across real sessionController and workspaceRegistry', async () => {
    const { ctx } = await bootRealWebStack('matter-lifecycle')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    const originSid = await roster.ensureSeatSession(primarySeat!.id)

    const { matter } = await roster.openMatter({
      title: 'Q4 Cashflow Review',
      brief: 'Audit operating cash runway and vendor contracts.',
      originSessionId: originSid,
    })
    expect(matter.status).toBe('active')
    expect(matter.sessionId).toBeTruthy()
    expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(matter.sessionId)

    const archived = await roster.closeAndArchiveMatter(matter.matterId)
    expect(archived.status).toBe('archived')
    expect(ctx.workspaceRegistry.archivedSessionIds).toContain(matter.sessionId)

    const reopened = await roster.reopenMatter(matter.matterId)
    expect(reopened.status).not.toBe('archived')
    expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(matter.sessionId)
  }, 30_000)

  it('enforces confidential-seat isolation on session_recall backed by real SQLite sessionQuery', async () => {
    const { ctx } = await bootRealWebStack('recall-isolation')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const seats = host.getManifest().seats
    const confidentialSeat = seats.find(s => s.clearance === 'confidential' && s.primary !== true)
    const lowerClearanceSeat = seats.find(s => s.clearance !== 'confidential')
    expect(confidentialSeat).toBeDefined()
    expect(lowerClearanceSeat).toBeDefined()

    const confSid = await roster.ensureSeatSession(confidentialSeat!.id)
    const lowerSid = await roster.ensureSeatSession(lowerClearanceSeat!.id)

    const confAgent = ctx.agents.list().find(a => String(a.id) === confSid)
    const lowerAgent = ctx.agents.list().find(a => String(a.id) === lowerSid)
    expect(confAgent).toBeDefined()
    expect(lowerAgent).toBeDefined()

    // Append a real confidential secret turn into the confidential seat's persisted session
    const secretToken = 'COBALT_SECRET_LEDGER_9481'
    confAgent!.session.append(
      'user/message',
      createUserMessage({
        content: [{ type: 'text', text: `Private board payroll note: ${secretToken}` }],
        source: { kind: 'user' },
      }),
      { surfaceOp: 'append' },
    )

    // Execute session_recall from both the lower-clearance seat (must NOT leak) and the owning
    // confidential seat (positive control: proves real SQLite sessionQuery indexed the token).
    const deniedRecall = await executeSingleTool(ctx, {
      callId: ToolCallId('real-ctrl-recall-lower'),
      name: 'session_recall',
      arguments: { query: secretToken },
      agent: lowerAgent!,
      signal: new AbortController().signal,
    })
    const deniedText = deniedRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
    expect(deniedText).not.toContain(secretToken)

    // BUG-1091: under shared-host load the real SQLite persistence observation can fail once;
    // retry the recall within a bounded window before asserting the positive control.
    let allowedText = ''
    await waitForCondition(async () => {
      const allowedRecall = await executeSingleTool(ctx, {
        callId: ToolCallId(`real-ctrl-recall-owner-${String(Date.now())}`),
        name: 'session_recall',
        arguments: { query: secretToken },
        agent: confAgent!,
        signal: new AbortController().signal,
      })
      allowedText = allowedRecall.content.map(part => ('text' in part ? part.text : '')).join('\n')
      return allowedText.includes(secretToken)
    }, { timeoutMs: 10_000, intervalMs: 200, maxAttempts: 50 })
    expect(allowedText).toContain(secretToken)
  }, 30_000)

  it('retargets active real ScheduleService schedules in place on rotateSeat', async () => {
    const { ctx } = await bootRealWebStack('rotate-schedules')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const oldSid = await roster.ensureSeatSession(primarySeat!.id)

    const created = await createScheduleForSession(ctx.schedule, oldSid, {
      title: 'Daily Briefing Seam Check',
      prompt: 'Summarize today priorities.',
      timing: { kind: 'every', every_seconds: 3_600 },
    })
    const beforeOld = await listLiveSchedulesForSession(ctx.schedule, oldSid)
    expect(beforeOld).toHaveLength(1)
    expect(String(beforeOld[0]?.id)).toBe(String(created.id))

    const rotated = await roster.rotateSeat(primarySeat!.id)
    expect(rotated.newSessionId).not.toBe(oldSid)

    const afterOld = await listLiveSchedulesForSession(ctx.schedule, oldSid)
    expect(afterOld).toHaveLength(0)

    const afterNew = await listLiveSchedulesForSession(ctx.schedule, rotated.newSessionId)
    expect(afterNew).toHaveLength(1)
    expect(String(afterNew[0]?.id)).toBe(String(created.id))
    expect(afterNew[0]?.title).toBe('Daily Briefing Seam Check')
  }, 30_000)

  it('enforces real SessionController.rename subagent refusal and list().blank transition on turn/start', async () => {
    const { ctx } = await bootRealWebStack('controller-rename-blank')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const primarySeat = host.getManifest().seats.find(s => s.primary === true)
    expect(primarySeat).toBeDefined()
    const primarySid = await roster.ensureSeatSession(primarySeat!.id)
    const primaryAgent = ctx.agents.list().find(a => String(a.id) === primarySid)
    expect(primaryAgent).toBeDefined()

    const abort = new AbortController()
    const beforeList = await ctx.sessionController.list({}, abort.signal)
    const beforeRow = beforeList.items.find(row => String(row.sessionId) === primarySid)
    expect(beforeRow?.blank).toBe(true)

    primaryAgent!.session.append('turn/start', { turn: 1 })
    const afterList = await ctx.sessionController.list({}, abort.signal)
    const afterRow = afterList.items.find(row => String(row.sessionId) === primarySid)
    expect(afterRow?.blank).toBe(false)

    const subHandle = await ctx.agents.create({
      sessionId: SessionId('sess-real-subagent-seam'),
      meta: {
        cwd: host.deskDir,
        agentPreset: 'cabinet-external',
        origin: 'subagent',
        parentSession: SessionId(primarySid),
      },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      await expect(
        ctx.sessionController.rename({ sessionId: subHandle.agent.id, title: 'Forbidden Rename' }),
      ).rejects.toThrow(/owned by subagent routing/)
    } finally {
      await subHandle.dispose()
    }
  }, 30_000)

  it('projects only unbound non-blank cabinet-general desk sessions into primaryTopicSessionIds over real SessionController', async () => {
    const { ctx } = await bootRealWebStack('state-topic-presets')
    const host = ctx.cabinetHost
    const roster = ctx.cabinetRoster
    await roster.reconcileSeats()

    const generalCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-general',
    })
    const sealedCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-sealed',
    })
    const switchedCreated = await ctx.sessionController.create({
      cwd: host.deskDir,
      agentPreset: 'cabinet-general',
    })
    const nullPresetHandle = await ctx.agents.create({
      sessionId: SessionId('sess-real-null-preset-desk'),
      meta: { cwd: host.deskDir },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    try {
      const generalAgent = ctx.agents.list().find(a => String(a.id) === String(generalCreated.sessionId))
      const sealedAgent = ctx.agents.list().find(a => String(a.id) === String(sealedCreated.sessionId))
      const switchedAgent = ctx.agents.list().find(a => String(a.id) === String(switchedCreated.sessionId))
      expect(generalAgent).toBeDefined()
      expect(sealedAgent).toBeDefined()
      expect(switchedAgent).toBeDefined()

      // Switch preset while blank: header stays `cabinet-general`, projection becomes `cabinet-sealed` (D1)
      switchedAgent!.session.append('agent-preset/selected', { agentPreset: 'cabinet-sealed' })
      generalAgent!.session.append('turn/start', { turn: 1 })
      sealedAgent!.session.append('turn/start', { turn: 1 })
      switchedAgent!.session.append('turn/start', { turn: 1 })
      nullPresetHandle.agent.session.append('turn/start', { turn: 1 })

      const res = await handleGetState(ctx, host, roster)
      expect(res.status).toBe(200)
      const state = await res.json() as { readonly primaryTopicSessionIds: readonly string[] }
      expect(state.primaryTopicSessionIds).toContain(String(generalCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(sealedCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(switchedCreated.sessionId))
      expect(state.primaryTopicSessionIds).not.toContain(String(nullPresetHandle.agent.id))
    } finally {
      await nullPresetHandle.dispose()
    }
  }, 30_000)
})
