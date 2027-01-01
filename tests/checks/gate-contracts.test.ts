/**
 * BUG-711 regressions: Gate 4 sees vendor rows nested in `insert`, Gate 3 rejects non-false
 * (including `!!js`) disabled values and nested rows, Gate 9 catches any identifier reading
 * process.env.DSH_HOME, and Gate 8e lists the six DSH 0.3.0 recommendation-chain red-lines.
 */
import { describe, expect, it } from 'vitest'
import { presetIsolationProblems, sidebarPreservationProblems } from '../../checks/gates/architecture-boundary.ts'
import { dshHomeInheritanceProblems } from '../../checks/gates/safety-isolation.ts'
import { CORE_SECURITY_REDLINE_OVERRIDE_IDS } from '../../checks/gates/composition.ts'

const tierPatch = `- insert:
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

describe('Round-1 S9 gate regressions', () => {
  it('Gate 4 flattens vendor insert rows before deciding whether the cwd tool exists', () => {
    const problems = presetIsolationProblems({
      patchText: tierPatch,
      vendorPatchFiles: [{
        path: 'vendor/base/cordis.patch.yml',
        text: '- insert:\n    - id: tool-working-directory\n      disabled: true\n',
      }],
    })
    expect(problems.some(p => p.includes('tool-working-directory'))).toBe(true)
  })

  it('Gate 3 rejects a js-evaluated disabled value on nested ui-sidebar rows', () => {
    expect(sidebarPreservationProblems({
      yamlFiles: [{ path: 'cordis.patch.yml', text: '- id: ui-sidebar\n  disabled: !!js "true"\n' }],
    })).toHaveLength(1)
    expect(sidebarPreservationProblems({
      yamlFiles: [{ path: 'cordis.patch.yml', text: '- insert:\n    - id: ui-sidebar\n      disabled: false\n' }],
    })).toEqual([])
    expect(sidebarPreservationProblems({
      yamlFiles: [{ path: 'cordis.patch.yml', text: '- id: ui-sidebar\n  disabled: false\n' }],
    })).toEqual([])
  })

  it('Gate 9 catches any identifier reading process.env.DSH_HOME, not just `dshHome`', () => {
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: 'const h = process.env.DSH_HOME\n' }])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: "const v = process.env['DSH_HOME']\n" }])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: 'const { DSH_HOME } = process.env\n' }])).toHaveLength(1)
    expect(dshHomeInheritanceProblems([{ path: 'tools/dev/dsh.ts', text: 'const inherited = process.env.DSH_HOME\n' }])).toEqual([])
  })

  it('Gate 8e redline list includes the recommendation-chain and 0.4 privacy/write overrides', () => {
    for (const id of [
      'action-cards', 'client-ui-action-cards', 'creation-recommendations',
      'client-ui-creation-recommendations', 'plugin-recommendations', 'client-ui-plugin-recommendations',
      'desktop-product-telemetry', 'product-analytics', 'session-log-deepseek', 'session-environment',
    ]) {
      expect(CORE_SECURITY_REDLINE_OVERRIDE_IDS).toContain(id)
    }
  })
})
