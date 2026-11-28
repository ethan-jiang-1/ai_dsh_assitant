/**
 * V2 built artifact & composition verification:
 * - Built `lib/index.js`, `lib/roster.js`, `lib/client/index.js` exist and are self-contained.
 * - Built `lib/` JS and `.d.ts` files have ZERO leftover `cabinet-core` specifiers.
 * - `lib/index.js` executes inlined `cabinet-core` functions cleanly at runtime.
 * - `lib/client/index.js` parses as a classic script and registers with `__ModuleLoader__`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const pkgDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const libDir = join(pkgDir, 'lib')

function walkLib(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walkLib(full))
    else out.push(full)
  }
  return out
}

describe('V2 built bundle self-containment & exports', () => {
  it('inlines cabinet-core JS and .d.ts into lib/ with zero leftover cabinet-core specifiers', async () => {
    expect(existsSync(join(libDir, 'index.js'))).toBe(true)
    expect(existsSync(join(libDir, 'index.d.ts'))).toBe(true)
    expect(existsSync(join(libDir, 'roster.js'))).toBe(true)
    expect(existsSync(join(libDir, 'roster.d.ts'))).toBe(true)
    expect(existsSync(join(libDir, 'client', 'index.js'))).toBe(true)

    for (const file of walkLib(libDir).filter(f => /\.(?:m?js|d\.m?ts)$/.test(f))) {
      const content = readFileSync(file, 'utf8')
      expect(content, file).not.toMatch(/(?:from|import|require)\s*\(?\s*['"]cabinet-core(?:\/[^'"]*)?['"]/)
    }

    const builtMod = await import(pathToFileURL(join(libDir, 'index.js')).href)
    expect(builtMod.name).toBe('cabinet-host')
    expect(typeof builtMod.apply).toBe('function')
    expect(typeof builtMod.CabinetHostService).toBe('function')
    expect('checkDecisionMemo' in builtMod).toBe(false)
  })

  it('builds lib/client/index.js as a classic script registering under dsh-smart-assistant', () => {
    const bundle = readFileSync(join(libDir, 'client', 'index.js'), 'utf8')
    expect(() => new Function(bundle)).not.toThrow()
    expect(bundle).toMatch(/id:\s*['"]dsh-smart-assistant['"]/)
  })

  it('isolates all three presets from ancestor repo AGENTS.md and .agents/skills leaks (S0)', () => {
    const patch = readFileSync(join(pkgDir, 'cordis.patch.yml'), 'utf8')
    expect((patch.match(/includeDefaultRoots:\s*false/g) ?? []).length).toBe(3)
    expect((patch.match(/-\s*\.cabinet-desk/g) ?? []).length).toBe(3)
    expect(patch).toMatch(/do NOT have `schedule_create`/)
    expect(patch).toMatch(/NEVER estimate or compute numbers in your head/)
  })

  it('keeps client UI source strictly under 1,000 LOC total (V3 D4 / Gate 3 thin-client red line)', () => {
    const clientFiles = walkLib(join(pkgDir, 'src', 'client')).filter(f => f.endsWith('.ts'))
    const totalLines = clientFiles.reduce((sum, file) => {
      const content = readFileSync(file, 'utf8')
      const newlines = (content.match(/\n/g) ?? []).length
      return sum + (content.length > 0 && !content.endsWith('\n') ? newlines + 1 : newlines)
    }, 0)
    expect(clientFiles.length).toBeGreaterThan(0)
    expect(totalLines).toBeLessThan(1000)
  })
})
