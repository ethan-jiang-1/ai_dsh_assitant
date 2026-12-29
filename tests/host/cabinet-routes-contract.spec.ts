/**
 * End-to-end compile-time and runtime contract guard for all 19 `/api/cabinet.*` routes (`S-B1`).
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply as applyConnection, HostConnectionService, inject as connectionInject } from '@deepseek-ai/dsh-client-connection'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api.ts'
import { registerCabinetRoutes } from '../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts'
import type { CabinetRosterService } from '../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { typedJsonRes } from '../../packages/dsh-smart-assistant/src/host/routes/shared.ts'
import type { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service.ts'
import {
  CABINET_ROUTE_PATHS,
  type SeatRouteSuccessByAction,
} from '../../packages/dsh-smart-assistant/src/shared/cabinet-routes-contract.ts'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

function hasRecordUnknown(node: ts.TypeNode | undefined, sf: ts.SourceFile): boolean {
  if (node === undefined) return false
  const text = node.getText(sf).replace(/\s+/gu, ' ')
  if (/Record<\s*(?:string|PropertyKey)\s*,\s*unknown\s*>/u.test(text)) return true
  if (/\[\s*\w+\s*:\s*string\s*\]\s*:\s*unknown/u.test(text)) return true
  if (/^\s*unknown\s*$/u.test(text)) return true
  if (/\bany\b/u.test(text)) return true
  return false
}

describe('cabinet routes shared contract (S-B1)', () => {
  it('registers the exact 19 paths and HTTP methods declared in CABINET_ROUTE_PATHS', async () => {
    const registered: { readonly path: string; readonly methods: readonly string[] }[] = []
    const ctx = new Context()
    await ctx.plugin({ inject: [...connectionInject], apply: applyConnection })
    const origDesc = Object.getOwnPropertyDescriptor(HostConnectionService.prototype, 'fetch')
    const fetchSpy = vi.spyOn(HostConnectionService.prototype, 'fetch', 'get').mockImplementation(function (this: HostConnectionService) {
      const realFetch = origDesc?.get?.call(this) as typeof ctx.connection.fetch
      return {
        register: (entry) => {
          registered.push({ path: entry.path, methods: entry.methods })
          return realFetch.register(entry)
        },
      }
    })
    try {
      const stubHost: Pick<CabinetHostService, 'getManifest'> = {
        getManifest: () => ({ schemaVersion: 1, revision: 0, seats: [] }),
      }
      const stubRoster: Pick<CabinetRosterService, 'getRoutines'> = {
        getRoutines: () => [],
      }
      registerCabinetRoutes(
        ctx,
        stubHost as CabinetHostService,
        stubRoster as CabinetRosterService,
      )
      expect(registered).toHaveLength(19)
      expect(registered.map(r => r.path).sort()).toEqual([...CABINET_ROUTE_PATHS].sort())
      expect(new Set(registered.map(r => r.path)).size).toBe(19)
      const methodsByPath = Object.fromEntries(registered.map(r => [r.path, [...r.methods].sort()]))
      expect(methodsByPath['/api/cabinet.state']).toEqual(['GET'])
      expect(methodsByPath['/api/cabinet.file']).toEqual(['GET', 'POST'])
      expect(methodsByPath['/api/cabinet.dream']).toEqual(['GET', 'POST'])
      expect(methodsByPath['/api/cabinet.deliverable']).toEqual(['GET'])
      expect(methodsByPath['/api/cabinet.source']).toEqual(['GET'])
      for (const r of registered) {
        expect(r.methods.length).toBeGreaterThan(0)
      }
    } finally {
      fetchSpy.mockRestore()
      await ctx.fiber.dispose()
    }
  })

  it('has zero Record<string, unknown>, index-signature unknown, or any tunnels on CabinetClientStore public surface', () => {
    const apiPath = join(repoRoot, 'packages', 'dsh-smart-assistant', 'src', 'client', 'contract', 'api.ts')
    const text = readFileSync(apiPath, 'utf8')
    const sf = ts.createSourceFile(apiPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const offenders: string[] = []

    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) && node.name?.text === 'CabinetClientStore') {
        for (const member of node.members) {
          const isPrivate = ts.canHaveModifiers(member)
            && (ts.getModifiers(member)?.some(m => m.kind === ts.SyntaxKind.PrivateKeyword) ?? false)
          if (isPrivate) continue
          if (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
            const name = member.name.getText(sf)
            for (const param of member.parameters) {
              if (hasRecordUnknown(param.type, sf)) {
                offenders.push(`${name}(${param.name.getText(sf)}: ${param.type?.getText(sf) ?? ''})`)
              }
            }
            if (hasRecordUnknown(member.type, sf)) {
              offenders.push(`${name}(): ${member.type?.getText(sf) ?? ''}`)
            }
          } else if (ts.isPropertyDeclaration(member) && hasRecordUnknown(member.type, sf)) {
            offenders.push(`${member.name.getText(sf)}: ${member.type?.getText(sf) ?? ''}`)
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    expect(offenders).toEqual([])
  })

  it('keeps shared contract strictly browser-safe (zero node:* or @deepseek-ai/* imports or re-exports)', () => {
    const contractPath = join(repoRoot, 'packages', 'dsh-smart-assistant', 'src', 'shared', 'cabinet-routes-contract.ts')
    const text = readFileSync(contractPath, 'utf8')
    expect(text).not.toMatch(/from\s+['"]node:/u)
    expect(text).not.toMatch(/from\s+['"]@deepseek-ai\//u)
    expect(text).not.toMatch(/import\s*\(\s*['"](?:node:|@deepseek-ai\/)/u)
    const sf = ts.createSourceFile(contractPath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const valueImports: string[] = []
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && stmt.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
        valueImports.push(stmt.getText(sf))
      }
      if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly && stmt.moduleSpecifier !== undefined) {
        valueImports.push(stmt.getText(sf))
      }
    }
    expect(valueImports).toEqual([])
  })

  it('enforces compile-time request and response drift rejections via @ts-expect-error', async () => {
    const store = new CabinetClientStore(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const checkDrift = async (): Promise<void> => {
      // @ts-expect-error unknown seat action must fail compilation
      await store.mutateSeat({ action: 'teleport', seatId: 'chief' })
      // @ts-expect-error unknown growth action must fail compilation
      await store.growthOp({ action: 'delete-all' })
      // @ts-expect-error wrong dream payload shape must fail compilation
      await store.postDreamAction({ action: 'dismiss-run', wrongField: 'run-1' })
      // @ts-expect-error missing required routine fields must fail compilation
      await store.createRoutine({ id: 'r1' })

      const rotated = await store.mutateSeat({ action: 'rotate', seatId: 'chief' })
      // @ts-expect-error renamed response field must fail compilation
      void rotated.outcome.nextSessionId
      const skills = await store.growthOp({ action: 'list-skills' })
      // @ts-expect-error renamed list-skills field must fail compilation
      void skills.items
      const dismissed = await store.postDreamAction({ action: 'dismiss-run', runId: 'run-1' })
      // @ts-expect-error renamed dismiss-run field must fail compilation
      void dismissed.dismissed

      typedJsonRes<SeatRouteSuccessByAction['rotate']>({
        ok: true,
        // @ts-expect-error renamed outcome field on host response must fail compilation
        result: {},
        manifest: { schemaVersion: 1, revision: 0, seats: [] },
      })
    }
    expect(typeof checkDrift).toBe('function')
  })
})
