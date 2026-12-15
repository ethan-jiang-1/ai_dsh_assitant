import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseCordisYaml } from '../../checks/gates/shared.ts'
import {
  generatedPersonaProblems,
  PERSONA_SOURCE_REL,
  readPersonaInputs,
} from '../../tools/build/gen-personas.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

function coreGeneralPrefix(text: string): string {
  const parsed = parseCordisYaml(text)
  if (!isUnknownArray(parsed)) throw new Error('cabinet-core.patch.yml is not a sequence')
  const inserted = parsed.flatMap((operation): unknown[] =>
    isRecord(operation) && isUnknownArray(operation.insert) ? operation.insert : [])
  const preset = inserted.find(row => isRecord(row) && row.id === 'preset-cabinet-general')
  if (!isRecord(preset) || !isRecord(preset.config) || !isUnknownArray(preset.config.plugins)) {
    throw new Error('preset-cabinet-general is missing')
  }
  const persona = preset.config.plugins.find(row => isRecord(row) && row.id === 'persona')
  if (!isRecord(persona) || !isRecord(persona.config) || typeof persona.config.prefix !== 'string') {
    throw new Error('preset-cabinet-general persona prefix is missing')
  }
  return persona.config.prefix
}

function headlessPrefix(text: string): string {
  const parsed = parseCordisYaml(text)
  if (!isUnknownArray(parsed)) throw new Error('headless.patch.yml is not a sequence')
  const row = parsed.find(entry => isRecord(entry) && entry.id === 'system-prompt')
  if (!isRecord(row) || !isRecord(row.config) || typeof row.config.personaPrefix !== 'string') {
    throw new Error('headless system-prompt personaPrefix is missing')
  }
  return row.config.personaPrefix
}

describe('generated general persona', () => {
  it('keeps both generated blocks byte-fresh from the canonical source', () => {
    const inputs = readPersonaInputs(repoRoot)
    expect(generatedPersonaProblems(inputs)).toEqual([])
  })

  it('detects a drift in either generated target or the source', () => {
    const inputs = readPersonaInputs(repoRoot)
    const headlessDrift = {
      ...inputs,
      targets: inputs.targets.map(target => target.key === 'personaPrefix'
        ? { ...target, text: target.text.replace("principal's", "principal's DRIFTED") }
        : target),
    }
    expect(generatedPersonaProblems(headlessDrift).some(problem =>
      problem.includes('headless.patch.yml') && problem.includes('stale'),
    )).toBe(true)

    const sourceDrift = {
      ...inputs,
      sourceText: inputs.sourceText.replace('personal advisor', 'personal advisor!'),
    }
    const problems = generatedPersonaProblems(sourceDrift)
    expect(problems.some(problem => problem.includes('cabinet-core.patch.yml'))).toBe(true)
    expect(problems.some(problem => problem.includes('headless.patch.yml'))).toBe(true)
  })

  it('keeps the canonical source semantically mirrored in both parsed patch files', () => {
    const source = readFileSync(join(repoRoot, PERSONA_SOURCE_REL), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '')
    const coreText = readFileSync(join(repoRoot, 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml'), 'utf8')
    const headlessText = readFileSync(join(repoRoot, 'packages/dsh-smart-assistant/headless.patch.yml'), 'utf8')

    expect(coreGeneralPrefix(coreText)).toBe(source)
    expect(headlessPrefix(headlessText)).toBe(source)
  })

  it('keeps the whole-row replacement warning in both shipped install surfaces', () => {
    const phrase = '整块替换（不是深合并）'
    expect(readFileSync(join(repoRoot, 'packages/dsh-smart-assistant/README.md'), 'utf8')).toContain(phrase)
    expect(readFileSync(join(repoRoot, 'tools/release/export-dist.ts'), 'utf8')).toContain(phrase)
  })
})
