#!/usr/bin/env node
/**
 * Explicit Cabinet Blueprint & Home Validator / Inspector CLI.
 *
 * Usage:
 *   pnpm cabinet:validate [packDir|cabinetHome]
 *   pnpm cabinet:inspect [packDir|cabinetHome] [--json]
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  formatCabinetInspection,
  inspectCabinetWorkspace,
  PACK_MANIFEST_FILE,
} from '../../packages/cabinet-core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..')
const defaultPackDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const curatedSkillsDir = join(repoRoot, 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')

const rawArgs = process.argv.slice(2)
const modeArg = rawArgs[0] === 'validate' || rawArgs[0] === 'inspect' ? rawArgs[0] : 'inspect'
const rest = rawArgs[0] === 'validate' || rawArgs[0] === 'inspect' ? rawArgs.slice(1) : rawArgs
const asJson = rest.includes('--json')
const strictWarnings = rest.includes('--strict')
const positional = rest.filter(a => !a.startsWith('-'))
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
