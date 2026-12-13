#!/usr/bin/env node
/**
 * Vendored build artifacts are present and complete (`pnpm vendor-artifacts`).
 *
 * Why this exists: `tools/dev/prepare.sh` used to probe four globs and skip its builds when they
 * were "present"; `tools/dev/check-vendor-ready.ts` asserted two files before `pnpm typecheck`.
 * Neither answered "is the tree this consumer is about to use actually complete", so a missing
 * artifact surfaced far away as `TS2307 Cannot find module …` or as a crashing suite — an
 * environment gap wearing a code-regression costume (BUG-618). This check is the single-source
 * judge for the vendored environment before any consumer runs, and says so in those words.
 *
 * What it asserts, per workspace package declared by `vendor/dsh/pnpm-workspace.yaml`:
 *  - workspace install state (`node_modules/.modules.yaml` under `deps` / `all`);
 *  - every declared entry lands on disk: `main`, `types`, `bin` (string or map), and every
 *    non-wildcard `exports` condition target (`types`, `default`, `node`, `import`, `require`, …);
 *  - the Web UI dist (`apps/web/dist/index.html`);
 *  - every host `node-api` native binary (`prebuilds.json` matching `${process.platform}-${process.arch}`,
 *    `kind === 'node-api'`, narrowed by `libc` on Linux — matching `vendor/dsh/native/system/scripts/build.ts`
 *    under `--host-addon-only`, which skips `static-musl` `landlock-run`).
 *
 * Deliberately NOT asserted:
 *  - wildcard exports (`"./lib/*"`, `"./src/*"`): they name no single file, so existence is not a
 *    decidable question;
 *  - `./package.json` and `./src…` subpaths: the first is the manifest itself, the second is source;
 *  - platform packages for other hosts (`os`/`cpu` filters): a Linux runner must not be red because
 *    a `darwin-arm64` prebuild was never built there.
 *
 * Usage: node checks/release/vendor-artifacts.ts [--root <vendorDir>] [--stage all|deps|native|lib|web] [--quiet]
 * Exit 0 = every asserted entry is present; 1 = at least one is missing (named); 2 = bad CLI flags.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'

export type VendorArtifactKind = 'deps' | 'main' | 'types' | 'bin' | 'exports' | 'prebuild' | 'web-dist'

export type VendorArtifactStage = 'all' | 'deps' | 'native' | 'lib' | 'web'

export interface ExpectedArtifact {
  /** Package directory relative to the vendored root. */
  readonly packageDir: string
  /** Package name, or the directory when the manifest has none. */
  readonly packageName: string
  /** Which declaration produced this expectation (`deps` / `main` / `types` / `bin` / `exports` / `prebuild` / `web-dist`). */
  readonly kind: VendorArtifactKind
  /** The declaration key (`"."`, `"./flock#default"`, `"dsh"`, `flock@glibc`, …). */
  readonly specifier: string
  /** Package-relative path that must exist. */
  readonly path: string
}

export interface ManifestShape {
  readonly name?: unknown
  readonly main?: unknown
  readonly types?: unknown
  readonly bin?: unknown
  readonly exports?: unknown
  readonly os?: unknown
  readonly cpu?: unknown
}

export interface PrebuildSpec {
  readonly platform?: unknown
  readonly binaries?: unknown
}

export interface HostTarget {
  readonly platform: string
  readonly arch: string
  readonly libc: string | undefined
}

const VALID_STAGES: ReadonlySet<string> = new Set(['all', 'deps', 'native', 'lib', 'web'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const asString = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** `"./lib/index.js"` → `lib/index.js`; absolute-looking or escaping paths are rejected. */
function normalizeTarget(target: string): string | undefined {
  const clean = target.replace(/^\.\//, '')
  if (clean === '' || clean.startsWith('/') || clean.split('/').includes('..')) return undefined
  return clean
}

/** Map an expected artifact kind to the `prepare.sh` stage responsible for producing it. */
function stageOfKind(kind: VendorArtifactKind): Exclude<VendorArtifactStage, 'all'> {
  switch (kind) {
    case 'deps':
      return 'deps'
    case 'prebuild':
      return 'native'
    case 'web-dist':
      return 'web'
    case 'main':
    case 'types':
    case 'bin':
    case 'exports':
      return 'lib'
  }
}

/** Expand one workspace pattern (a path whose segments may be `*`) into package dirs. */
export function expandWorkspacePattern(vendorRoot: string, pattern: string): string[] {
  const segments = pattern.split('/').filter(segment => segment !== '')
  let current = ['']
  for (const segment of segments) {
    const next: string[] = []
    for (const base of current) {
      const abs = base === '' ? vendorRoot : join(vendorRoot, base)
      if (segment === '*') {
        if (!existsSync(abs)) continue
        for (const entry of readdirSync(abs).sort()) {
          if (entry.startsWith('.')) continue
          if (!statSync(join(abs, entry)).isDirectory()) continue
          next.push(base === '' ? entry : `${base}/${entry}`)
        }
      } else {
        next.push(base === '' ? segment : `${base}/${segment}`)
      }
    }
    current = next
  }
  return current.filter(rel => existsSync(join(vendorRoot, rel, 'package.json')))
}

/** Read the `packages:` list out of a pnpm workspace manifest. */
export function workspacePatterns(workspaceYamlText: string): string[] {
  const doc: unknown = parseYaml(workspaceYamlText)
  if (!isRecord(doc)) return []
  const packages = doc.packages
  if (!Array.isArray(packages)) return []
  return packages.filter((entry): entry is string => typeof entry === 'string' && entry !== '')
}

/** Does this package declare itself buildable on the running host? */
export function matchesHost(manifest: ManifestShape, platform: string, arch: string): boolean {
  const os = manifest.os
  if (Array.isArray(os) && os.length > 0 && !os.includes(platform)) return false
  const cpu = manifest.cpu
  if (Array.isArray(cpu) && cpu.length > 0 && !cpu.includes(arch)) return false
  return true
}

/** Collect every concrete (non-wildcard) target string across nested conditional export objects. */
function collectExportTargets(
  value: unknown,
  prefix = '',
): ReadonlyArray<{ readonly condition: string; readonly target: string }> {
  if (typeof value === 'string') {
    if (value === '' || value.includes('*')) return []
    return [{ condition: prefix, target: value }]
  }
  if (!isRecord(value)) return []
  const out: Array<{ readonly condition: string; readonly target: string }> = []
  for (const [condition, inner] of Object.entries(value)) {
    const nextPrefix = prefix === '' ? condition : `${prefix}.${condition}`
    out.push(...collectExportTargets(inner, nextPrefix))
  }
  return out
}

/**
 * Every artifact one package manifest declares, narrowed to what this host must have.
 * Duplicate targets within one package are deduplicated by normalized path (first declaration wins).
 * @param packageDir - package directory relative to the vendored root.
 * @param manifest - parsed `package.json` of a vendored workspace package.
 * @param prebuild - parsed `prebuilds.json` next to it, when present.
 * @param host - `{ platform, arch, libc }`; `libc` is only consulted on Linux.
 */
export function expectedArtifacts(
  packageDir: string,
  manifest: ManifestShape,
  prebuild: PrebuildSpec | undefined,
  host: HostTarget,
): ExpectedArtifact[] {
  const packageName = asString(manifest.name) ?? packageDir
  const out: ExpectedArtifact[] = []
  if (!matchesHost(manifest, host.platform, host.arch)) return out

  const seenPaths = new Set<string>()
  const pushUnique = (artifact: ExpectedArtifact): void => {
    if (seenPaths.has(artifact.path)) return
    seenPaths.add(artifact.path)
    out.push(artifact)
  }

  const main = asString(manifest.main)
  if (main !== undefined) {
    const path = normalizeTarget(main)
    if (path !== undefined) pushUnique({ packageDir, packageName, kind: 'main', specifier: 'main', path })
  }

  const types = asString(manifest.types)
  if (types !== undefined) {
    const path = normalizeTarget(types)
    if (path !== undefined) pushUnique({ packageDir, packageName, kind: 'types', specifier: 'types', path })
  }

  if (typeof manifest.bin === 'string') {
    const path = normalizeTarget(manifest.bin)
    if (path !== undefined) pushUnique({ packageDir, packageName, kind: 'bin', specifier: 'bin', path })
  } else if (isRecord(manifest.bin)) {
    for (const [name, target] of Object.entries(manifest.bin)) {
      const rawTarget = asString(target)
      const path = rawTarget === undefined ? undefined : normalizeTarget(rawTarget)
      if (path !== undefined) pushUnique({ packageDir, packageName, kind: 'bin', specifier: name, path })
    }
  }

  const addExportEntry = (specifier: string, value: unknown): void => {
    if (specifier.includes('*')) return
    if (specifier === './package.json' || specifier === './src' || specifier.startsWith('./src/')) return
    for (const { condition, target } of collectExportTargets(value)) {
      const path = normalizeTarget(target)
      if (path === undefined) continue
      const label = condition === '' ? specifier : `${specifier}#${condition}`
      pushUnique({ packageDir, packageName, kind: 'exports', specifier: label, path })
    }
  }

  if (typeof manifest.exports === 'string') {
    addExportEntry('.', manifest.exports)
  } else if (isRecord(manifest.exports)) {
    for (const [specifier, value] of Object.entries(manifest.exports)) {
      addExportEntry(specifier, value)
    }
  }

  if (packageDir === 'apps/web' || packageName === '@deepseek-ai/dsh-web-frontend') {
    pushUnique({
      packageDir,
      packageName,
      kind: 'web-dist',
      specifier: 'dist/index.html',
      path: 'dist/index.html',
    })
  }

  if (prebuild !== undefined && prebuild.platform === `${host.platform}-${host.arch}` && Array.isArray(prebuild.binaries)) {
    for (const raw of prebuild.binaries) {
      if (!isRecord(raw)) continue
      // `tools/dev/prepare.sh` invokes `build:native-system` (`--host-addon-only` in
      // `vendor/dsh/native/system/scripts/build.ts`), which builds only `node-api` (`flock`) for
      // the running host and skips `static-musl` binaries like `landlock-run`.
      if (asString(raw.kind) !== 'node-api') continue
      const rawPath = asString(raw.path)
      const path = rawPath === undefined ? undefined : normalizeTarget(rawPath)
      if (path === undefined) continue
      const libc = asString(raw.libc)
      // Only this host's libc build is required; the sibling libc variant is not built here.
      if (host.platform === 'linux' && libc !== undefined && host.libc !== undefined && libc !== host.libc) continue
      const tool = asString(raw.tool) ?? 'binary'
      const label = libc === undefined ? tool : `${tool}@${libc}`
      pushUnique({ packageDir, packageName, kind: 'prebuild', specifier: label, path })
    }
  }
  return out
}

/** Problems for one expected artifact; a missing entry names the package and the declaration. */
export function artifactProblems(vendorRoot: string, artifact: ExpectedArtifact): string[] {
  if (existsSync(join(vendorRoot, artifact.packageDir, artifact.path))) return []
  return [
    `[${artifact.kind}] ${artifact.packageName} (${artifact.packageDir} [${artifact.specifier}] -> ${artifact.path}) `
    + 'is declared but missing on disk',
  ]
}

/** The message that keeps an environment gap from reading as a quality regression. */
export const ENVIRONMENT_GAP_NOTICE =
  'vendor-artifacts: this is an ENVIRONMENT gap, not a code regression — the vendored build artifacts '
  + 'are incomplete. Run `bash tools/dev/prepare.sh` (or rebuild the missing package) before trusting '
  + 'any typecheck, test or coverage verdict from this tree.'

export interface ScanResult {
  readonly expected: readonly ExpectedArtifact[]
  readonly problems: readonly string[]
}

/** Scan one vendored tree (or one `prepare.sh` stage); an empty scan fails closed. */
export function scanVendorArtifacts(
  vendorRoot: string,
  host: HostTarget,
  options: { readonly stage?: VendorArtifactStage } = {},
): ScanResult {
  const stage = options.stage ?? 'all'
  const workspacePath = join(vendorRoot, 'pnpm-workspace.yaml')
  if (!existsSync(workspacePath)) {
    return {
      expected: [],
      problems: [`${workspacePath} is missing — vendor/dsh is not checked out; run \`git submodule update --init\``],
    }
  }

  const allExpected: ExpectedArtifact[] = []
  if (stage === 'all' || stage === 'deps') {
    allExpected.push({
      packageDir: '.',
      packageName: 'vendor/dsh',
      kind: 'deps',
      specifier: 'node_modules',
      path: 'node_modules/.modules.yaml',
    })
  }

  if (stage !== 'deps') {
    for (const pattern of workspacePatterns(readFileSync(workspacePath, 'utf8'))) {
      for (const packageDir of expandWorkspacePattern(vendorRoot, pattern)) {
        const manifest = JSON.parse(readFileSync(join(vendorRoot, packageDir, 'package.json'), 'utf8')) as ManifestShape
        const prebuildPath = join(vendorRoot, packageDir, 'prebuilds.json')
        const prebuild = existsSync(prebuildPath)
          ? (JSON.parse(readFileSync(prebuildPath, 'utf8')) as PrebuildSpec)
          : undefined
        allExpected.push(...expectedArtifacts(packageDir, manifest, prebuild, host))
      }
    }
  }

  const expected = stage === 'all' ? allExpected : allExpected.filter(item => stageOfKind(item.kind) === stage)
  const allowEmptyNative = stage === 'native' && host.platform !== 'linux' && host.platform !== 'darwin'
  if (expected.length === 0 && !allowEmptyNative) {
    return {
      expected,
      problems: [
        `scanned 0 declared vendored entries for stage "${stage}" — the workspace walker or the manifests drifted; `
        + 'refusing to report a green empty scan',
      ],
    }
  }
  return {
    expected,
    problems: expected.flatMap(artifact => artifactProblems(vendorRoot, artifact)),
  }
}

/** This host's libc flavour; only Linux distinguishes glibc from musl. */
export function hostLibc(platform: string): string | undefined {
  if (platform !== 'linux') return undefined
  const header = (process.report.getReport() as { header?: { glibcVersionRuntime?: string } }).header
  return header?.glibcVersionRuntime === undefined ? 'musl' : 'glibc'
}

interface ParsedCliArgs {
  readonly vendorRoot: string
  readonly stage: VendorArtifactStage
  readonly quiet: boolean
}

function parseCliArgs(argv: readonly string[], defaultVendorRoot: string): ParsedCliArgs {
  let vendorRoot = defaultVendorRoot
  let stage: VendorArtifactStage = 'all'
  let quiet = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--quiet') {
      quiet = true
    } else if (arg === '--root') {
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) {
        throw new Error('vendor-artifacts: --root requires a directory path')
      }
      vendorRoot = resolve(value)
      i += 1
    } else if (arg === '--stage') {
      const value = argv[i + 1]
      if (value === undefined || !VALID_STAGES.has(value)) {
        throw new Error(`vendor-artifacts: invalid --stage "${String(value)}" (expected: ${[...VALID_STAGES].join(', ')})`)
      }
      stage = value as VendorArtifactStage
      i += 1
    } else {
      throw new Error(`vendor-artifacts: unknown argument "${String(arg)}"`)
    }
  }
  return { vendorRoot, stage, quiet }
}

function main(): void {
  const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  let parsed: ParsedCliArgs
  try {
    parsed = parseCliArgs(process.argv.slice(2), join(repoRoot, 'vendor', 'dsh'))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(2)
  }

  const result = scanVendorArtifacts(
    parsed.vendorRoot,
    { platform: process.platform, arch: process.arch, libc: hostLibc(process.platform) },
    { stage: parsed.stage },
  )

  if (result.problems.length > 0) {
    if (!parsed.quiet) {
      for (const problem of result.problems) console.error(`FAIL ${problem}`)
      console.error(`\n${ENVIRONMENT_GAP_NOTICE}`)
      console.error(`vendor-artifacts: ${result.problems.length} of ${result.expected.length} declared entries missing`)
    }
    process.exit(1)
  }
  if (!parsed.quiet) {
    const stageSuffix = parsed.stage === 'all' ? '' : ` (stage=${parsed.stage})`
    console.log(`ok   ${result.expected.length} declared vendored entries present on ${process.platform}-${process.arch}${stageSuffix}`)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
