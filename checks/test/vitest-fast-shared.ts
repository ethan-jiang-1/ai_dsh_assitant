import { existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export interface VitestAliasEntry {
  readonly find: string | RegExp
  readonly replacement: string
}

const CORE_DOMAIN_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['cabinet-core', 'packages/dsh-smart-assistant/src/core/index.ts'],
  ['cabinet-core/types', 'packages/dsh-smart-assistant/src/core/types.ts'],
  ['cabinet-core/safety', 'packages/dsh-smart-assistant/src/core/safety/index.ts'],
  ['cabinet-core/roster', 'packages/dsh-smart-assistant/src/core/roster/index.ts'],
  ['cabinet-core/knowledge', 'packages/dsh-smart-assistant/src/core/knowledge/index.ts'],
  ['cabinet-core/growth', 'packages/dsh-smart-assistant/src/core/growth/index.ts'],
  ['cabinet-core/brain', 'packages/dsh-smart-assistant/src/core/brain/index.ts'],
  ['cabinet-core/dream', 'packages/dsh-smart-assistant/src/core/dream/index.ts'],
  ['cabinet-core/ifc', 'packages/dsh-smart-assistant/src/core/ifc/index.ts'],
  ['cabinet-core/verify', 'packages/dsh-smart-assistant/src/core/verify/index.ts'],
  ['cabinet-core/cli', 'packages/dsh-smart-assistant/src/core/cli.ts'],
]

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function ensureVitestTempRoot(repositoryRoot: URL): string {
  const temporaryRoot = fileURLToPath(new URL('runtime/tmp/vitest', repositoryRoot))
  mkdirSync(temporaryRoot, { recursive: true })
  return temporaryRoot
}

export function sharedTestEnv(temporaryRoot: string): Record<string, string> {
  return {
    TZ: 'Asia/Shanghai',
    TMPDIR: temporaryRoot,
    TMP: temporaryRoot,
    TEMP: temporaryRoot,
  }
}

export function cabinetCoreAliases(repositoryRoot: URL): VitestAliasEntry[] {
  return CORE_DOMAIN_ALIASES.map(([specifier, rel]) => ({
    find: new RegExp(`^${escapeRegex(specifier)}$`),
    replacement: fileURLToPath(new URL(rel, repositoryRoot)),
  }))
}

export function packageDependencyAliases(repositoryRoot: URL, names: readonly string[]): VitestAliasEntry[] {
  const pkgModules = new URL('packages/dsh-smart-assistant/node_modules/', repositoryRoot)
  const rootModules = new URL('node_modules/', repositoryRoot)
  const out: VitestAliasEntry[] = []
  for (const name of names) {
    const pkgTarget = fileURLToPath(new URL(name, pkgModules))
    const rootTarget = fileURLToPath(new URL(name, rootModules))
    const target = existsSync(pkgTarget) ? pkgTarget : (existsSync(rootTarget) ? rootTarget : undefined)
    if (target !== undefined) out.push({ find: name, replacement: target })
  }
  return out
}
