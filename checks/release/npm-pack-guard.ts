#!/usr/bin/env node
/**
 * Refuse the common wrong distribution path: `npm pack` leaves `workspace:` ranges untouched,
 * so its tarball cannot be installed in a clean DSH profile. `pnpm pack` (and `pnpm export-dist`)
 * resolves those ranges; only the pack-parity file-inventory probe may explicitly opt into npm.
 *
 * The guard runs from `packages/dsh-smart-assistant`'s `prepack` hook. The user-agent check keeps
 * pnpm's canonical pack path intact; the explicit bypass is read only by checks/release/pack-parity.ts.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

type DependencySection = 'dependencies' | 'peerDependencies' | 'optionalDependencies' | 'devDependencies'

export interface PackManifestShape {
  readonly dependencies?: Readonly<Record<string, string>>
  readonly peerDependencies?: Readonly<Record<string, string>>
  readonly optionalDependencies?: Readonly<Record<string, string>>
  readonly devDependencies?: Readonly<Record<string, string>>
}

const DEPENDENCY_SECTIONS: readonly DependencySection[] = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
  'devDependencies',
]

/** Workspace-protocol ranges that npm would ship verbatim in the packed manifest. */
export function workspaceProtocolRanges(manifest: PackManifestShape): string[] {
  const bad: string[] = []
  for (const section of DEPENDENCY_SECTIONS) {
    for (const [name, range] of Object.entries(manifest[section] ?? {})) {
      if (range.startsWith('workspace:')) bad.push(`${section}.${name}`)
    }
  }
  return bad.sort()
}

export interface NpmPackGuardInput {
  readonly manifest: PackManifestShape
  readonly userAgent?: string | undefined
  readonly allowNpmPack?: string | undefined
}

/**
 * Pure policy: npm is rejected only when the manifest would actually ship workspace ranges.
 * pnpm and explicit parity probes are allowed; an ordinary npm pack is refused with the remedy.
 */
export function npmPackGuardProblems(input: NpmPackGuardInput): string[] {
  const ranges = workspaceProtocolRanges(input.manifest)
  if (ranges.length === 0) return []
  if (!(input.userAgent ?? '').startsWith('npm/')) return []
  if (input.allowNpmPack === '1') return []
  return [
    'npm pack would ship unresolved workspace: ranges ('
    + `${ranges.slice(0, 4).join(', ')}${ranges.length > 4 ? `, +${String(ranges.length - 4)} more` : ''}`
    + ') — use `pnpm export-dist` (or `pnpm pack`); only the pack-parity probe may set DSH_ALLOW_NPM_PACK=1',
  ]
}

function main(): void {
  const manifest = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as PackManifestShape
  const problems = npmPackGuardProblems({
    manifest,
    userAgent: process.env.npm_config_user_agent,
    allowNpmPack: process.env.DSH_ALLOW_NPM_PACK,
  })
  if (problems.length > 0) {
    for (const problem of problems) console.error(`prepack: ${problem}`)
    process.exitCode = 1
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main()
