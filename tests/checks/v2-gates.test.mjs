/**
 * Negative-control (prove-it-red) tests for the 16 V2 mechanical gates.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  corePurityAndSeatHardcodingProblems,
  dshCrossVersionGuardrailProblems,
  sidebarPreservationProblems,
  presetIsolationProblems,
  tagVersionProblems,
  compositionHygieneProblems,
  selfContainmentProblems,
  dshHomeInheritanceProblems,
  scratchPathProblems,
  docsBacklogLinkProblems,
  notesAndSkillsProblems,
} from '../../checks/verify/verify-checks.mjs'

const dirs = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('V2 Group A gates (1–4): architecture boundaries', () => {
  it('gate 1 catches @deepseek-ai/* in cabinet-core and hardcoded showcase seat IDs while allowing criterion IDs', () => {
    const problems = corePurityAndSeatHardcodingProblems({
      corePkgText: JSON.stringify({ name: 'cabinet-core', dependencies: { '@deepseek-ai/cordis': '^1.0.0' } }),
      coreSources: [{ path: 'packages/cabinet-core/src/bad.ts', text: "import { Context } from '@deepseek-ai/cordis'\n" }],
      runtimeSources: [
        { path: 'packages/cabinet-core/src/ok.ts', text: "export const ID = 'research-synthesis'\n" },
        { path: 'packages/dsh-smart-assistant/src/bad.ts', text: "const seat = 'chief'; const f = 'finance'\n" },
      ],
    })
    expect(problems.some(p => p.includes('forbidden dependencies.@deepseek-ai/cordis'))).toBe(true)
    expect(problems.some(p => p.includes('imports @deepseek-ai/*'))).toBe(true)
    expect(problems.some(p => p.includes("'chief'") && p.includes("'finance'"))).toBe(true)
    expect(problems.some(p => p.includes('ok.ts'))).toBe(false)
  })

  it('gate 2 catches roots(), resume(), settings.register(), session JSONL writes, and non-ContextFormed MessageSourceMap', () => {
    const problems = dshCrossVersionGuardrailProblems({
      sources: [{
        path: 'packages/dsh-smart-assistant/src/bad.ts',
        text: [
          'ctx.agents.roots()',
          'ctx.agents.resume(id)',
          'ctx.settings.register({})',
          'writeFileSync("session.v4.jsonl", "{}")',
          'interface MessageSourceMap { cabinet: { from: string } }',
        ].join('\n'),
      }],
    })
    expect(problems).toHaveLength(5)
  })

  it('gate 3 forbids disabling native ui-sidebar', () => {
    const problems = sidebarPreservationProblems({
      yamlFiles: [{ path: 'cordis.patch.yml', text: '- id: ui-sidebar\n  disabled: true\n' }],
    })
    expect(problems).toHaveLength(1)
  })

  it('gate 4 enforces global tool-working-directory disablement and three-tier isolation', () => {
    const badPatch = `
- insert:
    - id: preset-cabinet-general
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-general
        plugins:
          - id: sub
            name: '@deepseek-ai/dsh-tool-subagent'
            config:
              agentPreset: standard
    - id: preset-cabinet-external
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-external
        plugins:
          - id: bad-bash
            name: '@deepseek-ai/dsh-tool-bash'
    - id: preset-cabinet-sealed
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: cabinet-sealed
        plugins:
          - id: bad-web
            name: '@deepseek-ai/dsh-tool-web'
`
    const problems = presetIsolationProblems({ patchText: badPatch })
    expect(problems.some(p => p.includes('tool-working-directory'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-external') && p.includes('dsh-tool-bash'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-sealed') && p.includes('dsh-tool-web'))).toBe(true)
    expect(problems.some(p => p.includes('agentPreset'))).toBe(true)
  })
})

describe('V2 Group B–D gates (5, 8, 9, 10, 12, 14, 16)', () => {
  it('gate 5 exempts archive/* tags while still flagging mismatched semver release tags', () => {
    const problems = tagVersionProblems({
      tags: [
        { name: 'archive/v1-pre-cabinet-pivot', version: '0.1.13' },
        { name: '0.1.12', version: '0.1.12' },
        { name: '0.2.0', version: '0.1.13' },
      ],
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('tag 0.2.0')
  })

  it('gate 8 catches non-closure experimental packages and missing headless cabinet-roster disablement', () => {
    const problems = compositionHygieneProblems({
      yamlFiles: [],
      patchText: '- id: foo\n  name: "@deepseek-ai/dsh-tool-session-query"\n',
      headlessText: '- id: other\n  disabled: true\n',
      packageManifest: { exports: {} },
      productDocText: '',
      packageDir: '/nonexistent',
    })
    expect(problems.some(p => p.includes('dsh-tool-session-query'))).toBe(true)
    expect(problems.some(p => p.includes('cabinet-roster'))).toBe(true)
  })

  it('gates 9, 10, 12, 14, and 16 catch DSH_HOME fallback, os.tmpdir, lib cabinet-core leaks, _backlog links, and CJK in skills', () => {
    expect(dshHomeInheritanceProblems([{ path: 'tools/x.mjs', text: 'const h = process.env.DSH_HOME || homedir()' }])).toHaveLength(1)
    expect(scratchPathProblems([{ path: 'tools/x.mjs', text: 'const d = tmpdir()' }])).toHaveLength(1)
    expect(selfContainmentProblems({
      repoRoot: '/repo',
      packageDir: '/repo/packages/dsh-smart-assistant',
      files: [],
      libFiles: [{ path: '/repo/packages/dsh-smart-assistant/lib/index.d.ts', text: "export * from 'cabinet-core'\n" }],
    })).toHaveLength(1)

    const root = mkdtempSync(join(tmpdir(), 'v2-gates-'))
    dirs.push(root)
    const docFile = join(root, 'doc.md')
    writeFileSync(docFile, 'See [bad](../_backlog/issues/x.md)\n', 'utf8')
    expect(docsBacklogLinkProblems([{ file: docFile, where: 'docs/x.md' }])).toHaveLength(1)

    const skillsDir = join(root, 'skills')
    mkdirSync(join(skillsDir, 'demo-skill'), { recursive: true })
    writeFileSync(join(skillsDir, 'demo-skill', 'SKILL.md'), '---\nname: demo-skill\ndescription: demo\n---\n包含中文\n', 'utf8')
    const skillProblems = notesAndSkillsProblems({ notesRoot: join(root, 'notes'), curatedSkillsDir: skillsDir, devSkillsDir: join(root, 'dev-skills') })
    expect(skillProblems.some(p => p.includes('English-only'))).toBe(true)
  })
})
