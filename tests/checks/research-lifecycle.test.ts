import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { backlogConsistencyProblems } from '../../checks/gates/docs-collab.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function makeBacklog(): string {
  const root = mkdtempSync(join(tmpdir(), 'research-lifecycle-'))
  roots.push(root)
  mkdirSync(join(root, 'issues'), { recursive: true })
  writeFileSync(join(root, 'issues', 'README.md'), '# Issues\n', 'utf8')
  return root
}

function writeResearchTopic(root: string, topic: string, consumerLine: string): void {
  mkdirSync(join(root, 'research', topic), { recursive: true })
  writeFileSync(join(root, 'research', 'README.md'), `# Research\n\n| topic |\n|---|\n| [${topic}](${topic}/README.md) |\n`, 'utf8')
  writeFileSync(
    join(root, 'research', topic, 'README.md'),
    `---\nstatus: 调研中\nopened: 2026-12-16\n---\n\n# ${topic}\n\n> 消费者：${consumerLine}\n> 产出的卡：—\n`,
    'utf8',
  )
}

describe('Gate 15 research live-consumer lifecycle', () => {
  it('rejects an active topic whose only consumer is archived', () => {
    const root = makeBacklog()
    mkdirSync(join(root, '_archive', 'settled_issues'), { recursive: true })
    writeFileSync(join(root, '_archive', 'settled_issues', 'old.md'), '# archived card\n', 'utf8')
    writeResearchTopic(root, 'stale-topic', '[old consumer](../../_archive/settled_issues/old.md)')

    const problems = backlogConsistencyProblems(root)

    expect(problems.some(problem =>
      problem.includes('stale-topic/README.md')
      && problem.includes('active research has no live consumer'),
    )).toBe(true)
  })

  it('accepts an active topic with an existing live consumer and skips archived topics', () => {
    const root = makeBacklog()
    writeFileSync(join(root, 'direction.md'), '# live direction\n', 'utf8')
    writeResearchTopic(root, 'live-topic', '[direction](../../direction.md)')
    mkdirSync(join(root, '_archive', 'research', 'archived-topic'), { recursive: true })
    writeFileSync(
      join(root, '_archive', 'research', 'archived-topic', 'README.md'),
      '---\nstatus: 已定性\nopened: 2026-12-15\n---\n\n# archived topic\n\n> 历史消费者：—\n> 产出的卡：—\n',
      'utf8',
    )

    const problems = backlogConsistencyProblems(root)

    expect(problems.some(problem =>
      problem.includes('live-topic/README.md') && problem.includes('active research has no live consumer'),
    )).toBe(false)
    expect(problems.some(problem => problem.includes('archived-topic'))).toBe(false)
  })

  it('rejects an active topic without a consumer line', () => {
    const root = makeBacklog()
    mkdirSync(join(root, 'research', 'missing-consumer'), { recursive: true })
    writeFileSync(join(root, 'research', 'README.md'), '# Research\n\n[missing](missing-consumer/README.md)\n', 'utf8')
    writeFileSync(
      join(root, 'research', 'missing-consumer', 'README.md'),
      '---\nstatus: 调研中\nopened: 2026-12-16\n---\n\n# Missing consumer\n\n> 产出的卡：—\n',
      'utf8',
    )

    const problems = backlogConsistencyProblems(root)

    expect(problems.some(problem =>
      problem.includes('missing-consumer/README.md') && problem.includes('missing `> 消费者：` line'),
    )).toBe(true)
  })
})
