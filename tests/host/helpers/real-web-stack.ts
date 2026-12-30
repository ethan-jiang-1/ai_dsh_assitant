/**
 * Shared Rung-4 real Web-plane Cordis stack helper (zero `sessionController`,
 * `workspaceRegistry`, `sessionQuery`, or `schedule` stand-ins).
 *
 * Boots real `@deepseek-ai/dsh-api-session-controller`, `@deepseek-ai/dsh-workspace`,
 * `@deepseek-ai/dsh-session-query-sqlite`, `@deepseek-ai/dsh-schedule`, and the shipped
 * `dsh-smart-assistant` bundle patches (`cabinet-host` + `cabinet-roster`) inside an isolated
 * `runtime/tmp/vitest/` home.
 */
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { boot, bundlePatchPaths, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { installLlmReplay } from '@deepseek-ai/dsh-llm-replay'
import type {} from '../../../packages/dsh-smart-assistant/src/host/service.ts'
import type {} from '../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts'
import { buildReplaySessionJsonl, DEFAULT_REPLAY_PROVIDERS, type RealCabinetHarness } from './real-cabinet-harness.ts'

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))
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

/** Dispose all real Web stacks booted via `bootRealWebStack` and remove their temp homes. */
export async function disposeRealWebStacks(): Promise<void> {
  for (const stack of booted.splice(0)) await stack.dispose().catch(() => {})
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}

/** Boot an isolated real DSH Web-plane Cordis stack with shipped cabinet patches. */
export async function bootRealWebStack(label: string) {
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
    const replays: Array<{ dispose(): void }> = []
    let replayRunIdx = 0
    const installReplay: RealCabinetHarness['installReplay'] = ({ entries, childEntries = [], providers }) => {
      replayRunIdx += 1
      const runDir = join(home, 'replay', `run-${replayRunIdx}`)
      mkdirSync(runDir, { recursive: true })
      const overrideFile = join(runDir, 'primary.override.json')
      writeFileSync(overrideFile, JSON.stringify(entries), 'utf8')
      const childFiles = childEntries.map((calls, idx) => {
        const childPath = join(runDir, `child-${idx + 1}.jsonl`)
        writeFileSync(
          childPath,
          buildReplaySessionJsonl(calls, {
            id: `replay-child-${replayRunIdx}-${idx + 1}`,
            createdAt: 1_000 + idx,
            delegationDepth: 1,
          }),
          'utf8',
        )
        return childPath
      })
      const handle = installLlmReplay(ctx, {
        file: overrideFile,
        overrideFile,
        childFiles,
        providers: providers ?? DEFAULT_REPLAY_PROVIDERS,
      })
      replays.push(handle)
      return handle
    }
    const dispose = async () => {
      for (const replay of replays.splice(0)) {
        try { replay.dispose() } catch { /* best-effort test teardown */ }
      }
      await ctx.fiber.dispose()
    }
    booted.push({ dispose })
    return {
      ctx,
      home,
      host: ctx.cabinetHost,
      roster: ctx.cabinetRoster,
      deskDir: ctx.cabinetHost.deskDir,
      dataDir: ctx.cabinetHost.dataDir,
      installReplay,
      dispose,
    }
  } finally {
    if (savedHome === undefined) Reflect.deleteProperty(process.env, 'DSH_HOME')
    else process.env.DSH_HOME = savedHome
    if (savedAgentsHome === undefined) Reflect.deleteProperty(process.env, 'DSH_AGENTS_HOME')
    else process.env.DSH_AGENTS_HOME = savedAgentsHome
  }
}
