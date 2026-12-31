/**
 * Approval-free startup invariant (issue 261231-startup-approval-guard): the restart request must
 * reach the dev-startup skill, and that skill must name the approval trap before a diagnostic
 * call to `plugin_manager` can put a danger-full-access card in front of the user.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

function read(...parts: readonly string[]): string {
  return readFileSync(join(repoRoot, ...parts), 'utf8')
}

function startupGuidanceProblems(skill: string, agents: string): string[] {
  const problems: string[] = []
  if (/^disable-model-invocation:\s*true\b/m.test(skill)) {
    problems.push('dev-startup is hidden from model invocation; a restart request cannot reach it')
  }
  for (const token of ['plugin_manager', 'list_plugins', 'danger-full-access', 'pluginInventory']) {
    if (!skill.includes(token)) problems.push(`dev-startup no longer names ${token}`)
  }
  if (!agents.includes('.agents/skills/dev-startup/SKILL.md')) {
    problems.push('AGENTS.md no longer points at the dev-startup skill')
  }
  return problems
}

describe('approval-free startup guidance', () => {
  const skill = read('.agents', 'skills', 'dev-startup', 'SKILL.md')
  const agents = read('AGENTS.md')

  it('keeps the dev-startup skill model-visible and warns that plugin_manager is approval-gated', () => {
    expect(startupGuidanceProblems(skill, agents)).toEqual([])
  })

  it('goes red on the pre-fix text (hidden skill, no warning)', () => {
    const hidden = '---\nname: dev-startup\ndescription: start\ndisable-model-invocation: true\n---\n# Start\nRun pnpm start.\n'
    const problems = startupGuidanceProblems(hidden, agents)
    expect(problems).toContainEqual(expect.stringContaining('hidden from model invocation'))
    expect(problems).toContainEqual(expect.stringContaining('plugin_manager'))
  })
})
