#!/usr/bin/env node
/**
 * Generate (or `--check` freshness of) the shared general-persona blocks in:
 *   - `packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`
 *   - `packages/dsh-smart-assistant/headless.patch.yml`
 *
 * The single editable source is `packages/dsh-smart-assistant/personas/general.md`. Both YAML
 * copies are literal scalar blocks for DSH Loader auditability; they carry begin/end markers and
 * are generated verbatim from the source. Gate 8 calls this module directly, so a hand edit to
 * either patch fails before a commit reaches CI.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PERSONA_SOURCE_REL = 'packages/dsh-smart-assistant/personas/general.md'

const PERSONA_TARGETS = [
  { relPath: 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml', key: 'prefix' },
  { relPath: 'packages/dsh-smart-assistant/headless.patch.yml', key: 'personaPrefix' },
] as const

const START_MARKER = '# BEGIN generated general persona from personas/general.md'
const END_MARKER = '# END generated general persona'

export interface PersonaTargetInput {
  readonly relPath: string
  readonly key: string
  readonly text: string
}

export interface PersonaInputs {
  readonly sourceText: string
  readonly targets: readonly PersonaTargetInput[]
}

interface GeneratedBlockLocation {
  readonly start: number
  readonly end: number
  readonly indent: string
}

function sourceContent(sourceText: string): string {
  const normalized = sourceText.replaceAll('\r\n', '\n')
  return normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized
}

function renderBlock(sourceText: string, key: string, indent: string): string {
  const content = sourceContent(sourceText)
  if (content.trim() === '') throw new Error(`${PERSONA_SOURCE_REL}: persona source is empty`)
  return [
    `${indent}${START_MARKER}`,
    `${indent}${key}: |-`,
    ...content.split('\n').map(line => (line === '' ? '' : `${indent}  ${line}`)),
    `${indent}${END_MARKER}`,
  ].join('\n')
}

function locateBlock(text: string): GeneratedBlockLocation | string {
  const lines = text.split('\n')
  const starts = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.trimStart() === START_MARKER)
  if (starts.length !== 1) {
    return starts.length === 0
      ? `generated persona start marker is missing (${START_MARKER})`
      : `generated persona start marker appears ${starts.length} times`
  }
  const start = starts[0]?.index
  if (start === undefined) return 'generated persona start marker could not be located'
  const line = lines[start] ?? ''
  const indent = line.slice(0, line.length - line.trimStart().length)
  const end = lines.findIndex((candidate, index) => index > start && candidate === `${indent}${END_MARKER}`)
  if (end === -1) return `generated persona end marker is missing (${indent}${END_MARKER})`
  return { start, end, indent }
}

/**
 * Pure freshness check for the generated persona blocks.
 * @param inputs - Source text and target file texts.
 * @returns Empty when both generated blocks equal the source; otherwise actionable problems.
 */
export function generatedPersonaProblems(inputs: PersonaInputs): string[] {
  if (sourceContent(inputs.sourceText).trim() === '') {
    return [`${PERSONA_SOURCE_REL}: persona source is empty`]
  }
  const problems: string[] = []
  for (const target of inputs.targets) {
    const location = locateBlock(target.text)
    if (typeof location === 'string') {
      problems.push(`${target.relPath}: ${location} — restore the generated-persona markers or rerun \`pnpm gen-personas\``)
      continue
    }
    const lines = target.text.split('\n')
    const actual = lines.slice(location.start, location.end + 1).join('\n')
    const expected = renderBlock(inputs.sourceText, target.key, location.indent)
    if (actual !== expected) {
      problems.push(
        `${target.relPath}: generated persona block is stale versus ${PERSONA_SOURCE_REL} — run \`pnpm gen-personas\``,
      )
    }
  }
  return problems
}

/** Read the canonical source and both generated targets from a repository root. */
export function readPersonaInputs(repoRoot: string): PersonaInputs {
  const sourcePath = join(repoRoot, PERSONA_SOURCE_REL)
  if (!existsSync(sourcePath)) throw new Error(`persona source missing: ${PERSONA_SOURCE_REL}`)
  return {
    sourceText: readFileSync(sourcePath, 'utf8'),
    targets: PERSONA_TARGETS.map((target) => {
      const path = join(repoRoot, target.relPath)
      if (!existsSync(path)) throw new Error(`persona target missing: ${target.relPath}`)
      return { ...target, text: readFileSync(path, 'utf8') }
    }),
  }
}

/** Rewrite both targets from the canonical source. Returns changed repository-relative paths. */
export function writePersonaTargets(repoRoot: string): string[] {
  const inputs = readPersonaInputs(repoRoot)
  const changed: string[] = []
  for (const target of inputs.targets) {
    const location = locateBlock(target.text)
    if (typeof location === 'string') {
      throw new Error(`${target.relPath}: ${location}`)
    }
    const lines = target.text.split('\n')
    const replacement = renderBlock(inputs.sourceText, target.key, location.indent).split('\n')
    const next = [...lines.slice(0, location.start), ...replacement, ...lines.slice(location.end + 1)].join('\n')
    if (next !== target.text) {
      writeFileSync(join(repoRoot, target.relPath), next, 'utf8')
      changed.push(target.relPath)
    }
  }
  return changed
}

function main(): void {
  const args = process.argv.slice(2)
  const check = args.includes('--check')
  const unknown = args.filter(arg => arg !== '--check')
  if (unknown.length > 0) {
    console.error(`gen-personas: unknown argument(s): ${unknown.join(' ')}\nusage: node tools/build/gen-personas.ts [--check]`)
    process.exit(2)
  }
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  if (check) {
    const problems = generatedPersonaProblems(readPersonaInputs(repoRoot))
    for (const problem of problems) console.error(`FAIL ${problem}`)
    if (problems.length > 0) process.exit(1)
    console.log(`ok   generated persona blocks match ${PERSONA_SOURCE_REL}`)
    return
  }
  const changed = writePersonaTargets(repoRoot)
  if (changed.length === 0) console.log('ok   generated persona blocks already up to date')
  else console.log(`wrote ${changed.join(', ')} from ${PERSONA_SOURCE_REL}`)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
