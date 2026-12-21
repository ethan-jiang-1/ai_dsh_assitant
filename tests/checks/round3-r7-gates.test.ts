/**
 * Round-3 remediation (R7) — Gate 4 must cover cabinet-general's physical matrix and Gate 13
 * must see the only tracked non-ASCII repo path (BUG-770, BUG-771).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { presetIsolationProblems } from '../../checks/gates/architecture-boundary.ts'
import { docsLinksAndPathsProblems } from '../../checks/gates/docs-collab.ts'

const tempDirs: string[] = []
afterEach(() => { for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function preset(id: string, plugins: string): string {
  return [
    '- insert:',
    `    - id: preset-${id}`,
    '      name: \'@deepseek-ai/dsh-agent-preset\'',
    '      config:',
    `        id: ${id}`,
    '        plugins:',
    plugins,
  ].join('\n')
}

describe('Round-3 R7: gate coverage', () => {
  it('BUG-770 Gate 4 flags a forbidden plugin in cabinet-general', () => {
    const text = [
      preset('cabinet-general', ['          - id: tool-bash', '            name: \'@deepseek-ai/dsh-tool-bash\''].join('\n')),
      preset('cabinet-external', ['          - id: tool-web', '            name: \'@deepseek-ai/dsh-tool-web\''].join('\n')),
      preset('cabinet-sealed', ['          - id: tool-fs', '            name: \'@deepseek-ai/dsh-tool-fs\''].join('\n')),
    ].join('\n')
    const problems = presetIsolationProblems({ patchFiles: [{ path: 'synthetic.patch.yml', text }] })
    expect(problems.some(p => p.includes('cabinet-general: forbidden plugin @deepseek-ai/dsh-tool-bash'))).toBe(true)
  })

  it('BUG-771 Gate 13 sees the CJK tracked path _dist/安装手册.md', () => {
    const root = mkdtempSync(join(tmpdir(), 'cabinet-r7-gate13-'))
    tempDirs.push(root)
    mkdirSync(join(root, '_dist'), { recursive: true })
    const docs = join(root, 'docs.md')
    writeFileSync(docs, '见 `_dist/安装手册.md`。\n', 'utf8')
    const missing = docsLinksAndPathsProblems({ repoRoot: root, markdownFiles: [], docsFiles: [{ file: docs, where: 'docs.md' }] })
    expect(missing.some(p => p.includes('_dist/安装手册.md'))).toBe(true)
    writeFileSync(join(root, '_dist', '安装手册.md'), '# manual\n', 'utf8')
    expect(docsLinksAndPathsProblems({ repoRoot: root, markdownFiles: [], docsFiles: [{ file: docs, where: 'docs.md' }] })).toEqual([])
  })
})
