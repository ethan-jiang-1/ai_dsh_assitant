#!/usr/bin/env node
/**
 * Explicit Cabinet Blueprint & Home Validator / Inspector / Portability CLI.
 *
 * Usage:
 *   pnpm cabinet:validate [packDir|cabinetHome]
 *   pnpm cabinet:inspect [packDir|cabinetHome] [--json]
 *   pnpm cabinet:preview-prompt <seatId> [packDir|cabinetHome] [--role bound-seat|primary-topic|matter|ephemeral] [--json]
 *   pnpm cabinet:export-seat <cabinetHome> <seatId> <outDir>
 *   pnpm cabinet:import-seat <cabinetHome> <packageDir> [--id <newSeatId>]
 *   pnpm cabinet:upgrade-preview <cabinetHome> [packDir] [--json]
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildPromptPreviewReport,
  exportSeatPackage,
  formatCabinetInspection,
  formatPackUpgradePlan,
  formatPromptPreviewReport,
  importSeatPackage,
  inspectCabinetWorkspace,
  PACK_MANIFEST_FILE,
  planPackUpgrade,
  type CabinetSessionRole,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..')
const defaultPackDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const curatedSkillsDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')
const cordisPatchPath = join(repoRoot, 'packages', 'dsh-smart-assistant', 'cordis.patch.yml')

const rawArgs = process.argv.slice(2)
const COMMANDS = new Set(['validate', 'inspect', 'preview-prompt', 'export-seat', 'import-seat', 'upgrade-preview'])
const firstArg = rawArgs[0]
const modeArg = firstArg !== undefined && COMMANDS.has(firstArg) ? firstArg : 'inspect'
const rest = firstArg !== undefined && COMMANDS.has(firstArg) ? rawArgs.slice(1) : rawArgs
const asJson = rest.includes('--json')
const strictWarnings = rest.includes('--strict')

function readFlagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  return idx >= 0 ? args[idx + 1] : undefined
}

const positional: string[] = []
for (let i = 0; i < rest.length; i += 1) {
  const arg = rest[i]
  if (arg === undefined) continue
  if (arg === '--id' || arg === '--role') {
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
  const cordisPatchText = existsSync(cordisPatchPath) ? readFileSync(cordisPatchPath, 'utf8') : undefined
  const report = buildPromptPreviewReport({
    rootDir: targetDir,
    seatId,
    ...(rawRole !== undefined ? { sessionRole: rawRole as CabinetSessionRole } : {}),
    curatedSkillsDir,
    ...(cordisPatchText !== undefined ? { cordisPatchText } : {}),
  })
  console.log(asJson ? JSON.stringify(report, null, 2) : formatPromptPreviewReport(report))
  process.exit(report.ok ? 0 : 1)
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
const report = isPack
  ? inspectCabinetWorkspace({ packDir: targetDir, curatedSkillsDir })
  : inspectCabinetWorkspace({ dataDir: targetDir, curatedSkillsDir })

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatCabinetInspection(report))
}

const failed = !report.ok || (modeArg === 'validate' && strictWarnings && report.warnings.length > 0)
if (failed) {
  process.exit(1)
}
