/**
 * Round-4 R2 BUG-825 Gate 4 negative control: `dsh-tool-ask-user` belongs to cabinet-general
 * only, so the Gate 4 forbidden-slug table must flag it on cabinet-external / cabinet-sealed.
 */
import { describe, expect, it } from 'vitest'
import { presetIsolationProblems } from '../../checks/gates/architecture-boundary.ts'

function presetBlock(tier: string, plugins: string[]): string {
  const lines = [
    `    - id: preset-${tier}`,
    '      name: \'@deepseek-ai/dsh-agent-preset\'',
    '      config:',
    `        id: ${tier}`,
  ]
  if (plugins.length === 0) {
    lines.push('        plugins: []')
  } else {
    lines.push('        plugins:')
    for (const [index, name] of plugins.entries()) {
      lines.push(`          - id: probe-${index}`)
      lines.push(`            name: '${name}'`)
    }
  }
  return lines.join('\n')
}

function tierPatch(byTier: Record<string, string[]>): string {
  return '- insert:\n'
    + ['cabinet-general', 'cabinet-external', 'cabinet-sealed']
      .map(tier => presetBlock(tier, byTier[tier] ?? []))
      .join('\n')
    + '\n'
}

describe('Round-4 R2 Gate 4 tier forbidden slug', () => {
  it('BUG-825 Gate 4: dsh-tool-ask-user is forbidden on cabinet-external and cabinet-sealed', () => {
    const askUser = '@deepseek-ai/dsh-tool-ask-user'
    const external = presetIsolationProblems({ patchText: tierPatch({ 'cabinet-external': [askUser] }) })
    expect(external.some(p => p.includes('cabinet-external: forbidden plugin @deepseek-ai/dsh-tool-ask-user')))
      .toBe(true)

    const sealed = presetIsolationProblems({ patchText: tierPatch({ 'cabinet-sealed': [askUser] }) })
    expect(sealed.some(p => p.includes('cabinet-sealed: forbidden plugin @deepseek-ai/dsh-tool-ask-user')))
      .toBe(true)

    // cabinet-general legitimately carries tool-ask-user (presets.md matrix).
    const general = presetIsolationProblems({ patchText: tierPatch({ 'cabinet-general': [askUser] }) })
    expect(general.some(p => p.includes('dsh-tool-ask-user'))).toBe(false)

    // Control: the pre-existing schedule forbidden slug is still caught on external.
    const control = presetIsolationProblems({
      patchText: tierPatch({ 'cabinet-external': ['@deepseek-ai/dsh-tool-schedule'] }),
    })
    expect(control.some(p => p.includes('cabinet-external: forbidden plugin @deepseek-ai/dsh-tool-schedule')))
      .toBe(true)
  })
})
