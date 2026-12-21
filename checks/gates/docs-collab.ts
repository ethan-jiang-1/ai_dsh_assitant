/**
 * V2 Group D — Lightweight Docs & Collaboration Gates (Gates 13–16):
 *  13. Current docs & entrypoint relative links and backticked repo paths exist.
 *  14. `docs/` never links back into `_backlog/`, and shipped package README never escapes package root or leaks `_backlog/`/`notes/`.
 *  15. `_backlog/` active issues/research/bugs bidirectional indexes, research live-consumer lifecycle,
 *      metadata, severity vocabulary & closure guards match disk.
 *  16. skill frontmatter & pure-English curated skills (the Agent Note half lives in `notes.ts`).
 */
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { backlogLedgerProblems } from './backlog-ledger.ts'
import {
  extractInlineCodeSpans,
  extractMarkdownLinks,
  hasUriScheme,
  parseMarkdownTables,
  stripMarkdownNonProse,
} from './markdown.ts'
import { frontmatterBlock, guardDirectExecution, read } from './shared.ts'

export interface MarkdownFileRef {
  readonly file: string
  readonly where: string
}

const REPO_PATH_RE = new RegExp(
  '^(?:AGENTS\\.md|README\\.md|CLAUDE\\.md|package\\.json|pnpm-workspace\\.yaml|'
  + 'tsconfig[^/`\\s]*\\.json|vitest\\.config\\.ts|'
  + '(?:packages|docs|notes|_backlog|tests|checks|probes|tools|snapshots|vendor|_dist|\\.agents)'
  + '/[\\p{L}\\p{N}_./-]+)(?::\\d+(?:-\\d+)?|#[^\\s`]+)?$',
  'u',
)
const CJK_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/

/**
 * Gate 13: Relative markdown links in live entry/docs files resolve, and backticked repo paths in `docs/` exist.
 */
export function docsLinksAndPathsProblems(input: {
  repoRoot: string
  markdownFiles: readonly MarkdownFileRef[]
  docsFiles: readonly MarkdownFileRef[]
}): string[] {
  const { repoRoot, markdownFiles, docsFiles } = input
  const problems: string[] = []
  for (const { file, where } of markdownFiles) {
    for (const { target } of extractMarkdownLinks(read(file))) {
      if (target === '' || hasUriScheme(target)) continue
      const resolved = resolve(dirname(file), target)
      if (!existsSync(resolved)) {
        problems.push(`${where}: broken relative link (${target})`)
      }
    }
  }
  for (const { file, where } of docsFiles) {
    for (const rawSpan of extractInlineCodeSpans(read(file))) {
      const token = rawSpan.trim()
      if (!REPO_PATH_RE.test(token)) continue
      if (/[*?<>|{}]/.test(token) || token.includes('...') || token.includes('…')) continue
      const clean = token.replace(/:(\d+)(?:-\d+)?$/, '').replace(/#.*$/, '').replace(/\/+$/, '')
      if (!existsSync(join(repoRoot, clean))) {
        problems.push(`${where}: backticked repo path \`${token}\` does not exist`)
      }
    }
  }
  return problems
}

/**
 * Gate 14: `docs/` must never link back into `_backlog/` (one-way dependency hierarchy),
 * and shipped `packages/dsh-smart-assistant/README.md` must never point into `_backlog/`,
 * repo-internal `notes/`, or link outside its package root.
 */
export function docsBacklogLinkProblems(input: {
  repoRoot: string
  docsFiles: readonly MarkdownFileRef[]
  packageReadme?: MarkdownFileRef
}): string[] {
  const { repoRoot, docsFiles, packageReadme } = input
  const problems: string[] = []
  const backlogDir = join(repoRoot, '_backlog')
  const notesDir = join(repoRoot, 'notes')
  for (const { file, where } of docsFiles) {
    for (const { target } of extractMarkdownLinks(read(file))) {
      if (target === '' || hasUriScheme(target)) continue
      const resolved = resolve(dirname(file), target)
      if (resolved === backlogDir || resolved.startsWith(`${backlogDir}${sep}`)) {
        problems.push(`${where}: links back into exploratory _backlog/ (${target})`)
      }
    }
  }
  if (packageReadme !== undefined && existsSync(packageReadme.file)) {
    const raw = read(packageReadme.file)
    const prose = stripMarkdownNonProse(raw)
    if (/_backlog\b/.test(prose)) {
      problems.push(`${packageReadme.where}: shipped package README must not point into internal _backlog/`)
    }
    let notesLeaked = /(?<![A-Za-z0-9_./:-])(?:\.\.\/)*notes\/(?:proposed|implemented|rejected|archived)\b/.test(prose)
    const pkgRoot = dirname(resolve(packageReadme.file))
    for (const { target } of extractMarkdownLinks(raw)) {
      if (target === '' || hasUriScheme(target)) continue
      const resolved = resolve(pkgRoot, target)
      if (resolved === notesDir || resolved.startsWith(`${notesDir}${sep}`)) {
        notesLeaked = true
      }
      if (resolved !== pkgRoot && !resolved.startsWith(`${pkgRoot}${sep}`)) {
        problems.push(`${packageReadme.where}: shipped package README must not link outside package root (${target})`)
      }
    }
    if (notesLeaked) {
      problems.push(
        `${packageReadme.where}: shipped package README must not point into repo-internal notes/ (consumers install the tarball without the repo tree)`,
      )
    }
  }
  return problems
}

function siblingIndexEntries(indexFile: string): { target: string; resolved: string }[] {
  const dir = dirname(indexFile)
  const entries: { target: string; resolved: string }[] = []
  for (const { target } of extractMarkdownLinks(read(indexFile))) {
    if (target === '' || hasUriScheme(target)) continue
    const resolved = resolve(dir, target)
    if (resolved.startsWith(`${dir}${sep}`)) entries.push({ target, resolved })
  }
  return entries
}

/**
 * Gate 15: `_backlog/` indexes match disk in BOTH directions, and `bugs/` cards carry the
 * metadata the state machine depends on.
 */
export function backlogConsistencyProblems(backlogRoot: string): string[] {
  const problems: string[] = []
  const ledgerCheck = backlogLedgerProblems(backlogRoot)
  problems.push(...ledgerCheck.errors)

  const issuesDir = join(backlogRoot, 'issues')
  const issuesIndex = existsSync(join(issuesDir, 'README.md')) ? read(join(issuesDir, 'README.md')) : ''
  if (existsSync(issuesDir)) {
    for (const name of readdirSync(issuesDir).sort()) {
      if (!name.endsWith('.md') || name === 'README.md') continue
      const text = read(join(issuesDir, name))
      const fm = frontmatterBlock(text)
      if (fm === undefined || !/^status:\s*\S+/m.test(fm)) {
        problems.push(`_backlog/issues/${name}: missing frontmatter status:`)
      }
      if (!issuesIndex.includes(name)) {
        problems.push(`_backlog/issues/${name}: not listed in _backlog/issues/README.md`)
      }
      const rawStatus = fm !== undefined ? (/^status:\s*([^\s#]+)/m.exec(fm)?.[1] ?? '') : ''
      const status = rawStatus.replace(/^['"]|['"]$/g, '')
      const bodyProse = stripMarkdownNonProse(text)
      const headerSection = (bodyProse.split(/\n##\s+/)[0] ?? '').replace(/[*_`~]+/g, '')
      const plainBody = bodyProse.replace(/[*_`~]+/g, '')
      const inlineClosable = /^>[^\n]*(?:^|[｜|\s])可关闭[:：]\s*是(?=$|\s|[｜|])/m.test(headerSection)
      const standaloneClosable = /^可关闭[:：]\s*是[ \t]*$/m.test(plainBody)
      const closing = /^(?:已结|已落地|叫停|archived|closed)$/.test(status) || inlineClosable || standaloneClosable
      if (closing) {
        problems.push(`_backlog/issues/${name}: marked settled/可关闭：是 and must be archived out of _backlog/issues/`)
        const ledger = /(?:^|\n)##[ \t]+切片台账[ \t]*\n([\s\S]*?)(?=\n##[ \t]+|$)/.exec(bodyProse)?.[1] ?? ''
        for (const table of parseMarkdownTables(ledger)) {
          const statusIdx = table.headers.findIndex(h => /^状态$/.test(h.replace(/[*_`~]+/g, '').trim()))
          for (const cells of table.rows) {
            const rawCell = statusIdx >= 0 ? (cells[statusIdx] ?? '') : (cells.at(-1) ?? '')
            const rowStatus = rawCell.replace(/[*_`~]+/g, '').trim()
            if (/^(?:待推进|进行中|待落地|阻塞)$/.test(rowStatus)) {
              problems.push(
                `_backlog/issues/${name}: cannot mark settled/可关闭：是 while ## 切片台账 still has unfinished slice status "${rowStatus}"`,
              )
            }
          }
        }
      }
    }
  }

  const researchDir = join(backlogRoot, 'research')
  const researchIndex = existsSync(join(researchDir, 'README.md')) ? read(join(researchDir, 'README.md')) : ''
  if (existsSync(researchDir)) {
    for (const entry of readdirSync(researchDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (!researchIndex.includes(entry.name)) {
        problems.push(`_backlog/research/${entry.name}/: not indexed in _backlog/research/README.md`)
      }
      const topicReadme = join(researchDir, entry.name, 'README.md')
      if (!existsSync(topicReadme)) continue
      const topicText = read(topicReadme)
      const consumerLine = /^>\s*消费者[:：].*$/m.exec(topicText)?.[0]
      if (consumerLine === undefined) {
        problems.push(
          `_backlog/research/${entry.name}/README.md: missing \`> 消费者：\` line — `
          + 'active research needs live consumers, or the topic must be archived',
        )
        continue
      }
      const archiveDir = join(backlogRoot, '_archive')
      const liveConsumers = extractMarkdownLinks(consumerLine)
        .map(({ target }) => target.trim())
        .filter(target => target !== '' && !hasUriScheme(target))
        .map(target => resolve(researchDir, entry.name, target))
        .filter(resolved => existsSync(resolved)
          && resolved !== archiveDir
          && !resolved.startsWith(`${archiveDir}${sep}`))
      if (liveConsumers.length === 0) {
        problems.push(
          `_backlog/research/${entry.name}/README.md: active research has no live consumer — `
          + 'move the topic to _backlog/_archive/research/ or point `> 消费者：` at an existing '
          + 'non-archived card, note, trigger or direction rule',
        )
      }
    }
  }

  for (const [label, indexFile] of [
    ['issues', join(issuesDir, 'README.md')],
    ['research', join(researchDir, 'README.md')],
    ['bugs', join(backlogRoot, 'bugs', 'README.md')],
  ] as const) {
    if (!existsSync(indexFile)) continue
    for (const { target, resolved } of siblingIndexEntries(indexFile)) {
      if (!existsSync(resolved)) {
        problems.push(`_backlog/${label}/README.md: index lists an entry that does not exist (${target})`)
      }
    }
  }

  for (const pool of ['fixed_bugs', 'settled_issues', 'research'] as const) {
    const indexFile = join(backlogRoot, '_archive', pool, 'README.md')
    if (!existsSync(indexFile)) continue
    const dir = dirname(indexFile)
    for (const { target } of extractMarkdownLinks(read(indexFile))) {
      if (target === '' || hasUriScheme(target)) continue
      if (!existsSync(resolve(dir, target))) {
        problems.push(`_backlog/_archive/${pool}/README.md: index lists an entry that does not exist (${target})`)
      }
    }
  }

  const triggersFile = join(backlogRoot, 'triggers.md')
  if (existsSync(triggersFile)) {
    for (const { target } of extractMarkdownLinks(read(triggersFile))) {
      if (target === '' || hasUriScheme(target)) continue
      if (!existsSync(resolve(backlogRoot, target))) {
        problems.push(`_backlog/triggers.md: broken relative link (${target})`)
      }
    }
  }

  problems.push(...bugCardProblems(backlogRoot, ledgerCheck.maxPrunedBugId))
  return problems
}

const BUG_SEVERITIES = new Set(['P0', 'P1', 'P2'])
const BUG_ID_RE = /^BUG-(\d+)-/

function bugCardProblems(backlogRoot: string, maxPrunedBugId = 0): string[] {
  const problems: string[] = []
  const bugsDir = join(backlogRoot, 'bugs')
  const indexFile = join(bugsDir, 'README.md')
  if (!existsSync(bugsDir)) return problems
  const bugCards = readdirSync(bugsDir).sort().filter(name => name.endsWith('.md') && name !== 'README.md')
  if (!existsSync(indexFile)) {
    if (bugCards.length > 0) {
      problems.push('_backlog/bugs/README.md: missing bugs index while active bug cards exist')
    }
    return problems
  }
  const index = read(indexFile)

  let diskMaxId = 0
  for (const dir of [bugsDir, join(backlogRoot, '_archive', 'fixed_bugs'), join(backlogRoot, '_archive', 'suspended_bugs')]) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const match = BUG_ID_RE.exec(name)
      if (match) diskMaxId = Math.max(diskMaxId, Number(match[1]))
    }
  }
  const maxId = Math.max(diskMaxId, maxPrunedBugId)
  const sourceLabel = maxPrunedBugId > diskMaxId ? 'across disk and archive ledger' : 'on disk'

  const assigned = /已分配到\s*BUG-(\d+)/.exec(index)?.[1]
  if (assigned === undefined) {
    problems.push(`_backlog/bugs/README.md: missing "已分配到 BUG-${maxId}" sequence declaration`)
  } else if (Number(assigned) !== maxId) {
    problems.push(`_backlog/bugs/README.md: 已分配到 BUG-${assigned}, but the highest id ${sourceLabel} is BUG-${maxId}`)
  }
  const declaredNext = /Next BUG ID\s*=\s*(\d+)/.exec(index)?.[1]
  if (declaredNext === undefined) {
    problems.push(`_backlog/bugs/README.md: missing "Next BUG ID = ${maxId + 1}" sequence declaration`)
  } else if (Number(declaredNext) !== maxId + 1) {
    problems.push(`_backlog/bugs/README.md: Next BUG ID = ${declaredNext}, but the highest id ${sourceLabel} is BUG-${maxId} (expected ${maxId + 1})`)
  }

  for (const name of bugCards) {
    const text = read(join(bugsDir, name))
    const fm = frontmatterBlock(text)
    if (fm === undefined) {
      problems.push(`_backlog/bugs/${name}: missing YAML frontmatter`)
      continue
    }
    for (const field of ['status', 'severity', 'opened'] as const) {
      if (!new RegExp(`^${field}:\\s*\\S+`, 'm').test(fm)) problems.push(`_backlog/bugs/${name}: missing frontmatter ${field}:`)
    }
    const rawSeverity = /^severity:\s*([^\s#]+)/m.exec(fm)?.[1]
    const severity = rawSeverity?.replace(/^['"]|['"]$/g, '')
    if (severity !== undefined && !BUG_SEVERITIES.has(severity)) {
      problems.push(`_backlog/bugs/${name}: severity ${severity} is outside the P0/P1/P2 vocabulary`)
    }
    const rawStatus = /^status:\s*([^\s#]+)/m.exec(fm)?.[1] ?? ''
    const status = rawStatus.replace(/^['"]|['"]$/g, '')
    const bodyProse = stripMarkdownNonProse(text)
    const headerSection = (bodyProse.split(/\n##\s+/)[0] ?? '').replace(/[*_`~]+/g, '')
    const plainBody = bodyProse.replace(/[*_`~]+/g, '')
    const closable = /^>[^\n]*(?:^|[｜|\s])可关闭[:：]\s*是(?=$|\s|[｜|])/m.test(headerSection) || /^可关闭[:：]\s*是[ \t]*$/m.test(plainBody)
    if (/^(?:已修|待修|archived|closed)$/.test(status) || closable) {
      problems.push(`_backlog/bugs/${name}: marked settled/可关闭：是 and must be archived out of _backlog/bugs/`)
    }
    if (!index.includes(name)) problems.push(`_backlog/bugs/${name}: not listed in _backlog/bugs/README.md`)
  }
  return problems
}

const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/

/**
 * Gate 16 (skill half): every skill folder carries matching kebab-case frontmatter and a
 * description, and model-facing curated skills stay English-only.
 */
export function skillsHomeProblems(input: {
  curatedSkillsDir: string
  devSkillsDir: string
}): string[] {
  const { curatedSkillsDir, devSkillsDir } = input
  const problems: string[] = []

  const checkSkillHome = (root: string, requireEnglish: boolean): void => {
    if (!existsSync(root)) return
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const skillFile = join(root, entry.name, 'SKILL.md')
      if (!existsSync(skillFile)) {
        problems.push(`${skillFile}: missing SKILL.md`)
        continue
      }
      const text = read(skillFile)
      const fm = frontmatterBlock(text)
      if (fm === undefined) {
        problems.push(`${skillFile}: missing YAML frontmatter`)
        continue
      }
      const name = /^name:\s*(.+)$/m.exec(fm)?.[1]?.trim().replace(/^['"]|['"]$/g, '')
      const desc = /^description:\s*(.+)$/m.exec(fm)?.[1]?.trim().replace(/^['"]|['"]$/g, '').trim()
      if (!name || !SKILL_NAME.test(name) || name !== entry.name) {
        problems.push(`${skillFile}: frontmatter name "${name ?? ''}" must be kebab-case matching folder "${entry.name}"`)
      }
      if (!desc) {
        problems.push(`${skillFile}: frontmatter description is required`)
      }
      if (requireEnglish && CJK_RE.test(text)) {
        problems.push(`${skillFile}: model-facing curated skill must be English-only (found CJK characters)`)
      }
    }
  }

  checkSkillHome(curatedSkillsDir, true)
  checkSkillHome(devSkillsDir, false)
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
