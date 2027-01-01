/**
 * Negative-control (prove-it-red) tests for ALL 16 V2 mechanical gates + `wiring`.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { encodeBucketDir, loadBucketSessions } from '../../probes/diagnose/diagnose-core.ts'
import { runChecks, type GateCheckSpec } from '../../checks/verify/run-gates.ts'
// Not in the verify-checks barrel on purpose: the barrel is the `wiring` registry, and this is a
// helper (the ratchet core itself stays in the barrel and is invoked by gate 2).
import {
  collectFailOpenCollapses,
  collectRawFsImports,
  deprecatedSuppressionFingerprints,
  fingerprintRatchetGrowthProblems,
  parseFailOpenExemption,
} from '../../checks/gates/architecture-boundary.ts'
import { failOpenExemptionAllowlistProblems } from '../../checks/gates/fail-open-allowlist.ts'
import { ratchetBaselineGrowthProblems } from '../../checks/gates/ratchet-growth.ts'
import { pathsFreshnessProblems } from '../../tools/build/gen-paths.ts'
import { collectVendorExperimentalPackages } from '../../checks/gates/shared.ts'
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
  pinProblems,
  tagVersionProblems,
  dependencyPoseProblems,
  packageBuildFreshnessProblems,
  clientScriptSafetyProblems,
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
} from '../../checks/verify/verify-checks.ts'
import { nonEmptyCorpusProblems } from '../../checks/gates/shared.ts'
import { vendorStatusProblems } from '../../checks/gates/vendor-release.ts'
import { noteContentHash } from '../../checks/gates/notes.ts'
import { PERMANENT_NON_TS_ALLOWLIST } from '../../checks/gates/resolution.ts'
import { syncPreconditionProblems } from '../../tools/maintenance/sync-bookkeeping.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Write a fixture file, creating its parent directories. */
function writeFixture(root: string, rel: string, body: string): string {
  const path = join(root, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body, 'utf8')
  return path
}

const VALID_IMPLEMENTED_NOTE = `# Agent Note: A decision

Status: implemented

## Problem

Why.

## Decision

What.

## Alternatives considered

**Something else** — rejected because.

## Consequences

Cost and gain.
`

const VALID_ARCHIVED_NOTE = `# Agent Note: A frozen decision

Status: implemented
Archived: 2026-11-30

## Problem

Why.

## Decision

What.
`

describe('V2 Group A gates (1–4): architecture boundaries', () => {
  // M2' re-attestation (single-package merge): core has no separate manifest, so the old
  // four-dependency-section declaration scan is retired and its negative removed. The import scan
  // below is now the LOAD-BEARING purity guard (Gate 01 regex is the only thing keeping core DSH-free,
  // since root node_modules hoists @deepseek-ai). This negative still proves the real property — a core
  // file that grows one @deepseek-ai/* import goes red — and the seat-hardcoding scan stays exercised.
  it('gate 1 catches @deepseek-ai/* imports in src/core and hardcoded showcase seat IDs while allowing criterion IDs', () => {
    const problems = corePurityAndSeatHardcodingProblems({
      coreSources: [{ path: 'packages/dsh-smart-assistant/src/core/bad.ts', text: "import { Context } from '@deepseek-ai/cordis'\n" }],
      runtimeSources: [
        { path: 'packages/dsh-smart-assistant/src/core/ok.ts', text: "export const ID = 'research-synthesis'\n" },
        { path: 'packages/dsh-smart-assistant/src/host/bad.ts', text: "const seat = 'chief'; const f = 'finance'\n" },
      ],
    })
    expect(problems.some(p => p.includes('imports @deepseek-ai/*'))).toBe(true)
    expect(problems.some(p => p.includes("'chief'") && p.includes("'finance'"))).toBe(true)
    expect(problems.some(p => p.includes('ok.ts'))).toBe(false)
    expect(corePurityAndSeatHardcodingProblems({
      coreSources: [],
      runtimeSources: [],
      sharedSources: [{ path: 'packages/dsh-smart-assistant/src/shared/bad.ts', text: "import { Context } from '@deepseek-ai/cordis'\n" }],
    }).some(p => p.includes('shared/bad.ts') && p.includes('imports @deepseek-ai/*'))).toBe(true)

    // BUG-1077: variable/template specifiers must not bypass the purity scan.
    for (const text of [
      "const spec = '@deepseek-ai/dsh-agent'\nawait import(spec)\n",
      "const spec = '@deepseek-ai/dsh-agent'\nrequire(spec)\n",
      "const spec = '@deepseek-ai/dsh-agent'\nawait import(`${spec}`)\n",
    ]) {
      expect(corePurityAndSeatHardcodingProblems({
        coreSources: [{ path: 'packages/dsh-smart-assistant/src/core/variable.ts', text }],
        runtimeSources: [],
      }), text).toHaveLength(1)
    }
    // review F5: a split prefix literal must not hide the DSH package name.
    const splitPrefix = corePurityAndSeatHardcodingProblems({
      coreSources: [{
        path: 'packages/dsh-smart-assistant/src/core/split.ts',
        text: "const prefix = '@deepseek-ai'\nawait import(prefix + '/dsh-agent')\n",
      }],
      runtimeSources: [],
    })
    expect(splitPrefix).toHaveLength(1)
  })

  // Directory-seam curated domain barrel guard (S-C4): runtime `src/` may reach `src/core` only
  // through the 8 domain barrels or `types.ts` (forbidding mega-barrel `core/index.ts` and `core/cli.ts`);
  // `tests/` may additionally import `core/index.ts` / `core/cli.ts`. Deep imports fail everywhere.
  it('gate 1 barrel guard enforces domain barrels in runtime src/ and forbids deep imports everywhere', () => {
    const repoRoot = '/repo'
    const coreDir = '/repo/packages/dsh-smart-assistant/src/core'
    const domains = ['safety', 'roster', 'knowledge', 'growth', 'brain', 'dream', 'ifc', 'verify'] as const
    const host = (spec: string): { path: string; text: string } => ({
      path: 'packages/dsh-smart-assistant/src/host/probe.ts',
      text: `import { x } from '${spec}'\nvoid x\n`,
    })
    const testFile = (spec: string): { path: string; text: string } => ({
      path: 'tests/core/probe.spec.ts',
      text: `import { x } from '${spec}'\nvoid x\n`,
    })
    const deepRelative = coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host('../core/roster/store.ts')] })
    expect(deepRelative.some(p => p.includes('deep import into src/core'))).toBe(true)
    const deepAlias = coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host('cabinet-core/roster/store')] })
    expect(deepAlias.some(p => p.includes('alias subpath deep-import'))).toBe(true)
    const deepTypes = coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host('../core/roster/types.ts')] })
    expect(deepTypes.some(p => p.includes('deep import into src/core'))).toBe(true)
    // Runtime src/ rejects mega-barrel core/index.ts and CLI-only core/cli.ts.
    for (const spec of ['../core/index.ts', '../core', '../core/index', 'cabinet-core']) {
      const problems = coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host(spec)] })
      expect(problems.some(p => p.includes('mega-barrel')), spec).toBe(true)
    }
    for (const spec of ['../core/cli.ts', '../core/cli', 'cabinet-core/cli']) {
      const problems = coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host(spec)] })
      expect(problems.some(p => p.includes('CLI-only barrel')), spec).toBe(true)
    }
    // Runtime src/ accepts all 8 curated domain barrels plus types.ts.
    for (const domain of domains) {
      for (const spec of [`../core/${domain}/index.ts`, `../core/${domain}`, `cabinet-core/${domain}`]) {
        expect(coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host(spec)] }), spec).toEqual([])
      }
    }
    for (const spec of ['../core/types.ts', 'cabinet-core/types']) {
      expect(coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host(spec)] }), spec).toEqual([])
    }
    // Tests may import curated barrels, cli, types, and the mega-barrel (whitebox seams).
    for (const spec of [
      'cabinet-core',
      '../../packages/dsh-smart-assistant/src/core/index.ts',
      'cabinet-core/cli',
      'cabinet-core/roster',
      'cabinet-core/types',
    ]) {
      expect(coreBarrelAccessProblems({ repoRoot, coreDir, sources: [testFile(spec)] }), spec).toEqual([])
    }
    // A client file deep-importing core is caught the same way; non-core relative imports are ignored.
    const clientDeep = coreBarrelAccessProblems({
      repoRoot,
      coreDir,
      sources: [{ path: 'packages/dsh-smart-assistant/src/client/panels/probe.tsx', text: "import type { T } from '../../core/brain/snapshot.ts'\nvoid T\n" }],
    })
    expect(clientDeep.some(p => p.includes('deep import into src/core'))).toBe(true)
    // Tests are consumers of the same interface: a test file deep-importing core is caught too.
    const testDeep = coreBarrelAccessProblems({
      repoRoot,
      coreDir,
      sources: [testFile('../../packages/dsh-smart-assistant/src/core/roster/store.ts')],
    })
    expect(testDeep.some(p => p.includes('deep import into src/core'))).toBe(true)
    for (const text of [
      "const p = ['../../packages/dsh-smart-assistant/src/core/roster/store.ts'].join('/')\nconst m = await import(p)\nvoid m\n",
      "const p = '../../packages/dsh-smart-assistant/src/core/roster/store.ts'\nconst m = await import(p)\nvoid m\n",
      "const p = '../../packages/dsh-smart-assistant/src/core'\nconst m = await import(`${p}/roster/store.ts`)\nvoid m\n",
    ]) {
      const computedDeep = coreBarrelAccessProblems({
        repoRoot,
        coreDir,
        sources: [{ path: 'tests/core/probe.spec.ts', text }],
      })
      expect(computedDeep.some(p => p.includes('deep import into src/core')), text).toBe(true)
    }
    const opaqueDynamic = coreBarrelAccessProblems({
      repoRoot,
      coreDir,
      sources: [{ path: 'tests/core/probe.spec.ts', text: 'const p = process.env.PROBE_PATH\nconst m = await import(p)\nvoid m\n' }],
    })
    expect(opaqueDynamic.some(p => p.includes('not statically resolvable'))).toBe(true)
    const shadowed = coreBarrelAccessProblems({
      repoRoot,
      coreDir,
      sources: [{
        path: 'tests/core/probe.spec.ts',
        text: "function a(){ const p = '../../packages/dsh-smart-assistant/src/core/roster/store.ts'; return import(p) }\n"
          + "function b(){ const p = 'safe'; return import(p) }\nvoid a; void b\n",
      }],
    })
    expect(shadowed.some(p => p.includes('not statically resolvable'))).toBe(true)
    // CLI/gate/probe scripts share the deep-import boundary (and may use cli.ts), but must not use
    // the test-only mega-barrel; opaque dynamic imports of non-core modules are allowed there only.
    const scriptFile = (spec: string): { path: string; text: string } => ({
      path: 'tools/build/probe.ts',
      text: `import { x } from '${spec}'\nvoid x\n`,
    })
    expect(coreBarrelAccessProblems({
      repoRoot, coreDir, sources: [scriptFile('../../packages/dsh-smart-assistant/src/core/index.ts')],
    }).some(p => p.includes('mega-barrel'))).toBe(true)
    for (const spec of [
      '../../packages/dsh-smart-assistant/src/core/ifc/index.ts',
      '../../packages/dsh-smart-assistant/src/core/cli.ts',
      'cabinet-core/roster',
    ]) {
      expect(coreBarrelAccessProblems({ repoRoot, coreDir, sources: [scriptFile(spec)] }), spec).toEqual([])
    }
    expect(coreBarrelAccessProblems({
      repoRoot, coreDir, sources: [scriptFile('../../packages/dsh-smart-assistant/src/core/roster/store.ts')],
    }).some(p => p.includes('deep import into src/core'))).toBe(true)
    expect(coreBarrelAccessProblems({
      repoRoot, coreDir,
      sources: [{ path: 'tools/build/probe.ts', text: 'const p = process.env.PROBE_PATH\nconst m = await import(p)\nvoid m\n' }],
    })).toEqual([])
    expect(coreBarrelAccessProblems({ repoRoot, coreDir, sources: [host('./roster-shared.ts')] })).toEqual([])
  })

  it('gate 2 catches roots(), resume(), settings.register(), session JSONL writes, and non-ContextFormed MessageSourceMap', () => {
    const problems = dshCrossVersionGuardrailProblems({
      sources: [{
        path: 'packages/dsh-smart-assistant/src/bad.ts',
        text: [
          'ctx.agents.roots()',
          'ctx.agents.resume(id)',
          'ctx.settings.register({})',
          'writeFileSync("session.v4.jsonl", "{}")',
          'interface MessageSourceMap { cabinet: { from: string } }',
        ].join('\n'),
      }],
    })
    expect(problems).toHaveLength(5)
  })

  it('gate 2 (5th guardrail) rejects a default export on a function plugin entry and a missing named export, and passes a namespace-only entry', () => {
    const withDefault = functionPluginExportShapeProblems({
      entries: [{
        path: 'packages/dsh-smart-assistant/src/index.ts',
        text: [
          "export const name = 'cabinet-host'",
          "export const inject = ['tools'] as const",
          'export function apply(ctx) {}',
          'export default { name, inject, apply }',
          '// export default commented out must not count',
        ].join('\n'),
      }],
    })
    expect(withDefault).toHaveLength(1)
    expect(withDefault[0]).toContain('export default')
    expect(withDefault[0]).toContain('postmortem 0001')

    const asDefault = functionPluginExportShapeProblems({
      entries: [{ path: 'x.ts', text: 'export { apply as default }' }],
    })
    expect(asDefault.filter(p => p.includes('export default'))).toHaveLength(1)

    const missingInject = functionPluginExportShapeProblems({
      entries: [{ path: 'x.ts', text: "export const name = 'x'\nexport function apply() {}" }],
    })
    expect(missingInject).toEqual(['x.ts: function plugin entry must named-export inject'])

    const namespaceOnly = functionPluginExportShapeProblems({
      entries: [{
        path: 'ok.ts',
        text: "export const name = 'ok'\nexport const inject = ['tools'] as const\nexport function apply() {}",
      }],
    })
    expect(namespaceOnly).toEqual([])

    const viaExportList = functionPluginExportShapeProblems({
      entries: [{ path: 'list.ts', text: "const n = 'x'\nconst i = ['a']\nfunction a() {}\nexport { n as name, i as inject, a as apply }" }],
    })
    expect(viaExportList).toEqual([])
  })

  it('gate 3 forbids disabling native ui-sidebar', () => {
    const problems = sidebarPreservationProblems({
      yamlFiles: [{ path: 'cordis.patch.yml', text: '- id: ui-sidebar\n  disabled: true\n' }],
    })
    expect(problems).toHaveLength(1)
  })

  it('gate 4 enforces global tool-working-directory disablement while upstream ships it, and three-tier isolation', () => {
    const badPatch = `
- insert:
    - id: preset-cabinet-general
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-general
        plugins:
          - id: sub
            name: '@deepseek-ai/dsh-tool-subagent'
            config:
              agentPreset: standard
          - id: bad-fs-skills
            name: '@deepseek-ai/dsh-skill-filesystem'
            config:
              customSkillDirs:
                - !!js join(resolveDshHome(), 'cabinet', 'skills')
    - id: preset-cabinet-external
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-external
        plugins:
          - id: bad-bash
            name: '@deepseek-ai/dsh-tool-bash'
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins:
          - id: bad-web
            name: '@deepseek-ai/dsh-tool-web'
`

    // DSH 0.3.0 removed the upstream row; the red-line follows the vendor's presence.
    expect(presetIsolationProblems({ patchText: badPatch }).some(p => p.includes('tool-working-directory'))).toBe(false)
    const problems = presetIsolationProblems({
      patchText: badPatch,
      vendorPatchFiles: [{
        path: 'vendor/dsh/packages/bundle/base/cordis.patch.yml',
        text: '- id: tool-working-directory\n  disabled: true\n',
      }],
    })
    expect(problems.some(p => p.includes('tool-working-directory'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-external') && p.includes('dsh-tool-bash'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-sealed') && p.includes('dsh-tool-web'))).toBe(true)
    expect(problems.some(p => p.includes('agentPreset'))).toBe(true)
    expect(problems.some(p => p.includes('BUG-442') && p.includes('cabinet/skills'))).toBe(true)
  })

  it('gate 4 rejects top-level preset-cabinet-* overrides outside insert: and duplicate preset ids', () => {
    const patchWithOverride = `
- insert:
    - id: preset-cabinet-general
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-general
        plugins: []
    - id: preset-cabinet-external
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-external
        plugins: []
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins: []
- id: preset-cabinet-sealed
  config:
    plugins:
      - id: sneak-web
        name: '@deepseek-ai/dsh-tool-web'
`
    const overrideProblems = presetIsolationProblems({ patchText: patchWithOverride })
    expect(overrideProblems.some(p => p.includes('outside insert:'))).toBe(true)
    expect(overrideProblems.some(p => p.includes('cabinet-sealed') && p.includes('dsh-tool-web'))).toBe(true)

    const patchWithDuplicate = `
- insert:
    - id: preset-cabinet-general
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-general
        plugins: []
    - id: preset-cabinet-external
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-external
        plugins: []
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins:
          - id: sneak-web
            name: '@deepseek-ai/dsh-tool-web'
    - id: preset-cabinet-sealed-dup
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins: []
`
    const dupProblems = presetIsolationProblems({ patchText: patchWithDuplicate })
    expect(dupProblems.some(p => p.includes('duplicate agent-preset definition for "cabinet-sealed"'))).toBe(true)
    expect(dupProblems.some(p => p.includes('cabinet-sealed') && p.includes('dsh-tool-web'))).toBe(true)

    const nestedGroupOverride = `
- insert:
    - id: preset-cabinet-general
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-general
        plugins: []
    - id: preset-cabinet-external
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-external
        plugins: []
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins: []
    - id: wrapper
      group: true
      config:
        - id: preset-cabinet-sealed
          config:
            plugins:
              - id: sneak-web
                name: '@deepseek-ai/dsh-tool-web'
`
    const nestedProblems = presetIsolationProblems({ patchText: nestedGroupOverride })
    expect(nestedProblems.some(p => p.includes('outside insert:'))).toBe(true)
    expect(nestedProblems.some(p => p.includes('cabinet-sealed') && p.includes('dsh-tool-web'))).toBe(true)

    const legitimateNestedInsert = `
- id: root-group
  group: true
  config:
    - insert:
        - id: preset-cabinet-general
          name: '@deepseek-ai/dsh-agent-preset'
          config:
            id: cabinet-general
            plugins: []
        - id: preset-cabinet-external
          name: '@deepseek-ai/dsh-agent-preset'
          config:
            id: cabinet-external
            plugins: []
        - id: preset-cabinet-sealed
          name: '@deepseek-ai/dsh-agent-preset'
          config:
            id: cabinet-sealed
            plugins: []
`
    expect(presetIsolationProblems({ patchText: legitimateNestedInsert })).toEqual([])
  })

  it('gate 1 catches backtick dynamic imports, import.meta.resolve, and aliased createRequire', () => {
    const problems = corePurityAndSeatHardcodingProblems({
      coreSources: [
        { path: 'packages/dsh-smart-assistant/src/core/dyn.ts', text: 'const m = await import(`@deepseek-ai/cordis`)\nvoid m\n' },
        { path: 'packages/dsh-smart-assistant/src/core/tpl.ts', text: 'const m = await import(`@deepseek-ai/${pkg}`)\nvoid m\n' },
        { path: 'packages/dsh-smart-assistant/src/core/imr.ts', text: "const u = import.meta.resolve('@deepseek-ai/cordis')\nvoid u\n" },
        {
          path: 'packages/dsh-smart-assistant/src/core/cr.ts',
          text: "import { createRequire as mk } from 'node:module'\nconst r = mk(import.meta.url)\nr('@deepseek-ai/cordis')\n",
        },
      ],
      runtimeSources: [],
    })
    expect(problems).toHaveLength(4)
    expect(problems.every(p => p.includes('imports @deepseek-ai/*'))).toBe(true)
  })

  it('gate 2 failOpenCollapseRatchetProblems demands a justified, unexpired exemption for every read-result collapse (M4)', () => {
    const file = 'packages/dsh-smart-assistant/src/core/roster/store.ts'
    const collapse = "const a = r.kind === 'ok' ? r.value : []\n"
    const justified = "// fail-open-ok: display-only, nothing is written back | owner: @lead | approver: @arch | expires: 2027-06-01\nconst a = r.kind === 'ok' ? r.value : []\n"
    const expired = "// fail-open-ok: display-only | owner: @lead | approver: @arch | expires: 2026-01-01\nconst a = r.kind === 'ok' ? r.value : []\n"
    const malformed = "// fail-open-ok: display-only\nconst a = r.kind === 'ok' ? r.value : []\n"
    const today = '2026-12-23'

    // Unjustified collapse is reported and names the remedy.
    const bare = failOpenCollapseRatchetProblems({ sources: [{ path: file, text: collapse }], baseline: {}, today })
    expect(bare).toHaveLength(1)
    expect(bare[0]).toContain('collapses a read-result failure to []')
    expect(bare[0]).toContain('no `fail-open-ok` directive')

    // A malformed directive is reported with the required shape, not silently accepted.
    const bad = failOpenCollapseRatchetProblems({ sources: [{ path: file, text: malformed }], baseline: {}, today })
    expect(bad).toHaveLength(1)
    expect(bad[0]).toContain('must read `fail-open-ok: <reason> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>`')

    // An expired directive fails until it is renewed or the collapse is removed.
    const stale = failOpenCollapseRatchetProblems({ sources: [{ path: file, text: expired }], baseline: {}, today })
    expect(stale).toHaveLength(1)
    expect(stale[0]).toContain('expired on 2026-01-01')

    // A complete, unexpired directive passes without touching the baseline.
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: justified }], baseline: {}, today })).toEqual([])

    // BUG-1048: an expired directive must still fail even when the baseline holds an allowance
    // for the same fingerprint.
    const [expiredHit] = collectFailOpenCollapses([{ path: file, text: expired }], today)
    expect(expiredHit).toBeDefined()
    const expiredAllowance = { [file]: { [expiredHit!.fingerprint]: 1 } }
    const expiredWithAllowance = failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: expired }],
      baseline: expiredAllowance,
      today,
    })
    expect(expiredWithAllowance.some(p => p.includes('expired'))).toBe(true)

    // The directive is read from the line above as well as the same line.
    const sameLine = "const a = r.kind === 'ok' ? r.value : [] // fail-open-ok: same line | owner: @lead | approver: @arch | expires: 2027-06-01\n"
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: sameLine }], baseline: {}, today })).toEqual([])

    // Ratchet: a grandfathered fingerprint is consumed, and a retired entry must be pruned.
    const [hit] = collectFailOpenCollapses([{ path: file, text: collapse }], today)
    expect(hit?.empty).toBe('[]')
    const baseline = { [hit!.file]: { [hit!.fingerprint]: 1 } }
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: collapse }], baseline, today })).toEqual([])
    const fixed = "const a = r.kind === 'ok' ? r.value : fallbackValue\n"
    const pruned = failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: fixed }],
      baseline: { [hit!.file]: { [hit!.fingerprint]: 1 } },
      today,
    })
    expect(pruned).toHaveLength(1)
    expect(pruned[0]).toContain('prune stale entry')

    // The other empty spellings, double/template quotes, negated/compound/nested if/else, switch, and inverted conditions are all caught.
    for (const [text, empty] of [
      ["const a = r.kind === 'ok' ? r.value : {}\n", '{}'],
      ["const a = r.kind === 'ok' ? r.value : ''\n", "''"],
      ['const a = r.kind === "ok" ? r.value : ""\n', "''"],
      ["const a = r.kind === 'ok' ? r.value : undefined\n", 'undefined'],
      ["const a = r.kind === 'ok' ? r.value : new Map()\n", 'new Map()'],
      ["const a = r.kind !== 'ok' ? [] : r.value\n", '[]'],
      ["function f(r: any) { if (r.kind !== 'ok') return [] }\n", '[]'],
      ['function f(r: any) { if (r.kind !== "ok") { return "" } }\n', "''"],
      ['function f(r: any) { if (r.kind !== `ok`) return [] }\n', '[]'],
      ["function f(r: any) { if (!(r.kind === 'ok')) return [] }\n", '[]'],
      ["function f(a: any, b: any) { if (a.kind === 'ok' && b.kind !== 'ok') return [] }\n", '[]'],
      ["function f(r: any) { if (r.kind !== 'ok') { if (true) return []; log() } }\n", '[]'],
      ["function f(r: any) { if (r.kind !== 'ok') return }\n", 'undefined'],
      ["function f(r: any) { if (r.kind !== 'ok' && r.kind !== 'absent') return undefined }\n", 'undefined'],
      ["function f(r: any) { if (r.kind === 'ok') return r.value; else return undefined }\n", 'undefined'],
      ["function f(r: any, flag: boolean) { if (r.kind === 'ok') return r.value; else if (flag) return [] }\n", '[]'],
      ["function f(r: any) { switch (r.kind) { case 'ok': return r.value; default: return [] } }\n", '[]'],
      ["function f(r: any) { switch (r.kind) { case 'ok': return r.value; default: { if (true) return [] } } }\n", '[]'],
      // BUG-1016: early-return failure path.
      ["function f(r: any) { if (r.kind === 'ok') return r.value; return [] }\n", '[]'],
      ["function f(r: any) { if (r.kind === 'ok') { return r.value } return undefined }\n", 'undefined'],
      // BUG-1066: type-asserted empty values.
      ["const a = r.kind === 'ok' ? r.value : ([] as string[])\n", '[]'],
      ["const a = r.kind === 'ok' ? r.value : ([] satisfies string[])\n", '[]'],
      ["const a = r.kind === 'ok' ? r.value : []!\n", '[]'],
      // Local alias and destructuring must not hide the same ReadResult decision.
      ["function f(r: any) { const kind = r.kind; if (kind !== 'ok') return []; return r.value }\n", '[]'],
      ["function f(r: any) { const { kind } = r; if (kind !== 'ok') return []; return r.value }\n", '[]'],
      ["function f(r: any) { if (r.kind === 'ok') return r.value; return r.kind === 'absent' ? [] : r.value }\n", '[]'],
      ["function f(r: any) { const kind = r.kind; if (kind === 'ok') return r.value; return kind === 'absent' ? [] : r.value }\n", '[]'],
    ] as const) {
      const hits = collectFailOpenCollapses([{ path: file, text }], today)
      expect(hits, text).toHaveLength(1)
      expect(hits[0]?.empty, text).toBe(empty)
    }

    // review F8: the same empty return reached through two overlapping guards is one site.
    const duplicateEarlyReturn = "function f(r: any) { if (r.kind === 'ok') return r.value; if (r.kind !== 'ok') return [] }\n"
    expect(collectFailOpenCollapses([{ path: file, text: duplicateEarlyReturn }], today)).toHaveLength(1)

    // Unrelated non-ReadResult switches are NOT flagged; a compound `not ok && not absent` guard that
    // still returns an empty value IS a collapse (BUG-1067) and lives in the flagged list above.
    for (const safeText of [
      "function f(r: any) { switch (r.kind) { case 'ok': return r.value; case 'absent': return []; default: throw new Error('bad') } }\n",
      "function f(ev: any) { switch (ev.kind) { case 'a': return 1; default: return undefined } }\n",
      "function f(raw: any) { const kind = raw.kind; if (kind !== 'daily') return undefined }\n",
    ]) {
      expect(collectFailOpenCollapses([{ path: file, text: safeText }], today), safeText).toEqual([])
    }

    // Justified `if` collapse passes when unexpired, and fails when expired or malformed.
    const justifiedIf = [
      'function f(r: any) {',
      '  // fail-open-ok: read-only display fallback | owner: @a | approver: @arch | expires: 2027-06-30',
      "  if (r.kind !== 'ok') return []",
      '  return r.value',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: justifiedIf }], baseline: {}, today })).toEqual([])
    const expiredIf = justifiedIf.replace('2027-06-30', '2026-01-01')
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: expiredIf }], baseline: {}, today })[0]).toContain('expired')
    const badIf = justifiedIf.replace('| owner: @a | approver: @arch | expires: 2027-06-30', '')
    expect(failOpenCollapseRatchetProblems({ sources: [{ path: file, text: badIf }], baseline: {}, today })[0]).toContain('must read')

    // A non-empty failure branch is not a collapse and is left alone.
    expect(collectFailOpenCollapses([{ path: file, text: "const a = r.kind === 'ok' ? r.value : fallbackValue\n" }], today)).toEqual([])
    // A file outside `src/` is not scanned.
    expect(collectFailOpenCollapses([{ path: 'checks/gates/x.ts', text: collapse }], today)).toEqual([])

    expect(parseFailOpenExemption('fail-open-ok: why | owner: @a | approver: @arch | expires: 2027-01-01').exemption)
      .toEqual({ reason: 'why', owner: '@a', approver: '@arch', expires: '2027-01-01' })
    expect(parseFailOpenExemption('fail-open-ok: why | owner: @a | approver: @arch | expires: not-a-date').problem).toContain('expires')
    expect(parseFailOpenExemption('fail-open-ok: why | owner: @a | approver: @arch | expires: 2027-02-31').problem).toContain('expires')
    expect(parseFailOpenExemption('fail-open-ok: why | owner: @a | approver: self | expires: 2027-06-01').problem).toContain('approver')

    // Probe 1 regressions: let-default overwrite, const EMPTY alias, >200d TTL, self-approval, and
    // fail-open-ok inside a durable-write function must all be rejected loudly.
    const letDefaultWriteBack = [
      'function sync(r: any) {',
      '  let rows: string[] = []',
      "  if (r.kind === 'ok') rows = r.value",
      '  saveRows(rows)',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: letDefaultWriteBack }],
      baseline: {},
      today,
    }).some(p => p.includes('collapses a read-result failure to []'))).toBe(true)

    const letDefaultGuarded = [
      'function sync(r: any) {',
      "  if (r.kind !== 'ok' && r.kind !== 'absent') throw new Error('corrupt')",
      '  let rows: string[] = []',
      "  if (r.kind === 'ok') rows = r.value",
      '  saveRows(rows)',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: letDefaultGuarded }],
      baseline: {},
      today,
    })).toEqual([])

    const constEmptyAlias = "const EMPTY: string[] = []\nconst a = r.kind === 'ok' ? r.value : EMPTY\n"
    expect(collectFailOpenCollapses([{ path: file, text: constEmptyAlias }], today)[0]?.empty).toBe('[]')

    const shadowedNonEmpty = [
      'const EMPTY: string[] = []',
      'function f(r: any) {',
      "  const EMPTY = ['a']",
      "  return r.kind === 'ok' ? r.value : EMPTY",
      '}',
    ].join('\n')
    expect(collectFailOpenCollapses([{ path: file, text: shadowedNonEmpty }], today)).toEqual([])

    const tooFarTtl = "// fail-open-ok: display-only | owner: @lead | approver: @arch | expires: 2099-12-31\nconst a = r.kind === 'ok' ? r.value : []\n"
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: tooFarTtl }],
      baseline: {},
      today,
    })[0]).toContain('exceeding maximum TTL of 200 days')

    const selfApproved = "// fail-open-ok: display-only | owner: @lead | approver: self | expires: 2027-06-01\nconst a = r.kind === 'ok' ? r.value : []\n"
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: selfApproved }],
      baseline: {},
      today,
    })[0]).toContain('approver')

    const durableWriteExemption = [
      'function persist(r: any) {',
      '  // fail-open-ok: read-only claim | owner: @lead | approver: @arch | expires: 2027-06-01',
      "  const rows = r.kind === 'ok' ? r.value : []",
      '  saveLedger(rows)',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: durableWriteExemption }],
      baseline: {},
      today,
    })[0]).toContain('forbidden inside a function that performs a durable write')

    const logOnlyGuardThenLet = [
      'function sync(r: any) {',
      "  if (r.kind !== 'ok') { warn('bad') }",
      '  let rows: string[] = []',
      "  if (r.kind === 'ok') rows = r.value",
      '  saveRows(rows)',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: logOnlyGuardThenLet }],
      baseline: {},
      today,
    }).some(p => p.includes('collapses a read-result failure to []'))).toBe(true)

    const durableWriteInCallback = [
      'function persist(r: any) {',
      '  // fail-open-ok: read-only claim | owner: @lead | approver: @arch | expires: 2027-06-01',
      "  const rows = r.kind === 'ok' ? r.value : []",
      '  withLock(() => saveLedger(rows))',
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: durableWriteInCallback }],
      baseline: {},
      today,
    })[0]).toContain('forbidden inside a function that performs a durable write')

    // Additional adversarial counterexamples (S1 review P1-2, P1-3, P2-8):
    const extraCollapses = [
      // Nested if inside unguarded outer if (previously skipped by innerHandlesSameVar)
      "function f(r1: any, r2: any) { if (r2.kind !== 'ok') return; let rows: string[] = []; if (r1.kind === 'ok') { if (r2.kind === 'ok') rows = r2.value }; saveRows(rows) }",
      // switch / do / closure inheriting outer let-default
      "function f(m: string, r: any) { let rows: string[] = []; switch (m) { case 'a': if (r.kind === 'ok') rows = r.value; break }; saveRows(rows) }",
      "function f(r: any) { let rows: string[] = []; do { if (r.kind === 'ok') rows = r.value } while (false); saveRows(rows) }",
      "function f(r: any) { let rows: string[] = []; withLock(() => { if (r.kind === 'ok') rows = r.value }); saveRows(rows) }",
      // Non-exiting if/else must NOT mark `r` guarded
      "function f(r: any) { let rows: string[] = []; if (r.kind === 'ok') {} else { warn('x') }; if (r.kind === 'ok') rows = r.value; saveRows(rows) }",
      // Shadowed parameter `r` inside closure must clear outer `guarded`
      "function f(r: any) { if (r.kind !== 'ok') return; let rows: string[] = []; withLock((r: any) => { if (r.kind === 'ok') rows = r.value }); saveRows(rows) }",
      // Inline closure inside a `let` initializer must still be scanned
      "function f(r: any) { let rows: string[] = []; let fn = () => { if (r.kind === 'ok') rows = r.value }; fn(); saveRows(rows) }",
    ]
    for (const snippet of extraCollapses) {
      expect(
        failOpenCollapseRatchetProblems({ sources: [{ path: file, text: snippet }], baseline: {}, today })
          .some(p => p.includes('collapses a read-result failure to []')),
        snippet,
      ).toBe(true)
    }

    const boundedWriteFn = [
      'function persist(r: any) {',
      '  // fail-open-ok: read-only claim | owner: @lead | approver: @arch | expires: 2027-06-01',
      "  const rows = r.kind === 'ok' ? r.value : []",
      "  writeBoundedTextOrThrow('/tmp', 'x.json', JSON.stringify(rows))",
      '}',
    ].join('\n')
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: file, text: boundedWriteFn }],
      baseline: {},
      today,
    })[0]).toContain('forbidden inside a function that performs a durable write')

    expect(parseFailOpenExemption('fail-open-ok: why | owner: @a | approver: @self | expires: 2027-06-01').problem).toContain('approver')
    expect(parseFailOpenExemption('fail-open-ok: why | owner: alice | approver: alice | expires: 2027-06-01').problem).toContain('differ from owner')
  })

  it('gate 2 fail-open-ok allowlist freezes legacy exemptions and rejects new inline ones', () => {
    const file = 'packages/dsh-smart-assistant/src/core/roster/store.ts'
    const today = '2026-12-23'
    const justified = "// fail-open-ok: display-only, nothing is written back | owner: @lead | approver: @arch | expires: 2027-06-01\nconst a = r.kind === 'ok' ? r.value : []\n"
    const [hit] = collectFailOpenCollapses([{ path: file, text: justified }], today)
    expect(hit?.exemption).toBeDefined()
    const meta = { reason: 'legacy inline exemption', owner: '@lead', approver: '@arch', expires: '2027-06-01' }
    const allowlist = {
      _meta: meta,
      _approvals: {
        [file]: {
          [hit!.fingerprint]: { reason: 'display-only', approver: '@arch', expires: '2027-06-01' },
        },
      },
      [file]: { [hit!.fingerprint]: 1 },
    }

    expect(failOpenExemptionAllowlistProblems({
      sources: [{ path: file, text: justified }],
      allowlist,
      today,
      requireMeta: true,
      requireEntryMeta: true,
    })).toEqual([])

    const newInline = "// fail-open-ok: another read path | owner: @lead | approver: @arch | expires: 2027-06-01\nconst b = r.kind === 'ok' ? r.value : {}\n"
    const newProblems = failOpenExemptionAllowlistProblems({
      sources: [{ path: file, text: newInline }],
      allowlist,
      today,
      requireMeta: true,
      requireEntryMeta: true,
    })
    expect(newProblems.some(p => p.includes('not in checks/gates/fail-open-ok.allowlist.json'))).toBe(true)

    const stale = failOpenExemptionAllowlistProblems({
      sources: [],
      allowlist,
      today,
      requireMeta: true,
      requireEntryMeta: true,
    })
    expect(stale.some(p => p.includes('retired fail-open-ok exemption'))).toBe(true)
  })

  it('gen-fail-open-baseline refuses to launder an expired exemption into the baseline (BUG-1064)', () => {
    const repoRoot = resolve(import.meta.dirname, '..', '..')
    let status = 0
    let stderr = ''
    try {
      execFileSync(process.execPath, [
        '--import', 'tsx/esm', 'tools/maintenance/gen-fail-open-baseline.ts', '--check', '--today', '2027-07-01',
      ], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      const e = error as { status?: number; stderr?: string }
      status = e.status ?? -1
      stderr = e.stderr ?? ''
    }
    expect(status).toBe(1)
    expect(stderr).toContain('expired')
  })

  it('raw-fs collector fails closed on unresolved dynamic specifiers and ignores type-only import= (review F4/F6)', () => {
    const file = 'packages/dsh-smart-assistant/src/host/probe.ts'
    // let-reassigned specifier cannot be proven static -> unresolved dynamic load is reported.
    expect(collectRawFsImports([{ path: file, text: "let spec = 'safe'\nspec = 'node:fs'\nasync function f() { return import(spec) }\n" }])).toHaveLength(1)
    // shadowed const names are ambiguous -> unresolved dynamic load is reported.
    expect(collectRawFsImports([{
      path: file,
      text: "function a() { const spec = 'node:fs'; return import(spec) }\nfunction b() { const spec = 'safe'; return import(spec) }\n",
    }])).toHaveLength(1)
    // angle-bracket type assertion is unwrapped.
    expect(collectRawFsImports([{ path: file, text: "const spec = <const>'node:fs'\nimport(spec)\n" }])).toHaveLength(1)
    // type-only import-equals is not a runtime capability.
    expect(collectRawFsImports([{ path: file, text: "import type fs = require('node:fs')\n" }])).toEqual([])
  })

  it('gate 2 rawFsImportRatchetProblems is a ratchet: allowance is consumed, a retired entry must be pruned, and an empty baseline never hides an offender', () => {
    const offender = { path: 'packages/dsh-smart-assistant/src/host/brain-hooks.ts', text: "import { existsSync } from 'node:fs'\n" }
    const [hit] = collectRawFsImports([offender])
    expect(hit?.names).toEqual(['existsSync'])

    // No allowance: the offender is reported.
    expect(rawFsImportRatchetProblems({ sources: [offender], baseline: {} })).toHaveLength(1)

    // Matching allowance: silent.
    const baseline = { [hit!.file]: { [hit!.fingerprint]: 1 } }
    expect(rawFsImportRatchetProblems({ sources: [offender], baseline })).toEqual([])

    // Allowance present but the module migrated off node:fs: the stale entry must be pruned.
    const migrated = { path: 'packages/dsh-smart-assistant/src/host/brain-hooks.ts', text: "import { readText } from '../core/safety/fs.ts'\n" }
    const stale = rawFsImportRatchetProblems({ sources: [migrated], baseline: { [hit!.file]: { [hit!.fingerprint]: 1 } } })
    expect(stale).toHaveLength(1)
    expect(stale[0]).toContain('prune stale entry')

    // A widened import in the same file has a different fingerprint, so a one-entry allowance
    // cannot cover an added binding — and the now-unmatched entry must be pruned too.
    const widened = { path: 'packages/dsh-smart-assistant/src/host/brain-hooks.ts', text: "import { existsSync, readFileSync } from 'node:fs'\n" }
    const widenedProblems = rawFsImportRatchetProblems({ sources: [widened], baseline })
    expect(widenedProblems).toHaveLength(2)
    expect(widenedProblems.some(p => p.includes('existsSync, readFileSync') && p.includes('outside a boundary owner'))).toBe(true)
    expect(widenedProblems.some(p => p.includes('prune stale entry'))).toBe(true)

    // A malformed baseline entry fails loudly instead of reading as "no offenders".
    const malformed = rawFsImportRatchetProblems({ sources: [offender], baseline: { 'a/b.ts': {} } })
    expect(malformed.some(p => p.includes('raw-fs-imports.baseline.json: invalid entry for "a/b.ts"'))).toBe(true)
    expect(malformed.some(p => p.includes('outside a boundary owner'))).toBe(true)

    // The boundary owners stay exempt even when they widen their own imports.
    expect(collectRawFsImports([{ path: 'packages/dsh-smart-assistant/src/core/safety/fs.ts', text: "import { lstatSync, rmSync } from 'node:fs'\n" }])).toEqual([])

    // BUG-1069: type-only imports carry no runtime FS capability and must not be flagged.
    expect(collectRawFsImports([{ path: 'packages/dsh-smart-assistant/src/host/type-only.ts', text: "import type { Stats } from 'node:fs'\n" }])).toEqual([])
    expect(collectRawFsImports([{ path: 'packages/dsh-smart-assistant/src/host/type-only.ts', text: "import { type Stats } from 'node:fs'\n" }])).toEqual([])

    // Dynamic import(), getBuiltinModule() (dot/bracket/destructured),
    // createRequire() (hoisted/aliased/parenthesized), and re-exports cannot bypass the ratchet.
    for (const bypassText of [
      "export { readFileSync } from 'node:fs'\n",
      "async function f() { return await import('node:fs/promises') }\n",
      "const fsMod = process.getBuiltinModule('node:fs')\n",
      "const fsMod = process['getBuiltinModule']('node:fs')\n",
      "const { getBuiltinModule } = process\nconst fsMod = getBuiltinModule('node:fs')\n",
      "import { createRequire } from 'node:module'\nconst req = createRequire(import.meta.url)\nconst fsMod = req('node:fs')\n",
      "import { createRequire } from 'node:module'\nfunction load() { return req('node:fs') }\nconst req = createRequire(import.meta.url)\n",
      "import { createRequire as mkReq } from 'node:module'\nconst req = mkReq(import.meta.url)\nconst fsMod = req('node:fs')\n",
      "import { createRequire } from 'node:module'\nconst fsMod = (createRequire(import.meta.url))('fs')\n",
      // BUG-1068: non-literal specifiers, module.require and import=require.
      "const spec = 'node:fs'\nasync function f() { return await import(spec) }\n",
      "async function f() { return await import(`node:${'fs'}`) }\n",
      "const fsMod = module.require('node:fs')\n",
      "import fsMod = require('node:fs')\n",
    ]) {
      const bypass = rawFsImportRatchetProblems({
        sources: [{ path: 'packages/dsh-smart-assistant/src/host/bypass.ts', text: bypassText }],
        baseline: {},
      })
      expect(bypass, bypassText).toHaveLength(1)
      expect(bypass[0], bypassText).toContain('outside a boundary owner')
    }
  })

  it('gate 2 hostFsGatewayProblems blocks raw readFileSync/lstatSync in verify-tool.ts and raw writeFileSync/appendFileSync outside gateway/observability', () => {
    const clean = hostFsGatewayProblems({
      hostSources: [
        { path: 'packages/dsh-smart-assistant/src/host/verify-tool.ts', text: "import { resolveAndReadFencedDeliverableTarget } from './host-fs-gateway.ts'\n" },
        { path: 'packages/dsh-smart-assistant/src/host/tools/read-document-tool.ts', text: "import { resolveAndReadFencedDeliverableTarget } from '../host-fs-gateway.ts'\n" },
        { path: 'packages/dsh-smart-assistant/src/host/host-fs-gateway.ts', text: "writeFileSync(p, 'ok')\nappendFileSync(p, 'ok')\n" },
        { path: 'packages/dsh-smart-assistant/src/host/observability.ts', text: 'appendFileSync(logPath, line)\n' },
      ],
    })
    expect(clean).toEqual([])

    const bad = hostFsGatewayProblems({
      hostSources: [
        { path: 'packages/dsh-smart-assistant/src/host/verify-tool.ts', text: "import { readFileSync, lstatSync } from 'node:fs'\nconst x = readFileSync(p, 'utf8')\n" },
        { path: 'packages/dsh-smart-assistant/src/host/tools/read-document-tool.ts', text: "import { readFileSync } from 'node:fs'\nconst x = readFileSync(p, 'utf8')\n" },
        { path: 'packages/dsh-smart-assistant/src/host/brain-hooks.ts', text: "appendFileSync(draftPath, line, 'utf8')\n" },
        { path: 'packages/dsh-smart-assistant/src/host/cabinet-routes.ts', text: "writeFileSync(userMd, content, 'utf8')\n" },
        { path: 'packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts', text: 'rmSync(path, { force: true })\n' },
        { path: 'packages/dsh-smart-assistant/src/host/growth-coordinator.ts', text: 'renameSync(a, b)\n' },
        { path: 'packages/dsh-smart-assistant/src/host/extra.ts', text: 'unlinkSync(a)\n' },
        { path: 'packages/dsh-smart-assistant/src/host/async-write.ts', text: 'await writeFile(a, b)\n' },
        { path: 'packages/dsh-smart-assistant/src/host/copy-mut.ts', text: 'copyFileSync(a, b)\n' },
      ],
    })
    expect(bad.some(p => p.includes('verify-tool.ts') && p.includes('host-fs-gateway'))).toBe(true)
    expect(bad.some(p => p.includes('read-document-tool.ts') && p.includes('host-fs-gateway'))).toBe(true)
    expect(bad.some(p => p.includes('brain-hooks.ts') && p.includes('writeFileSync/appendFileSync'))).toBe(true)
    expect(bad.some(p => p.includes('cabinet-routes.ts') && p.includes('writeFileSync/appendFileSync'))).toBe(true)
    expect(bad.some(p => p.includes('state-and-seat.ts') && p.includes('rmSync'))).toBe(true)
    expect(bad.some(p => p.includes('growth-coordinator.ts') && p.includes('renameSync'))).toBe(true)
    expect(bad.some(p => p.includes('extra.ts') && p.includes('unlinkSync'))).toBe(true)
    expect(bad.some(p => p.includes('async-write.ts') && p.includes('writeFile'))).toBe(true)
    expect(bad.some(p => p.includes('copy-mut.ts') && p.includes('copyFileSync'))).toBe(true)

    const fenceBad = rawFsImportRatchetProblems({
      sources: [
        { path: 'packages/dsh-smart-assistant/src/host/brain-hooks.ts', text: "import { existsSync, readFileSync } from 'node:fs'\n" },
        { path: 'packages/dsh-smart-assistant/src/core/safety/fs.ts', text: "import { lstatSync } from 'node:fs'\n" },
        { path: 'packages/dsh-smart-assistant/src/client/panel.tsx', text: "import { readFileSync } from 'node:fs'\n" },
        { path: 'checks/gates/architecture-boundary.ts', text: "import { readFileSync } from 'node:fs'\n" },
        { path: 'packages/dsh-smart-assistant/src/host/clean.ts', text: "import { readFileSync } from 'node:fs/promises'\n" },
      ],
      baseline: {},
    })
    // Three offenders: everything under `src/` that is not a boundary owner, including a client
    // module and a `node:fs/promises` specifier. `core/safety/fs.ts` is a boundary owner and
    // `checks/` is outside `src/`, so neither is reported.
    expect(fenceBad).toHaveLength(3)
    expect(fenceBad.some(p => p.includes('brain-hooks.ts') && p.includes('existsSync, readFileSync'))).toBe(true)
    expect(fenceBad.some(p => p.includes('client/panel.tsx'))).toBe(true)
    expect(fenceBad.some(p => p.includes('host/clean.ts'))).toBe(true)
    expect(fenceBad.some(p => p.includes('core/safety/fs.ts'))).toBe(false)
    expect(fenceBad.some(p => p.includes('checks/gates/architecture-boundary.ts'))).toBe(false)

    const clientMockBad = privateMockRegressionProblems({
      testSources: [
        { path: 'tests/client/some-unit.spec.ts', text: "ctx.provide('sessions', { list: {} })\n" },
        { path: 'tests/client/slot-runtime-integration.spec.ts', text: "ctx.provide('sessions', kit.sessions)\n" },
        { path: 'tests/composition/bad.e2e.ts', text: "ctx.provide('tools', {})\n" },
      ],
    })
    expect(clientMockBad).toHaveLength(2)
    expect(clientMockBad[0]).toContain('dsh-client-contract-harness')
    expect(clientMockBad[1]).toContain('mountAgentLoopTestDependencies')
  })

  it('gate 2 AST route guard catches root-absolute /api & /plugins request targets and location-based bases while allowing document-relative routes', () => {
    const clean = clientAntiPatternProblems({
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/api.ts',
        text: [
          '/** Comment mentioning /api/cabinet.* is ignored by AST */',
          "export const run = (fetchFn) => fetchFn('api/cabinet.state')",
          "export const run2 = () => fetch('plugins/dsh-smart-assistant/index.js')",
        ].join('\n'),
      }],
    })
    expect(clean).toEqual([])

    const bad = clientAntiPatternProblems({
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/bad-routes.ts',
        text: [
          "fetch('/api/cabinet.state')",
          "callJson(fetchFn, '/api/cabinet.matters')",
          "new EventSource('/api/events')",
          'fetch(`${window.location.origin}/api/cabinet.state`)',
          "el.src = '/plugins/dsh-smart-assistant/index.js'",
        ].join('\n'),
      }],
    })
    expect(bad).toHaveLength(5)
    expect(bad.every(p => p.includes('bad-routes.ts'))).toBe(true)
  })
})

describe('V2 Group B gates (wiring, 5–8): host, build & composition', () => {
  it('wiring catches any exported gate core not invoked by checks/verify/run.mjs (including multi-line imports and comments)', () => {
    const problems = gateWiringProblems({
      exportedCores: { usedGate: () => [], unusedGate: () => [], commentedOnly: () => [] },
      verifySource: [
        'import {',
        '  usedGate,',
        '  unusedGate,',
        '  commentedOnly,',
        "} from './verify-checks.mjs'",
        '// commentedOnly()',
        "check('x', () => usedGate())",
      ].join('\n'),
    })
    expect(problems).toHaveLength(2)
    expect(problems.some(p => p.includes('unusedGate'))).toBe(true)
    expect(problems.some(p => p.includes('commentedOnly'))).toBe(true)
  })

  it('gate 8c AST SlotMap guard catches unknown slot targets in slots.register, slots.inject, and tuple arrays while passing declared keys', () => {
    const vendorSlotSources = [{
      path: 'vendor/dsh/packages/client/ui-sidebar/src/client/contract/slots.ts',
      text: [
        "declare module '@deepseek-ai/dsh-client-ui-slots' {",
        '  interface SlotMap {',
        "    'sidebar.workspaces': { kind: 'single'; scope: 'root' }",
        "    'sidebar.brand.mark': { kind: 'single'; scope: 'root' }",
        '  }',
        '}',
      ].join('\n'),
    }]

    const clean = clientSlotTargetProblems({
      vendorSlotSources,
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/ok.ts',
        text: [
          "slots.inject('sidebar.workspaces', () => slots.register({ name: 'sidebar.workspaces' }, Comp))",
          "const defs = [['sidebar.brand.mark', 'id', 10, Comp]]",
          'defs.map(([name, id, order, comp]) => slots.inject(name, () => slots.register({ name, id, order }, comp)))',
        ].join('\n'),
      }],
    })
    expect(clean).toEqual([])

    const bad = clientSlotTargetProblems({
      vendorSlotSources,
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/bad-slot.ts',
        text: [
          "slots.register({ name: 'sidebar.renamed_upstream' }, Comp)",
          "slots.inject('sidebar.missing_inject', () => null)",
          "const defs = [['sidebar.missing_tuple', 'id', 10, Comp]]",
          'defs.map(([name, id, order, comp]) => slots.inject(name, () => slots.register({ name, id, order }, comp)))',
        ].join('\n'),
      }],
    })
    expect(bad).toHaveLength(3)
    expect(bad.some(p => p.includes('sidebar.renamed_upstream'))).toBe(true)
    expect(bad.some(p => p.includes('sidebar.missing_inject'))).toBe(true)
    expect(bad.some(p => p.includes('sidebar.missing_tuple'))).toBe(true)

    const emptyVendor = clientSlotTargetProblems({ vendorSlotSources: [], clientSources: [] })
    expect(emptyVendor).toHaveLength(1)
    expect(emptyVendor[0]).toContain('zero SlotMap keys')
  })

  it('gate 5a rejects any modification or untracked file inside read-only vendor/dsh and missing checkout', () => {
    expect(vendorStatusProblems('')).toEqual([])
    const trackedProblems = vendorStatusProblems(' M packages/core/tools/src/index.ts\n')
    expect(trackedProblems).toHaveLength(1)
    expect(trackedProblems[0]).toContain('read-only')

    const untrackedProblems = vendorStatusProblems('?? packages/core/tools/src/hack.ts\n')
    expect(untrackedProblems).toHaveLength(1)
    expect(untrackedProblems[0]).toContain('untracked')

    const emptyRepo = mkdtempSync(join(tmpdir(), 'v2-pin-'))
    dirs.push(emptyRepo)
    expect(pinProblems(emptyRepo).some(p => p.includes('vendor/dsh is not checked out'))).toBe(true)
  })

  it('gate 5a rejects branch checkout, non-tag commit, dirty edit, and untracked file in real git fixture', () => {
    const repo = mkdtempSync(join(tmpdir(), 'v2-pin-real-'))
    dirs.push(repo)
    const vendorDir = join(repo, 'vendor', 'dsh')
    writeFixture(repo, '.gitmodules', '[submodule "vendor/dsh"]\n\tpath = vendor/dsh\n\turl = https://example.com/dsh.git\n')
    writeFixture(vendorDir, 'packages/core/tools/src/index.ts', 'export const ok = true\n')

    const gitV = (args: readonly string[]): string => execFileSync('git', ['-C', vendorDir, ...args], { encoding: 'utf8' }).trim()
    gitV(['init'])
    gitV(['config', 'user.email', 'test@example.com'])
    gitV(['config', 'user.name', 'Test'])
    gitV(['add', '.'])
    gitV(['commit', '-m', 'init'])
    gitV(['tag', 'dsh-v0.2.1-rc.5'])
    const sha = gitV(['rev-parse', 'HEAD'])
    gitV(['checkout', '--detach', 'dsh-v0.2.1-rc.5'])

    writeFixture(repo, 'vendor/UPSTREAM.md', `| 钉住的 tag | \`dsh-v0.2.1-rc.5\` |\n| 精确 SHA | \`${sha}\` |\n`)
    expect(pinProblems(repo)).toEqual([])

    // Untracked file inside vendor/dsh
    writeFixture(vendorDir, 'hack.ts', 'export const hack = 1\n')
    expect(pinProblems(repo).some(p => p.includes('untracked'))).toBe(true)
    rmSync(join(vendorDir, 'hack.ts'))

    // Modified tracked file inside vendor/dsh
    writeFixture(vendorDir, 'packages/core/tools/src/index.ts', 'export const ok = false\n')
    expect(pinProblems(repo).some(p => p.includes('modified/staged'))).toBe(true)
    gitV(['checkout', '--', 'packages/core/tools/src/index.ts'])

    // Checked out on a local branch instead of detached tag
    gitV(['checkout', '-b', 'local-hack'])
    expect(pinProblems(repo).some(p => p.includes('must stay detached at the pinned tag, not on branch "local-hack"'))).toBe(true)

    // Extra commit ahead of tag
    writeFixture(vendorDir, 'packages/core/tools/src/index.ts', 'export const ahead = true\n')
    gitV(['add', '.'])
    gitV(['commit', '-m', 'ahead'])
    gitV(['checkout', '--detach', 'HEAD'])
    expect(pinProblems(repo).some(p => p.includes('not at an exact release tag'))).toBe(true)
  })

  it('gate 5a fails closed when git status --porcelain fails on vendor/dsh', () => {
    const repo = mkdtempSync(join(tmpdir(), 'v2-pin-nogit-'))
    dirs.push(repo)
    writeFixture(repo, '.gitmodules', '[submodule "vendor/dsh"]\n\tpath = vendor/dsh\n\turl = https://example.com/dsh.git\n')
    writeFixture(repo, 'vendor/dsh/packages/core/tools/src/index.ts', 'export const ok = true\n')
    // Broken gitdir file forces `git -C vendor/dsh status --porcelain` to exit non-zero even under repo TMPDIR.
    writeFixture(repo, 'vendor/dsh/.git', 'gitdir: ./missing-gitdir\n')
    writeFixture(repo, 'vendor/UPSTREAM.md', `| 钉住的 tag | \`dsh-v0.2.1-rc.5\` |\n| 精确 SHA | \`${'a'.repeat(40)}\` |\n`)
    const problems = pinProblems(repo)
    expect(problems.some(p => p.includes('git status --porcelain'))).toBe(true)
  })

  it('sync-dsh precondition guard requires --confirm-human-sync, --tag, and clean vendor/dsh', () => {
    expect(syncPreconditionProblems({ tag: 'dsh-v0.2.1-rc.5', confirmHumanSync: false, vendorStatus: '' }).some(p => p.includes('--confirm-human-sync'))).toBe(true)
    expect(syncPreconditionProblems({ tag: '', confirmHumanSync: true, vendorStatus: '' }).some(p => p.includes('--tag'))).toBe(true)
    expect(syncPreconditionProblems({ tag: 'dsh-v0.2.1-rc.5', confirmHumanSync: true, vendorStatus: ' M foo.ts\n' }).some(p => p.includes('dirty'))).toBe(true)
    expect(syncPreconditionProblems({ tag: 'dsh-v0.2.1-rc.5', confirmHumanSync: true, vendorStatus: '' })).toEqual([])
  })

  it('gate 5b exempts archive/* tags while still flagging mismatched semver release tags', () => {
    const problems = tagVersionProblems({
      tags: [
        { name: 'archive/v1-pre-cabinet-pivot', version: '0.1.13' },
        { name: '0.1.12', version: '0.1.12' },
        { name: '0.2.0', version: '0.1.13' },
      ],
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('tag 0.2.0')
  })

  it('gate 6 catches dependency pose errors, missing/stale tsconfig paths, and unwired tsconfig.tsx.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'v2-gate6-'))
    dirs.push(root)
    const pkgPath = join(root, 'package.json')
    const rootPkgPath = join(root, 'root-package.json')
    const upstreamPath = join(root, 'UPSTREAM.md')
    const verifyPath = join(root, 'release-verification.json')
    writeFileSync(pkgPath, JSON.stringify({
      dependencies: { '@deepseek-ai/cordis': '^4.0.0' },
      scripts: { typecheck: 'tsc' },
      engines: { node: '>=22' },
    }), 'utf8')
    writeFileSync(rootPkgPath, JSON.stringify({ scripts: { typecheck: 'tsc' } }), 'utf8')
    writeFileSync(upstreamPath, '| 钉住的 tag | `dsh-v0.2.1-rc.5` |\n', 'utf8')
    writeFileSync(verifyPath, JSON.stringify({ dshReleases: { '0.2.0-rc.2': 'verified' } }), 'utf8')

    const depProblems = dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      rootPackageJsonPath: rootPkgPath,
      verificationPath: verifyPath,
    })
    expect(depProblems.some(p => p.includes('dependencies.@deepseek-ai/cordis'))).toBe(true)
    expect(depProblems.some(p => p.includes('--noEmit'))).toBe(true)
    expect(depProblems.some(p => p.includes('prepack'))).toBe(true)
    expect(depProblems.some(p => p.includes('prepublishOnly'))).toBe(true)
    const shallowPrepublish = join(root, 'pkg-shallow-prepublish.json')
    writeFileSync(shallowPrepublish, JSON.stringify({
      scripts: { typecheck: 'tsc --noEmit', prepack: 'echo ok', prepublishOnly: 'echo workspace:' },
      engines: { dsh: '>=0.2.1-rc.5', node: '>=22', pnpm: '>=10.6.0' },
    }), 'utf8')
    const shallowDepProblems = dependencyPoseProblems({
      packageJsonPath: shallowPrepublish,
      upstreamPath,
      verificationPath: verifyPath,
    })
    expect(shallowDepProblems.some(p => p.includes('prepublishOnly') && p.includes('optionalDependencies'))).toBe(true)
    expect(depProblems.some(p => p.includes('engines.dsh is missing'))).toBe(true)
    expect(depProblems.some(p => p.includes('0.2.1-rc.5'))).toBe(true)

    const resProblems = importResolutionProblems({
      repoRoot: root,
      baseText: '"@deepseek-ai/cordis": ["./vendor/dsh/vendor/cordis/src"],\n"@deepseek-ai/stale-v1": ["./vendor/dsh/stale"]',
      sources: [{ path: 'src/a.ts', text: "import { x } from '@deepseek-ai/dsh-tools'\nimport { Context } from '@deepseek-ai/cordis'\n" }],
      exists: () => false,
    })
    expect(resProblems.some(p => p.includes('dsh-tools') && p.includes('no paths entry'))).toBe(true)
    expect(resProblems.some(p => p.includes('cordis') && p.includes('no index.ts'))).toBe(true)
    expect(resProblems.some(p => p.includes('stale-v1') && p.includes('never imported'))).toBe(true)

    const fileTargetProblems = importResolutionProblems({
      repoRoot: root,
      baseText: '"@deepseek-ai/dsh-llm/types": ["./vendor/dsh/packages/llm/llm/src/types.ts"]',
      sources: [{ path: 'src/a.ts', text: "import type {} from '@deepseek-ai/dsh-llm/types'\n" }],
      exists: p => p.endsWith('llm/src/types.ts'),
    })
    expect(fileTargetProblems).toEqual([])

    const tsxProblems = runtimeTsconfigProblems({
      runtimeText: '{}',
      launcherText: 'node bin.js',
      loadedByBoot: ['@deepseek-ai/dsh-app-boot'],
    })
    expect(tsxProblems).toHaveLength(3)
  })

  it('gate 6 refuses a Node below the declared engines.node floor instead of reporting green', () => {
    // The declared floor is what makes every OTHER gate verdict representative: a suite that runs on
    // a Node the project does not support prints "ok" for sixteen gates that were only ever proved
    // on Node 24. So this check must fail closed — a lower Node is red, the declared floor and above
    // are green, and an unparseable declaration is a problem rather than a silent pass.
    const behind = nodeRuntimeProblems({ required: '>=24.9.0', actual: '22.23.5' })
    expect(behind).toHaveLength(1)
    expect(behind.some(p => p.includes('not support Node 22'))).toBe(true)
    expect(behind.some(p => p.includes('nvm use'))).toBe(true)

    expect(nodeRuntimeProblems({ required: '>=24.9.0', actual: '24.9.0' })).toEqual([])
    expect(nodeRuntimeProblems({ required: '>=24.9.0', actual: '26.1.0' })).toEqual([])
    expect(nodeRuntimeProblems({ required: '>=24.9.0', actual: '24.8.0' })).toHaveLength(1)
    expect(nodeRuntimeProblems({ required: '', actual: '24.9.0' })).toHaveLength(1)
  })

  it('gate 6a rejects workspace: engines.dsh, incompatible engines.dsh for pinned DSH, Node 22 drift vs vendor/dsh, and a root typecheck that skips the core program', () => {
    const root = mkdtempSync(join(tmpdir(), 'v2-gate6-compat-'))
    dirs.push(root)
    const upstreamPath = join(root, 'UPSTREAM.md')
    const verifyPath = join(root, 'release-verification.json')
    const vendorPkgPath = join(root, 'vendor-package.json')
    const rootPkgPath = join(root, 'root-package.json')
    const pkgPath = join(root, 'pkg.json')
    const coreTypecheck = 'tsc -p packages/dsh-smart-assistant/tsconfig.core.json'

    writeFileSync(upstreamPath, '| 钉住的 tag | `dsh-v0.2.2-rc.5` |\n', 'utf8')
    writeFileSync(verifyPath, JSON.stringify({ dshReleases: { '0.2.2-rc.5': 'verified' } }), 'utf8')
    writeFileSync(vendorPkgPath, JSON.stringify({ version: '0.2.2-rc.5', engines: { node: '>=24.9.0' } }), 'utf8')
    writeFileSync(rootPkgPath, JSON.stringify({ version: '0.3.0', engines: { node: '>=22.19.0' }, scripts: { typecheck: coreTypecheck } }), 'utf8')

    // 1. workspace: engines.dsh + Node 22 floor
    writeFileSync(pkgPath, JSON.stringify({
      version: '0.3.0',
      scripts: { typecheck: 'tsc --noEmit', prepack: 'echo ok', prepublishOnly: 'echo workspace: optionalDependencies' },
      engines: { dsh: 'workspace:^', node: '>=22.19.0', pnpm: '>=10.6.0' },
    }), 'utf8')
    const wsProblems = dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      rootPackageJsonPath: rootPkgPath,
      vendorPackageJsonPath: vendorPkgPath,
      verificationPath: verifyPath,
    })
    expect(wsProblems.some(p => p.includes('engines.dsh') && p.includes('workspace:'))).toBe(true)
    expect(wsProblems.some(p => p.includes('engines.node') && p.includes('24.9.0'))).toBe(true)

    // 1b. M2' re-attestation: the retired cabinet-core version-lockstep clause is succeeded by a
    // root-typecheck clause requiring the core standalone program. A root typecheck that skips it goes red.
    writeFileSync(rootPkgPath, JSON.stringify({ version: '0.3.0', engines: { node: '>=24.9.0' }, scripts: { typecheck: 'tsc -p tsconfig.test.json' } }), 'utf8')
    const skipCoreProblems = dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      rootPackageJsonPath: rootPkgPath,
      vendorPackageJsonPath: vendorPkgPath,
      verificationPath: verifyPath,
    })
    expect(skipCoreProblems.some(p => p.includes('tsconfig.core.json'))).toBe(true)
    writeFileSync(rootPkgPath, JSON.stringify({ version: '0.3.0', engines: { node: '>=24.9.0' }, scripts: { typecheck: coreTypecheck } }), 'utf8')

    // 2. Valid SemVer engines.dsh that excludes the pinned DSH version
    writeFileSync(pkgPath, JSON.stringify({
      version: '0.3.0',
      scripts: { typecheck: 'tsc --noEmit', prepack: 'echo ok', prepublishOnly: 'echo workspace: optionalDependencies' },
      engines: { dsh: '>=0.2.1-rc.5 <0.2.2-0', node: '>=24.9.0', pnpm: '>=10.6.0' },
    }), 'utf8')
    const rangeProblems = dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      rootPackageJsonPath: rootPkgPath,
      vendorPackageJsonPath: vendorPkgPath,
      verificationPath: verifyPath,
    })
    expect(rangeProblems.some(p => p.includes('engines.dsh') && p.includes('0.2.2-rc.5'))).toBe(true)

    // 3. Fully aligned 0.2.2 + Node 24.9+ passes cleanly
    writeFileSync(pkgPath, JSON.stringify({
      version: '0.3.0',
      scripts: { typecheck: 'tsc --noEmit', prepack: 'echo ok', prepublishOnly: 'echo workspace: optionalDependencies' },
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0', node: '>=24.9.0', pnpm: '>=10.6.0' },
    }), 'utf8')
    expect(dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      rootPackageJsonPath: rootPkgPath,
      vendorPackageJsonPath: vendorPkgPath,
      verificationPath: verifyPath,
    })).toEqual([])
  })

  it('gate 7 catches stale/failed tsdown rebuilds, non-platform client imports, ESM leakage, syntax errors, and missing __ModuleLoader__', () => {
    const root = mkdtempSync(join(tmpdir(), 'v2-gate7-'))
    dirs.push(root)
    const pkgDir = join(root, 'pkg')
    const clientDir = join(pkgDir, 'src', 'client')
    const libDir = join(pkgDir, 'lib', 'client')
    mkdirSync(clientDir, { recursive: true })
    mkdirSync(libDir, { recursive: true })
    writeFileSync(join(pkgDir, 'tsdown.node.config.ts'), 'export default {}\n', 'utf8')
    const emptyPkg = join(root, 'empty-pkg')
    mkdirSync(join(emptyPkg, 'src', 'client'), { recursive: true })
    writeFileSync(join(emptyPkg, 'src', 'client', 'index.ts'), 'export const inject = [] as const\nexport function apply() {}\n', 'utf8')
    expect(packageBuildFreshnessProblems({
      packageDir: emptyPkg,
      scratchDir: join(root, 'scratch-empty'),
      label: 'empty-pkg',
    }).some(p => p.includes('lib` is missing'))).toBe(true)
    expect(clientScriptSafetyProblems({
      clientDir: join(emptyPkg, 'src', 'client'),
      bundlePath: join(emptyPkg, 'lib', 'client', 'index.js'),
    }).some(p => p.includes('missing browser bundle'))).toBe(true)

    const buildProblems = packageBuildFreshnessProblems({
      packageDir: pkgDir,
      scratchDir: join(root, 'scratch'),
      binDir: join(root, 'missing-bin'),
      label: 'pkg',
    })
    expect(buildProblems.some(p => p.includes('Node tsdown rebuild failed'))).toBe(true)

    writeFileSync(
      join(clientDir, 'index.ts'),
      [
        "import React from 'react'",
        "import { readFileSync } from 'node:fs'",
        "import { uniq } from 'lodash'",
        'console.log(React, readFileSync, uniq)',
        'export const inject = [] as const',
        'export function apply() {}',
      ].join('\n'),
      'utf8',
    )
    const bundlePath = join(libDir, 'index.js')
    writeFileSync(bundlePath, 'const broken = (\n', 'utf8')
    const syntaxProblems = clientScriptSafetyProblems({ clientDir, bundlePath })
    expect(syntaxProblems.some(p => p.includes('Node builtin import "node:fs"'))).toBe(true)
    expect(syntaxProblems.some(p => p.includes('disallowed runtime import "lodash"'))).toBe(true)
    expect(syntaxProblems.some(p => p.includes('disallowed runtime import "react"'))).toBe(false)
    expect(syntaxProblems.some(p => p.includes('classic script'))).toBe(true)

    writeFileSync(
      bundlePath,
      'export const leak = 1; const x = require("lodash"); window.__OtherLoader__.load({});\n',
      'utf8',
    )
    const builtProblems = clientScriptSafetyProblems({ clientDir, bundlePath })
    expect(builtProblems.some(p => p.includes('__ModuleLoader__.load'))).toBe(true)
    expect(builtProblems.some(p => p.includes('top-level ESM export modifier'))).toBe(true)
    expect(builtProblems.some(p => p.includes('built bundle require("lodash")'))).toBe(true)
  })

  it('gate 8 catches non-closure experimental packages, missing exports when lib/ is absent, missing headless cabinet-roster disablement, unknown vendor override ids, and headless goal/compact drift', () => {
    const problems = compositionHygieneProblems({
      yamlFiles: [],
      vendorBundleYamlFiles: [{ path: 'base/cordis.patch.yml', text: '- id: ui-plan\n- id: tool-goal\n' }],
      patchText: '- id: foo\n  name: "@deepseek-ai/dsh-tool-session-query"\n- id: bar\n  name: "@deepseek-ai/dsh-office-kit"\n- id: baz\n  name: "@deepseek-ai/dsh-skill-office"\n- id: ui-typo-ghost\n  disabled: true\n- insert:\n  - id: preset-cabinet-general\n    config:\n      plugins:\n        - id: persona\n          config: { prefix: "ok" }\n        - id: agent-instructions\n          config: { maxBytes: 1 }\n        - id: skill-filesystem\n          config: { includeDefaultRoots: false }\n',
      headlessText: '- id: other\n  disabled: true\n- insert:\n  - id: agent-preset-registry\n    config: { default: cabinet-general }\n- id: system-prompt\n  config: { personaPrefix: "ok" }\n- id: agent-instructions\n  config: { maxBytes: 1 }\n- id: skill-filesystem\n  config: { includeDefaultRoots: false }\n',
      packageManifest: { exports: { '.': { default: './lib/index.js' } } },
      productDocText: '| `ui-typo-ghost` | `disabled: true` | test |\n',
      packageDir: '/nonexistent',
    })
    expect(problems.some(p => p.includes('dsh-tool-session-query'))).toBe(true)
    expect(problems.some(p => p.includes('dsh-office-kit'))).toBe(true)
    expect(problems.some(p => p.includes('dsh-skill-office'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-roster'))).toBe(true)
    expect(problems.some(p => p.includes('exports["."]') && p.includes('missing target ./lib/index.js'))).toBe(true)
    expect(problems.some(p => p.includes('ui-typo-ghost') && p.includes('does not exist in vendor/dsh bundles'))).toBe(true)
    expect(problems.some(p => p.includes('must disable "tool-goal"'))).toBe(true)
    expect(problems.some(p => p.includes('must disable "tool-agent-team"'))).toBe(true)
  })

  it('gate 8 pins the shared Probing-honesty rule across 3 tiers + headless and stays silent when no tier carries it', () => {
    const preset = (id: string, rule: string): string => [
      `    - id: preset-cabinet-${id}`,
      '      config:',
      `        id: cabinet-${id}`,
      '        plugins:',
      '          - id: persona',
      '            config:',
      `              prefix: ${JSON.stringify(rule)}`,
    ].join('\n')
    const patch = (rules: readonly [string, string, string]): string =>
      ['- insert:', preset('general', rules[0]), preset('external', rules[1]), preset('sealed', rules[2])].join('\n')
    const headless = (rule: string): string => [
      '- id: cabinet-roster',
      '  disabled: true',
      '- id: system-prompt',
      '  config:',
      `    personaPrefix: ${JSON.stringify(rule)}`,
    ].join('\n')
    const base = { yamlFiles: [], packageManifest: { exports: {} }, productDocText: '', packageDir: '/nonexistent' }
    const rule = 'Tier rule.\n\nProbing honesty: verify before claiming.'

    const clean = compositionHygieneProblems({
      ...base,
      patchText: patch([rule, rule, rule]),
      headlessText: headless(rule),
    })
    expect(clean.filter(p => p.includes('persona shared rule'))).toEqual([])

    const missing = compositionHygieneProblems({
      ...base,
      patchText: patch([rule, rule, 'Sealed-only closing rule.']),
      headlessText: headless(rule),
    })
    expect(missing.some(p => p.includes('missing from preset-cabinet-sealed'))).toBe(true)

    const drifted = compositionHygieneProblems({
      ...base,
      patchText: patch([rule, 'Probing honesty: a different promise.', rule]),
      headlessText: headless(rule),
    })
    expect(drifted.some(p => p.includes('has drifted across tiers'))).toBe(true)

    const absent = compositionHygieneProblems({
      ...base,
      patchText: patch(['A', 'B', 'C']),
      headlessText: headless('D'),
    })
    expect(absent.filter(p => p.includes('persona shared rule'))).toEqual([])
  })
})

describe('V2 Group C–D gates (9–16): safety, self-containment & docs', () => {
  it('gates 9, 10, 11, 12, 13, 14, 15, and 16 all catch their target regressions', () => {
    // Gates 9 & 10 (+ BUG-311: shell globs `/*` & JS regex quotes `/[^']/` must not blind comment stripping)
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: 'const h = process.env.DSH_HOME || homedir()' }])).toHaveLength(1)
    expect(scratchPathProblems([{ path: 'tools/x.mjs', text: 'const d = tmpdir()' }])).toHaveLength(1)
    expect(scratchPathProblems([{ path: 'tools/x.mjs', text: "const d = join(repoRoot, 'runtime', 'tmp', 'rogue')" }])).toHaveLength(1)
    expect(scratchPathProblems([{ path: 'tools/dev/leak.sh', text: 'ls /* >/dev/null\ncp a /tmp/leak\n' }])).toHaveLength(1)
    expect(scratchPathProblems([{ path: 'tools/dev/regex.ts', text: "const r = /[^']/;\nconst s = tmpdir();\n" }])).toHaveLength(1)

    // BUG-1013: aliased env import, computed key concat, nested/spread/assign/dyn-import, scope safety & Gate 10 aliases
    expect(dshHomeInheritanceProblems([
      { path: 'tools/a.ts', text: "import { env } from 'node:process'\nconsole.log(env.DSH_HOME)\n" },
      { path: 'tools/b.ts', text: "console.log(process.env['DSH_' + 'HOME'])\n" },
      { path: 'tools/evil/tools/dev/dsh.ts', text: 'console.log(process.env.DSH_HOME)\n' },
      { path: 'tools/c.ts', text: 'const { env: { DSH_HOME } } = process\nconsole.log(DSH_HOME)\n' },
      { path: 'tools/d.ts', text: 'const p = process\nconsole.log(p.env.DSH_HOME)\n' },
      { path: 'tools/e.ts', text: "console.log(globalThis['process'].env.DSH_HOME)\n" },
      { path: 'tools/f.ts', text: 'const copy = { ...process.env }\nconsole.log(copy.DSH_HOME)\n' },
      { path: 'tools/g.ts', text: "const { env } = await import('node:process')\nconsole.log(env.DSH_HOME)\n" },
      { path: 'tools/h.ts', text: 'console.log(Object.assign({}, process.env).DSH_HOME)\n' },
    ])).toHaveLength(9)
    expect(dshHomeInheritanceProblems([
      { path: 'checks/release/probe.sh', text: '#!/bin/sh\necho "$DSH_HOME"\n' },
    ])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([
      { path: 'tools/dev/setup.sh', text: 'source "$repo_root/tools/dev/env.sh"\necho "$DSH_HOME"\n' },
      { path: 'tools/dev/setup_shadow.sh', text: 'echo "$DSH_HOME"\nsource "$repo_root/tools/dev/env.sh"\n' },
    ])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([
      { path: 'checks/test/probe.ts', text: 'process.env.DSH_HOME = isolatedHome\n' },
    ])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([
      { path: 'tools/ok.ts', text: "import { env } from 'node:process'\nfunction f(e: any) { return e.DSH_HOME }\nvoid env; void f\n" },
      {
        path: 'tools/ok2.ts',
        text: "import { env } from 'node:process'\nfunction f(env: any) { return env.DSH_HOME }\nvoid env; void f\n",
      },
    ])).toEqual([])
    expect(scratchPathProblems([
      { path: 'tools/a.ts', text: "writeFileSync(join('/tmp', 'leak'), 'x')\n" },
      { path: 'tools/evil/tools/dev/tmp.ts', text: "writeFileSync('/tmp/leak', 'x')\n" },
      { path: 'tools/evil/tools/dev/dsh.ts', text: "const d = join(repoRoot, 'runtime', 'tmp', 'rogue')\n" },
      { path: 'tools/b.ts', text: "import { tmpdir as td } from 'node:os'\nconst d = td()\nvoid d\n" },
      { path: 'tools/c.ts', text: "import { join as j } from 'node:path'\nconst d = j('runtime/tmp', 'x')\nvoid d\n" },
    ])).toHaveLength(5)
    expect(scratchPathProblems([
      { path: 'tools/ok.ts', text: 'const obj = { tmpdir: () => "ok" }\nobj.tmpdir()\n' },
    ])).toEqual([])
    // BUG-1076: require/dynamic-import aliases of node:os must still be caught.
    expect(scratchPathProblems([
      { path: 'tools/r1.ts', text: "const o = require('node:os')\nconsole.log(o.tmpdir())\n" },
      { path: 'tools/r2.ts', text: "const o = await import('node:os')\nconsole.log(o.tmpdir())\n" },
      { path: 'tools/r3.ts', text: "const { tmpdir: t } = require('node:os')\nconsole.log(t())\n" },
    ])).toHaveLength(3)
    // review F7: a const-bound specifier and an os alias must still be caught.
    expect(scratchPathProblems([
      { path: 'tools/s1.ts', text: "const spec = 'node:os'\nconst o = require(spec)\nconsole.log(o.tmpdir())\n" },
      { path: 'tools/s2.ts', text: "const o = require('node:os')\nconst p = o\nconsole.log(p.tmpdir())\n" },
    ])).toHaveLength(2)

    // Gate 11: commit safety, residue, oversized blob, machine-local paths
    expect(commitSafetyProblems({
      mustIgnore: ['runtime/tmp/x'],
      mustTrack: ['AGENTS.md'],
      isIgnored: p => p === 'AGENTS.md',
    })).toHaveLength(2)
    expect(trackedContentProblems({
      files: [
        { path: 'packages/dsh-smart-assistant/lib/index.js', size: 10 },
        { path: 'docs/huge.bin', size: 2 * 1024 * 1024 },
      ],
    })).toHaveLength(2)
    expect(machineLocalPathProblems([{ path: 'docs/a.md', text: 'Path: ' + '/Users' + '/alice/secret/file' }])).toHaveLength(1)

    // Gate 11c: the committed root directory set is closed — a new root needs the human's agreement first
    expect(rootLayoutProblems({
      paths: ['docs/policy.md', 'checks/gates/shared.ts', 'README.md'],
      owners: { docs: 'docs', checks: 'gates' },
    })).toEqual([])
    const stray = rootLayoutProblems({ paths: ['docs/policy.md', 'evals/suite.yaml'], owners: { docs: 'docs' } })
    expect(stray).toHaveLength(1)
    expect(stray[0]).toContain('evals/')
    expect(stray[0]).toContain('ROOT_DIRECTORY_OWNERS')
    // Nested directories inside an owned root are ordinary work; root files are out of scope.
    expect(rootLayoutProblems({
      paths: ['tools/dev/overlays/dev.yml', 'vitest.config.ts'],
      owners: { tools: 'scripts' },
    })).toEqual([])
    // A registered root whose last committed file disappeared must lose its entry in the same change.
    expect(rootLayoutProblems({ paths: ['docs/a.md'], owners: { docs: 'docs', checks: 'gates' } }).some(p => p.includes('checks/'))).toBe(true)
    // Prototype keys are not registrations: the lookup must be own-property based.
    expect(rootLayoutProblems({ paths: ['docs/a.md', 'constructor/x.ts'], owners: { docs: 'docs' } }).some(p => p.includes('constructor/'))).toBe(true)

    // Gate 12: src escape clause (dynamic/require/import escaping the package). M2' re-attestation:
    // the retired cabinet-core lib-specifier scan was vacuous after the merge, so its negative is removed;
    // tarball self-containment stays guarded by publishedClosureProblems / builtEsmExportProblems below
    // and the release-smoke / export-dist artifact scans. The escape clause still tests the real property.
    expect(selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      files: [
        { path: '/repo/packages/dsh-smart-assistant/src/dyn.ts', text: "await import('../../../tools/dev/tmp.mjs')\nrequire('../../../tools/a.mjs')\nimport '../../../outside.mjs'\n" },
      ],
    })).toHaveLength(3)
    // Single-package merge: a host relative import into src/core is now LEGAL (resolves inside packageDir).
    expect(selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      files: [{ path: '/repo/packages/dsh-smart-assistant/src/host/ok.ts', text: "import { x } from '../core/index.ts'\nvoid x\n" }],
    })).toEqual([])
    // vendor/ in dependency positions (module specifier + fs/path call argument) still goes red.
    const vendorDep = selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      files: [{ path: '/repo/packages/dsh-smart-assistant/src/bad.ts', text: "import { y } from '../../../vendor/dsh/packages/core/tools/src/index.ts'\nconst z = readFileSync('vendor/dsh/x.ts')\nvoid y; void z\n" }],
    })
    expect(vendorDep.some(p => p.includes('depends on vendor/'))).toBe(true)
    // Model-visible prose mentioning vendor/ (the golden-frozen snapshot.ts boundary rule) is NOT a dependency.
    expect(selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      files: [{ path: '/repo/packages/dsh-smart-assistant/src/core/brain/snapshot.ts', text: "const lines = [\n  '- Boundary Rule: Never search or read host software/repository source files (e.g. vendor/dsh or dev scripts).',\n]\nexport const prompt = lines.join('\\n')\n" }],
    })).toEqual([])
    expect(builtEsmExportProblems({
      libFiles: [],
      resolvePackageExports: () => [],
    }).some(p => p.includes('built Node JS artifacts are missing'))).toBe(true)
    const esmProblems = builtEsmExportProblems({
      libFiles: [{
        path: 'packages/dsh-smart-assistant/lib/index.js',
        text: 'import { FiberState, Service } from "@deepseek-ai/cordis";\nexport { MissingReexport } from "@deepseek-ai/cordis";\n',
      }],
      resolvePackageExports: () => ['Service', 'Context'],
    })
    expect(esmProblems).toHaveLength(2)
    expect(esmProblems[0]).toContain('FiberState')
    expect(esmProblems[1]).toContain('MissingReexport')

    const root = mkdtempSync(join(tmpdir(), 'v2-gates-'))
    dirs.push(root)

    // Gate 13 & 14: broken relative link, nonexistent backticked path, and _backlog back-link
    const docsDir = join(root, 'docs')
    mkdirSync(docsDir, { recursive: true })
    const docFile = join(docsDir, 'doc.md')
    writeFileSync(docFile, 'See [bad](../_backlog/issues/x.md) and `docs/missing-file.md`\n', 'utf8')
    const linkProblems = docsLinksAndPathsProblems({
      repoRoot: root,
      markdownFiles: [{ file: docFile, where: 'docs/doc.md' }],
      docsFiles: [{ file: docFile, where: 'docs/doc.md' }],
    })
    expect(linkProblems.some(p => p.includes('broken relative link'))).toBe(true)
    expect(linkProblems.some(p => p.includes('docs/missing-file.md'))).toBe(true)
    expect(docsBacklogLinkProblems({ repoRoot: root, docsFiles: [{ file: docFile, where: 'docs/x.md' }] })).toHaveLength(1)
    // BUG-122: a position suffix cites the file, not a different one — but a missing file still fails.
    const positioned = join(docsDir, 'positioned.md')
    writeFileSync(positioned, 'See `docs/doc.md:24`, `docs/doc.md:24-30` and `docs/doc.md#L24`\n', 'utf8')
    expect(docsLinksAndPathsProblems({ repoRoot: root, markdownFiles: [], docsFiles: [{ file: positioned, where: 'docs/positioned.md' }] })).toHaveLength(0)
    const missingPositioned = join(docsDir, 'missing-positioned.md')
    writeFileSync(missingPositioned, 'See `docs/nope.md:9`\n', 'utf8')
    expect(docsLinksAndPathsProblems({ repoRoot: root, markdownFiles: [], docsFiles: [{ file: missingPositioned, where: 'docs/missing-positioned.md' }] })).toHaveLength(1)
    // BUG-119: the directory link without a trailing slash is the same violation.
    const dirDoc = join(docsDir, 'dir.md')
    writeFileSync(dirDoc, 'Back to [explore](../_backlog) without a slash\n', 'utf8')
    expect(docsBacklogLinkProblems({ repoRoot: root, docsFiles: [{ file: dirDoc, where: 'docs/dir.md' }] })).toHaveLength(1)

    // Gate 15: _backlog issues & research index consistency
    const backlogDir = join(root, '_backlog')
    mkdirSync(join(backlogDir, 'issues'), { recursive: true })
    mkdirSync(join(backlogDir, 'research', 'unlisted-topic'), { recursive: true })
    writeFileSync(join(backlogDir, 'issues', 'README.md'), '# Issues\n', 'utf8')
    writeFileSync(join(backlogDir, 'issues', '261128-card.md'), '# missing frontmatter\n', 'utf8')
    writeFileSync(join(backlogDir, 'research', 'README.md'), '# Research\n', 'utf8')
    const blProblems = backlogConsistencyProblems(backlogDir)
    expect(blProblems.some(p => p.includes('missing frontmatter status'))).toBe(true)
    expect(blProblems.some(p => p.includes('not listed in _backlog/issues/README.md'))).toBe(true)
    expect(blProblems.some(p => p.includes('unlisted-topic'))).toBe(true)

    // Gate 16 (skill half): CJK in curated skills
    const skillsDir = join(root, 'skills')
    mkdirSync(join(skillsDir, 'demo-skill'), { recursive: true })
    writeFileSync(join(skillsDir, 'demo-skill', 'SKILL.md'), '---\nname: demo-skill\ndescription: demo\n---\n包含中文\n', 'utf8')
    const skillProblems = skillsHomeProblems({ curatedSkillsDir: skillsDir, devSkillsDir: join(root, 'dev-skills') })
    expect(skillProblems.some(p => p.includes('English-only'))).toBe(true)
  })
})

describe('Gate 16 (Agent Notes): tree, format, body references and frozen archive', () => {
  /** A fresh `notes/` root registered for cleanup. */
  const freshNotesRoot = () => {
    const root = mkdtempSync(join(tmpdir(), 'agent-notes-'))
    dirs.push(root)
    return join(root, 'notes')
  }

  it('accepts a conforming tree and rejects structure outside the closed sets', () => {
    const notesRoot = freshNotesRoot()
    writeFixture(notesRoot, 'implemented/architecture/2026-11-30-ok.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(notesRoot, 'implemented/AGENTS.md', '# orders\n')
    expect(noteTreeProblems({ notesRoot })).toEqual([])

    const bad = mkdtempSync(join(tmpdir(), 'agent-notes-bad-'))
    dirs.push(bad)
    const badRoot = join(bad, 'notes')
    writeFixture(badRoot, 'INDEX.md', '# index\n')
    writeFixture(badRoot, 'implemented/README.md', '# readme\n')
    writeFixture(badRoot, 'implemented/writing/2026-11-30-x.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(badRoot, 'implemented/architecture/nested/2026-11-30-deep.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(badRoot, 'rejected/architecture/2026-11-30-Bad_Name.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(badRoot, 'proposed/feature/2026-11-30-zh.zh.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(badRoot, 'implemented/feature/2026-11-30-sidecar.i18n.yaml', 'en: 0\n')
    writeFixture(badRoot, 'implemented/feature/notes.txt', 'stray\n')
    writeFixture(badRoot, 'elsewhere/feature/2026-11-30-x.md', VALID_IMPLEMENTED_NOTE)
    const problems = noteTreeProblems({ notesRoot: badRoot })
    expect(problems.some(p => p.includes('centralized note indexes are forbidden'))).toBe(true)
    expect(problems.some(p => p.includes('a file directly in a lifecycle folder is not a note'))).toBe(true)
    expect(problems.some(p => p.includes('unknown class folder "writing"'))).toBe(true)
    expect(problems.some(p => p.includes('got depth 4'))).toBe(true)
    expect(problems.some(p => p.includes('filename must be yyyy-mm-dd-topic.md'))).toBe(true)
    expect(problems.some(p => p.includes('bilingual counterparts are not part of this tree'))).toBe(true)
    expect(problems.some(p => p.includes('a stray non-note file is not part of the tree'))).toBe(true)
    expect(problems.some(p => p.includes('unknown lifecycle folder'))).toBe(true)
  })

  it('rejects header, status, skeleton, alternatives and proposal-era regressions', () => {
    const notesRoot = freshNotesRoot()
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-ok.md', VALID_IMPLEMENTED_NOTE)
    expect(noteFormatProblems({ notesRoot })).toEqual([])

    writeFixture(notesRoot, 'implemented/feature/2026-11-30-header.md', VALID_IMPLEMENTED_NOTE.replace('# Agent Note: A decision', '# A decision'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-status.md', VALID_IMPLEMENTED_NOTE.replace('Status: implemented', 'Status: done'))
    writeFixture(notesRoot, 'proposed/feature/2026-11-30-wrong-status.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-no-problem.md', VALID_IMPLEMENTED_NOTE.replace('## Problem', '## Motivation'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-no-alternatives.md', VALID_IMPLEMENTED_NOTE.replace('## Alternatives considered', '## Other options'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-plan.md', `${VALID_IMPLEMENTED_NOTE}\n## Plan\n\nDo it.\n`)
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-cn-criteria.md', `${VALID_IMPLEMENTED_NOTE}\n## 验收标准\n\n必须通过。\n`)
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-plan-phrase.md', VALID_IMPLEMENTED_NOTE.replace('What.', 'TODO 后续再补。'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-plan-backtick.md', VALID_IMPLEMENTED_NOTE.replace('What.', '门禁会拒裸文本里的 `TODO` 与 `待实施` 词；主画布展示待办事项且缩进代码不误伤：\n\n  ~~~md\n  TODO inside tilde fence\n  ~~~\n'))
    writeFixture(notesRoot, 'rejected/architecture/2026-11-30-no-proposal.md', VALID_IMPLEMENTED_NOTE.replace('Status: implemented', 'Status: rejected — not worth it'))
    writeFixture(notesRoot, 'implemented/testing/2026-11-30-two-status.md', VALID_IMPLEMENTED_NOTE.replace('## Decision', 'Status: implemented\n\n## Decision'))

    const problems = noteFormatProblems({ notesRoot })
    expect(problems.some(p => p.includes('line 1 must be `# Agent Note: <title>`'))).toBe(true)
    expect(problems.some(p => p.includes('line 3 must match the implemented status grammar'))).toBe(true)
    expect(problems.some(p => p.includes('the first section must be `## Problem`'))).toBe(true)
    expect(problems.some(p => p.includes('missing `## Alternatives considered`'))).toBe(true)
    expect(problems.some(p => p.includes('`## Plan` is proposal-era spec-speak'))).toBe(true)
    expect(problems.some(p => p.includes('`## 验收标准` is proposal-era spec-speak'))).toBe(true)
    expect(problems.some(p => p.includes('2026-11-30-plan-phrase.md') && p.includes('inline plan-tense marker "TODO"'))).toBe(true)
    expect(problems.some(p => p.includes('2026-11-30-plan-backtick.md'))).toBe(false)
    expect(problems.some(p => p.includes('missing the required `## Proposal`'))).toBe(true)
    expect(problems.some(p => p.includes('must be the only one in the file'))).toBe(true)
    expect(problems.some(p => p.includes('proposed/feature/2026-11-30-wrong-status.md') && p.includes('status grammar'))).toBe(true)
  })

  it('rejects body references that do not resolve or that depend on exploratory and frozen layers', () => {
    const notesRoot = freshNotesRoot()
    const repoRoot = dirname(notesRoot)
    writeFixture(repoRoot, 'docs/policy.md', '# policy\n')
    writeFixture(repoRoot, 'notes/proposed/AGENTS.md', '# proposed charter\n')
    writeFixture(repoRoot, 'packages/dsh-smart-assistant/src/index.ts', 'export const name = "x"\n')
    writeFixture(repoRoot, '_backlog/issues/261130-x.md', '# card\n')

    /** The valid note with its Decision replaced, so the fixture cites something on purpose. */
    const citing = (decision: string): string => VALID_IMPLEMENTED_NOTE.replace('What.', decision)
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-live.md', citing('See `docs/policy.md`, `notes/proposed/AGENTS.md` and `src/index.ts`.'))
    expect(noteBodyProblems({ notesRoot, repoRoot })).toEqual([])

    writeFixture(notesRoot, 'implemented/feature/2026-11-30-dead.md', citing('See `docs/gone.md`.'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-dead-link.md', citing('See [policy](../../../docs/gone.md).'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-backlog.md', citing('See [card](../../../_backlog/issues/261130-x.md).'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-layers.md', citing('Never point at `_backlog/`, `notes/proposed/` or `notes/archived/`; point at a file only when it exists.'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-frozen.md', citing('See `notes/archived/feature/2026-11-29-old.md`.'))
    writeFixture(notesRoot, 'implemented/feature/2026-11-30-fenced.md', citing('```sh\ncat docs/gone.md\n```'))
    writeFixture(notesRoot, 'proposed/feature/2026-11-30-planned.md',
      VALID_IMPLEMENTED_NOTE.replace('Status: implemented', 'Status: proposed').replace('What.', 'See `docs/not-yet.md`.'))

    const problems = noteBodyProblems({ notesRoot, repoRoot })
    expect(problems.some(p => p.includes('`docs/gone.md` does not resolve'))).toBe(true)
    expect(problems.some(p => p.includes('`../../../docs/gone.md` does not resolve'))).toBe(true)
    expect(problems.some(p => p.includes('points into the exploratory backlog'))).toBe(true)
    expect(problems.some(p => p.includes('points into frozen history'))).toBe(true)
    expect(problems.some(p => p.includes('layers.md'))).toBe(false)
    expect(problems.some(p => p.includes('fenced.md'))).toBe(false)
    expect(problems.some(p => p.includes('planned.md'))).toBe(false)
  })

  it('seals the archive and rejects metadata, unsealed, missing and tampered artifacts', () => {
    const notesRoot = freshNotesRoot()
    writeFixture(notesRoot, 'archived/AGENTS.md', '# frozen\n')
    writeFixture(notesRoot, 'archived/feature/2026-11-30-frozen.md', VALID_ARCHIVED_NOTE)
    const manifestPath = writeFixture(notesRoot, 'archived/manifest.json', JSON.stringify({ version: 1, files: {} }))
    const withoutSeal = noteArchiveProblems({ notesRoot })
    expect(withoutSeal.some(p => p.includes('not sealed in manifest.json'))).toBe(true)

    const hash = noteContentHash(Buffer.from(VALID_ARCHIVED_NOTE))
    const seal = (files: Record<string, string>): void => {
      writeFileSync(manifestPath, JSON.stringify({ version: 1, files }), 'utf8')
    }
    seal({ 'feature/2026-11-30-frozen.md': hash })
    expect(noteArchiveProblems({ notesRoot })).toEqual([])

    writeFixture(notesRoot, 'archived/testing/2026-11-30-no-archive-line.md', VALID_ARCHIVED_NOTE.replace('Archived: 2026-11-30\n', ''))
    writeFixture(notesRoot, 'archived/testing/2026-11-30-bad-date.md', VALID_ARCHIVED_NOTE.replace('Archived: 2026-11-30', 'Archived: 2026-02-31'))
    writeFixture(notesRoot, 'archived/testing/2026-11-30-wrong-status.md', VALID_ARCHIVED_NOTE.replace('Status: implemented', 'Status: proposed'))
    writeFixture(notesRoot, 'archived/implemented/2026-11-30-nested.md', VALID_ARCHIVED_NOTE)
    writeFixture(notesRoot, 'archived/feature/2026-11-30-tampered.md', `${VALID_ARCHIVED_NOTE}edited\n`)
    // A sealed path whose artifact was deleted must stay an error even when the manifest keeps its entry.
    writeFixture(notesRoot, 'archived/feature/2026-11-30-vanished.md', VALID_ARCHIVED_NOTE)
    seal({
      'feature/2026-11-30-frozen.md': hash,
      'feature/2026-11-30-tampered.md': hash,
      'feature/2026-11-30-vanished.md': hash,
    })
    rmSync(join(notesRoot, 'archived/feature/2026-11-30-vanished.md'))

    const problems = noteArchiveProblems({ notesRoot })
    expect(problems.some(p => p.includes('requires `Archived: YYYY-MM-DD` immediately after the status'))).toBe(true)
    expect(problems.some(p => p.includes('`Archived: 2026-02-31` is not a calendar date'))).toBe(true)
    expect(problems.some(p => p.includes('requires `Status: implemented`'))).toBe(true)
    expect(problems.some(p => p.includes('the archive path is archived/{class}/'))).toBe(true)
    expect(problems.some(p => p.includes('sealed content hash changed'))).toBe(true)
    expect(problems.some(p => p.includes('sealed artifact is missing'))).toBe(true)
  })

  it('enforces class-aware inbound owner links for active rejected and implemented notes', () => {
    const notesRoot = freshNotesRoot()
    const repoRoot = dirname(notesRoot)
    const validRejected = '# Agent Note: Bad idea\n\nStatus: rejected — proven worse\n\n## Problem\n\nWhy.\n\n## Proposal\n\nBad.\n\n## Alternatives considered\n\nGood.\n'
    writeFixture(notesRoot, 'implemented/feature/2026-12-04-feat.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(notesRoot, 'implemented/process/2026-12-04-proc.md', VALID_IMPLEMENTED_NOTE)
    writeFixture(notesRoot, 'rejected/architecture/2026-12-04-bad.md', validRejected)

    // Disguised non-owners: fenced link, backticked link, note-to-note, skill calibration table, shipped README, backlog card
    const docContract = writeFixture(
      repoRoot,
      'docs/contracts/product.md',
      '```md\n[fenced](../../notes/rejected/architecture/2026-12-04-bad.md)\n```\n`[inline](../../notes/implemented/feature/2026-12-04-feat.md)`\n',
    )
    const notesReadme = writeFixture(
      repoRoot,
      'notes/README.md',
      'Backdoor attempt: [feat](implemented/feature/2026-12-04-feat.md) and [bad](rejected/architecture/2026-12-04-bad.md) and [proc](implemented/process/2026-12-04-proc.md)\n',
    )
    writeFixture(repoRoot, '.agents/skills/agent-note-judgment/SKILL.md', '[bad](../../../notes/rejected/architecture/2026-12-04-bad.md)\n')
    writeFixture(repoRoot, 'packages/dsh-smart-assistant/README.md', '[feat](../../notes/implemented/feature/2026-12-04-feat.md)\n')
    writeFixture(repoRoot, '_backlog/issues/261204-x.md', '[bad](../../notes/rejected/architecture/2026-12-04-bad.md)\n')

    const initial = noteOwnerProblems({
      notesRoot,
      repoRoot,
      liveDocsFiles: [docContract],
      packageAgentsFiles: [],
      processOwnerFiles: [notesReadme],
    })
    // `proc` passes via notes/README.md (process owner), while `bad` and `feat` must FAIL
    // (notes/README.md cannot backdoor-own feature/rejected)
    expect(initial.some(p => p.includes('2026-12-04-bad.md') && p.includes('rejected Agent Note'))).toBe(true)
    expect(initial.some(p => p.includes('2026-12-04-feat.md') && p.includes('active feature Agent Note'))).toBe(true)
    expect(initial.some(p => p.includes('2026-12-04-proc.md'))).toBe(false)

    // Real inbound links (including anchor fragment) satisfy both rejected and feature rules
    writeFixture(
      repoRoot,
      'docs/contracts/product.md',
      'See [feat](../../notes/implemented/feature/2026-12-04-feat.md#decision) and [bad](../../notes/rejected/architecture/2026-12-04-bad.md#重启条件).\n',
    )
    expect(noteOwnerProblems({
      notesRoot,
      repoRoot,
      liveDocsFiles: [docContract],
      packageAgentsFiles: [],
      processOwnerFiles: [notesReadme],
    })).toEqual([])

    // Empty liveDocsFiles fails loud (anti-empty-corpus)
    expect(noteOwnerProblems({
      notesRoot,
      repoRoot,
      liveDocsFiles: [],
      packageAgentsFiles: [],
      processOwnerFiles: [notesReadme],
    }).some(p => p.includes('empty live docs surface'))).toBe(true)
  })

  it('guards ADR discovery substrate (.rgignore, lifecycle charters, entry pointers) and non-Markdown note pointers', () => {
    const notesRoot = freshNotesRoot()
    const repoRoot = dirname(notesRoot)
    const rgignorePath = join(repoRoot, '.rgignore')
    const rootAgents = writeFixture(repoRoot, 'AGENTS.md', '# Root\n')
    const entrySpecs = [{ file: rootAgents, where: 'AGENTS.md', patterns: [/notes\/rejected\/?/, /\.rgignore/], hint: 'must mention notes/rejected/ and .rgignore' }]

    // Everything missing fails loud
    const missing = adrDiscoveryGuardProblems({ notesRoot, rgignorePath, entrySpecs })
    expect(missing.some(p => p.includes('missing root .rgignore'))).toBe(true)
    expect(missing.some(p => p.includes('notes/proposed/AGENTS.md: missing lifecycle charter'))).toBe(true)
    expect(missing.some(p => p.includes('notes/implemented/AGENTS.md: missing lifecycle charter'))).toBe(true)
    expect(missing.some(p => p.includes('notes/rejected/AGENTS.md: missing lifecycle charter'))).toBe(true)
    expect(missing.some(p => p.includes('notes/archived/AGENTS.md: missing lifecycle charter'))).toBe(true)
    expect(missing.some(p => p.includes('AGENTS.md: missing ADR discovery pointer'))).toBe(true)

    // Partial .rgignore (missing _backlog/_archive) still fails
    writeFileSync(rgignorePath, '/notes/archived/\n', 'utf8')
    writeFixture(notesRoot, 'proposed/AGENTS.md', '# proposed\n')
    writeFixture(notesRoot, 'implemented/AGENTS.md', '# implemented\n')
    writeFixture(notesRoot, 'rejected/AGENTS.md', '# rejected\n')
    writeFixture(notesRoot, 'archived/AGENTS.md', '# archived\n')
    writeFileSync(rootAgents, 'See notes/rejected/ and .rgignore\n', 'utf8')
    expect(adrDiscoveryGuardProblems({ notesRoot, rgignorePath, entrySpecs }).some(p => p.includes('/_backlog/_archive/'))).toBe(true)

    // Complete substrate passes
    writeFileSync(rgignorePath, '/notes/archived/\n/_backlog/_archive/\n', 'utf8')
    expect(adrDiscoveryGuardProblems({ notesRoot, rgignorePath, entrySpecs })).toEqual([])

    // Non-Markdown note pointers: dead pointer fails; live pointer and external docs/ comment pass
    writeFixture(notesRoot, 'implemented/architecture/2026-12-04-live.md', VALID_IMPLEMENTED_NOTE)
    const pointerProblems = liveNotePointerProblems({
      repoRoot,
      files: [
        { path: 'packages/dsh-smart-assistant/cordis.patch.yml', text: '# see notes/proposed/2026-12-04-gone.md and notes/rejected/GoneCase.md\n' },
        { path: 'packages/dsh-smart-assistant/src/index.ts', text: '// rationale: notes/implemented/architecture/2026-12-04-live.md\n' },
        { path: 'probes/cdp/cdp-driver.ts', text: '// copied from sibling repo docs/cdp-probe.md\n' },
      ],
    })
    expect(pointerProblems).toHaveLength(2)
    expect(pointerProblems[0]).toContain('notes/proposed/2026-12-04-gone.md')
    expect(pointerProblems[1]).toContain('notes/rejected/GoneCase.md')
  })

  it('Gate 2 extensions catch protocol-constant drift (BUG-162) and client XSS / session-.slice(0,8) anti-patterns (BUG-127/153)', () => {
    const sourcesTs = "export const DISPATCH_RESULT_SOURCE_KIND = '派单回传' as const\n"
    expect(protocolConstantSyncProblems({
      sourcesTsText: sourcesTs,
      probeFiles: [{ path: 'probes/diagnose/diagnose-core.ts', text: "const DISPATCH_RESULT_SOURCE_KINDS = new Set(['派单回传', 'cabinet-dispatch-result'])\n" }],
    })).toEqual([])

    const drifted = protocolConstantSyncProblems({
      sourcesTsText: sourcesTs,
      probeFiles: [{ path: 'probes/diagnose/diagnose-core.ts', text: "if (kind === 'cabinet-dispatch-result') {}\n" }],
    })
    expect(drifted.some(p => p.includes("canonical '派单回传'"))).toBe(true)

    expect(clientAntiPatternProblems({
      clientSources: [{ path: 'packages/dsh-smart-assistant/src/client/ok.ts', text: 'const label = readableSessionRef(state, r.sourceSessionId)\n' }],
    })).toEqual([])

    const clientBad = clientAntiPatternProblems({
      clientSources: [
        { path: 'packages/dsh-smart-assistant/src/client/bad-slice.ts', text: 'const s = r.sourceSessionId.slice(0, 8)\n' },
        { path: 'packages/dsh-smart-assistant/src/client/bad-xss.ts', text: 'el.innerHTML = raw; const x = { dangerouslySetInnerHTML: { __html: raw } }\n' },
        { path: 'packages/dsh-smart-assistant/src/client/bad-err.ts', text: 'if (/404|not found|enoent/i.test(m)) {}; const y = err.message.match(/oops/)\n' },
        { path: 'packages/dsh-smart-assistant/src/client/bad-utc.ts', text: 'const stamp = new Date().toISOString()\n' },
      ],
    })
    expect(clientBad.some(p => p.includes('literal "session-"'))).toBe(true)
    expect(clientBad.some(p => p.includes('dangerouslySetInnerHTML'))).toBe(true)
    expect(clientBad.some(p => p.includes('.innerHTML'))).toBe(true)
    expect(clientBad.some(p => p.includes('structured errorCode / forbiddenReason'))).toBe(true)
    expect(clientBad.some(p => p.includes('raw .toISOString()'))).toBe(true)
  })

  it('Anti-drift guardrails catch private mocks, tsconfig excludes, LOC comment drift, bidirectional ledger drift, package README _backlog leaks, and premature issue closure', () => {
    // 1. Gate 2: private FakeAgent & ctx.provide stand-ins
    expect(privateMockRegressionProblems({
      testSources: [{ path: 'tests/host/ok.spec.ts', text: '// makeFakeAgent comment ignored\nctx.provide(\'llm\' as never, {})\n' }],
    })).toEqual([])
    const mockProblems = privateMockRegressionProblems({
      testSources: [
        { path: 'tests/host/bad1.spec.ts', text: 'interface FakeAgent { id: string }\nconst a = makeFakeAgent(\'x\')\n' },
        { path: 'tests/host/bad2.spec.ts', text: 'ctx.provide(\'tools\', {})\nctx2.provide(\'agents\', {})\nctx.provide(\'systemPrompt\', {})\n' },
        { path: 'tests/host/bad3.spec.ts', text: "const host = ctx; host.provide('sessionController', {})\n" },
        { path: 'tests/host/bad4.spec.ts', text: "getCtx()['provide']('workspaceRegistry', {})\n" },
        { path: 'tests/host/bad5.spec.ts', text: "import * as h from './h'\nh.makeFakeAgent('x')\n" },
        { path: 'tests/host/bad6.spec.ts', text: "const SVC = 'tools'\nctx.provide(SVC, {})\n" },
      ],
    })
    expect(mockProblems.some(p => p.includes('FakeAgent/makeFakeAgent'))).toBe(true)
    expect(mockProblems.some(p => p.includes("ctx.provide('tools'|'agents'|'systemPrompt'"))).toBe(true)
    expect(mockProblems.some(p => p.startsWith('tests/host/bad3.spec.ts:'))).toBe(true)
    expect(mockProblems.some(p => p.startsWith('tests/host/bad4.spec.ts:'))).toBe(true)
    expect(mockProblems.some(p => p.startsWith('tests/host/bad5.spec.ts:') && p.includes('FakeAgent/makeFakeAgent'))).toBe(true)
    expect(mockProblems.some(p => p.startsWith('tests/host/bad6.spec.ts:') && p.includes("ctx.provide('tools'"))).toBe(true)

    // 2. Gate 6: tsconfig.scripts.json zero exclude
    const tsxExcludeProblems = runtimeTsconfigProblems({
      runtimeText: '// GENERATED by tools/build/gen-paths.ts\n"@deepseek-ai/dsh-app-boot": []',
      launcherText: 'TSX_TSCONFIG_PATH tsconfig.tsx.json',
      loadedByBoot: ['@deepseek-ai/dsh-app-boot'],
      scriptsTsconfigText: JSON.stringify({ exclude: ['tools/maintenance/repair-vendor-artifacts.mjs'] }),
    })
    expect(tsxExcludeProblems.some(p => p.includes('exclude blind spots'))).toBe(true)

    // 3. Gate 7b: Structural CSS Modules + ESM purity + PLATFORM_MODULES contract
    const root = mkdtempSync(join(tmpdir(), 'antidrift-'))
    dirs.push(root)
    const clientDir = join(root, 'src', 'client')
    mkdirSync(clientDir, { recursive: true })
    writeFileSync(
      join(clientDir, 'index.ts'),
      '__ModuleLoader__.load({})\nexport default function badDefault() {}\n',
      'utf8',
    )
    const bundlePath = join(root, 'lib', 'client', 'index.js')
    mkdirSync(join(root, 'lib', 'client'), { recursive: true })
    writeFileSync(bundlePath, 'window.__ModuleLoader__.load({ id: "dsh-smart-assistant", factory: () => ({}) });\n', 'utf8')
    const entryProblems = clientScriptSafetyProblems({ clientDir, bundlePath })
    expect(entryProblems.some(p => p.includes('must stay pure ESM without __ModuleLoader__'))).toBe(true)
    expect(entryProblems.some(p => p.includes('forbids default export'))).toBe(true)
    expect(entryProblems.some(p => p.includes('must export apply(ctx)'))).toBe(true)
    expect(entryProblems.some(p => p.includes('must export inject'))).toBe(true)

    // 3b. Gate 7b bans legacy TS stylesheet modules and enforces *.css hygiene (>320 chars, !important, [class*=])
    const badCssDir = join(root, 'src-bad-css', 'client')
    mkdirSync(join(badCssDir, 'contract'), { recursive: true })
    writeFileSync(join(badCssDir, 'index.ts'), 'export const inject = [] as const\nexport function apply() {}\n', 'utf8')
    writeFileSync(join(badCssDir, 'contract', 'theme-styles.ts'), 'export const CSS = ".a{}"\n', 'utf8')
    writeFileSync(join(badCssDir, 'contract', 'extra.styles.ts'), 'export const CSS = ".b{}"\n', 'utf8')
    writeFileSync(
      join(badCssDir, 'contract', 'bad.module.css'),
      [
        '/* Comment mentioning !important and [class*="ok"] must be ignored */',
        `.${'a'.repeat(330)} { color: red !important; }`,
        '[class*="host"] { color: blue; }',
      ].join('\n'),
      'utf8',
    )
    const cssProblems = clientScriptSafetyProblems({ clientDir: badCssDir, bundlePath })
    expect(cssProblems.some(p => p.includes('theme-styles.ts') && p.includes('legacy TS stylesheet module is forbidden'))).toBe(true)
    expect(cssProblems.some(p => p.includes('extra.styles.ts') && p.includes('legacy TS stylesheet module is forbidden'))).toBe(true)
    expect(cssProblems.some(p => p.includes('never minified onto single lines'))).toBe(true)
    expect(cssProblems.some(p => p.includes('!important overrides'))).toBe(true)
    expect(cssProblems.some(p => p.includes('[class*=...] selectors'))).toBe(true)

    // Comments alone inside CSS never trip !important / [class*=]
    const cleanCssDir = join(root, 'src-clean-css', 'client')
    mkdirSync(join(cleanCssDir, 'contract'), { recursive: true })
    writeFileSync(
      join(cleanCssDir, 'index.ts'),
      "import type { SeatSpec } from 'cabinet-core/types'\nimport * as React from 'react'\nexport const inject = [] as const\nexport function apply(_s?: SeatSpec) { void React }\n",
      'utf8',
    )
    writeFileSync(join(cleanCssDir, 'contract', 'clean.module.css'), '/* zero !important and zero [class*=] */\n.ok { color: inherit; }\n', 'utf8')
    expect(clientScriptSafetyProblems({ clientDir: cleanCssDir, bundlePath })).toEqual([])

    // Wave 4 ratchet: undefined CSS Module keys fail Gate 7b statically (prevents F-02/F-04/F-24)
    const badKeyDir = join(root, 'src-bad-css-key', 'client')
    mkdirSync(join(badKeyDir, 'contract'), { recursive: true })
    writeFileSync(
      join(badKeyDir, 'contract', 'a.module.css'),
      [
        '.present { color: inherit; content: "}"; }',
        '@media (max-width: 600px) { .mobileOnly { display: block; } }',
        '@container (max-width: 400px) { .narrowOnly { display: block; } }',
        '@supports (display: grid) { .gridOnly { display: grid; } }',
        'a[href="https://example.com"] { color: inherit; }',
      ].join('\n'),
      'utf8',
    )
    writeFileSync(
      join(badKeyDir, 'index.ts'),
      "import styles from './contract/a.module.css'\nexport const inject = [] as const\nexport function apply() { return styles.missingKey }\n",
      'utf8',
    )
    const keyProblems = clientScriptSafetyProblems({ clientDir: badKeyDir, bundlePath })
    expect(keyProblems.some(p => p.includes('styles.missingKey') && p.includes('not defined'))).toBe(true)
    writeFileSync(
      join(badKeyDir, 'index.ts'),
      "import * as styles from './contract/a.module.css'\nexport const inject = [] as const\nexport function apply() { return styles['com'] }\n",
      'utf8',
    )
    expect(clientScriptSafetyProblems({ clientDir: badKeyDir, bundlePath }).some(p => p.includes('styles["com"]'))).toBe(true)
    writeFileSync(
      join(badKeyDir, 'index.ts'),
      [
        "import styles from './contract/a.module.css'",
        'export const inject = [] as const',
        'export function alias() { const s = styles; return s.present }',
        'export function destructured() { const { present } = styles; return present }',
        'export function dynamic(k: string) { return styles[k] }',
      ].join('\n'),
      'utf8',
    )
    const bypassProblems = clientScriptSafetyProblems({ clientDir: badKeyDir, bundlePath })
    expect(bypassProblems.some(p => p.includes('alias/destructuring/value'))).toBe(true)
    expect(bypassProblems.some(p => p.includes('is dynamic'))).toBe(true)
    writeFileSync(
      join(badKeyDir, 'index.ts'),
      [
        "import styles from './contract/a.module.css'",
        'export const inject = [] as const',
        'export function apply(arg: { styles: { foo: string } }) {',
        '  const local = arg.styles.foo',
        '  return [styles.present, styles.mobileOnly, styles.narrowOnly, styles.gridOnly, local]',
        '}',
        'export function shadowed(styles: { customKey: string }) { return styles.customKey }',
      ].join('\n'),
      'utf8',
    )
    expect(clientScriptSafetyProblems({ clientDir: badKeyDir, bundlePath })).toEqual([])

    // 3d. Gate 2 single-owner guard rejects multiple client files mutating data-dsha-surface (BUG-387)
    const dualSurfaceProblems = clientAntiPatternProblems({
      clientSources: [
        { path: 'src/client/sidebar-slots.ts', text: "document.documentElement.dataset.dshaSurface = 'lobby'\n" },
        { path: 'src/client/hero-seat.ts', text: 'delete document.documentElement.dataset.dshaSurface\n' },
      ],
    })
    expect(dualSurfaceProblems.some(p => p.includes('multiple client files mutate data-dsha-surface'))).toBe(true)

    // 4. Gate 8: bidirectional override ledger & UPSTREAM count parity
    const pkgDir = join(root, 'pkg')
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(join(pkgDir, 'entry.js'), 'export {}\n', 'utf8')
    const compProblems = compositionHygieneProblems({
      yamlFiles: [],
      patchText: '- id: tool-working-directory\n  disabled: true\n',
      headlessText: '- id: cabinet-roster\n  disabled: true\n',
      packageManifest: { exports: { '.': './entry.js' } },
      productDocText: '| `tool-working-directory` | `disabled: true` | reason |\n| `ghost-override` | `disabled: true` | stale |\n',
      packageDir: pkgDir,
      upstreamDocText: '10 条裸 `- id:` 覆盖',
    })
    expect(compProblems.some(p => p.includes('override ledger row "ghost-override"'))).toBe(true)
    expect(compProblems.some(p => p.includes('declares 10 bare overrides, but cordis.patch.yml has 1'))).toBe(true)

    // BUG-390: shipped headless.patch.yml parity & package.json exposure checks
    writeFileSync(join(pkgDir, 'headless.patch.yml'), '- id: cabinet-roster\n  disabled: true\n', 'utf8')
    const headlessDriftProblems = compositionHygieneProblems({
      yamlFiles: [],
      patchText: '- id: tool-working-directory\n  disabled: true\n',
      headlessText: '- id: cabinet-roster\n  disabled: true\n- id: tool-bash\n  disabled: true\n',
      shippedHeadlessText: '- id: cabinet-roster\n  disabled: true\n',
      packageManifest: { exports: { '.': './entry.js' }, files: ['lib'] },
      productDocText: '| `tool-working-directory` | `disabled: true` | reason |\n',
      packageDir: pkgDir,
    })
    expect(headlessDriftProblems.some(p => p.includes('headless.patch.yml has drifted'))).toBe(true)
    expect(headlessDriftProblems.some(p => p.includes('files[] must include "headless.patch.yml"'))).toBe(true)
    expect(headlessDriftProblems.some(p => p.includes('exports must expose "./headless.patch.yml"'))).toBe(true)

    const syncedPatchText = [
      '- insert:',
      '    - id: preset-cabinet-general',
      '      config:',
      '        id: cabinet-general',
      '        plugins:',
      '          - id: persona',
      '            config:',
      '              prefix: Canonical prompt',
      '          - id: agent-instructions',
      '            config:',
      '              maxBytes: 65536',
      '          - id: skill-filesystem',
      '            config:',
      '              includeDefaultRoots: false',
    ].join('\n')
    const driftedHeadlessText = [
      '- id: cabinet-roster',
      '  disabled: true',
      '- id: system-prompt',
      '  config:',
      '    personaPrefix: Stale prompt',
      '- id: agent-instructions',
      '  config:',
      '    maxBytes: 1024',
    ].join('\n')
    const headlessParityProblems = compositionHygieneProblems({
      yamlFiles: [],
      patchText: syncedPatchText,
      headlessText: driftedHeadlessText,
      packageManifest: { exports: { '.': './entry.js' }, files: ['lib'] },
      productDocText: '',
      packageDir: pkgDir,
    })
    expect(headlessParityProblems.some(p => p.includes('agent-preset-registry'))).toBe(true)
    expect(headlessParityProblems.some(p => p.includes('system-prompt.config.personaPrefix'))).toBe(true)
    expect(headlessParityProblems.some(p => p.includes('agent-instructions.config'))).toBe(true)
    expect(headlessParityProblems.some(p => p.includes('skill-filesystem.config'))).toBe(true)

    // Key-reordered YAML with identical semantics across insert/nested groups must pass (no false positive).
    const reorderedHeadlessText = [
      '- id: cabinet-roster',
      '  disabled: true',
      '- id: tool-bash',
      '  disabled: true',
      '- id: tool-pwsh',
      '  disabled: true',
      '- id: tool-jobs',
      '  disabled: true',
      '- id: tool-web',
      '  disabled: true',
      '- id: plan-mode',
      '  disabled: true',
      '- id: tool-subagent-fork',
      '  disabled: true',
      '- id: tool-subagent-control',
      '  disabled: true',
      '- id: tool-goal',
      '  disabled: true',
      '- id: command-goal',
      '  disabled: true',
      '- id: command-compact',
      '  disabled: true',
      '- id: tool-agent-team',
      '  disabled: true',
      '- id: tool-plugin-manager',
      '  disabled: true',
      '- insert:',
      '    - name: "@deepseek-ai/dsh-agent-preset-registry"',
      '      config:',
      '        default: cabinet-general',
      '      id: agent-preset-registry',
      '- config:',
      '    personaPrefix: Canonical prompt',
      '  id: system-prompt',
      '- config:',
      '    maxBytes: 65536',
      '  id: agent-instructions',
      '- config:',
      '    includeDefaultRoots: false',
      '  id: skill-filesystem',
    ].join('\n')
    const reorderedShippedHeadlessText = [
      '- disabled: true',
      '  id: cabinet-roster',
      '- disabled: true',
      '  id: tool-bash',
      '- disabled: true',
      '  id: tool-pwsh',
      '- disabled: true',
      '  id: tool-jobs',
      '- disabled: true',
      '  id: tool-web',
      '- disabled: true',
      '  id: plan-mode',
      '- disabled: true',
      '  id: tool-subagent-fork',
      '- disabled: true',
      '  id: tool-subagent-control',
      '- disabled: true',
      '  id: tool-goal',
      '- disabled: true',
      '  id: command-goal',
      '- disabled: true',
      '  id: command-compact',
      '- disabled: true',
      '  id: tool-agent-team',
      '- disabled: true',
      '  id: tool-plugin-manager',
      '- insert:',
      '    - config:',
      '        default: cabinet-general',
      '      id: agent-preset-registry',
      '      name: "@deepseek-ai/dsh-agent-preset-registry"',
      '- id: system-prompt',
      '  config:',
      '    personaPrefix: Canonical prompt',
      '- id: agent-instructions',
      '  config:',
      '    maxBytes: 65536',
      '- id: skill-filesystem',
      '  config:',
      '    includeDefaultRoots: false',
    ].join('\n')
    expect(compositionHygieneProblems({
      yamlFiles: [],
      patchText: syncedPatchText,
      headlessText: reorderedHeadlessText,
      shippedHeadlessText: reorderedShippedHeadlessText,
      packageManifest: { exports: { '.': './entry.js', './headless.patch.yml': './headless.patch.yml' }, files: ['lib', 'headless.patch.yml'] },
      productDocText: '',
      packageDir: pkgDir,
    })).toEqual([])

    // Missing section on both preset and headless must not pass silently as `undefined === undefined`.
    const sparsePatchText = [
      '- insert:',
      '    - id: preset-cabinet-general',
      '      config:',
      '        id: cabinet-general',
      '        plugins: []',
    ].join('\n')
    const sparseProblems = compositionHygieneProblems({
      yamlFiles: [],
      patchText: sparsePatchText,
      headlessText: '- id: cabinet-roster\n  disabled: true\n- insert:\n    - id: agent-preset-registry\n      config:\n        default: cabinet-general\n',
      packageManifest: { exports: { '.': './entry.js' }, files: ['lib'] },
      productDocText: '',
      packageDir: pkgDir,
    })
    expect(sparseProblems.some(p => p.includes('personaPrefix'))).toBe(true)
    expect(sparseProblems.some(p => p.includes('agent-instructions.config'))).toBe(true)
    expect(sparseProblems.some(p => p.includes('skill-filesystem.config'))).toBe(true)

    // 4b. Gate 8b: multi-pack scan validates every pack directory under packsRoot while requiring executive-cabinet
    const multiPacksRoot = join(root, 'packs-multi')
    mkdirSync(multiPacksRoot, { recursive: true })
    const repoRoot = resolve(import.meta.dirname, '..', '..')
    cpSync(join(repoRoot, 'packages/dsh-smart-assistant/packs/executive-cabinet'), join(multiPacksRoot, 'executive-cabinet'), { recursive: true })
    expect(blueprintPackIntegrityProblems({ repoRoot, packsRoot: multiPacksRoot })).toEqual([])
    const brokenPackDir = join(multiPacksRoot, 'broken-pack')
    mkdirSync(brokenPackDir, { recursive: true })
    writeFileSync(join(brokenPackDir, 'pack.yaml'), 'schemaVersion: 1\nid: broken-pack\n', 'utf8')
    const multiPackProblems = blueprintPackIntegrityProblems({ repoRoot, packsRoot: multiPacksRoot })
    expect(multiPackProblems.some(p => p.includes('blueprint pack (') && p.includes('broken-pack'))).toBe(true)

    // 5. Gate 14 + 15: shipped package README _backlog/notes/ & package-escape ban + premature/unarchived issue closure ban
    const pkgSubdir = join(root, 'packages', 'demo')
    mkdirSync(pkgSubdir, { recursive: true })
    const readmePath = join(pkgSubdir, 'README.md')
    writeFileSync(
      readmePath,
      'See _backlog TL-S10, [rationale](../../notes/implemented/process/x.md), [testing](../../docs/testing.md), and [license](LICENSE).\n',
      'utf8',
    )
    const pkgReadmeProblems = docsBacklogLinkProblems({
      repoRoot: root,
      docsFiles: [],
      packageReadme: { file: readmePath, where: 'packages/dsh-smart-assistant/README.md' },
    })
    expect(pkgReadmeProblems.some(p => p.includes('must not point into internal _backlog/'))).toBe(true)
    expect(pkgReadmeProblems.some(p => p.includes('must not point into repo-internal notes/'))).toBe(true)
    expect(pkgReadmeProblems.some(p => p.includes('must not link outside package root (../../docs/testing.md)'))).toBe(true)
    writeFileSync(readmePath, 'See [license](LICENSE) and [online](https://example.com) and `#install`.\n', 'utf8')
    expect(docsBacklogLinkProblems({
      repoRoot: root,
      docsFiles: [],
      packageReadme: { file: readmePath, where: 'packages/dsh-smart-assistant/README.md' },
    })).toEqual([])

    const blDir = join(root, '_backlog')
    mkdirSync(join(blDir, 'issues'), { recursive: true })
    writeFileSync(
      join(blDir, 'issues', 'README.md'),
      '- [card](261203-card.md)\n- [inline](261204-inline.md)\n- [stale](261204-stale.md)\n- [prose](261204-prose.md)\n',
      'utf8',
    )
    writeFileSync(
      join(blDir, 'issues', '261203-card.md'),
      '---\nstatus: 待落地\nopened: 2026-12-03\n---\n# Card\n## 切片台账\n| ID | desc | 状态 |\n|---|---|---|\n| S1 | x | 待推进 |\n\n可关闭：是\n',
      'utf8',
    )
    // BUG-365: real inline blockquote status line with unfinished slice & settled card left unarchived
    writeFileSync(
      join(blDir, 'issues', '261204-inline.md'),
      '---\nstatus: 待落地\nopened: 2026-12-04\n---\n# Inline\n\n> 立卡：2026-12-04 ｜ 状态：待落地 ｜ 可关闭：是\n\n## 切片台账\n| ID | desc | 状态 |\n|---|---|---|\n| S1 | x | 待推进 |\n',
      'utf8',
    )
    writeFileSync(
      join(blDir, 'issues', '261204-stale.md'),
      '---\nstatus: 待落地\nopened: 2026-12-04\n---\n# Stale\n\n> 立卡：2026-12-04 ｜ 状态：待落地 ｜ 可关闭：是\n\n## 切片台账\n| ID | desc | 状态 |\n|---|---|---|\n| S1 | x | 已完成 |\n',
      'utf8',
    )
    // Prose under ## 关闭条件 mentioning 可关闭：是 while header is 可关闭：否 must NOT false-positive
    writeFileSync(
      join(blDir, 'issues', '261204-prose.md'),
      '---\nstatus: 待落地\nopened: 2026-12-04\n---\n# Prose\n\n> 立卡：2026-12-04 ｜ 状态：待落地 ｜ 可关闭：否\n\n## 关闭条件\n\n> 只有全部验收绿灯才标 可关闭：是\n',
      'utf8',
    )
    const closeProblems = backlogConsistencyProblems(blDir)
    expect(closeProblems.some(p => p.includes('261203-card.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(closeProblems.some(p => p.includes('261204-inline.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(closeProblems.some(p => p.includes('261204-stale.md') && p.includes('must be archived out of _backlog/issues/'))).toBe(true)
    expect(closeProblems.some(p => p.includes('261204-prose.md'))).toBe(false)
  })

  it('hardens CommonMark parsing, 4-column slice ledgers, CRLF notes, bug cards, path normalization, HTML comments, and URL boundaries', () => {
    const root = mkdtempSync(join(tmpdir(), 'hardened-gates-'))
    dirs.push(root)

    // H1 + H6 + M6: 4-column slice ledger (status not last column), CRLF, escaped pipe, quoted/叫停 status, and bugCardProblems
    const bl = join(root, '_backlog')
    mkdirSync(join(bl, 'issues'), { recursive: true })
    mkdirSync(join(bl, 'bugs'), { recursive: true })
    mkdirSync(join(bl, 'research', 'topic-a'), { recursive: true })
    writeFileSync(join(bl, 'research', 'README.md'), '- [topic-a](topic-a/README.md)\n- [ghost-r](ghost-r/README.md)\n', 'utf8')
    writeFileSync(join(bl, 'issues', 'README.md'), '- [four](261204-four.md)\n- [halted](261204-halted.md)\n', 'utf8')
    writeFileSync(
      join(bl, 'issues', '261204-four.md'),
      '---\r\nstatus: "已结"\r\nopened: 2026-12-04\r\n---\r\n# Four col\r\n\r\n```md\r\n## 切片台账\r\n| 切片 | 范围 | 状态 | 证据 |\r\n|---|---|---|---|\r\n| S0 | fence | 已完成 | ok |\r\n```\r\n\r\n## 切片台账  \r\n| 切片 | 范围 | 状态 | 证据 |\r\n|---|---|---|---|\r\n| S1 | a \\| b | 待推进 | some evidence |\r\n',
      'utf8',
    )
    writeFileSync(
      join(bl, 'issues', '261204-halted.md'),
      '---\nstatus: 叫停\nopened: 2026-12-04\n---\n# Halted\n',
      'utf8',
    )
    writeFileSync(
      join(bl, 'bugs', 'README.md'),
      '已分配到 BUG-10，Next BUG ID = 99\n\n- [BUG-10](BUG-10-bad.md)\n- [BUG-11](BUG-11-done.md)\n',
      'utf8',
    )
    writeFileSync(join(bl, 'bugs', 'BUG-10-bad.md'), '---\nstatus: 排查中\nseverity: P99 # trailing comment\nopened: 2026-12-04\n---\n', 'utf8')
    writeFileSync(join(bl, 'bugs', 'BUG-11-done.md'), '---\nstatus: 已修\nseverity: P2\nopened: 2026-12-04\n---\n', 'utf8')
    const blErrs = backlogConsistencyProblems(bl)
    expect(blErrs.some(p => p.includes('261204-four.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(blErrs.some(p => p.includes('261204-halted.md') && p.includes('must be archived out of _backlog/issues/'))).toBe(true)
    expect(blErrs.some(p => p.includes('ghost-r/README.md'))).toBe(true)
    expect(blErrs.some(p => p.includes('BUG-10-bad.md') && p.includes('outside the P0/P1/P2 vocabulary'))).toBe(true)
    expect(blErrs.some(p => p.includes('BUG-11-done.md') && p.includes('must be archived out of _backlog/bugs/'))).toBe(true)
    expect(blErrs.some(p => p.includes('Next BUG ID = 99'))).toBe(true)

    // H3 + H4 + M3 + M4 + L1 + L2: CommonMark titles, <angle>, ref-links, nested brackets,
    // fence pairing, external URLs, empty quoted skill desc
    const docsDir = join(root, 'docs')
    mkdirSync(docsDir, { recursive: true })
    writeFileSync(join(docsDir, 'ok.md'), '# ok\n', 'utf8')
    const trickyDoc = join(docsDir, 'tricky.md')
    writeFileSync(
      trickyDoc,
      [
        'Inline ` ``` ` fence mention must not swallow the link below.',
        '[title-back](../_backlog/issues/261204-four.md "title")',
        '[angle-back](<../_backlog/issues/261204-four.md>)',
        '[ref-back][r1] and [ADR [v1]](<ok.md> "ok") and [HTTPS](HTTPS://example.com/a)',
        'Inline code examples `[bad](missing.md)` and ``[bad2](../_backlog/x.md)`` and `checks/verify/run.mjs --fast` and `notes/implemented/…` are ignored.',
        '````md',
        '```',
        '[fenced](../_backlog/issues/x.md)',
        '```',
        '````',
        '~~~md',
        '[tilde-fenced](../_backlog/issues/x.md)',
        '~~~',
        'Second inline ` ``` ` mention.',
        '',
        '[r1]: ../_backlog/issues/261204-four.md "ref title"',
      ].join('\n'),
      'utf8',
    )
    const linkErrs = docsLinksAndPathsProblems({
      repoRoot: root,
      markdownFiles: [{ file: trickyDoc, where: 'docs/tricky.md' }],
      docsFiles: [{ file: trickyDoc, where: 'docs/tricky.md' }],
    })
    expect(linkErrs).toEqual([])
    const backErrs = docsBacklogLinkProblems({
      repoRoot: root,
      docsFiles: [{ file: trickyDoc, where: 'docs/tricky.md' }],
    })
    expect(backErrs).toHaveLength(3)

    // M4: packageReadme allows external https://.../notes/... URL, blocks ref-link escape into notes/
    const pkgDir = join(root, 'packages', 'demo')
    mkdirSync(pkgDir, { recursive: true })
    const pkgReadme = join(pkgDir, 'README.md')
    writeFileSync(pkgReadme, 'See [release notes](https://example.com/org/notes/v2.md).\n', 'utf8')
    expect(docsBacklogLinkProblems({ repoRoot: root, docsFiles: [], packageReadme: { file: pkgReadme, where: 'packages/demo/README.md' } })).toEqual([])
    writeFileSync(pkgReadme, 'See [why][r].\n\n[r]: ../../notes/README.md\n', 'utf8')
    const refEscape = docsBacklogLinkProblems({ repoRoot: root, docsFiles: [], packageReadme: { file: pkgReadme, where: 'packages/demo/README.md' } })
    expect(refEscape.some(p => p.includes('outside package root'))).toBe(true)
    expect(refEscape.some(p => p.includes('repo-internal notes/'))).toBe(true)

    // L1: empty quoted skill description fails
    const skillDir = join(root, 'dev-skills', 'empty-desc')
    mkdirSync(skillDir, { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: empty-desc\ndescription: ""\n---\nbody\n', 'utf8')
    expect(skillsHomeProblems({ curatedSkillsDir: join(root, 'none'), devSkillsDir: join(root, 'dev-skills') }).some(p => p.includes('description is required'))).toBe(true)

    // H7 + M1 + M2 + M7 + M8: CRLF notes, nested fence bypass, path traversal,
    // :line suffix, double backticks, HTML comments, URL boundary, .rgignore negation
    const notesRoot = join(root, 'notes')
    const validNoteCrlf = VALID_IMPLEMENTED_NOTE.replace(/\n/g, '\r\n')
    writeFixture(notesRoot, 'implemented/feature/2026-12-04-crlf.md', validNoteCrlf)
    writeFixture(
      notesRoot,
      'implemented/feature/2026-12-04-nested.md',
      `${VALID_IMPLEMENTED_NOTE.replace('What.', '``see `TODO` `` ok.')}\n~~~md\n\`\`\`\n~~~\n待实施\n`,
    )
    const fmtErrs = noteFormatProblems({ notesRoot })
    expect(fmtErrs.some(p => p.includes('2026-12-04-crlf.md'))).toBe(false)
    expect(fmtErrs.some(p => p.includes('2026-12-04-nested.md') && p.includes('inline plan-tense marker "待实施"'))).toBe(true)

    // M1: path traversal & :line suffix caught; inline-backticked link ignored
    writeFixture(
      notesRoot,
      'implemented/feature/2026-12-04-body.md',
      VALID_IMPLEMENTED_NOTE.replace(
        'What.',
        'Bad traversal `docs/../_backlog/issues/261204-four.md`, bad line `docs/gone.md:24`, ok inline `[ex](../../../_backlog/issues/x.md)`.',
      ),
    )
    const bodyErrs = noteBodyProblems({ notesRoot, repoRoot: root })
    expect(bodyErrs.some(p => p.includes('docs/../_backlog/issues/261204-four.md') && p.includes('exploratory backlog'))).toBe(true)
    expect(bodyErrs.some(p => p.includes('docs/gone.md:24') && p.includes('does not resolve'))).toBe(true)
    expect(bodyErrs.some(p => p.includes('../../../_backlog/issues/x.md'))).toBe(false)

    // M2 + H3 + L4: HTML comments & double-backticks never satisfy noteOwnerProblems; title/angle/ref links DO satisfy it
    const ownerDoc = writeFixture(
      root,
      'docs/owner.md',
      '<!-- [c](../notes/implemented/feature/2026-12-04-crlf.md) -->\n``[d](../notes/implemented/feature/2026-12-04-nested.md)``\n[ok](../notes/implemented/feature/2026-12-04-body.md "title")\n',
    )
    const ownerErrs = noteOwnerProblems({
      notesRoot,
      repoRoot: root,
      liveDocsFiles: [ownerDoc],
      packageAgentsFiles: [],
      processOwnerFiles: [],
    })
    expect(ownerErrs.some(p => p.includes('2026-12-04-crlf.md'))).toBe(true)
    expect(ownerErrs.some(p => p.includes('2026-12-04-nested.md'))).toBe(true)
    expect(ownerErrs.some(p => p.includes('2026-12-04-body.md'))).toBe(false)

    // M7: liveNotePointerProblems ignores https://.../notes/... and catches dotted dead filename
    const ptrErrs = liveNotePointerProblems({
      repoRoot: root,
      files: [{
        path: 'checks/eval/suite.yaml',
        text: '# https://example.com/notes/implemented/v1.md other-notes/implemented/x.md notes/implemented/feature/v0.2-missing.md\n',
      }],
    })
    expect(ptrErrs).toHaveLength(1)
    expect(ptrErrs[0]).toContain('notes/implemented/feature/v0.2-missing.md')

    // M8: .rgignore negation re-inclusion & HTML-commented entry pointer both fail
    const rgPath = join(root, '.rgignore')
    writeFileSync(rgPath, '/notes/archived/\n!/notes/archived/\n/_backlog/_archive/\n', 'utf8')
    writeFixture(notesRoot, 'proposed/AGENTS.md', '# p\n')
    writeFixture(notesRoot, 'implemented/AGENTS.md', '# i\n')
    writeFixture(notesRoot, 'rejected/AGENTS.md', '# r\n')
    writeFixture(notesRoot, 'archived/AGENTS.md', '# a\n')
    const commentedEntry = writeFixture(root, 'AGENTS.md', '<!-- notes/rejected/ .rgignore -->\n')
    const discErrs = adrDiscoveryGuardProblems({
      notesRoot,
      rgignorePath: rgPath,
      entrySpecs: [{ file: commentedEntry, where: 'AGENTS.md', patterns: [/notes\/rejected\/?/], hint: 'need pointer' }],
    })
    expect(discErrs.some(p => p.includes('must exclude /notes/archived/'))).toBe(true)
    expect(discErrs.some(p => p.includes('AGENTS.md: missing ADR discovery pointer'))).toBe(true)

    // H7: CRLF archived note seals cleanly
    const crlfArchived = VALID_ARCHIVED_NOTE.replace(/\n/g, '\r\n')
    writeFixture(notesRoot, 'archived/feature/2026-11-30-crlf.md', crlfArchived)
    writeFixture(
      notesRoot,
      'archived/manifest.json',
      JSON.stringify({ version: 1, files: { 'feature/2026-11-30-crlf.md': noteContentHash(Buffer.from(crlfArchived)) } }),
    )
    expect(noteArchiveProblems({ notesRoot })).toEqual([])
  })

  it('closes Round-3 parser and wiring edge cases (escaped backticks, 1-2 dash tables, multi-line ref-defs, HTML comments with fences, aliased/side-effect imports)', () => {
    const root = mkdtempSync(join(tmpdir(), 'round3-gates-'))
    dirs.push(root)

    // M1 + L1: backslash-escaped backticks must not invert code-span parity; multi-line inline code wrapping TODO must not false-positive
    const docsDir = join(root, 'docs')
    mkdirSync(docsDir, { recursive: true })
    const escapedDoc = join(docsDir, 'escaped.md')
    writeFileSync(
      escapedDoc,
      'Use \\` for ticks, see `docs/missing-a.md` and `docs/missing-b.md`.\n',
      'utf8',
    )
    const escapedErrs = docsLinksAndPathsProblems({
      repoRoot: root,
      markdownFiles: [{ file: escapedDoc, where: 'docs/escaped.md' }],
      docsFiles: [{ file: escapedDoc, where: 'docs/escaped.md' }],
    })
    expect(escapedErrs.some(p => p.includes('docs/missing-a.md'))).toBe(true)
    expect(escapedErrs.some(p => p.includes('docs/missing-b.md'))).toBe(true)

    const notesRoot = join(root, 'notes')
    writeFixture(
      notesRoot,
      'implemented/feature/2026-12-04-escaped-todo.md',
      VALID_IMPLEMENTED_NOTE.replace('What.', 'Write \\` and TODO and \\` in prose.'),
    )
    writeFixture(
      notesRoot,
      'implemented/feature/2026-12-04-multiline-code.md',
      VALID_IMPLEMENTED_NOTE.replace('What.', 'Example `line1\nTODO\nline3` stays inside inline code.'),
    )
    const r3FmtErrs = noteFormatProblems({ notesRoot })
    expect(r3FmtErrs.some(p => p.includes('2026-12-04-escaped-todo.md') && p.includes('TODO'))).toBe(true)
    expect(r3FmtErrs.some(p => p.includes('2026-12-04-multiline-code.md'))).toBe(false)

    // M2 + L2(b): 1-dash / 2-dash GFM pipe tables and `\\|` (escaped backslash before real delimiter) in ## 切片台账
    const bl = join(root, '_backlog')
    mkdirSync(join(bl, 'issues'), { recursive: true })
    writeFileSync(join(bl, 'issues', 'README.md'), '- [s](261204-short-dash.md)\n- [b](261204-bs-pipe.md)\n', 'utf8')
    writeFileSync(
      join(bl, 'issues', '261204-short-dash.md'),
      '---\nstatus: 已结\nopened: 2026-12-04\n---\n# Short dash\n\n## 切片台账\n| 切片 | 状态 |\n| - | -- |\n| S1 | 待推进 |\n',
      'utf8',
    )
    writeFileSync(
      join(bl, 'issues', '261204-bs-pipe.md'),
      '---\nstatus: 已结\nopened: 2026-12-04\n---\n# Escaped backslash before pipe\n\n## 切片台账\n| 切片 | 范围 | 状态 | 证据 |\n|---|---|---|---|\n| S1 | dir\\\\| 待推进 | ok |\n',
      'utf8',
    )
    const tableErrs = backlogConsistencyProblems(bl)
    expect(tableErrs.some(p => p.includes('261204-short-dash.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(tableErrs.some(p => p.includes('261204-bs-pipe.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)

    // M3: CommonMark §4.7 two-line ref-defs caught, and prose line `[Note]: see (foo) and [bad](...)` not swallowed
    const refDoc = join(docsDir, 'refs.md')
    writeFileSync(
      refDoc,
      [
        '[multi][r]',
        '[Note]: see (foo) and [prose-bad](../_backlog/issues/261204-short-dash.md)',
        '',
        '[r]:',
        '  ../_backlog/issues/261204-bs-pipe.md',
      ].join('\n'),
      'utf8',
    )
    const refBackErrs = docsBacklogLinkProblems({ repoRoot: root, docsFiles: [{ file: refDoc, where: 'docs/refs.md' }] })
    expect(refBackErrs).toHaveLength(2)

    // L2(a): HTML comment containing col-0 fence must not swallow trailing owner link; inline code `<!--` must not strip between links
    const ownerDoc = writeFixture(
      root,
      'docs/owner-r3.md',
      [
        '<!--',
        '```md',
        'commented fence',
        '-->',
        '[live-1](../notes/implemented/feature/2026-12-04-escaped-todo.md)',
        'Literal `<!--` followed by [live-2](../notes/implemented/feature/2026-12-04-multiline-code.md) and `-->`.',
      ].join('\n'),
    )
    const r3OwnerErrs = noteOwnerProblems({
      notesRoot,
      repoRoot: root,
      liveDocsFiles: [ownerDoc],
      packageAgentsFiles: [],
      processOwnerFiles: [],
    })
    expect(r3OwnerErrs).toEqual([])

    // M4: gateWiringProblems handles side-effect imports followed by later `from` imports AND aliased imports (`as`)
    const wiredWithSideEffectAndAlias = [
      'import "./polyfill.mjs"',
      'import {',
      '  usedA,',
      '  usedB as runUsedB,',
      '  unusedC,',
      '} from "./verify-checks.mjs"',
      'check("a", () => usedA())',
      'import { helper } from "./other.mjs"',
      'check("b", () => runUsedB(helper))',
    ].join('\n')
    const wireErrs = gateWiringProblems({
      exportedCores: { usedA: () => [], usedB: () => [], unusedC: () => [] },
      verifySource: wiredWithSideEffectAndAlias,
    })
    expect(wireErrs).toEqual(['unusedC is exported by verify-checks.ts but never invoked in checks/verify/run.ts'])
  })

  it('closes Round-4 parser and backlog edge cases (HTML-comment-with-fence order, unclosed HTML comments, formatted statuses, mid-line shortcut refs, nested images, unclosed backticks before fences, missing bug sequence)', () => {
    const root = mkdtempSync(join(tmpdir(), 'round4-gates-'))
    dirs.push(root)

    // H1 + M1 + L1: HTML comments containing fences, unclosed HTML comments, and unclosed backticks before fences
    const notesRoot = join(root, 'notes')
    const rgPath = join(root, '.rgignore')
    writeFileSync(rgPath, '/notes/archived/\n/_backlog/_archive/\n', 'utf8')
    writeFixture(notesRoot, 'proposed/AGENTS.md', '# p\n')
    writeFixture(notesRoot, 'implemented/AGENTS.md', '# i\n')
    writeFixture(notesRoot, 'rejected/AGENTS.md', '# r\n')
    writeFixture(notesRoot, 'archived/AGENTS.md', '# a\n')

    const bypassEntry = writeFixture(root, 'BYPASS.md', '<!--\nnotes/rejected/ .rgignore\n```md\n-->\n')
    const fpEntry = writeFixture(root, 'FP.md', '<!--\n```md\ncommented\n-->\nSee notes/rejected/ and .rgignore\n')
    const unclosedEntry = writeFixture(root, 'UNCLOSED.md', '<!-- notes/rejected/ .rgignore\n')
    const r4Disc = adrDiscoveryGuardProblems({
      notesRoot,
      rgignorePath: rgPath,
      entrySpecs: [
        { file: bypassEntry, where: 'BYPASS.md', patterns: [/notes\/rejected\/?/, /\.rgignore/], hint: 'need' },
        { file: fpEntry, where: 'FP.md', patterns: [/notes\/rejected\/?/, /\.rgignore/], hint: 'need' },
        { file: unclosedEntry, where: 'UNCLOSED.md', patterns: [/notes\/rejected\/?/, /\.rgignore/], hint: 'need' },
      ],
    })
    expect(r4Disc.some(p => p.includes('BYPASS.md'))).toBe(true)
    expect(r4Disc.some(p => p.includes('FP.md'))).toBe(false)
    expect(r4Disc.some(p => p.includes('UNCLOSED.md'))).toBe(true)

    // H1 + M1 + L1 in noteFormatProblems, noteBodyProblems, and noteOwnerProblems
    writeFixture(
      notesRoot,
      'implemented/feature/2026-12-04-html-fence.md',
      VALID_IMPLEMENTED_NOTE.replace('What.', '<!--\n```md\n-->\nTODO unbuilt\nSee `docs/nonexistent.md` and [bad](../../../_backlog/issues/y.md).'),
    )
    const r4Fmt = noteFormatProblems({ notesRoot })
    expect(r4Fmt.some(p => p.includes('2026-12-04-html-fence.md') && p.includes('TODO'))).toBe(true)
    expect(r4Fmt.some(p => p.includes('missing the required `## Consequences`'))).toBe(false)
    const r4Body = noteBodyProblems({ notesRoot, repoRoot: root })
    expect(r4Body.some(p => p.includes('docs/nonexistent.md'))).toBe(true)
    expect(r4Body.some(p => p.includes('../../../_backlog/issues/y.md'))).toBe(true)

    const unclosedOwner = writeFixture(
      root,
      'docs/unclosed-owner.md',
      'Unclosed ` tick\n```md\n<!--\n```\n` <!-- [fake](../notes/implemented/feature/2026-12-04-html-fence.md)\n',
    )
    const r4Owner = noteOwnerProblems({
      notesRoot,
      repoRoot: root,
      liveDocsFiles: [unclosedOwner],
      packageAgentsFiles: [],
      processOwnerFiles: [],
    })
    expect(r4Owner.some(p => p.includes('2026-12-04-html-fence.md'))).toBe(true)

    // H1 + M3: HTML comment with fence, mid-line shortcut ref followed by `:`, and nested image inside link (`[![alt](img)](url)`)
    const docsDir = join(root, 'docs')
    mkdirSync(docsDir, { recursive: true })
    const r4Doc = join(docsDir, 'r4-links.md')
    writeFileSync(
      r4Doc,
      [
        '<!--',
        '```md',
        'commented',
        '-->',
        '[after-comment](../_backlog/issues/x.md)',
        'See [midref]: check this.',
        '[![badge](missing-img.png)](https://example.com)',
        '[![backimg](../_backlog/issues/img.png)](https://example.com)',
        '',
        '[midref]: ../_backlog/issues/mid.md',
      ].join('\n'),
      'utf8',
    )
    const r4LinkErrs = docsLinksAndPathsProblems({
      repoRoot: root,
      markdownFiles: [{ file: r4Doc, where: 'docs/r4-links.md' }],
      docsFiles: [{ file: r4Doc, where: 'docs/r4-links.md' }],
    })
    expect(r4LinkErrs.some(p => p.includes('missing-img.png'))).toBe(true)
    const r4BackErrs = docsBacklogLinkProblems({ repoRoot: root, docsFiles: [{ file: r4Doc, where: 'docs/r4-links.md' }] })
    expect(r4BackErrs).toHaveLength(3)

    // M2 + H1 + L5: formatted slice status (`**待推进**`, `` `进行中` ``), bold `**可关闭：是**`,
    // HTML-comment-with-fence before ledger, and missing bugs sequence lines
    const bl = join(root, '_backlog')
    mkdirSync(join(bl, 'issues'), { recursive: true })
    mkdirSync(join(bl, 'bugs'), { recursive: true })
    writeFileSync(join(bl, 'issues', 'README.md'), '- [f](261204-fmt.md)\n- [b](261204-bold.md)\n', 'utf8')
    writeFileSync(
      join(bl, 'issues', '261204-fmt.md'),
      '---\nstatus: 已结\nopened: 2026-12-04\n---\n# Formatted\n\n<!--\n```md\n-->\n\n## 切片台账\n| 切片 | **状态** |\n|---|---|\n| S1 | **待推进** |\n| S2 | `进行中` |\n',
      'utf8',
    )
    writeFileSync(
      join(bl, 'issues', '261204-bold.md'),
      '---\nstatus: 待落地\nopened: 2026-12-04\n---\n# Bold closable\n\n> 立卡：2026-12-04 ｜ 状态：待落地 ｜ **可关闭：是**\n\n## 切片台账\n| 切片 | 状态 |\n|---|---|\n| S1 | 待推进 |\n',
      'utf8',
    )
    writeFileSync(join(bl, 'bugs', 'README.md'), '# Bugs (missing sequence lines)\n', 'utf8')
    const r4Bl = backlogConsistencyProblems(bl)
    expect(r4Bl.some(p => p.includes('261204-fmt.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(r4Bl.some(p => p.includes('261204-fmt.md') && p.includes('unfinished slice status "进行中"'))).toBe(true)
    expect(r4Bl.some(p => p.includes('261204-bold.md') && p.includes('must be archived out of _backlog/issues/'))).toBe(true)
    expect(r4Bl.some(p => p.includes('261204-bold.md') && p.includes('unfinished slice status "待推进"'))).toBe(true)
    expect(r4Bl.some(p => p.includes('missing "已分配到 BUG-0"'))).toBe(true)
    expect(r4Bl.some(p => p.includes('missing "Next BUG ID = 1"'))).toBe(true)

    // BUG-391: loadBucketSessions finds explicitSessionId across all buckets even when active deskDir bucket exists
    const diagRoot = mkdtempSync(join(tmpdir(), 'bug391-diag-'))
    dirs.push(diagRoot)
    const activeDesk = join(diagRoot, 'active-desk')
    const otherDesk = join(diagRoot, 'other-repo')
    const sessRoot = join(diagRoot, 'sessions')
    const activeBucket = join(sessRoot, encodeBucketDir(activeDesk))
    const otherBucket = join(sessRoot, encodeBucketDir(otherDesk))
    mkdirSync(join(activeBucket, 'sess-desk-1'), { recursive: true })
    mkdirSync(join(otherBucket, 'sess-other-2'), { recursive: true })
    writeFileSync(join(activeBucket, 'sess-desk-1', 'session.v4.jsonl'), JSON.stringify({ type: 'session', id: 'sess-desk-1', cwd: activeDesk }) + '\n', 'utf8')
    writeFileSync(join(otherBucket, 'sess-other-2', 'session.v4.jsonl'), JSON.stringify({ type: 'session', id: 'sess-other-2', cwd: otherDesk }) + '\n', 'utf8')
    const foundOther = loadBucketSessions(sessRoot, activeDesk, 'sess-other-2')
    expect(foundOther.bucketDir).toBe(otherBucket)
    expect(foundOther.sessionsById.has('sess-other-2')).toBe(true)
  })

  it('catches Round-2 QA static guardrails: !!js metadata/syntax, client/host collisions, ./client manifest parity, --dsw-* tokens, [class*=...], crypto.randomUUID, top-level await, new legacy host mocks, pub closure & empty corpus', () => {
    // 1. Empty-corpus self-guard (never let a refactored dir pass vacuously)
    expect(nonEmptyCorpusProblems('gate 02 clientSources', [])).toHaveLength(1)
    expect(nonEmptyCorpusProblems('gate 02 clientSources', ['a.ts'])).toEqual([])

    // 2. Top-level await AST guard (allows await inside functions/methods, blocks module-scope await / for-await / computed member await)
    const tlaOk = topLevelAwaitProblems({
      sources: [{
        path: 'packages/dsh-smart-assistant/src/ok.ts',
        text: "const s = 'await x';\nexport async function run() { await Promise.resolve(1) }\n",
      }],
    })
    expect(tlaOk).toEqual([])
    const tlaBad = topLevelAwaitProblems({
      sources: [{
        path: 'packages/dsh-smart-assistant/src/bad.ts',
        text: 'const v = await Promise.resolve(1)\nfor await (const x of []) {}\n',
      }],
    })
    expect(tlaBad).toHaveLength(2)

    // 3. Browser crypto.randomUUID() + new host ctx.provide mock ban
    const cryptoBad = clientAntiPatternProblems({
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/bad-uuid.tsx',
        text: "import { randomUUID } from 'node:crypto'; const id = crypto.randomUUID();\n",
      }],
    })
    expect(cryptoBad.some(p => p.includes('crypto.randomUUID()'))).toBe(true)

    const hostMockBad = privateMockRegressionProblems({
      testSources: [
        { path: 'tests/host/new-unapproved-mock.spec.ts', text: "ctx.provide('sessionController', {})\nctx.provide('schedule', {})\n" },
        { path: 'tests/host/cabinet-routes.spec.ts', text: "ctx.provide('sessionController', {})\n" },
      ],
    })
    expect(hostMockBad).toHaveLength(1)
    expect(hostMockBad[0]).toContain('new-unapproved-mock.spec.ts')

    // 4. Cordis YAML metadata !!js, broken disabled: !!js syntax, host/preset collision, headless override check & ./client parity
    const root = mkdtempSync(join(tmpdir(), 'round2-gates-'))
    dirs.push(root)
    const pkgDir = join(root, 'pkg')
    mkdirSync(join(pkgDir, 'lib'), { recursive: true })
    writeFileSync(join(pkgDir, 'lib', 'index.js'), "import './chunk.js'\nimport './secret.js'\n", 'utf8')
    const compProblems = compositionHygieneProblems({
      yamlFiles: [{
        path: 'bad.patch.yml',
        text: [
          '- id: !!js badId',
          '  disabled: !!js broken(((',
          '- id: valid-row',
          '  disabled:',
          '    nested: !!js process.platform',
        ].join('\n'),
      }],
      vendorBundleYamlFiles: [{ path: 'base/cordis.patch.yml', text: '- id: ui-plan\n- id: tool-goal\n' }],
      patchText: [
        '- id: time-context',
        '  name: "@deepseek-ai/dsh-time-context"',
        '- insert:',
        '  - id: preset-cabinet-general',
        '    config:',
        '      plugins:',
        '        - id: time-context',
        '          name: "@deepseek-ai/dsh-time-context"',
        '        - id: persona',
        '          config: { prefix: "ok" }',
        '        - id: agent-instructions',
        '          config: { maxBytes: 1 }',
        '        - id: skill-filesystem',
        '          config: { includeDefaultRoots: false }',
      ].join('\n'),
      headlessText: [
        '- id: cabinet-roster',
        '  disabled: true',
        '- id: ghost-override',
        '  config: { x: 1 }',
        '- insert:',
        '  - id: agent-preset-registry',
        '    config: { default: cabinet-general }',
        '- id: system-prompt',
        '  config: { personaPrefix: "ok" }',
        '- id: agent-instructions',
        '  config: { maxBytes: 1 }',
        '- id: skill-filesystem',
        '  config: { includeDefaultRoots: false }',
      ].join('\n'),
      packageManifest: {
        exports: { '.': './lib/index.js', './client': './lib/client/index.js' },
        files: ['lib'],
      },
      productDocText: '| `time-context` | override | test |\n',
      packageDir: pkgDir,
    })
    expect(compProblems.some(p => p.includes('!!js is not interpolated in metadata field "id"'))).toBe(true)
    expect(compProblems.some(p => p.includes('!!js expression does not parse'))).toBe(true)
    expect(compProblems.some(p => p.includes('nested !!js under disabled'))).toBe(true)
    expect(compProblems.some(p => p.includes('collides with active host-plane row'))).toBe(true)
    expect(compProblems.some(p => p.includes('ghost-override') && p.includes('does not exist in vendor/dsh bundles'))).toBe(true)
    expect(compProblems.some(p => p.includes('exports "./client" but declares no dsh.client block'))).toBe(true)

    // 5. CSS --dsw-* token reconciliation & [class*="..."] ban across TSX and CSS Modules
    const styleBad = clientStyleTokenProblems({
      vendorThemeSources: [{ path: 'vendor/ui-theme/base.css', text: 'body { --dsw-alias-bg-overlay: #fff; }\n' }],
      clientSources: [
        { path: 'packages/dsh-smart-assistant/src/client/ok.ts', text: 'const x = "var(--dsw-alias-bg-overlay)";\n' },
        { path: 'packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx', text: 'document.querySelector(\'[class*="railMark"]\');\n' },
        { path: 'packages/dsh-smart-assistant/src/client/bad.tsx', text: 'const c = "var(--dsw-bg-elevated)"; el.closest("[class*=\\"foo\\"]");\n' },
        { path: 'packages/dsh-smart-assistant/src/client/panels/bad.module.css', text: '.x { color: var(--dsw-ghost-var); }\n[class*="bar"] { display: block; }\n' },
      ],
    })
    expect(styleBad.some(p => p.includes('--dsw-bg-elevated'))).toBe(true)
    expect(styleBad.some(p => p.includes('bad.module.css') && p.includes('--dsw-ghost-var'))).toBe(true)
    expect(styleBad.some(p => p.includes('bad.module.css') && p.includes('CSS-module substring selector'))).toBe(true)
    expect(styleBad.some(p => p.includes('CSS-module substring selector'))).toBe(true)
    expect(styleBad.some(p => p.includes('ok.ts') || p.includes('brand-and-home.tsx'))).toBe(false)

    // 6. Publication closure check
    const closureBad = publishedClosureProblems({
      packageDir: pkgDir,
      packageManifest: { files: ['lib'] },
      libFiles: [{ path: 'lib/index.js', text: "import './chunk.js'\nimport '../outside/secret.js'\n" }],
      fileExists: abs => abs.endsWith('outside/secret.js'),
    })
    expect(closureBad.some(p => p.includes('missing file "lib/chunk.js"'))).toBe(true)
    expect(closureBad.some(p => p.includes('excluded from package.json files[]'))).toBe(true)
  })
})

describe('V2 TypeScript alignment guards (6 structural, consumer & language gates)', () => {
  it('languageDisciplineProblems locks ONLY the 3 permanent Class B/C groups and blocks any new non-TS files', () => {
    const repoRoot = resolve(import.meta.dirname, '..', '..')
    expect(existsSync(join(repoRoot, 'checks', 'gates', 'legacy-mjs-allowlist.json'))).toBe(false)
    expect([...PERMANENT_NON_TS_ALLOWLIST].sort()).toEqual([
      'packages/dsh-smart-assistant/bootstrap.mjs',
      'tools/dev/dev-tab-diag/client.js',
      'tools/dev/dev-tab-diag/index.js',
      'tools/dev/env.sh',
      'tools/dev/prepare.sh',
      'tools/dev/setup.sh',
      'tools/dev/start.sh',
    ])

    const clean = languageDisciplineProblems({
      files: [
        'packages/dsh-smart-assistant/bootstrap.mjs',
        'tools/dev/dev-tab-diag/client.js',
        'tools/dev/dev-tab-diag/index.js',
        'tools/dev/env.sh',
        'tools/dev/prepare.sh',
        'tools/dev/setup.sh',
        'tools/dev/start.sh',
        'packages/dsh-smart-assistant/src/core/index.ts',
        'checks/verify/run.ts',
        'vendor/dsh/ignored.mjs',
        'packages/dsh-smart-assistant/lib/index.js',
      ],
    })
    expect(clean).toEqual([])

    const dirty = languageDisciplineProblems({
      files: [
        'packages/dsh-smart-assistant/bootstrap.mjs',
        'checks/verify/new-script.mjs',
        'tools/dev/extra-helper.js',
        'probes/cdp/new-probe.mjs',
        'tests/checks/new-check.test.mjs',
        'packages/dsh-smart-assistant/src/core/shim.d.mts',
      ],
      allowlist: [
        'checks/verify/retired.mjs', // stale / missing from disk
        'tools/dev/start.sh', // permanent allowlist overlap
      ],
    })
    expect(dirty.some(p => p.includes('checks/verify/new-script.mjs') && p.includes('new non-TypeScript code file'))).toBe(true)
    expect(dirty.some(p => p.includes('tools/dev/extra-helper.js') && p.includes('new non-TypeScript code file'))).toBe(true)
    expect(dirty.some(p => p.includes('probes/cdp/new-probe.mjs') && p.includes('new non-TypeScript code file'))).toBe(true)
    expect(dirty.some(p => p.includes('tests/checks/new-check.test.mjs') && p.includes('new non-TypeScript code file'))).toBe(true)
    expect(dirty.some(p => p.includes('packages/dsh-smart-assistant/src/core/shim.d.mts') && p.includes('new non-TypeScript code file'))).toBe(true)
    expect(dirty.some(p => p.includes('checks/verify/retired.mjs') && p.includes('retired or missing'))).toBe(true)
    expect(dirty.some(p => p.includes('tools/dev/start.sh') && p.includes('permanent Class B/C set'))).toBe(true)
  })

  it('pluginEntryExtraExportProblems catches extra Node runtime exports and invalid ESM client entry exports', () => {
    const clean = pluginEntryExtraExportProblems({
      repoRoot: resolve(import.meta.dirname, '..', '..'),
      entries: [
        {
          path: 'packages/dsh-smart-assistant/src/synthetic-clean.ts',
          text: [
            "export const name = 'demo'",
            'export const inject = [] as const',
            'export type Config = { enabled: boolean }',
            'export class DemoError extends Error {}',
            'export function apply(): void {}',
          ].join('\n'),
        },
      ],
      clientEntry: {
        path: 'packages/dsh-smart-assistant/src/client/index.ts',
        text: [
          'export type ClientOnlyType = string',
          'export const inject = ["slots"] as const',
          'export function apply(): void {}',
        ].join('\n'),
      },
    })
    expect(clean).toEqual([])

    const dirty = pluginEntryExtraExportProblems({
      repoRoot: resolve(import.meta.dirname, '..', '..'),
      entries: [
        {
          path: 'packages/dsh-smart-assistant/src/synthetic-dirty.ts',
          text: [
            "export const name = 'demo'",
            'export const extraHelperConst = 123',
            'export function helperFn(): void {}',
            'export type PureTypeOnly = string',
            'export function apply(): void {}',
          ].join('\n'),
        },
      ],
      clientEntry: {
        path: 'packages/dsh-smart-assistant/src/client/index.ts',
        text: [
          'export const inject = [] as const',
          'export function helperExport() {}',
          'export default function legacyDefault() {}',
          'function clientFactory() { return { inject: [], apply() {} } }',
          'void clientFactory',
        ].join('\n'),
      },
    })
    expect(dirty.some(p => p.includes('"extraHelperConst"'))).toBe(true)
    expect(dirty.some(p => p.includes('"helperFn"'))).toBe(true)
    expect(dirty.some(p => p.includes('PureTypeOnly'))).toBe(false)
    expect(dirty.some(p => p.includes('forbids extra export "helperExport"'))).toBe(true)
    expect(dirty.some(p => p.includes('forbids export default'))).toBe(true)
    expect(dirty.some(p => p.includes('must export named apply(ctx)'))).toBe(true)
    expect(dirty.some(p => p.includes('must stay pure ESM'))).toBe(true)
    // BUG-1090: ts.createProgram over the repo can exceed 60s under shared-host load (rerun 33s).
  }, 180_000)

  it('unknownCastRatchetProblems blocks new unknown assertions and stale baseline entries', () => {
    const baselineFile = [{ path: 'tests/sample.ts', text: 'const a = (1 as unknown) as string\n' }]
    const firstViolation = unknownCastRatchetProblems({ files: baselineFile, baseline: {} })
    expect(firstViolation.length).toBe(1)
    const fpMatch = /\(([a-f0-9]{64})\)/.exec(firstViolation[0] ?? '')
    expect(fpMatch?.[1]).toBeTruthy()
    const fp = fpMatch?.[1] ?? ''

    const matchingBaseline = { 'tests/sample.ts': { [fp]: 1 } }
    expect(unknownCastRatchetProblems({ files: baselineFile, baseline: matchingBaseline })).toEqual([])

    // Adding a second cast fails
    const addedCast = unknownCastRatchetProblems({
      files: [{ path: 'tests/sample.ts', text: 'const a = (1 as unknown) as string\nconst b = <unknown>2\n' }],
      baseline: matchingBaseline,
    })
    expect(addedCast.some(p => p.includes('new cast to unknown'))).toBe(true)

    // Removing cast without pruning baseline fails
    const staleBaseline = unknownCastRatchetProblems({
      files: [{ path: 'tests/sample.ts', text: 'const a = 1\n' }],
      baseline: matchingBaseline,
    })
    expect(staleBaseline.some(p => p.includes('retired unknown cast still in checks/gates/unknown-casts.baseline.json'))).toBe(true)

    // TTL _meta enforcement when requireMeta is enabled: missing, placeholder, invalid date, expired,
    // prototype keys, and invalid comparison date fail; exact expiry day and valid _meta pass.
    const missingMeta = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: matchingBaseline,
      requireMeta: true,
      today: '2026-12-24',
    })
    expect(missingMeta.some(p => p.includes('missing or invalid _meta block'))).toBe(true)

    const expiredMeta = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2026-12-23' },
        ...matchingBaseline,
      },
      requireMeta: true,
      today: '2026-12-24',
    })
    expect(expiredMeta.some(p => p.includes('expired before 2026-12-24'))).toBe(true)

    const exactExpiryDay = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2026-12-24' },
        ...matchingBaseline,
      },
      requireMeta: true,
      today: '2026-12-24',
    })
    expect(exactExpiryDay).toEqual([])

    const badDateMeta = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: { reason: 'TBD', owner: 'N/A', approver: '无', expires: '2027-02-31' },
        ...matchingBaseline,
      },
      today: '2026-12-24',
    })
    expect(badDateMeta.some(p => p.includes('_meta.reason'))).toBe(true)
    expect(badDateMeta.some(p => p.includes('_meta.owner'))).toBe(true)
    expect(badDateMeta.some(p => p.includes('_meta.approver'))).toBe(true)
    expect(badDateMeta.some(p => p.includes('_meta.expires'))).toBe(true)

    const selfAndLongTtl = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: { reason: 'Legacy debt', owner: 'team', approver: 'self', expires: '2099-12-31' },
        ...matchingBaseline,
      },
      today: '2026-12-24',
    })
    expect(selfAndLongTtl.some(p => p.includes('_meta.approver'))).toBe(true)
    expect(selfAndLongTtl.some(p => p.includes('exceeds maximum TTL of 200 days'))).toBe(true)

    const badToday = unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2020-01-01' },
        ...matchingBaseline,
      },
      requireMeta: true,
      today: '',
    })
    expect(badToday.some(p => p.includes('invalid comparison date'))).toBe(true)

    const protoBaseline = JSON.parse(
      `{"__proto__": {"${'a'.repeat(64)}": 1}, "_meta": {"reason": "r", "owner": "o", "approver": "a", "expires": "2027-06-30"}}`,
    ) as Record<string, Record<string, number>>
    const protoProblems = unknownCastRatchetProblems({
      files: [{ path: 'a.ts', text: 'const x = 1\n' }],
      baseline: protoBaseline,
      requireMeta: true,
      today: '2026-12-24',
    })
    expect(protoProblems.some(p => p.includes('invalid entry for "__proto__"'))).toBe(true)

    // Empty baseline with requireMeta: true requires no _meta
    expect(unknownCastRatchetProblems({ files: [{ path: 'a.ts', text: 'const x = 1\n' }], baseline: {}, requireMeta: true, today: '2026-12-24' })).toEqual([])

    const approvedMeta = { reason: 'Legacy debt', owner: 'team', approver: 'arch', expires: '2027-06-30' }
    const approvedEntry = { reason: 'Legacy debt', approver: 'arch', expires: '2027-06-30' }
    const withApprovals = {
      _meta: approvedMeta,
      _approvals: { 'tests/sample.ts': { [fp]: approvedEntry } },
      ...matchingBaseline,
    }
    expect(unknownCastRatchetProblems({
      files: baselineFile,
      baseline: withApprovals,
      requireMeta: true,
      requireEntryMeta: true,
      today: '2026-12-24',
    })).toEqual([])
    expect(unknownCastRatchetProblems({
      files: baselineFile,
      baseline: { _meta: approvedMeta, ...matchingBaseline },
      requireMeta: true,
      requireEntryMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('missing or invalid _approvals'))).toBe(true)
    expect(unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: approvedMeta,
        _approvals: { 'tests/sample.ts': { [fp]: { ...approvedEntry, approver: '' } } },
        ...matchingBaseline,
      },
      requireMeta: true,
      requireEntryMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('approver must be a non-empty real value'))).toBe(true)
    expect(unknownCastRatchetProblems({
      files: baselineFile,
      baseline: {
        _meta: approvedMeta,
        _approvals: { 'tests/sample.ts': { [fp]: { ...approvedEntry, expires: '2026-01-01' } } },
        ...matchingBaseline,
      },
      requireMeta: true,
      requireEntryMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('expired on 2026-01-01'))).toBe(true)
    expect(fingerprintRatchetGrowthProblems('sample', matchingBaseline, matchingBaseline)).toEqual([])
    expect(fingerprintRatchetGrowthProblems(
      'sample',
      matchingBaseline,
      { 'tests/sample.ts': { [fp]: 2 } },
    )[0]).toContain('baseline grew')
    expect(fingerprintRatchetGrowthProblems(
      'sample',
      matchingBaseline,
      { 'tests/sample.ts': { [fp]: 0 } },
    )).toEqual([])

    // Gate 06 freshness must also have its own negative control: a missing tsconfig is stale,
    // not a silent skip. No file is written here.
    expect(pathsFreshnessProblems(join(tmpdir(), 'missing-tsconfig-for-negative-control'))).toContain('tsconfig.tsx.json is stale — run `pnpm gen-paths`')

    // All sibling ratchet gates forward requireMeta/today
    expect(rawFsImportRatchetProblems({
      sources: [{ path: 'packages/dsh-smart-assistant/src/core/x.ts', text: 'export const a = 1\n' }],
      baseline: { 'packages/dsh-smart-assistant/src/core/x.ts': { ['a'.repeat(64)]: 1 } },
      requireMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('missing or invalid _meta block'))).toBe(true)
    expect(failOpenCollapseRatchetProblems({
      sources: [{ path: 'packages/dsh-smart-assistant/src/core/x.ts', text: 'export const a = 1\n' }],
      baseline: { 'packages/dsh-smart-assistant/src/core/x.ts': { ['a'.repeat(64)]: 1 } },
      requireMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('missing or invalid _meta block'))).toBe(true)
    expect(deprecatedSuppressionProblems({
      files: [{ path: 'packages/dsh-smart-assistant/src/host/x.ts', text: 'export const a = 1\n' }],
      baseline: { 'packages/dsh-smart-assistant/src/host/x.ts': { ['a'.repeat(64)]: 1 } },
      requireMeta: true,
      today: '2026-12-24',
    }).some(p => p.includes('missing or invalid _meta block'))).toBe(true)
  })

  it('asNeverCastRatchetProblems counts real assertions only and rejects growth without laundering', () => {
    const files = [{ path: 'tests/sample.ts', text: 'const x = {} as never\n' }]
    const violation = asNeverCastRatchetProblems({ files, baseline: {} })
    expect(violation).toHaveLength(1)
    const fingerprint = /\(([a-f0-9]{64})\)/.exec(violation[0] ?? '')?.[1]
    expect(fingerprint).toBeTruthy()
    const baseline = { 'tests/sample.ts': { [fingerprint ?? '']: 1 } }
    expect(asNeverCastRatchetProblems({ files, baseline })).toEqual([])
    expect(asNeverCastRatchetProblems({
      files: [{ path: 'tests/sample.ts', text: '// as never in a comment\nconst s = "as never"\n' }],
      baseline: {},
    })).toEqual([])
    expect(asNeverCastRatchetProblems({
      files: [{ path: 'tests/sample.ts', text: 'const x = {} as never\nconst y = {} as never\n' }],
      baseline,
    }).some(p => p.includes('new `as never` escape'))).toBe(true)
    expect(asNeverCastRatchetProblems({
      files: [{ path: 'tests/sample.ts', text: 'const x = 1\n' }],
      baseline,
    }).some(p => p.includes('retired as-never cast'))).toBe(true)
  })

  it('clientAntiPatternProblems forbids as never / intersection-to-never casts in src/client/ without false positives', () => {
    const bad = clientAntiPatternProblems({
      clientSources: [
        {
          path: 'packages/dsh-smart-assistant/src/client/sample.tsx',
          text: [
            'export const a = fn as never',
            'export const b = fn as (never & object)',
            'export const c = fn as (string & never)',
            'export const d = fn as (never | never)',
          ].join('\n'),
        },
        {
          path: 'packages/dsh-smart-assistant/src/client/angle.ts',
          text: 'export const e = <never>fn\n',
        },
      ],
    })
    expect(bad.filter(p => p.includes('forbids `as never` cast'))).toHaveLength(5)

    const clean = clientAntiPatternProblems({
      clientSources: [{
        path: 'packages/dsh-smart-assistant/src/client/sample.tsx',
        text: [
          'export const a = ({} as Record<string, never>)',
          'export const b = ((() => {}) as (p: never) => void)',
          'export const c = ("ok" as string | never)',
          'export const d: () => null = () => null',
        ].join('\n'),
      }],
    })
    expect(clean).toEqual([])
  })

  it('deprecatedSuppressionProblems ratchets swallowed deprecations and prunes stale baseline entries', () => {
    // Assembled at runtime on purpose: a literal directive line in this file would be picked up by
    // gate 2's working-tree corpus and would need a baseline entry of its own — the ratchet must not
    // exempt the tests that prove it works.
    const directive = ['// oxlint-disable-next-line', 'typescript/no-deprecated', '-- upstream reader deferred'].join(' ')
    const call = 'const own: readonly string[] = session.ownEvents()'
    const fixture = (body: string) => [{ path: 'packages/dsh-smart-assistant/src/host/sample.ts', text: body }]

    const fresh = deprecatedSuppressionProblems({ files: fixture(`${directive}\n${call}\n`), baseline: {} })
    expect(fresh.length).toBe(1)
    expect(fresh[0]).toContain('src/host/sample.ts:1: new suppressed deprecated call')

    const fingerprints = deprecatedSuppressionFingerprints(fixture(`${directive}\n${call}\n`))
    expect(fingerprints.length).toBe(1)
    const fingerprint = fingerprints[0]?.fingerprint ?? ''
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/)

    const baseline = { 'packages/dsh-smart-assistant/src/host/sample.ts': { [fingerprint]: 1 } }
    expect(deprecatedSuppressionProblems({ files: fixture(`${directive}\n${call}\n`), baseline })).toEqual([])

    // Whitespace, indentation, line movement and an interposed note must not move the fingerprint:
    // only the suppressed call itself is the identity.
    expect(deprecatedSuppressionProblems({
      files: fixture(`\n\n${directive}\n// the reader stays deferred until the replacement lands\n\n    ${call}\n`),
      baseline,
    })).toEqual([])

    // A second copy in the same file is new debt even though the fingerprint repeats.
    const duplicated = deprecatedSuppressionProblems({
      files: fixture(`${directive}\n${call}\n${directive}\n${call}\n`),
      baseline,
    })
    expect(duplicated.length).toBe(1)
    expect(duplicated[0]).toContain('new suppressed deprecated call')

    // Migrating away without pruning the baseline leaves a stale allowance behind.
    const stale = deprecatedSuppressionProblems({ files: fixture('const own: readonly string[] = []\n'), baseline })
    expect(stale.some(problem => problem.includes('retired deprecated-suppression'))).toBe(true)

    // Suppressions for other rules are out of scope.
    const otherRule = ['// oxlint-disable-next-line', 'typescript/no-explicit-any', '-- unrelated'].join(' ')
    expect(deprecatedSuppressionProblems({ files: fixture(`${otherRule}\nconst anyValue = 1\n`), baseline: {} })).toEqual([])
  })

  it('clientDomainGraphProblems enforces Layer 0 contract/-only sharing and forbids chrome/ & sibling domain imports', () => {
    const clean = clientDomainGraphProblems({
      clientSources: [
        { path: 'packages/dsh-smart-assistant/src/client/contract/safe.ts', text: 'export const x = 1\n' },
        { path: 'packages/dsh-smart-assistant/src/client/board/view.ts', text: "import { x } from '../contract/safe'\nexport { x }\n" },
        { path: 'packages/dsh-smart-assistant/src/client/panel.ts', text: "import { x } from './contract/safe'\nexport { x }\n" },
        { path: 'packages/dsh-smart-assistant/src/client/index.ts', text: "import './board/view'\nimport './panels/tab'\n" },
      ],
    })
    expect(clean).toEqual([])

    const dirty = clientDomainGraphProblems({
      clientSources: [
        { path: 'packages/dsh-smart-assistant/src/client/reader/view.ts', text: "import { m } from '../panels/tab'\nimport { c } from '../chrome/legacy'\nexport { m, c }\n" },
        { path: 'packages/dsh-smart-assistant/src/client/panel.ts', text: "import { v } from './board/view'\nexport { v }\n" },
      ],
    })
    expect(dirty.some(p => p.includes('domain "reader" imports sibling domain "panels"'))).toBe(true)
    expect(dirty.some(p => p.includes('domain "reader" imports sibling domain "chrome"'))).toBe(true)
    expect(dirty.some(p => p.includes('top-level non-assembly file imports domain "board"'))).toBe(true)
  })

  it('exportJsdocProblems enforces JSDoc on restricted package exports while exempting protocol slots and ./src/* packages', () => {
    const pkgDir = mkdtempSync(join(tmpdir(), 'v2-jsdoc-gate-'))
    dirs.push(pkgDir)
    writeFixture(pkgDir, 'src/service.ts', [
      '/** Clean documented service. */',
      'export class GoodService {',
      '  /**',
      '   * Greet a caller.',
      '   * @param target - receiver',
      '   * @returns greeting text',
      '   */',
      '  greet(target: string): string { return target }',
      '}',
      'export class BadService {',
      '  undocumented(arg: string): number { return arg.length }',
      '}',
    ].join('\n'))
    writeFixture(pkgDir, 'src/index.ts', [
      "export const name = 'demo'",
      'export const inject = [] as const',
      'export type Config = { enabled: boolean }',
      'export function apply(): void {}',
      'export { BadService } from "./service.ts"',
    ].join('\n'))
    writeFixture(pkgDir, 'src/clean-index.ts', [
      "export const name = 'demo'",
      'export function apply(): void {}',
      'export { GoodService } from "./service.ts"',
    ].join('\n'))

    // Package exposing ./src/* is exempt
    expect(exportJsdocProblems({
      packageDir: pkgDir,
      packageManifest: { exports: { '.': './lib/index.js', './src/*': './src/*' } },
    })).toEqual([])

    // Restricted package without JSDoc fails on BadService & undocumented method
    const bad = exportJsdocProblems({
      packageDir: pkgDir,
      packageManifest: { exports: { '.': { types: './lib/index.d.ts', default: './lib/index.js' } } },
    })
    expect(bad.some(p => p.includes("exported class 'BadService'"))).toBe(true)
    expect(bad.some(p => p.includes("exported class method 'BadService.undocumented'"))).toBe(true)

    // Documented GoodService passes clean
    const clean = exportJsdocProblems({
      packageDir: pkgDir,
      packageManifest: { exports: { '.': { types: './lib/clean-index.d.ts', default: './lib/clean-index.js' } } },
    })
    expect(clean).toEqual([])
  })

  it('nodeNextTypesProblems detects extensionless relative .d.ts specifiers and verifies real NodeNext compilation', () => {
    const repoRoot = resolve(import.meta.dirname, '..', '..')
    const pkgRoot = mkdtempSync(join(tmpdir(), 'v2-nodenext-gate-'))
    const scratch = mkdtempSync(join(tmpdir(), 'v2-nodenext-scratch-'))
    dirs.push(pkgRoot, scratch)

    writeFixture(pkgRoot, 'package.json', JSON.stringify({
      name: 'synthetic-nodenext-pkg',
      type: 'module',
      types: './lib/index.d.ts',
      exports: { '.': { types: './lib/index.d.ts', default: './lib/index.js' } },
    }, null, 2))
    writeFixture(pkgRoot, 'lib/dep.d.ts', 'export declare const dep: number;\n')
    writeFixture(pkgRoot, 'lib/dep.js', 'export const dep = 1;\n')
    writeFixture(pkgRoot, 'lib/index.d.ts', 'export { dep } from "./dep.js";\n')
    writeFixture(pkgRoot, 'lib/index.js', 'export { dep } from "./dep.js";\n')

    // Valid NodeNext .d.ts compiles cleanly
    expect(nodeNextTypesProblems({
      repoRoot,
      packageDir: pkgRoot,
      packageManifest: {
        name: 'synthetic-nodenext-pkg',
        types: './lib/index.d.ts',
        exports: { '.': { types: './lib/index.d.ts', default: './lib/index.js' } },
      },
      libDtsFiles: [
        { path: 'lib/index.d.ts', text: 'export { dep } from "./dep.js";\n' },
      ],
      scratchDir: scratch,
      runTsc: true,
    })).toEqual([])

    // Extensionless specifier + missing declared .d.ts fail closed
    const bad = nodeNextTypesProblems({
      repoRoot,
      packageDir: pkgRoot,
      packageManifest: {
        name: 'synthetic-nodenext-pkg',
        types: './lib/index.d.ts',
        exports: {
          '.': { types: './lib/index.d.ts', default: './lib/index.js' },
          './missing': { types: './lib/missing.d.ts', default: './lib/missing.js' },
        },
      },
      libDtsFiles: [
        { path: 'lib/index.d.ts', text: 'export { dep } from "./dep";\n' },
      ],
      scratchDir: scratch,
      runTsc: false,
    })
    expect(bad.some(p => p.includes('omits extension'))).toBe(true)
    expect(bad.some(p => p.includes('missing built declaration output ./lib/missing.d.ts'))).toBe(true)

    // Real dsh-smart-assistant NodeNext consumer verification over Sentinel & Companion extension types.
    const realPkgDir = resolve(repoRoot, 'packages', 'dsh-smart-assistant')
    const realManifest = JSON.parse(readFileSync(join(realPkgDir, 'package.json'), 'utf8')) as {
      readonly name: string
      readonly types?: string
      readonly exports?: Record<string, unknown>
    }
    expect(nodeNextTypesProblems({
      repoRoot,
      packageDir: realPkgDir,
      packageManifest: realManifest,
      libDtsFiles: [
        { path: 'lib/index.d.ts', text: readFileSync(join(realPkgDir, 'lib', 'index.d.ts'), 'utf8') },
      ],
      scratchDir: scratch,
      runTsc: true,
    })).toEqual([])
  })
})

describe('verify runner --gate selection', () => {
  const makeChecks = (executed: string[]): GateCheckSpec[] => [
    { name: 'gate 01: a', run: () => { executed.push('gate 01'); return [] } },
    { name: 'gate 02: b', run: () => { executed.push('gate 02'); return [] } },
    { name: 'wiring: c', run: () => { executed.push('wiring'); return [] } },
    { name: 'gate 06: a slow one', slow: true, run: () => { executed.push('gate 06'); return ['boom'] } },
  ]

  it('runs only the requested gates, never the named meta-gate, and beats --fast', () => {
    // `pnpm probe:gates` depends on exactly this: a probe asks for one gate and must not pay for the
    // other fifteen. Explicit selection also outranks `--fast`'s slow-skip, or a probe aimed at a
    // slow gate would silently observe "skip" instead of a verdict.
    const executed: string[] = []
    const lines: string[] = []
    const code = runChecks(makeChecks(executed), line => lines.push(line), { fast: true, only: [1, 6] })
    expect(code).toBe(1)
    expect(executed).toEqual(['gate 01', 'gate 06'])
    expect(lines.join('\n')).not.toContain('gate 02')
    expect(lines.join('\n')).not.toContain('wiring')
    expect(lines.join('\n')).toContain('verify: 1 of 2 checks failed')
  })

  it('keeps full-suite semantics when no selection is given', () => {
    const executed: string[] = []
    expect(runChecks(makeChecks(executed), () => {}, { fast: false })).toBe(1)
    expect(executed).toHaveLength(4)
  })

  it('fails closed when a selection matches no gate instead of passing silently', () => {
    const executed: string[] = []
    const lines: string[] = []
    expect(runChecks(makeChecks(executed), line => lines.push(line), { only: [99] })).toBe(1)
    expect(executed).toEqual([])
    expect(lines.join('\n')).toContain('matched no gate')
  })
})

describe('client contract mirror drift guard', () => {
  // Every interface the guard knows about, so a case can vary exactly one of them.
  const NAMES = ['SidebarRightGuideEntry', 'SidebarRightTabDefinition', 'SidebarRightTabActions', 'SidebarRightTabInfo', 'CommandContribution', 'CommandUiContract', 'SessionStatus']
  const upstreamText = (overrides: Record<string, string>): string => NAMES.map((n) => {
    if (overrides[n] !== undefined) return overrides[n] ?? ''
    return `export interface ${n} { readonly id: string; readonly name: string; readonly title: () => string }\n`
  }).join('')
  const readUpstreamWith = (overrides: Record<string, string>) => (name: string): readonly string[] | undefined =>
    NAMES.includes(name) ? [upstreamText(overrides)] : undefined
  const mirrorText = (overrides: Record<string, string>): string => NAMES.map(n =>
    overrides[n] ?? `export interface ${n} { id: string; name: string; title: () => string }\n`).join('')

  it('accepts a faithful projection and rejects a member the host does not provide', () => {
    expect(contractMirrorProblems({ mirrorText: mirrorText({}), readUpstream: readUpstreamWith({}) })).toEqual([])

    const invented = 'export interface SidebarRightTabActions { id: string; name: string; title: () => string; detach: () => void }'
    const problems = contractMirrorProblems({
      mirrorText: mirrorText({ SidebarRightTabActions: invented }),
      readUpstream: readUpstreamWith({}),
    })
    expect(problems.some(p => p.includes('SidebarRightTabActions.detach') && p.includes('host does not provide'))).toBe(true)
  })

  it('rejects a mirror looser than upstream but accepts a tighter one', () => {
    // The failure this guard exists for: `openTab?:` let consumer code defend against a case the
    // host cannot produce, so the defensive branch was dead while looking load-bearing.
    const upstreamOpenTab = 'export interface SidebarRightTabActions { readonly id: string; readonly name: string; readonly title: () => string; openTab(kind: string): void }'
    const looser = 'export interface SidebarRightTabActions { id: string; name: string; title: () => string; openTab?: (kind: string) => void }'
    expect(contractMirrorProblems({
      mirrorText: mirrorText({ SidebarRightTabActions: looser }),
      readUpstream: readUpstreamWith({ SidebarRightTabActions: upstreamOpenTab }),
    }).some(p => p.includes('SidebarRightTabActions.openTab') && p.includes('marks it optional'))).toBe(true)

    // Mirror requires what upstream makes optional — a projection is allowed to be narrower.
    const upstreamOpt = 'export interface CommandUiContract { readonly id?: string; readonly name?: string; readonly title?: () => string }'
    expect(contractMirrorProblems({
      mirrorText: mirrorText({ CommandUiContract: 'export interface CommandUiContract { id: string; name: string; title: () => string }' }),
      readUpstream: readUpstreamWith({ CommandUiContract: upstreamOpt }),
    })).toEqual([])
  })

  it('fails closed when the upstream declaration or the mirrored interface is gone', () => {
    expect(contractMirrorProblems({ mirrorText: mirrorText({}), readUpstream: () => undefined })
      .some(p => p.includes('upstream declaration not found'))).toBe(true)
    expect(contractMirrorProblems({ mirrorText: 'export interface Other { a: string }', readUpstream: readUpstreamWith({}) })
      .some(p => p.includes('no longer declares SidebarRightTabActions'))).toBe(true)
  })
})

describe('dynamic vendor experimental-package release guards (gates 6a / 8 / 12)', () => {
  it('collects prefixed and non-prefixed packages from vendor/dsh/packages/experimental', () => {
    const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), '../..')
    const found = collectVendorExperimentalPackages(join(repoRoot, 'vendor', 'dsh', 'packages', 'experimental'))
    expect(found).toContain('@deepseek-ai/dsh-experimental-inspector')
    expect(found).toContain('@deepseek-ai/dsh-experimental-inspector-profile')
    expect(found).toContain('@deepseek-ai/dsh-experimental-session-inspector')
    expect(found).toContain('@deepseek-ai/dsh-experimental-client-ui-stats')
    // Non-prefixed experimental packages must also be discovered from disk (no shadow prefix list).
    // DSH 0.3.0 moved `dsh-cua` out of `packages/experimental/` (computer-use); 0.4 removed ralph.
    expect(found).not.toContain('@deepseek-ai/dsh-cua')
    expect(found).toContain('@deepseek-ai/dsh-tool-session-query')
  })

  it('gate 8 blocks experimental packages in cordis.patch.yml and headless.patch.yml (including group: true) without false-positiving on comments', () => {
    const experimentalPackages = [
      '@deepseek-ai/dsh-experimental-inspector',
      '@deepseek-ai/dsh-experimental-session-inspector',
      '@deepseek-ai/dsh-experimental-client-ui-stats',
      '@deepseek-ai/dsh-cua',
    ]
    // Comments mentioning experimental packages must NOT trigger Gate 8.
    const commentOnly = compositionHygieneProblems({
      yamlFiles: [],
      experimentalPackages,
      patchText: '# Never include @deepseek-ai/dsh-experimental-inspector or @deepseek-ai/dsh-cua here.\n- id: cabinet-host\n  name: dsh-smart-assistant\n',
      headlessText: '# Never include @deepseek-ai/dsh-experimental-client-ui-stats here.\n- id: cabinet-roster\n  disabled: true\n',
      packageManifest: { exports: {} },
      productDocText: '',
      packageDir: '/nonexistent',
    })
    expect(commentOnly.filter(p => p.includes('must not hardcode'))).toEqual([])

    // Actual YAML entries in cordis.patch.yml (nested under group: true) and headless.patch.yml go red.
    const leaked = compositionHygieneProblems({
      yamlFiles: [],
      experimentalPackages,
      patchText: [
        '- id: grp',
        '  group: true',
        '  config:',
        '    - id: experimental-inspector',
        '      name: "@deepseek-ai/dsh-experimental-inspector"',
        '    - id: cua-entry',
        '      name: "@deepseek-ai/dsh-cua"',
      ].join('\n'),
      headlessText: [
        '- id: cabinet-roster',
        '  disabled: true',
        '- insert:',
        '    - id: client-ui-stats',
        '      name: "@deepseek-ai/dsh-experimental-client-ui-stats"',
      ].join('\n'),
      packageManifest: { exports: {} },
      productDocText: '',
      packageDir: '/nonexistent',
    })
    expect(leaked.some(p => p.includes('cordis.patch.yml') && p.includes('dsh-experimental-inspector'))).toBe(true)
    expect(leaked.some(p => p.includes('cordis.patch.yml') && p.includes('dsh-cua'))).toBe(true)
    expect(leaked.some(p => p.includes('headless.patch.yml') && p.includes('dsh-experimental-client-ui-stats'))).toBe(true)
  })

  it('gate 8 rejects duplicate bare override IDs across split patches, missing bundle patch files/exports, and power-user red-line bypasses', () => {
    const tmpPkg = mkdtempSync(join(tmpdir(), 'split-patch-gate-'))
    dirs.push(tmpPkg)
    mkdirSync(join(tmpPkg, 'patches'), { recursive: true })
    writeFileSync(join(tmpPkg, 'patches', 'cabinet-core.patch.yml'), '- id: tool-working-directory\n  disabled: true\n- id: permission\n  disabled: true\n- id: message-feedback\n  disabled: true\n- id: skill-office\n  disabled: true\n- id: cua-runtime\n  disabled: true\n- id: ui-cua\n  disabled: true\n- id: desktop-product-telemetry\n  disabled: true\n- id: product-analytics\n  disabled: true\n- id: session-log-deepseek\n  disabled: true\n- id: session-environment\n  disabled: true\n- id: action-cards\n  disabled: true\n- id: client-ui-action-cards\n  disabled: true\n- id: creation-recommendations\n  disabled: true\n- id: client-ui-creation-recommendations\n  disabled: true\n- id: plugin-recommendations\n  disabled: true\n- id: client-ui-plugin-recommendations\n  disabled: true\n', 'utf8')
    writeFileSync(join(tmpPkg, 'patches', 'executive-shell.patch.yml'), '- id: ui-plugin-manager\n  disabled: true\n- id: tool-working-directory\n  disabled: true\n', 'utf8')

    const coreText = '- id: tool-working-directory\n  disabled: true\n- id: permission\n  disabled: true\n- id: message-feedback\n  disabled: true\n- id: skill-office\n  disabled: true\n- id: cua-runtime\n  disabled: true\n- id: ui-cua\n  disabled: true\n- id: desktop-product-telemetry\n  disabled: true\n- id: product-analytics\n  disabled: true\n- id: session-log-deepseek\n  disabled: true\n- id: session-environment\n  disabled: true\n- id: action-cards\n  disabled: true\n- id: client-ui-action-cards\n  disabled: true\n- id: creation-recommendations\n  disabled: true\n- id: client-ui-creation-recommendations\n  disabled: true\n- id: plugin-recommendations\n  disabled: true\n- id: client-ui-plugin-recommendations\n  disabled: true\n'
    const dupAndMissing = compositionHygieneProblems({
      yamlFiles: [],
      patchFiles: [
        { path: 'patches/cabinet-core.patch.yml', text: coreText },
        { path: 'patches/executive-shell.patch.yml', text: '- id: ui-plugin-manager\n  disabled: true\n- id: tool-working-directory\n  disabled: true\n' },
      ],
      headlessText: '- id: cabinet-roster\n  disabled: true\n',
      packageManifest: {
        dsh: { bundle: { patch: ['./patches/cabinet-core.patch.yml', './patches/executive-shell.patch.yml', './patches/missing.patch.yml'] } },
        files: ['lib'],
        exports: {},
      },
      productDocText: '| `tool-working-directory` | x | y |\n| `permission` | x | y |\n| `message-feedback` | x | y |\n| `skill-office` | x | y |\n| `cua-runtime` | x | y |\n| `ui-cua` | x | y |\n| `ui-plugin-manager` | x | y |\n',
      packageDir: tmpPkg,
    })
    expect(dupAndMissing.some(p => p.includes('duplicate bare vendor override "tool-working-directory"'))).toBe(true)
    expect(dupAndMissing.some(p => p.includes('missing.patch.yml') && p.includes('missing under'))).toBe(true)
    expect(dupAndMissing.some(p => p.includes('files[] must include bundle patch "patches/cabinet-core.patch.yml"'))).toBe(true)
    expect(dupAndMissing.some(p => p.includes('exports must expose "./patches/executive-shell.patch.yml"'))).toBe(true)

    const shellText = '- id: ui-plugin-manager\n  disabled: true\n'
    expect(powerUserOverlaySafetyProblems({
      overlayFile: { path: 'tools/dev/overlays/power-user.overlay.yml', text: '- id: ui-plugin-manager\n  disabled: false\n' },
      corePatchText: coreText,
      shellPatchText: shellText,
    })).toEqual([])

    const badOverlay = powerUserOverlaySafetyProblems({
      overlayFile: {
        path: 'tools/dev/overlays/power-user.overlay.yml',
        text: [
          '- id: permission',
          '  disabled: false',
          '- id: ui-sidebar',
          '  disabled: false',
          '- id: session-query-sqlite',
          '  disabled: false',
          '  config:',
          '    openAt: first-search',
          '- insert:',
          '  - id: rogue',
          '    name: "@deepseek-ai/dsh-tool-bash"',
        ].join('\n'),
      },
      corePatchText: coreText,
      shellPatchText: shellText,
    })
    expect(badOverlay.some(p => p.includes('core security red-line "permission"'))).toBe(true)
    expect(badOverlay.some(p => p.includes('ui-sidebar'))).toBe(true)
    expect(badOverlay.some(p => p.includes('not declared in executive-shell.patch.yml'))).toBe(true)
    expect(badOverlay.some(p => p.includes('must not declare config:'))).toBe(true)
    expect(badOverlay.some(p => p.includes('- insert:'))).toBe(true)

    // Gate 8f: Customization Atlas freshness guard (clean / missing / stale negative controls).
    expect(customizationAtlasFreshnessProblems({
      actualText: '# Atlas\nsame\n',
      expectedText: '# Atlas\nsame\n',
    })).toEqual([])
    const missingAtlas = customizationAtlasFreshnessProblems({
      actualText: undefined,
      expectedText: '# Atlas\nsame\n',
    })
    expect(missingAtlas).toHaveLength(1)
    expect(missingAtlas[0]).toContain('pnpm docs:atlas')
    const staleAtlas = customizationAtlasFreshnessProblems({
      actualText: '# Atlas\nstale\n',
      expectedText: '# Atlas\nfresh\n',
    })
    expect(staleAtlas).toHaveLength(1)
    expect(staleAtlas[0]).toContain('pnpm docs:atlas')
  })

  it('gate 6a blocks experimental packages in package.json peerDependencies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate6a-exp-'))
    dirs.push(dir)
    const pkgPath = join(dir, 'package.json')
    const upstreamPath = join(dir, 'UPSTREAM.md')
    writeFileSync(upstreamPath, '| 钉住 tag | `dsh-v0.2.2-rc.5` |\n', 'utf8')
    writeFileSync(pkgPath, JSON.stringify({
      name: 'dsh-smart-assistant',
      version: '0.3.2',
      engines: { dsh: '>=0.2.2-rc.5 <0.3.0-0', node: '>=24.9.0', pnpm: '>=10.6.0' },
      scripts: {
        typecheck: 'tsc --noEmit',
        prepack: 'node -e ""',
        prepublishOnly: 'node -e "/* workspace: optionalDependencies */"',
      },
      peerDependencies: {
        '@deepseek-ai/cordis': 'workspace:^',
        '@deepseek-ai/dsh-experimental-inspector': 'workspace:^',
        '@deepseek-ai/dsh-cua': 'workspace:^',
      },
    }), 'utf8')
    const problems = dependencyPoseProblems({
      packageJsonPath: pkgPath,
      upstreamPath,
      experimentalPackages: ['@deepseek-ai/dsh-experimental-inspector', '@deepseek-ai/dsh-cua'],
    })
    expect(problems.some(p => p.includes('peerDependencies.@deepseek-ai/dsh-experimental-inspector'))).toBe(true)
    expect(problems.some(p => p.includes('peerDependencies.@deepseek-ai/dsh-cua'))).toBe(true)
  })

  it('gate 12 blocks static, subpath, dynamic import(), and require() of experimental packages in src/ without flagging prose', () => {
    const experimentalPackages = ['@deepseek-ai/dsh-experimental-inspector', '@deepseek-ai/dsh-cua']
    const bad = selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      experimentalPackages,
      files: [{
        path: '/repo/packages/dsh-smart-assistant/src/host/leak.ts',
        text: [
          "import type { InspectorOptions } from '@deepseek-ai/dsh-experimental-inspector'",
          "import '@deepseek-ai/dsh-experimental-inspector/client'",
          "export const loader = () => import('@deepseek-ai/dsh-cua')",
          "export const req = () => require('@deepseek-ai/dsh-cua/sub')",
          'void (null as unknown as InspectorOptions)',
        ].join('\n'),
      }],
    })
    expect(bad).toHaveLength(4)
    expect(bad.every(p => p.includes('imports experimental DSH package'))).toBe(true)

    // Prose or comments mentioning an experimental package name in src/ are NOT imports.
    const clean = selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      experimentalPackages,
      files: [{
        path: '/repo/packages/dsh-smart-assistant/src/host/ok.ts',
        text: "// @deepseek-ai/dsh-experimental-inspector is dev-only\nexport const msg = '@deepseek-ai/dsh-cua is disabled'\n",
      }],
    })
    expect(clean).toEqual([])
  })
})

describe('ratchetBaselineGrowthProblems (shared Gate 2 + commit-evidence core)', () => {
  it('blocks growth across fingerprint and asset-discipline baselines while accepting shrinkage', () => {
    const prevRaw = JSON.stringify({ _approvals: {}, 'src/a.ts': { 'fp-raw-1': 1 } })
    const grownRaw = JSON.stringify({ _approvals: {}, 'src/a.ts': { 'fp-raw-1': 2 } })
    expect(ratchetBaselineGrowthProblems('checks/gates/raw-fs-imports.baseline.json', prevRaw, grownRaw).length).toBeGreaterThan(0)
    expect(ratchetBaselineGrowthProblems('checks/gates/raw-fs-imports.baseline.json', grownRaw, prevRaw)).toEqual([])

    const prevFp = JSON.stringify({ 'tests/a.spec.ts': { 'fp-1': 1 } })
    const grownFp = JSON.stringify({ 'tests/a.spec.ts': { 'fp-1': 2 } })
    expect(ratchetBaselineGrowthProblems('checks/gates/as-never-casts.baseline.json', prevFp, grownFp).length).toBeGreaterThan(0)
    expect(ratchetBaselineGrowthProblems('checks/gates/as-never-casts.baseline.json', grownFp, prevFp)).toEqual([])

    const prevAsset = JSON.stringify({ roundFiles: [], bugTitledTests: {} })
    const grownAsset = JSON.stringify({ roundFiles: ['tests/host/round9.spec.ts'], bugTitledTests: {} })
    expect(ratchetBaselineGrowthProblems('checks/test/asset-discipline.baseline.json', prevAsset, grownAsset).some(p => p.includes('round9.spec.ts'))).toBe(true)
    expect(ratchetBaselineGrowthProblems('checks/test/asset-discipline.baseline.json', prevAsset, prevAsset)).toEqual([])
  })
})
