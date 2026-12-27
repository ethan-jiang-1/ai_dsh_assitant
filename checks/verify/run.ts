#!/usr/bin/env node
/**
 * V2 Mechanical Verification Runner (`pnpm verify`): 16 precision gates across 4 groups.
 *
 * Group A (Architecture Boundary):
 *   1. src/core zero @deepseek-ai/* imports + zero hardcoded showcase seat IDs + barrel-only core access
 *   2. 5 DSH cross-version guardrails + anti-session-corruption
 *      (including function plugin entries named-export name/inject/apply with no `export default`, DSH postmortem 0001)
 *   3. Native ui-sidebar preservation (never disabled)
 *   4. Three-tier capability preset physical isolation
 * Group B (Host & Build Consistency):
 *   5. vendor/dsh submodule pin + semver-only release tag alignment (exempts archive/*)
 *   6. tsconfig / @deepseek-ai/* peer pose / running Node floor / --noEmit typecheck / tsconfig.tsx.json freshness
 *   7. Dual-end tsdown build freshness (Node + Browser scratch comparison) + classic-script safety
 *   8. YAML composition hygiene, closure rules, override ledger, exports & headless parity
 * Group C (Safety & Isolation):
 *   9. Dual-home iron rule (no ambient DSH_HOME / ~/.dsh inheritance)
 *  10. Temporary artifacts confined to runtime/tmp/
 *  11. Commit safety, tracked residue, repo root closed set & zero machine-local absolute paths
 *  12. Published package self-containment (src/ stays inside the package, zero vendor/ dependency)
 * Group D (Docs & Collaboration):
 *  13. Current docs relative links & backticked repo paths exist
 *  14. docs/ never links back into _backlog/, and shipped package README never escapes package root or leaks _backlog/ or notes/
 *  15. _backlog/ active issues/research/bugs bidirectional indexes, metadata & closure guards consistent
 *  16. Agent Note tree/format/body refs/archive (`checks/gates/notes.ts`) & skill frontmatter / English-only
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runChecks, type GateCheckSpec } from './run-gates.ts'
import { gate07Problems } from './gate07.ts'
import * as gateCores from './verify-checks.ts'
import {
  corePurityAndSeatHardcodingProblems,
  coreBarrelAccessProblems,
  dshCrossVersionGuardrailProblems,
  functionPluginExportShapeProblems,
  sidebarPreservationProblems,
  presetIsolationProblems,
  protocolConstantSyncProblems,
  clientAntiPatternProblems,
  privateMockRegressionProblems,
  hostFsGatewayProblems,
  rawFsImportRatchetProblems,
  failOpenCollapseRatchetProblems,
  topLevelAwaitProblems,
  pluginEntryExtraExportProblems,
  unknownCastRatchetProblems,
  asNeverCastRatchetProblems,
  deprecatedSuppressionProblems,
  clientDomainGraphProblems,
  contractMirrorProblems,
  CONTRACT_MIRROR_UPSTREAM,
  pinProblems,
  tagVersionProblems,
  dependencyPoseProblems,
  importResolutionProblems,
  runtimeTsconfigProblems,
  nodeRuntimeProblems,
  gateWiringProblems,
  languageDisciplineProblems,
  exportJsdocProblems,
  compositionHygieneProblems,
  blueprintPackIntegrityProblems,
  clientSlotTargetProblems,
  clientStyleTokenProblems,
  powerUserOverlaySafetyProblems,
  customizationAtlasFreshnessProblems,
  dshHomeInheritanceProblems,
  scratchPathProblems,
  machineLocalPathProblems,
  commitSafetyProblems,
  trackedContentProblems,
  rootLayoutProblems,
  RELEASE_MANUAL_PATH,
  releaseManualProvenanceProblems,
  selfContainmentProblems,
  builtEsmExportProblems,
  publishedClosureProblems,
  nodeNextTypesProblems,
  docsLinksAndPathsProblems,
  docsBacklogLinkProblems,
  backlogConsistencyProblems,
  skillsHomeProblems,
  noteTreeProblems,
  noteFormatProblems,
  noteBodyProblems,
  noteOwnerProblems,
  adrDiscoveryGuardProblems,
  liveNotePointerProblems,
  noteArchiveProblems,
} from './verify-checks.ts'
import {
  type FingerprintRatchetBaseline,
} from '../gates/architecture-boundary.ts'
import { ratchetBaselineGrowthProblems } from '../gates/ratchet-growth.ts'
import {
  collectVendorExperimentalPackages,
  MAINTENANCE_SCAN_ROOTS,
  nonEmptyCorpusProblems,
  read,
  resolveBundlePatchFiles,
  stripCodeComments,
  walk,
  type SourceFileInput,
} from '../gates/shared.ts'
import { pathsFreshnessProblems } from '../../tools/build/gen-paths.ts'
import { ATLAS_REL_PATH, renderCustomizationAtlas } from '../../tools/build/gen-customization-atlas.ts'
import { generatedPersonaProblems, readPersonaInputs } from '../../tools/build/gen-personas.ts'
import { tmpDir } from '../../tools/dev/tmp.ts'
import { applyBudgetedToolEnv, lowerProcessPriority } from '../test/cpu-budget.ts'

interface PackageManifestJson {
  readonly name?: string
  readonly version?: string
  readonly types?: string
  readonly files?: unknown
  readonly exports?: Record<string, string | { readonly default?: string; readonly types?: string }>
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const coreDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'src', 'core')
const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const vendorExperimentalPackages = collectVendorExperimentalPackages(join(repoRoot, 'vendor', 'dsh', 'packages', 'experimental'))
const fast = process.argv.includes('--fast')
const only = parseGateFilter(process.argv)

/**
 * Parse `--gate <n>`, `--gate <n>,<m>` and `--gate=<n>` into gate numbers.
 * @returns `undefined` when the flag is absent, so the routine full-suite path is unchanged.
 */
function parseGateFilter(argv: readonly string[]): number[] | undefined {
  const raw: string[] = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === undefined) continue
    if (arg === '--gate') {
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        raw.push(next)
        i += 1
      }
    } else if (arg.startsWith('--gate=')) {
      raw.push(arg.slice('--gate='.length))
    }
  }
  if (raw.length === 0) return undefined
  return raw.flatMap(value => value.split(',')).map(value => value.trim()).filter(value => value !== '').map(Number)
}

let cachedRepoFiles: string[] | undefined
function repoWorkingTreeFiles(): string[] {
  if (cachedRepoFiles !== undefined) return cachedRepoFiles
  cachedRepoFiles = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
    .split('\0')
    .filter(p => Boolean(p) && existsSync(join(repoRoot, p)) && statSync(join(repoRoot, p)).isFile())
  return cachedRepoFiles
}

type RatchetBaselineLoad =
  | { readonly kind: 'absent' }
  | { readonly kind: 'ok'; readonly text: string }
  | { readonly kind: 'corrupt'; readonly reason: string }

function ratchetBaselineAt(ref: string, relativePath: string): RatchetBaselineLoad {
  const shown = spawnSync('git', ['show', `${ref}:${relativePath}`], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
  if (shown.status !== 0 || typeof shown.stdout !== 'string') {
    const exists = spawnSync('git', ['cat-file', '-e', `${ref}:${relativePath}`], {
      cwd: repoRoot,
      stdio: 'ignore',
    })
    return exists.status === 0
      ? { kind: 'corrupt', reason: `${relativePath}: exists at ${ref} but could not be read` }
      : { kind: 'absent' }
  }
  return { kind: 'ok', text: shown.stdout }
}

const readFileObjs = (paths: readonly string[]): SourceFileInput[] =>
  paths.filter(existsSync).map(p => ({ path: relative(repoRoot, p), text: read(p) }))

const checks: GateCheckSpec[] = []
const check = (name: string, run: () => string[], { slow = false }: { readonly slow?: boolean } = {}): void => {
  checks.push({ name, run, slow })
}

// Meta-wiring check: every gate core exported by verify-checks.ts must run here.
check('wiring: all exported V2 gate cores are wired', () => {
  const runSource = read(fileURLToPath(import.meta.url))
  const helperSource = read(fileURLToPath(new URL('./gate07.ts', import.meta.url)))
  // BUG-863: gate 07's two build-freshness cores now live in gate07.ts (fast skips only the
  // scratch rebuild). Only credit that helper's calls when gate07Problems is actually wired
  // into run.ts — otherwise deleting the gate-07 check would keep the wiring gate green.
  const helperWired = /\bgate07Problems\s*\(/.test(stripCodeComments(runSource, 'run.ts'))
  return gateWiringProblems({ exportedCores: gateCores, verifySource: helperWired ? `${runSource}\n${helperSource}` : runSource })
})

// ── Group A: Architecture Boundary (Gates 1–4) ──────────────────────────────────────────────

check('gate 01: src/core zero @deepseek-ai/* imports, zero hardcoded showcase seat IDs & barrel-only core access', () => {
  const coreSources = readFileObjs(walk(coreDir, ['.ts']))
  const sharedSources = readFileObjs(walk(join(packageDir, 'src', 'shared'), ['.ts']))
  // Single-package merge: core now lives under packageDir/src, so the runtime corpus is one
  // package-src walk (the old separate core walk would double-count every core file).
  const packageSources = walk(join(packageDir, 'src'), ['.ts', '.tsx'])
  const runtimeSources = readFileObjs(packageSources)
  const nonCoreSources = readFileObjs(packageSources.filter(p => !p.startsWith(`${coreDir}/`)))
  // Tests are consumers of the core's public interface too: reach it only through the barrels.
  const testSources = readFileObjs(walk(join(repoRoot, 'tests'), ['.ts', '.tsx']))
  return [
    ...nonEmptyCorpusProblems('gate 01 coreSources', coreSources),
    ...nonEmptyCorpusProblems('gate 01 sharedSources', sharedSources),
    ...nonEmptyCorpusProblems('gate 01 runtimeSources', runtimeSources),
    ...nonEmptyCorpusProblems('gate 01 nonCoreSources', nonCoreSources),
    ...nonEmptyCorpusProblems('gate 01 testSources', testSources),
    ...corePurityAndSeatHardcodingProblems({ coreSources, runtimeSources, sharedSources }),
    ...coreBarrelAccessProblems({ repoRoot, coreDir, sources: [...nonCoreSources, ...testSources] }),
  ]
})

/** Node function-plugin entries: every non-client `exports` target under `./lib/` maps back to its `src/*.ts`. */
function functionPluginEntryFiles(): string[] {
  const manifest = JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson
  const out: string[] = []
  for (const target of Object.values(manifest.exports ?? {})) {
    const defaultTarget = typeof target === 'string' ? target : target?.default
    if (typeof defaultTarget !== 'string' || !defaultTarget.startsWith('./lib/') || defaultTarget.startsWith('./lib/client/')) continue
    const source = join(packageDir, 'src', defaultTarget.replace('./lib/', '').replace(/\.js$/, '.ts'))
    if (existsSync(source)) out.push(source)
  }
  return out
}

check('gate 02: DSH cross-version guardrails (no roots/resume/settings.register/JSONL writes; function plugin entries: named name/inject/apply, no export default; protocol constant sync, top-level await & client anti-patterns)', () => {
  const pkgAndCoreSources = readFileObjs(walk(join(packageDir, 'src'), ['.ts', '.tsx']))
  const clientSources = readFileObjs(walk(join(packageDir, 'src', 'client'), ['.ts', '.tsx']))
  const testSources = readFileObjs(walk(join(repoRoot, 'tests'), ['.ts', '.tsx', '.mts']))
  const hostSources = readFileObjs(walk(join(packageDir, 'src', 'host'), ['.ts']))
  const pluginEntries = readFileObjs(functionPluginEntryFiles())
  const clientEntryPath = join(packageDir, 'src', 'client', 'index.ts')
  const clientEntry = existsSync(clientEntryPath) ? { path: relative(repoRoot, clientEntryPath), text: read(clientEntryPath) } : undefined
  const castScanFiles = repoWorkingTreeFiles()
    .filter(p =>
      !p.startsWith('vendor/')
      && !p.startsWith('packages/dsh-smart-assistant/lib/')
      && !p.startsWith('runtime/')
      && !p.startsWith('_dist/')
      && !p.includes('node_modules/')
      && /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(p))
    .map(p => ({ path: p, text: read(join(repoRoot, p)) }))
  const unknownCastBaseline = JSON.parse(read(join(repoRoot, 'checks', 'gates', 'unknown-casts.baseline.json'))) as FingerprintRatchetBaseline
  const asNeverBaseline = JSON.parse(read(join(repoRoot, 'checks', 'gates', 'as-never-casts.baseline.json'))) as FingerprintRatchetBaseline
  const deprecatedSuppressionBaseline = JSON.parse(read(join(repoRoot, 'checks', 'gates', 'deprecated-suppressions.baseline.json'))) as FingerprintRatchetBaseline
  const rawFsImportBaseline = JSON.parse(read(join(repoRoot, 'checks', 'gates', 'raw-fs-imports.baseline.json'))) as FingerprintRatchetBaseline
  const failOpenBaseline = JSON.parse(read(join(repoRoot, 'checks', 'gates', 'fail-open-collapses.baseline.json'))) as FingerprintRatchetBaseline
  const today = new Date().toISOString().slice(0, 10)
  const ratchetHistory = [
    ['checks/gates/unknown-casts.baseline.json', unknownCastBaseline],
    ['checks/gates/as-never-casts.baseline.json', asNeverBaseline],
    ['checks/gates/deprecated-suppressions.baseline.json', deprecatedSuppressionBaseline],
    ['checks/gates/raw-fs-imports.baseline.json', rawFsImportBaseline],
    ['checks/gates/fail-open-collapses.baseline.json', failOpenBaseline],
  ] as const
  const ratchetGrowth = ratchetHistory.flatMap(([path]) => {
    const currentText = read(join(repoRoot, path))
    const head = ratchetBaselineAt('HEAD', path)
    const parent = ratchetBaselineAt('HEAD^', path)
    return [
      ...(head.kind === 'corrupt' ? [head.reason] : []),
      ...(parent.kind === 'corrupt' ? [parent.reason] : []),
      ...(head.kind === 'ok' ? ratchetBaselineGrowthProblems(path, head.text, currentText) : []),
      ...(head.kind === 'ok' && parent.kind === 'ok' ? ratchetBaselineGrowthProblems(path, parent.text, head.text) : []),
      ...(head.kind === 'absent' && parent.kind === 'ok' ? ratchetBaselineGrowthProblems(path, parent.text, currentText) : []),
    ]
  })
  return [
    ...nonEmptyCorpusProblems('gate 02 clientSources', clientSources),
    ...nonEmptyCorpusProblems('gate 02 hostSources', hostSources),
    ...nonEmptyCorpusProblems('gate 02 testSources', testSources),
    // The entry and cast-scan corpora are derived (from the package `exports` map and from a
    // working-tree walk) rather than globbed from a fixed directory, so they can silently become
    // empty without any directory layout changing. `nonEmptyCorpusProblems` is what stops
    // "function plugin entries must not `export default`" from passing over zero files.
    ...nonEmptyCorpusProblems('gate 02 pluginEntries', pluginEntries),
    ...nonEmptyCorpusProblems('gate 02 castScanFiles', castScanFiles),
    ...dshCrossVersionGuardrailProblems({ sources: pkgAndCoreSources }),
    ...topLevelAwaitProblems({ sources: pkgAndCoreSources }),
    ...functionPluginExportShapeProblems({ entries: pluginEntries }),
    ...pluginEntryExtraExportProblems({ repoRoot, entries: pluginEntries, ...(clientEntry !== undefined ? { clientEntry } : {}) }),
    ...unknownCastRatchetProblems({
      files: castScanFiles,
      baseline: unknownCastBaseline,
      requireMeta: true,
      requireEntryMeta: true,
      today,
    }),
    ...asNeverCastRatchetProblems({
      files: castScanFiles,
      baseline: asNeverBaseline,
      requireMeta: true,
      requireEntryMeta: true,
      today,
    }),
    ...deprecatedSuppressionProblems({
      files: castScanFiles,
      baseline: deprecatedSuppressionBaseline,
      requireMeta: true,
      requireEntryMeta: true,
      today,
    }),
    ...clientDomainGraphProblems({ clientSources }),
    ...contractMirrorProblems({
      mirrorText: read(join(packageDir, 'src', 'client', 'contract', 'contracts.ts')),
      readUpstream: (name) => {
        const paths = CONTRACT_MIRROR_UPSTREAM[name] ?? []
        const texts = paths.filter(p => existsSync(join(repoRoot, p))).map(p => read(join(repoRoot, p)))
        return texts.length > 0 ? texts : undefined
      },
    }),
    ...protocolConstantSyncProblems({
      sourcesTsText: read(join(coreDir, 'roster', 'sources.ts')),
      probeFiles: readFileObjs(walk(join(repoRoot, 'probes'), ['.ts'])),
    }),
    ...clientAntiPatternProblems({ clientSources }),
    ...privateMockRegressionProblems({ testSources }),
    ...hostFsGatewayProblems({ hostSources }),
    ...nonEmptyCorpusProblems('gate 02 raw fs scan', pkgAndCoreSources),
    ...rawFsImportRatchetProblems({
      sources: pkgAndCoreSources,
      baseline: rawFsImportBaseline,
      requireMeta: true,
      requireEntryMeta: true,
      today,
    }),
    ...failOpenCollapseRatchetProblems({
      sources: pkgAndCoreSources,
      baseline: failOpenBaseline,
      requireMeta: true,
      requireEntryMeta: true,
      today,
    }),
    ...ratchetGrowth,
  ]
})

check('gate 03: native ui-sidebar is never disabled', () => {
  const packageManifest = JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson & {
    readonly dsh?: { readonly bundle?: { readonly patch?: unknown } }
  }
  return sidebarPreservationProblems({
    yamlFiles: readFileObjs([
      ...resolveBundlePatchFiles(packageDir, packageManifest),
      join(packageDir, 'headless.patch.yml'),
      ...walk(join(repoRoot, 'tools', 'dev', 'overlays'), ['.yml']),
    ]),
  })
})

check('gate 04: three-tier capability presets maintain physical isolation', () => {
  const packageManifest = JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson & {
    readonly dsh?: { readonly bundle?: { readonly patch?: unknown } }
  }
  const patchFiles = resolveBundlePatchFiles(packageDir, packageManifest).map(p => ({
    path: relative(packageDir, p),
    text: read(p),
  }))
  const vendorPatchFiles = [
    join(repoRoot, 'vendor', 'dsh', 'packages', 'bundle', 'base', 'cordis.patch.yml'),
    join(repoRoot, 'vendor', 'dsh', 'packages', 'bundle', 'web-app', 'cordis.patch.yml'),
    join(repoRoot, 'vendor', 'dsh', 'packages', 'bundle', 'headless', 'cordis.patch.yml'),
  ].map(p => ({ path: relative(repoRoot, p), text: read(p) }))
  return presetIsolationProblems({ patchFiles, vendorPatchFiles })
})

// ── Group B: Host & Build Consistency (Gates 5–8) ───────────────────────────────────────────

check('gate 05: vendor/dsh submodule pin & semver release tags (archive/* exempt)', () => {
  const tags = execFileSync('git', ['tag', '-l'], { cwd: repoRoot, encoding: 'utf8' }).split('\n').filter(Boolean)
  const tagPairs = tags.map((name) => {
    if (name.startsWith('archive/') || !/^\d+\.\d+\.\d+/.test(name)) return { name, version: undefined }
    try {
      const manifest = JSON.parse(execFileSync('git', ['show', `${name}:packages/dsh-smart-assistant/package.json`], { cwd: repoRoot, encoding: 'utf8' })) as PackageManifestJson
      return { name, version: manifest.version }
    } catch {
      return { name, version: undefined }
    }
  })
  return [...pinProblems(repoRoot), ...tagVersionProblems({ tags: tagPairs })]
})

check('gate 06: tsconfig resolution, peer dependency pose, running Node floor, --noEmit typecheck & tsconfig.tsx.json', () => [
  ...nodeRuntimeProblems({
    required: (JSON.parse(read(join(repoRoot, 'package.json'))) as PackageManifestJson & { readonly engines?: Record<string, string> }).engines?.node ?? '',
    actual: process.versions.node,
  }),
  ...nonEmptyCorpusProblems('gate 06 vendorExperimentalPackages', vendorExperimentalPackages),
  ...dependencyPoseProblems({
    packageJsonPath: join(packageDir, 'package.json'),
    upstreamPath: join(repoRoot, 'vendor', 'UPSTREAM.md'),
    rootPackageJsonPath: join(repoRoot, 'package.json'),
    vendorPackageJsonPath: join(repoRoot, 'vendor', 'dsh', 'package.json'),
    experimentalPackages: vendorExperimentalPackages,
  }),
  ...importResolutionProblems({
    repoRoot,
    baseText: read(join(repoRoot, 'tsconfig.base.json')),
    sources: walk(join(packageDir, 'src'), ['.ts', '.tsx']).map(p => ({ path: p, text: read(p) })),
    exists: existsSync,
  }),
  ...runtimeTsconfigProblems({
    runtimeText: read(join(repoRoot, 'tsconfig.tsx.json')),
    launcherText: read(join(repoRoot, 'tools', 'dev', 'dsh.ts')),
    loadedByBoot: ['@deepseek-ai/dsh-app-boot', '@deepseek-ai/dsh-agent-preset-registry'],
    scriptsTsconfigText: read(join(repoRoot, 'tsconfig.scripts.json')),
  }),
  ...pathsFreshnessProblems(repoRoot),
  ...languageDisciplineProblems({ files: repoWorkingTreeFiles() }),
  ...exportJsdocProblems({
    packageDir,
    packageManifest: JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson,
    tsconfigPath: join(repoRoot, 'tsconfig.base.json'),
  }),
])

check('gate 07: dual-end tsdown build freshness (Node + Browser) & classic-script safety', () => gate07Problems({
  packageDir,
  scratchDir: tmpDir('verify-bundle'),
  fast,
}))

check('gate 08: YAML composition hygiene, blueprint pack integrity, closure rules, override ledger, power-user overlay, SlotMap & style tokens', () => {
  const packageManifest = JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson & {
    readonly dsh?: { readonly bundle?: { readonly patch?: unknown } }
  }
  const bundlePatchAbs = resolveBundlePatchFiles(packageDir, packageManifest)
  const bundlePatchObjs = bundlePatchAbs.map(p => ({ path: relative(packageDir, p), text: read(p) }))
  const yamlFiles = readFileObjs([
    ...bundlePatchAbs,
    join(packageDir, 'headless.patch.yml'),
    ...walk(join(repoRoot, 'tools', 'dev', 'overlays'), ['.yml']),
  ])
  const vendorBundleYamlFiles = readFileObjs(walk(join(repoRoot, 'vendor', 'dsh', 'packages', 'bundle'), ['.yml']))
  const clientSources = readFileObjs(walk(join(packageDir, 'src', 'client'), ['.ts', '.tsx']))
  const clientStyleSources = readFileObjs(walk(join(packageDir, 'src', 'client'), ['.ts', '.tsx', '.css']))
  const vendorSlotSources = readFileObjs(
    walk(join(repoRoot, 'vendor', 'dsh', 'packages', 'client'), ['.ts', '.tsx'])
      .filter(p => !p.includes('/tests/') && !p.includes('\\tests\\')),
  )
  const vendorThemeSources = readFileObjs(
    walk(join(repoRoot, 'vendor', 'dsh', 'packages', 'client'), ['.css', '.ts', '.tsx'])
      .filter(p => !p.includes('/tests/') && !p.includes('\\tests\\')),
  )
  const powerUserOverlayPath = join(repoRoot, 'tools', 'dev', 'overlays', 'power-user.overlay.yml')
  const corePatchPath = join(packageDir, 'patches', 'cabinet-core.patch.yml')
  const shellPatchPath = join(packageDir, 'patches', 'executive-shell.patch.yml')
  const atlasPath = join(repoRoot, ATLAS_REL_PATH)
  return [
    ...nonEmptyCorpusProblems('gate 08 yamlFiles', yamlFiles),
    ...nonEmptyCorpusProblems('gate 08 vendorBundleYamlFiles', vendorBundleYamlFiles),
    ...nonEmptyCorpusProblems('gate 08 vendorSlotSources', vendorSlotSources),
    ...nonEmptyCorpusProblems('gate 08 vendorExperimentalPackages', vendorExperimentalPackages),
    ...compositionHygieneProblems({
      yamlFiles,
      vendorBundleYamlFiles,
      experimentalPackages: vendorExperimentalPackages,
      patchFiles: bundlePatchObjs,
      headlessText: read(join(packageDir, 'headless.patch.yml')),
      packageManifest,
      productDocText: read(join(repoRoot, 'docs', 'contracts', 'product.md')),
      packageDir,
      upstreamDocText: read(join(repoRoot, 'vendor', 'UPSTREAM.md')),
    }),
    ...generatedPersonaProblems(readPersonaInputs(repoRoot)),
    ...powerUserOverlaySafetyProblems({
      overlayFile: { path: relative(repoRoot, powerUserOverlayPath), text: read(powerUserOverlayPath) },
      corePatchText: read(corePatchPath),
      shellPatchText: read(shellPatchPath),
    }),
    ...customizationAtlasFreshnessProblems({
      actualText: existsSync(atlasPath) ? read(atlasPath) : undefined,
      expectedText: renderCustomizationAtlas(repoRoot),
      atlasRelPath: ATLAS_REL_PATH,
    }),
    ...blueprintPackIntegrityProblems({
      repoRoot,
      packsRoot: join(packageDir, 'packs'),
    }),
    ...clientSlotTargetProblems({ clientSources, vendorSlotSources }),
    ...clientStyleTokenProblems({ clientSources: clientStyleSources, vendorThemeSources }),
  ]
})

// ── Group C: Safety & Isolation (Gates 9–12) ────────────────────────────────────────────────

check('gate 09: dual-home iron rule (no ambient DSH_HOME / ~/.dsh inheritance)', () =>
  dshHomeInheritanceProblems(readFileObjs(MAINTENANCE_SCAN_ROOTS.flatMap(root =>
    walk(join(repoRoot, root), ['.mjs', '.ts', '.sh', '.py', '.cjs', '.js'])))))

check('gate 10: temporary files confined to runtime/tmp/', () =>
  // Hard rule 9 fixes "scripts, fixtures and scratch output", not one extension: a shell or TS
  // helper writing to /tmp escaped the gate entirely while it only walked `.mjs` (BUG-121).
  scratchPathProblems(readFileObjs(MAINTENANCE_SCAN_ROOTS.flatMap(root => walk(join(repoRoot, root), ['.mjs', '.ts', '.sh', '.py', '.cjs', '.js'])))))

check('gate 11: commit safety, tracked residue, repo root closed set, release-manual provenance & zero machine-local paths', () => {
  const isIgnored = (path: string): boolean => spawnSync('git', ['check-ignore', '-q', '--no-index', path], { cwd: repoRoot }).status === 0
  // Sampling must cover the WORKING TREE, not just the index: a brand-new file passed the gate
  // and only turned red after `git add` — i.e. once the author had already decided to commit it,
  // with no pre-commit hook behind it (BUG-120).
  // Use `-z` so Git emits raw NUL-delimited UTF-8 paths instead of octal-quoting non-ASCII filenames
  // (e.g. `_dist/安装手册.md`), which would otherwise fail `existsSync` and escape Gate 11.
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repoRoot, encoding: 'utf8' }).split('\0').filter(Boolean)
  const trackedFiles = listed
    .filter(p => existsSync(join(repoRoot, p)) && statSync(join(repoRoot, p)).isFile())
    .map(p => ({ path: p, size: statSync(join(repoRoot, p)).size }))
  const pathScanFiles = listed
    .filter(p => !p.startsWith('vendor/') && !p.startsWith('notes/rejected/') && !p.startsWith('_backlog/') && /\.(?:tsx?|mjs|json|ya?ml|md|sh)$/.test(p) && p !== 'pnpm-lock.yaml' && existsSync(join(repoRoot, p)))
    .map(p => ({ path: p, text: read(join(repoRoot, p)) }))
  return [
    ...commitSafetyProblems({
      mustIgnore: ['runtime/harness-home/x', 'runtime/state/x', 'runtime/reports/x', 'runtime/tmp/x', 'node_modules/x', 'packages/dsh-smart-assistant/lib/index.js', '.env.local', '_dist/dsh-smart-assistant-0.3.0.tgz'],
      mustTrack: [
        'AGENTS.md',
        'vendor/UPSTREAM.md',
        'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml',
        'packages/dsh-smart-assistant/patches/executive-shell.patch.yml',
        '_dist/安装手册.md',
      ],
      isIgnored,
    }),
    ...trackedContentProblems({ files: trackedFiles, allow: ['pnpm-lock.yaml'] }),
    ...rootLayoutProblems({ paths: listed }),
    ...machineLocalPathProblems(pathScanFiles),
    // Gate 11d: the tracked manual must describe the tracked package (shipped bytes, not commit
    // identity alone — see `dist-freshness.ts` for why the tarball check is a separate concern).
    ...releaseManualProvenanceProblems({
      manualText: existsSync(join(repoRoot, RELEASE_MANUAL_PATH)) ? read(join(repoRoot, RELEASE_MANUAL_PATH)) : undefined,
      headSha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim(),
      isAncestor: sha => spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: repoRoot }).status === 0,
      changedSince: (sha) => {
        const diff = spawnSync('git', ['diff', '-z', '--name-only', `${sha}..HEAD`, '--', 'packages/dsh-smart-assistant'], { cwd: repoRoot, encoding: 'utf8' })
        if (diff.status !== 0) return ['<git diff failed>']
        return (diff.stdout ?? '').split('\0').filter(Boolean)
      },
    }),
  ]
})

check('gate 12: published package self-containment, publication closure & bare Node ESM exports', () => {
  const libFileObjs = walk(join(packageDir, 'lib'), ['.js', '.mjs', '.d.ts', '.d.mts']).map(p => ({ path: p, text: read(p) }))
  const nodeJsObjs = libFileObjs
    .filter(f => /\.(?:m?js)$/.test(f.path) && !f.path.includes('/client/'))
    .map(f => ({ path: relative(repoRoot, f.path), text: f.text }))
  const specs = [...new Set(nodeJsObjs.flatMap(f =>
    [...f.text.matchAll(/\b(?:import|export)\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{[^}]+\}\s+from\s+['"](@deepseek-ai\/[^'"]+)['"]/g)].map(m => m[2] ?? m[1] ?? ''),
  ).filter(Boolean))]
  let exportMap: Record<string, string[]> = {}
  if (specs.length > 0) {
    try {
      const raw = execFileSync(process.execPath, [
        '--input-type=module',
        '-e',
        `const specs = ${JSON.stringify(specs)}; const out = {}; for (const s of specs) { try { out[s] = Object.keys(await import(s)); } catch {} } console.log(JSON.stringify(out));`,
      ], {
        cwd: packageDir,
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '' },
      })
      exportMap = JSON.parse(raw.trim()) as Record<string, string[]>
    } catch {
      exportMap = {}
    }
  }
  const packageManifest = JSON.parse(read(join(packageDir, 'package.json'))) as PackageManifestJson
  return [
    ...nonEmptyCorpusProblems('gate 12 libFiles', libFileObjs),
    ...nonEmptyCorpusProblems('gate 12 vendorExperimentalPackages', vendorExperimentalPackages),
    ...selfContainmentProblems({
      repoRoot,
      packageDir,
      experimentalPackages: vendorExperimentalPackages,
      files: [
        ...walk(join(packageDir, 'src'), ['.ts', '.tsx']),
        ...walk(join(packageDir, 'presets'), ['.yml', '.md']),
        ...walk(join(packageDir, 'patches'), ['.yml']),
      ].filter(existsSync).map(p => ({ path: p, text: read(p) })),
    }),
    ...publishedClosureProblems({
      packageDir,
      packageManifest,
      libFiles: libFileObjs.map(f => ({ path: relative(packageDir, f.path), text: f.text })),
    }),
    ...builtEsmExportProblems({
      libFiles: nodeJsObjs,
      resolvePackageExports: spec => exportMap[spec],
    }),
    ...nodeNextTypesProblems({
      repoRoot,
      packageDir,
      packageManifest,
      libDtsFiles: libFileObjs
        .filter(f => /\.(?:d\.ts|d\.mts|d\.cts)$/.test(f.path))
        .map(f => ({ path: relative(repoRoot, f.path), text: f.text })),
      scratchDir: tmpDir('build-check'),
      runTsc: !fast || only !== undefined,
    }),
  ]
})

// ── Group D: Docs & Collaboration (Gates 13–16) ─────────────────────────────────────────────

check('gate 13: docs & entrypoint relative links & backticked repo paths exist', () => {
  const docsFiles = walk(join(repoRoot, 'docs'), ['.md']).map(file => ({ file, where: relative(repoRoot, file) }))
  const processOwnerReadmes = [
    'checks/README.md',
    'checks/gates/README.md',
    'checks/verify/README.md',
    'checks/test/README.md',
    'checks/eval/README.md',
    'checks/release/README.md',
    'tests/README.md',
    'probes/README.md',
    'tools/README.md',
  ]
  const entryFiles = [
    'AGENTS.md',
    'README.md',
    'packages/README.md',
    'packages/dsh-smart-assistant/README.md',
    'packages/dsh-smart-assistant/AGENTS.md',
    'notes/README.md',
    'notes/AGENTS.md',
    'notes/implemented/AGENTS.md',
    'notes/rejected/AGENTS.md',
    'notes/proposed/AGENTS.md',
    'notes/archived/AGENTS.md',
    '_backlog/AGENTS.md',
    '_backlog/README.md',
    '_backlog/_archive/AGENTS.md',
    '_backlog/_archive/README.md',
    ...processOwnerReadmes,
  ]
    .map(rel => join(repoRoot, rel))
    .concat(
      walk(join(repoRoot, '_backlog', 'methods'), ['.md']),
      walk(join(repoRoot, '.agents', 'skills'), ['.md']).filter(file => file.endsWith('SKILL.md')),
    )
    .filter(existsSync)
    .map(file => ({ file, where: relative(repoRoot, file) }))
  return docsLinksAndPathsProblems({
    repoRoot,
    markdownFiles: [...entryFiles, ...docsFiles],
    docsFiles,
  })
})

check('gate 14: docs/ never links back into _backlog/ (nor shipped package README into _backlog/, notes/, or outside package root)', () =>
  docsBacklogLinkProblems({
    repoRoot,
    docsFiles: walk(join(repoRoot, 'docs'), ['.md']).map(file => ({ file, where: relative(repoRoot, file) })),
    packageReadme: { file: join(packageDir, 'README.md'), where: 'packages/dsh-smart-assistant/README.md' },
  }))

check('gate 15: _backlog/ active issues/research/bugs indexes, metadata & closure guards match disk', () =>
  backlogConsistencyProblems(join(repoRoot, '_backlog')))

check('gate 16: Agent Note tree/format/body/owner/discovery/pointers/archive & skills frontmatter / pure-English curated skills', () => {
  const liveDomainDocs = [
    ...['architecture.md', 'policy.md', 'testing.md', 'AGENTS.md'].map(name => join(repoRoot, 'docs', name)),
    ...walk(join(repoRoot, 'docs', 'contracts'), ['.md']),
    ...walk(join(repoRoot, 'docs', 'guides'), ['.md']),
  ].filter(existsSync)
  const packageAgents = [
    join(packageDir, 'AGENTS.md'),
  ].filter(existsSync)
  const processOwners = [
    join(repoRoot, 'AGENTS.md'),
    join(repoRoot, 'notes', 'README.md'),
    join(repoRoot, 'notes', 'AGENTS.md'),
    join(repoRoot, '_backlog', 'AGENTS.md'),
    ...walk(join(repoRoot, '_backlog', 'methods'), ['.md']),
    ...[
      'checks/README.md',
      'checks/gates/README.md',
      'checks/verify/README.md',
      'checks/test/README.md',
      'checks/eval/README.md',
      'checks/release/README.md',
      'tests/README.md',
      'probes/README.md',
      'tools/README.md',
    ].map(rel => join(repoRoot, rel)),
  ].filter(existsSync)
  const adrEntrySpecs = [
    {
      file: join(repoRoot, 'AGENTS.md'),
      where: 'AGENTS.md',
      patterns: [/notes\/rejected\/?/, /\.rgignore/],
      hint: 'must mention notes/rejected/ and .rgignore in ADR discovery rules',
    },
    {
      file: join(packageDir, 'AGENTS.md'),
      where: 'packages/dsh-smart-assistant/AGENTS.md',
      patterns: [/notes\/rejected\/?/],
      hint: 'must point to notes/rejected/ and owning docs before edits',
    },
    {
      file: join(repoRoot, 'docs', 'README.md'),
      where: 'docs/README.md',
      patterns: [/notes\/rejected\/?/],
      hint: 'must state the 3-step ADR discovery protocol including notes/rejected/',
    },
    {
      file: join(repoRoot, 'docs', 'AGENTS.md'),
      where: 'docs/AGENTS.md',
      patterns: [/notes\/rejected\/?/],
      hint: 'must require short owning implemented/ & rejected/ pointers',
    },
    {
      file: join(repoRoot, 'notes', 'AGENTS.md'),
      where: 'notes/AGENTS.md',
      patterns: [/rejected\/AGENTS\.md/],
      hint: 'must reference rejected/AGENTS.md and the resurrection/retirement loop',
    },
    {
      file: join(repoRoot, '_backlog', 'AGENTS.md'),
      where: '_backlog/AGENTS.md',
      patterns: [/notes\/rejected\/?/],
      hint: 'must direct card authors to check and emit notes/rejected/',
    },
  ]
  const nonMarkdownNotePointerFiles = readFileObjs([
    ...walk(join(packageDir, 'src'), ['.ts', '.tsx']),
    ...walk(join(packageDir, 'presets'), ['.yml', '.yaml']),
    ...walk(join(packageDir, 'packs'), ['.yml', '.yaml']),
    ...walk(join(packageDir, 'patches'), ['.yml']),
    join(packageDir, 'headless.patch.yml'),
    join(packageDir, 'package.json'),
    join(packageDir, 'bootstrap.mjs'),
    join(packageDir, 'tsdown.config.ts'),
    join(packageDir, 'tsdown.node.config.ts'),
    ...walk(join(repoRoot, '.github', 'workflows'), ['.yml', '.yaml']),
    ...walk(join(repoRoot, 'checks'), ['.mjs', '.ts', '.yml', '.yaml']),
    ...walk(join(repoRoot, 'tools'), ['.mjs', '.ts', '.sh', '.yml']),
    ...walk(join(repoRoot, 'probes'), ['.mjs', '.ts']),
  ])
  return [
    ...noteTreeProblems({ notesRoot: join(repoRoot, 'notes') }),
    ...noteFormatProblems({ notesRoot: join(repoRoot, 'notes') }),
    ...noteBodyProblems({ notesRoot: join(repoRoot, 'notes'), repoRoot }),
    ...noteOwnerProblems({
      notesRoot: join(repoRoot, 'notes'),
      repoRoot,
      liveDocsFiles: liveDomainDocs,
      packageAgentsFiles: packageAgents,
      processOwnerFiles: processOwners,
    }),
    ...adrDiscoveryGuardProblems({
      notesRoot: join(repoRoot, 'notes'),
      rgignorePath: join(repoRoot, '.rgignore'),
      entrySpecs: adrEntrySpecs,
    }),
    ...liveNotePointerProblems({
      repoRoot,
      files: nonMarkdownNotePointerFiles,
    }),
    ...noteArchiveProblems({ notesRoot: join(repoRoot, 'notes') }),
    ...skillsHomeProblems({
      curatedSkillsDir: join(packageDir, 'presets', 'assistant', 'skills'),
      devSkillsDir: join(repoRoot, '.agents', 'skills'),
    }),
  ]
})

lowerProcessPriority()
applyBudgetedToolEnv(process.env)
const code = runChecks(checks, (line) =>{  console.log(line) }, { fast, ...(only !== undefined ? { only } : {}) })
process.exit(code)
