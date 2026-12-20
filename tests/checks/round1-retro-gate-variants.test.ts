/**
 * Round-1 retro gate variants: the same disabled / forbidden / env-read semantics through another
 * structural spelling must still be caught. Also proves the upstream preset set is classified
 * mechanically rather than by a hand-maintained exception list.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { presetIsolationProblems, sidebarPreservationProblems } from '../../checks/gates/architecture-boundary.ts'
import { collectCordisRows, upstreamPresetCoverageProblems } from '../../checks/gates/composition.ts'
import { dshHomeInheritanceProblems } from '../../checks/gates/safety-isolation.ts'
import { parseCordisYaml } from '../../checks/gates/shared.ts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const bundleRoot = join(repoRoot, 'vendor', 'dsh', 'packages', 'bundle')

function yamlFilesUnder(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // vendor bundle node_modules contains deep symlink trees; the real gate walk skips them too.
    if (entry.name === 'node_modules' || entry.isSymbolicLink()) continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...yamlFilesUnder(abs))
    else if (entry.name.endsWith('.yml')) out.push(abs)
  }
  return out
}

function upstreamPresetIds(): string[] {
  const ids = new Set<string>()
  for (const file of yamlFilesUnder(bundleRoot)) {
    const parsed = parseCordisYaml(readFileSync(file, 'utf8'))
    for (const row of collectCordisRows(parsed)) {
      if (typeof row.id === 'string' && row.id.startsWith('preset-') && row.name === '@deepseek-ai/dsh-agent-preset') ids.add(row.id)
    }
  }
  return [...ids].sort()
}

function disabledOverrideIds(): string[] {
  const text = readFileSync(join(repoRoot, 'packages', 'dsh-smart-assistant', 'patches', 'cabinet-core.patch.yml'), 'utf8')
  return collectCordisRows(parseCordisYaml(text))
    .filter(row => row.disabled === true && typeof row.id === 'string')
    .map(row => row.id as string)
}

describe('Round-1 retro gate structural variants', () => {
  it('Gate 3 sees ui-sidebar disabled behind insert + group config.plugins + !!js', () => {
    const text = `- insert:
    - id: wrapper
      name: cordis:group
      group: true
      config:
        plugins:
          - id: ui-sidebar
            disabled: !!js "true"
`
    const problems = sidebarPreservationProblems({ yamlFiles: [{ path: 'cordis.patch.yml', text }] })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('disables native ui-sidebar')
  })

  it('Gate 4 sees a forbidden sealed plugin behind a group config.plugins object', () => {
    const text = `- insert:
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins:
          - id: hidden-group
            name: cordis:group
            group: true
            config:
              plugins:
                - id: hidden-web
                  name: '@deepseek-ai/dsh-tool-web'
`
    const problems = presetIsolationProblems({ patchText: text })
    expect(problems.some(p => p.includes('cabinet-sealed: forbidden plugin @deepseek-ai/dsh-tool-web'))).toBe(true)
  })

  it('Gate 9 catches optional chaining and computed process-env reads', () => {
    for (const text of [
      'const h = process.env?.DSH_HOME\n',
      "const h = process.env?.['DSH_HOME']\n",
      "const h = process['env'].DSH_HOME\n",
      "const h = process?.['env']?.DSH_HOME\n",
    ]) {
      expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text }]), text).toHaveLength(1)
    }
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: 'const h = config.DSH_HOME\n' }])).toEqual([])
  })

  it('Gate 8 classifies every upstream agent preset; an unclassified new preset is red', () => {
    const ids = upstreamPresetIds()
    expect(ids).toContain('preset-chat')
    expect(upstreamPresetCoverageProblems(ids, disabledOverrideIds())).toEqual([])
    const problems = upstreamPresetCoverageProblems([...ids, 'preset-zzz'], disabledOverrideIds())
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('preset-zzz')
  })
})
