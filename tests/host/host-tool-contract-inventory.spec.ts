import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import ts from 'typescript'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createRealCabinetHarness, REPO_ROOT, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const ASYNC_HOST_TOOLS = [
  'cabinet_ask',
  'cabinet_open_matter',
  'session_recall',
  'kb_search',
  'verify_deliverable',
  'propose_skill',
  'ingest_knowledge',
] as const

const SYNC_HOST_TOOLS = [
  'remember_preference',
  'revise_memory',
  'cabinet_calc',
  'read_document',
] as const

const EXPECTED_TIMEOUT_MS: Readonly<Record<(typeof ASYNC_HOST_TOOLS)[number], number>> = {
  cabinet_ask: 300_000,
  cabinet_open_matter: 60_000,
  session_recall: 30_000,
  kb_search: 30_000,
  verify_deliverable: 30_000,
  propose_skill: 30_000,
  ingest_knowledge: 60_000,
}

const activeHarnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(h => h.dispose()))
})

function discoverDeclaredHostToolNames(): string[] {
  const hostDir = join(REPO_ROOT, 'packages', 'dsh-smart-assistant', 'src', 'host')
  const files = readdirSync(hostDir, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).sort()
  const names = new Set<string>()
  for (const file of files) {
    const src = readFileSync(join(hostDir, file), 'utf8')
    // AST, not a name-first single-quote regex: a new tool written with double quotes or another
    // property order must still be discovered by the 100% inventory (BUG-1074).
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineTool') {
        const arg = node.arguments[0]
        if (arg !== undefined && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (
              ts.isPropertyAssignment(prop)
              && ts.isIdentifier(prop.name)
              && prop.name.text === 'name'
              && ts.isStringLiteral(prop.initializer)
            ) {
              names.add(prop.initializer.text)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return [...names].sort()
}

describe('Host tool contract inventory (S3: 7 async timeoutMs vs 4 pure sync)', () => {
  it('accounts for 100% of host defineTool() registrations and partitions 7 async (timeoutMs > 0) vs 4 sync (no timeoutMs)', async () => {
    const declaredNames = discoverDeclaredHostToolNames()
    const expectedAll = [...ASYNC_HOST_TOOLS, ...SYNC_HOST_TOOLS].sort()
    expect(declaredNames).toEqual(expectedAll)

    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const manifest = harness.host.getManifest()
    const primarySeat = manifest.seats.find(s => s.primary)
    const sealedSeat = manifest.seats.find(s => s.preset === 'cabinet-sealed')
    expect(primarySeat?.currentSessionId).toBeDefined()
    expect(sealedSeat).toBeDefined()

    const primaryAgent = harness.ctx.agents.get(SessionId(primarySeat!.currentSessionId!))!
    expect(primaryAgent).toBeDefined()

    const topicAgent = await harness.createAgent({
      sessionId: 'inventory-primary-topic',
      cwd: harness.deskDir,
      presetId: 'cabinet-general',
    })

    const sealedAgent = await harness.createAgent({
      sessionId: 'inventory-sealed-agent',
      cwd: harness.deskDir,
      presetId: 'cabinet-sealed',
      seatId: sealedSeat!.id,
    })

    expect(harness.ctx.tools.get('cabinet_ask', primaryAgent)).toBeUndefined()
    expect(harness.ctx.tools.get('cabinet_ask', topicAgent)).toBeDefined()

    const agentsToSearch = [primaryAgent, topicAgent, sealedAgent] as const
    const findMountedTool = (name: string) => {
      for (const a of agentsToSearch) {
        const found = harness.ctx.tools.get(name, a)
        if (found !== undefined) return found
      }
      return undefined
    }

    for (const asyncName of ASYNC_HOST_TOOLS) {
      const def = findMountedTool(asyncName)
      expect(def, `async host tool "${asyncName}" must be mounted`).toBeDefined()
      expect(def!.timeoutMs, `async host tool "${asyncName}" must declare timeoutMs`).toBe(EXPECTED_TIMEOUT_MS[asyncName])
      expect(def!.description.trim().length, `${asyncName} description must be non-empty`).toBeGreaterThan(20)
      expect(def!.output.schema.additionalProperties, `${asyncName} output schema must close additionalProperties`).toBe(false)
    }

    for (const syncName of SYNC_HOST_TOOLS) {
      const def = findMountedTool(syncName)
      expect(def, `sync host tool "${syncName}" must be mounted`).toBeDefined()
      expect(def!.timeoutMs, `sync host tool "${syncName}" must NOT declare fake timeoutMs`).toBeUndefined()
      expect(def!.description.trim().length, `${syncName} description must be non-empty`).toBeGreaterThan(20)
      expect(def!.output.schema.additionalProperties, `${syncName} output schema must close additionalProperties`).toBe(false)
    }
  })
})
