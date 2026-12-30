/**
 * Round-4 R2 BUG-825 Gate 4 negative control: `dsh-tool-ask-user` belongs to cabinet-general
 * only, so the Gate 4 forbidden-slug table must flag it on cabinet-external / cabinet-sealed.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetIsolationProblems } from '../../checks/gates/architecture-boundary.ts'
import { compositionHygieneProblems } from '../../checks/gates/composition.ts'
import { HEADLESS_CODING_ROWS } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { repoRoot } from '../../tools/dev/tmp.ts'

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
  it('Gate 4: dsh-tool-ask-user is forbidden on cabinet-external and cabinet-sealed', () => {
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

  it('Gate 4: dsh-command-compact, dsh-tool-jobs, dsh-tool-workflow, dsh-tool-agent-team, dsh-tool-subagent-control, and dsh-plan-mode are forbidden on all 3 tiers', () => {
    for (const slug of ['dsh-command-compact', 'dsh-tool-jobs', 'dsh-tool-workflow', 'dsh-tool-agent-team', 'dsh-tool-subagent-control', 'dsh-tool-session-control', 'dsh-plan-mode']) {
      const pkg = `@deepseek-ai/${slug}`
      for (const tier of ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const) {
        const problems = presetIsolationProblems({ patchText: tierPatch({ [tier]: [pkg] }) })
        expect(problems.some(p => p.includes(`${tier}: forbidden plugin ${pkg}`)), `${tier} must forbid ${pkg}`).toBe(true)
      }
    }
  })

  it('Gate 8: removing any HEADLESS_CODING_ROWS entry from headless.patch.yml fails Gate 8', () => {
    const pkgDir = join(repoRoot, 'packages/dsh-smart-assistant')
    const corePatch = readFileSync(join(pkgDir, 'patches/cabinet-core.patch.yml'), 'utf8')
    const execPatch = readFileSync(join(pkgDir, 'patches/executive-shell.patch.yml'), 'utf8')
    const headless = readFileSync(join(pkgDir, 'headless.patch.yml'), 'utf8')
    const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Record<string, unknown>
    const productDocText = readFileSync(join(repoRoot, 'docs/contracts/product.md'), 'utf8')
    for (const rowId of HEADLESS_CODING_ROWS) {
      const strippedHeadless = headless.replace(new RegExp(`- id: ${rowId}\\n\\s+disabled: true\\n`, 'u'), '')
      const problems = compositionHygieneProblems({
        yamlFiles: [],
        patchFiles: [
          { path: 'patches/cabinet-core.patch.yml', text: corePatch },
          { path: 'patches/executive-shell.patch.yml', text: execPatch },
        ],
        headlessText: strippedHeadless,
        packageManifest: manifest,
        productDocText,
        packageDir: pkgDir,
      })
      expect(problems.some(p => p.includes(`must disable "${rowId}"`)), `removing ${rowId} must fail Gate 8`).toBe(true)
    }
  })
})
