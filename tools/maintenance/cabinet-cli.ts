#!/usr/bin/env node
/**
 * Explicit Cabinet Blueprint & Home Validator / Inspector / Portability CLI.
 *
 * Usage:
 *   pnpm cabinet:validate [packDir|cabinetHome]
 *   pnpm cabinet:inspect [packDir|cabinetHome] [--json]
 *   pnpm cabinet:preview-prompt <seatId> [packDir|cabinetHome] [--role bound-seat|primary-topic|matter|ephemeral] [--json]
 *   pnpm cabinet:init-pack --id <packId> [targetDir] [--name <name>] [--primary-seat <seatId>] [--force] [--json]
 *   pnpm cabinet:init-seat --id <seatId> [--pack <packDir>] [--preset <tier>] [--clearance <lvl>] [--primary] [--force] [--json]
 *   pnpm cabinet:export-seat <cabinetHome> <seatId> <outDir>
 *   pnpm cabinet:import-seat <cabinetHome> <packageDir> [--id <newSeatId>]
 *   pnpm cabinet:upgrade-preview <cabinetHome> [packDir] [--json]
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CABINET_PRESET_IDS, CLEARANCE_LEVELS, formatCabinetInspection, inspectCabinetWorkspace, PACK_MANIFEST_FILE } from '../../packages/dsh-smart-assistant/src/core/roster/index.ts'
import { buildPromptPreviewReport, exportSeatPackage, formatPackUpgradePlan, formatPromptPreviewReport, importSeatPackage, planPackUpgrade, scaffoldPackDirectory, scaffoldSeatFiles } from '../../packages/dsh-smart-assistant/src/core/cli.ts'
import type { CabinetSessionRole } from '../../packages/dsh-smart-assistant/src/core/brain/index.ts'
import type { CabinetPresetId, ClearanceLevel } from '../../packages/dsh-smart-assistant/src/core/types.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..')
const defaultPackDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const packsRootDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'packs')
const curatedSkillsDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')
const pkgDir = join(repoRoot, 'packages', 'dsh-smart-assistant')

function readBundlePatchTexts(): readonly string[] {
  const manifestPath = join(pkgDir, 'package.json')
  if (!existsSync(manifestPath)) return []
  const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dsh?: { bundle?: { patch?: string | string[] } }
  }
  const decl = parsed.dsh?.bundle?.patch
  const rels = typeof decl === 'string' ? [decl] : (Array.isArray(decl) ? decl : [])
  return rels
    .map(rel => join(pkgDir, rel))
    .filter(existsSync)
    .map(p => readFileSync(p, 'utf8'))
}

const rawArgs = process.argv.slice(2)
const COMMANDS = new Set([
  'validate',
  'inspect',
  'preview-prompt',
  'init-pack',
  'init-seat',
  'export-seat',
  'import-seat',
  'upgrade-preview',
])
const firstArg = rawArgs[0]
const modeArg = firstArg !== undefined && COMMANDS.has(firstArg) ? firstArg : 'inspect'
const rest = firstArg !== undefined && COMMANDS.has(firstArg) ? rawArgs.slice(1) : rawArgs
const asJson = rest.includes('--json')
const strictWarnings = rest.includes('--strict')

function readFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  return idx >= 0 ? args[idx + 1] : undefined
}

const VALUE_FLAGS = new Set([
  '--id',
  '--role',
  '--pack',
  '--name',
  '--preset',
  '--clearance',
  '--role-summary',
  '--primary-seat',
  '--primary-name',
  '--description',
  '--badge',
  '--color',
  '--dsh-home',
])
const positional: string[] = []
for (let i = 0; i < rest.length; i += 1) {
  const arg = rest[i]
  if (arg === undefined) continue
  if (VALUE_FLAGS.has(arg)) {
    i += 1
    continue
  }
  if (arg.startsWith('-')) continue
  positional.push(arg)
}

if (modeArg === 'preview-prompt') {
  const [seatId, dirArg] = positional
  if (seatId === undefined) {
    console.error('Usage: cabinet-cli preview-prompt <seatId> [packDir|cabinetHome] [--role bound-seat|primary-topic|matter|ephemeral] [--json]')
    process.exit(1)
  }
  const VALID_ROLES = new Set<CabinetSessionRole>(['bound-seat', 'primary-topic', 'matter', 'ephemeral'])
  const rawRole = readFlagValue(rest, '--role')
  if (rawRole !== undefined && !VALID_ROLES.has(rawRole as CabinetSessionRole)) {
    console.error(`preview-prompt failed: invalid --role "${rawRole}" (expected bound-seat, primary-topic, matter, or ephemeral)`)
    process.exit(1)
  }
  const targetDir = resolve(dirArg ?? defaultPackDir)
  const cordisPatchText = readBundlePatchTexts()
  const dshHomeArg = readFlagValue(rest, '--dsh-home')
  const previewBoundaries = dshHomeArg === undefined ? undefined : { dataDir: targetDir, dshHome: resolve(dshHomeArg) }
  const report = buildPromptPreviewReport({
    rootDir: targetDir,
    seatId,
    ...(rawRole !== undefined ? { sessionRole: rawRole as CabinetSessionRole } : {}),
    curatedSkillsDir,
    ...(cordisPatchText !== undefined ? { cordisPatchText } : {}),
    ...(previewBoundaries !== undefined ? { boundaries: previewBoundaries } : {}),
  })
  console.log(asJson ? JSON.stringify(report, null, 2) : formatPromptPreviewReport(report))
  process.exit(report.ok ? 0 : 1)
}

if (modeArg === 'init-pack') {
  const id = readFlagValue(rest, '--id') ?? positional[0]
  const dirArg = readFlagValue(rest, '--pack') ?? (readFlagValue(rest, '--id') !== undefined ? positional[0] : positional[1])
  if (id === undefined) {
    console.error(
      'Usage: cabinet-cli init-pack --id <packId> [targetDir] [--name <name>] '
      + '[--description <desc>] [--primary-seat <seatId>] [--primary-name <title>] [--force] [--json]',
    )
    process.exit(1)
  }
  const targetDir = resolve(dirArg ?? join(packsRootDir, id))
  const name = readFlagValue(rest, '--name')
  const description = readFlagValue(rest, '--description')
  const primarySeatId = readFlagValue(rest, '--primary-seat')
  const primaryDisplayName = readFlagValue(rest, '--primary-name')
  const res = scaffoldPackDirectory({
    targetDir,
    id,
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(primarySeatId !== undefined ? { primarySeatId } : {}),
    ...(primaryDisplayName !== undefined ? { primaryDisplayName } : {}),
    ...(rest.includes('--force') ? { force: true } : {}),
  })
  if (res.kind !== 'ok') {
    console.error(`init-pack failed: ${res.kind === 'corrupt' ? res.reason : res.kind}`)
    process.exit(1)
  }
  console.log(asJson
    ? JSON.stringify(res.value, null, 2)
    : `Scaffolded pack "${res.value.id}" at ${res.value.packDir} (primarySeat=${res.value.primarySeatId}, files=${String(res.value.createdFiles.length)})`)
  process.exit(0)
}

if (modeArg === 'init-seat') {
  const seatId = readFlagValue(rest, '--id') ?? positional[0]
  const packArg = readFlagValue(rest, '--pack') ?? (readFlagValue(rest, '--id') !== undefined ? positional[0] : positional[1])
  if (seatId === undefined) {
    console.error(
      'Usage: cabinet-cli init-seat --id <seatId> [--pack <packDir>] [--preset <tier>] '
      + '[--clearance <lvl>] [--name <title>] [--role-summary <text>] [--primary] [--force] [--json]',
    )
    process.exit(1)
  }
  const rawPreset = readFlagValue(rest, '--preset')
  if (rawPreset !== undefined && !CABINET_PRESET_IDS.includes(rawPreset as CabinetPresetId)) {
    console.error(`init-seat failed: invalid --preset "${rawPreset}" (expected ${CABINET_PRESET_IDS.join(', ')})`)
    process.exit(1)
  }
  const rawClearance = readFlagValue(rest, '--clearance')
  if (rawClearance !== undefined && !CLEARANCE_LEVELS.includes(rawClearance as ClearanceLevel)) {
    console.error(`init-seat failed: invalid --clearance "${rawClearance}" (expected ${CLEARANCE_LEVELS.join(', ')})`)
    process.exit(1)
  }
  const displayName = readFlagValue(rest, '--name')
  const roleSummary = readFlagValue(rest, '--role-summary')
  const badge = readFlagValue(rest, '--badge')
  const color = readFlagValue(rest, '--color')
  const res = scaffoldSeatFiles({
    packDir: resolve(packArg ?? defaultPackDir),
    id: seatId,
    ...(displayName !== undefined ? { displayName } : {}),
    ...(rawPreset !== undefined ? { preset: rawPreset as CabinetPresetId } : {}),
    ...(rawClearance !== undefined ? { clearance: rawClearance as ClearanceLevel } : {}),
    ...(roleSummary !== undefined ? { roleSummary } : {}),
    ...(badge !== undefined ? { badge } : {}),
    ...(color !== undefined ? { color } : {}),
    ...(rest.includes('--primary') ? { primary: true } : {}),
    ...(rest.includes('--force') ? { force: true } : {}),
  })
  if (res.kind !== 'ok') {
    console.error(`init-seat failed: ${res.kind === 'corrupt' ? res.reason : res.kind}`)
    process.exit(1)
  }
  console.log(asJson
    ? JSON.stringify(res.value, null, 2)
    : `Scaffolded seat "${res.value.seat.id}" (${res.value.seat.preset}/${res.value.seat.clearance}) under ${res.value.packDir} (created=${String(res.value.createdFiles.length)}, updated=${String(res.value.updatedFiles.length)})`)
  process.exit(0)
}

if (modeArg === 'export-seat') {
  const [homeArg, seatId, outDir] = positional
  if (homeArg === undefined || seatId === undefined || outDir === undefined) {
    console.error('Usage: cabinet-cli export-seat <cabinetHome> <seatId> <outDir>')
    process.exit(1)
  }
  const res = exportSeatPackage({ dataDir: resolve(homeArg), seatId, outDir: resolve(outDir) })
  if (res.kind !== 'ok') {
    console.error(`export-seat failed: ${res.kind === 'corrupt' ? res.reason : res.kind}`)
    process.exit(1)
  }
  console.log(asJson ? JSON.stringify(res.value, null, 2) : `Exported seat "${seatId}" to ${res.value.outDir} (${res.value.files.length} files, stripped: ${res.value.manifest.strippedFields.join(', ')})`)
  process.exit(0)
}

if (modeArg === 'import-seat') {
  const [homeArg, pkgArg] = positional
  if (homeArg === undefined || pkgArg === undefined) {
    console.error('Usage: cabinet-cli import-seat <cabinetHome> <packageDir> [--id <newSeatId>]')
    process.exit(1)
  }
  const newSeatId = readFlagValue(rest, '--id')
  const res = importSeatPackage({
    dataDir: resolve(homeArg),
    packageDir: resolve(pkgArg),
    ...(newSeatId !== undefined ? { newSeatId } : {}),
  })
  if (res.kind !== 'ok') {
    console.error(`import-seat failed: ${res.kind === 'corrupt' ? res.reason : res.kind}`)
    process.exit(1)
  }
  console.log(asJson ? JSON.stringify(res.value, null, 2) : `Imported seat "${res.value.seat.id}" (${res.value.seat.displayName}) into ${resolve(homeArg)} (connectedToPrimary=${String(res.value.connectedToPrimary)}, routines=${res.value.importedRoutines.length})`)
  process.exit(0)
}

if (modeArg === 'upgrade-preview') {
  const [homeArg, packArg] = positional
  if (homeArg === undefined) {
    console.error('Usage: cabinet-cli upgrade-preview <cabinetHome> [packDir] [--json]')
    process.exit(1)
  }
  const res = planPackUpgrade({
    dataDir: resolve(homeArg),
    packDir: resolve(packArg ?? defaultPackDir),
  })
  if (res.kind !== 'ok') {
    console.error(`upgrade-preview failed: ${res.kind === 'corrupt' ? res.reason : res.kind}`)
    process.exit(1)
  }
  console.log(asJson ? JSON.stringify(res.value, null, 2) : formatPackUpgradePlan(res.value))
  process.exit(0)
}

const targetDir = resolve(positional[0] ?? defaultPackDir)
const isPack = existsSync(join(targetDir, PACK_MANIFEST_FILE)) && !existsSync(join(targetDir, 'cabinet.yaml'))
// BUG-666: the <dshHome> fence is only decidable when the caller names it (the dual-home rule forbids
// inheriting an ambient DSH_HOME here), so validation accepts it explicitly and stays honest either way.
const dshHomeArg = readFlagValue(rest, '--dsh-home')
const boundaries = dshHomeArg === undefined
  ? undefined
  : { dataDir: targetDir, dshHome: resolve(dshHomeArg) }
const report = isPack
  ? inspectCabinetWorkspace({ packDir: targetDir, curatedSkillsDir })
  : inspectCabinetWorkspace({ dataDir: targetDir, curatedSkillsDir, ...(boundaries !== undefined ? { boundaries } : {}) })

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatCabinetInspection(report))
}

const failed = !report.ok || (modeArg === 'validate' && strictWarnings && report.warnings.length > 0)
if (failed) {
  process.exit(1)
}
