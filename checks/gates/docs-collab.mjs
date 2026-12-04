/**
 * V2 Group D — Lightweight Docs & Collaboration Gates (Gates 13–16):
 *  13. Current docs relative links & backticked repo paths exist.
 *  14. `docs/` never links back into exploratory `_backlog/`.
 *  15. `_backlog/` active issue cards & research topics match their README indexes.
 *  16. skill frontmatter & pure-English curated skills (the Agent Note half lives in `notes.mjs`).
 */
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { frontmatterBlock, guardDirectExecution, read } from './shared.mjs'

const LINK_RE = /\[[^\]]*\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g
const REPO_PREFIX = /^(?:AGENTS\.md|README\.md|CLAUDE\.md|package\.json|pnpm-workspace\.yaml|tsconfig[^/`\s]*\.json|vitest\.config\.ts|(?:packages|docs|notes|_backlog|tests|checks|probes|tools|snapshots|vendor|_dist|\.agents)\/[A-Za-z0-9_./-]+)/
const CJK_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/

/**
 * Gate 13: Relative markdown links in live entry/docs files resolve, and backticked repo paths in `docs/` exist.
 * @param {{ repoRoot: string, markdownFiles: Array<{ file: string, where: string }>, docsFiles: Array<{ file: string, where: string }> }} input
 * @returns {string[]}
 */
export function docsLinksAndPathsProblems({ repoRoot, markdownFiles, docsFiles }) {
  const problems = []
  for (const { file, where } of markdownFiles) {
    const text = read(file)
    // Strip fenced code blocks before scanning links
    const prose = text.replace(/```[\s\S]*?```/g, '')
    for (const match of prose.matchAll(LINK_RE)) {
      const target = match[1]
      if (!target || /^(?:https?:|mailto:|file:|#)/.test(target)) continue
      const resolved = resolve(dirname(file), target)
      if (!existsSync(resolved)) {
        problems.push(`${where}: broken relative link (${target})`)
      }
    }
  }
  for (const { file, where } of docsFiles) {
    const text = read(file).replace(/```[\s\S]*?```/g, '')
    for (const match of text.matchAll(/`([^`\n]+)`/g)) {
      const token = match[1]?.trim() ?? ''
      if (!REPO_PREFIX.test(token)) continue
      if (/[*?<>|{}]/.test(token) || token.includes('...')) continue
      // A backticked path may carry a position: `path:24`, `path:24-30` or `path#L24`. Those are
      // citations of the file, not different files — probe the path, quote the whole token (BUG-122).
      const clean = token.replace(/:(\d+)(?:-\d+)?$/, '').replace(/#.*$/, '').replace(/\/+$/, '')
      if (!existsSync(join(repoRoot, clean))) {
        problems.push(`${where}: backticked repo path \`${token}\` does not exist`)
      }
    }
  }
  return problems
}

/**
 * Gate 14: `docs/` must never link back into `_backlog/` (one-way dependency hierarchy).
 *
 * Judge the RESOLVED target, not the literal text: a link to the directory itself
 * (`../_backlog`, no trailing slash) is the same violation as `../_backlog/`, and a literal
 * substring test lets it through (BUG-119).
 * @param {{ repoRoot: string, docsFiles: Array<{ file: string, where: string }>, packageReadme?: { file: string, where: string } }} input
 * @returns {string[]}
 */
export function docsBacklogLinkProblems({ repoRoot, docsFiles, packageReadme }) {
  const problems = []
  const backlogDir = join(repoRoot, '_backlog')
  for (const { file, where } of docsFiles) {
    const prose = read(file).replace(/```[\s\S]*?```/g, '')
    for (const match of prose.matchAll(LINK_RE)) {
      const target = match[1] ?? ''
      if (!target || /^(?:https?:|mailto:|file:|#)/.test(target)) continue
      const resolved = resolve(dirname(file), target)
      if (resolved === backlogDir || resolved.startsWith(`${backlogDir}${sep}`)) {
        problems.push(`${where}: links back into exploratory _backlog/ (${target})`)
      }
    }
  }
  if (packageReadme !== undefined && existsSync(packageReadme.file)) {
    const prose = read(packageReadme.file).replace(/```[\s\S]*?```/g, '')
    if (/_backlog\b/.test(prose)) {
      problems.push(`${packageReadme.where}: shipped package README must not point into internal _backlog/`)
    }
    if (/(?:\.\.\/)*notes\/(?:proposed|implemented|rejected|archived)\b|\]\([^)\s]*notes\//.test(prose)) {
      problems.push(`${packageReadme.where}: shipped package README must not point into repo-internal notes/ (consumers install the tarball without the repo tree)`)
    }
    const pkgRoot = dirname(resolve(packageReadme.file))
    for (const match of prose.matchAll(LINK_RE)) {
      const target = match[1] ?? ''
      if (!target || /^(?:https?:|mailto:|file:|#)/.test(target)) continue
      const resolved = resolve(pkgRoot, target)
      if (resolved !== pkgRoot && !resolved.startsWith(`${pkgRoot}${sep}`)) {
        problems.push(`${packageReadme.where}: shipped package README must not link outside package root (${target})`)
      }
    }
  }
  return problems
}

/**
 * Links an index README points at with a sibling entry — the direction the index owns.
 * Only targets that resolve into the index's own directory are returned, so a legitimate
 * pointer to `../README.md` or `../_archive/…` never becomes a false positive.
 * @param {string} indexFile
 * @returns {Array<{ target: string, resolved: string }>}
 */
function siblingIndexEntries(indexFile) {
  const dir = dirname(indexFile)
  const prose = read(indexFile).replace(/```[\s\S]*?```/g, '')
  const entries = []
  for (const match of prose.matchAll(LINK_RE)) {
    const target = match[1] ?? ''
    if (!target || /^(?:https?:|mailto:|file:|#)/.test(target)) continue
    const resolved = resolve(dir, target)
    if (dirname(resolved) === dir) entries.push({ target, resolved })
  }
  return entries
}

/**
 * Gate 15: `_backlog/` indexes match disk in BOTH directions, and `bugs/` cards carry the
 * metadata the state machine depends on.
 *
 * One direction (card exists → listed) let a renamed or deleted card leave a permanent phantom
 * row while every gate stayed green; `bugs/` had no gate at all (BUG-124). The index is the only
 * entry point for "what to do next", so it has to be checkable from both sides.
 * @param {string} backlogRoot
 * @returns {string[]}
 */
export function backlogConsistencyProblems(backlogRoot) {
  const problems = []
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
      const status = fm !== undefined ? (/^status:\s*(\S+)/m.exec(fm)?.[1] ?? '') : ''
      const bodyNoFences = text.replace(/```[\s\S]*?```/g, '')
      const headerSection = bodyNoFences.split(/\r?\n##\s+/)[0] ?? ''
      const inlineClosable = /^>[^\n]*(?:^|[｜|\s])可关闭：\s*是(?=$|\s|[｜|])/m.test(headerSection)
      const standaloneClosable = /^可关闭：\s*是$/m.test(bodyNoFences)
      const closing = /^(?:已结|已落地|archived|closed)$/.test(status) || inlineClosable || standaloneClosable
      if (closing) {
        problems.push(`_backlog/issues/${name}: marked settled/可关闭：是 and must be archived out of _backlog/issues/`)
        const ledger = /##\s*切片台账\n([\s\S]*?)(?:\n##\s|$)/.exec(text)?.[1] ?? ''
        for (const row of ledger.split('\n')) {
          if (!row.trim().startsWith('|') || /^\|[\s:-]+\|/.test(row.trim())) continue
          const cells = row.split('|').slice(1, -1).map(c => c.trim())
          const rowStatus = cells.at(-1) ?? ''
          if (/^(?:待推进|进行中|待落地|阻塞)$/.test(rowStatus)) {
            problems.push(`_backlog/issues/${name}: cannot mark settled/可关闭：是 while ## 切片台账 still has unfinished slice status "${rowStatus}"`)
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
    }
  }

  // Reverse direction: every sibling entry an index lists must still exist on disk.
  for (const [dirName, dir] of [['issues', issuesDir], ['research', researchDir], ['bugs', join(backlogRoot, 'bugs')]]) {
    const indexFile = join(dir, 'README.md')
    if (!existsSync(indexFile)) continue
    for (const { target, resolved } of siblingIndexEntries(indexFile)) {
      if (!existsSync(resolved)) {
        problems.push(`_backlog/${dirName}/README.md: index lists an entry that does not exist (${target})`)
      }
    }
  }

  problems.push(...bugCardProblems(backlogRoot))
  return problems
}

/** Severity vocabulary the state machine consumes; the card rules own the list. */
const BUG_SEVERITIES = new Set(['P0', 'P1', 'P2'])
const BUG_ID_RE = /^BUG-(\d+)-/

/**
 * Gate 15 (bugs half): every card carries the metadata the state machine reads, stays inside the
 * severity vocabulary, is listed in its index, and the index's declared numbers match the highest
 * id on disk. Archived cards count toward the id ceiling — they never free a number.
 * @param {string} backlogRoot
 * @returns {string[]}
 */
function bugCardProblems(backlogRoot) {
  /** @type {string[]} */
  const problems = []
  const bugsDir = join(backlogRoot, 'bugs')
  const indexFile = join(bugsDir, 'README.md')
  if (!existsSync(bugsDir) || !existsSync(indexFile)) return problems
  const index = read(indexFile)

  let maxId = 0
  for (const dir of [bugsDir, join(backlogRoot, '_archive', 'fixed_bugs'), join(backlogRoot, '_archive', 'suspended_bugs')]) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const match = BUG_ID_RE.exec(name)
      if (match) maxId = Math.max(maxId, Number(match[1]))
    }
  }

  const assigned = /已分配到\s*BUG-(\d+)/.exec(index)?.[1]
  if (assigned !== undefined && Number(assigned) !== maxId) {
    problems.push(`_backlog/bugs/README.md: 已分配到 BUG-${assigned}, but the highest id on disk is BUG-${maxId}`)
  }
  const declaredNext = /Next BUG ID\s*=\s*(\d+)/.exec(index)?.[1]
  if (declaredNext !== undefined && Number(declaredNext) !== maxId + 1) {
    problems.push(`_backlog/bugs/README.md: Next BUG ID = ${declaredNext}, but the highest id on disk is BUG-${maxId} (expected ${maxId + 1})`)
  }

  for (const name of readdirSync(bugsDir).sort()) {
    if (!name.endsWith('.md') || name === 'README.md') continue
    const fm = frontmatterBlock(read(join(bugsDir, name)))
    if (fm === undefined) {
      problems.push(`_backlog/bugs/${name}: missing YAML frontmatter`)
      continue
    }
    for (const field of ['status', 'severity', 'opened']) {
      if (!new RegExp(`^${field}:\\s*\\S+`, 'm').test(fm)) problems.push(`_backlog/bugs/${name}: missing frontmatter ${field}:`)
    }
    const severity = /^severity:\s*(\S+)$/m.exec(fm)?.[1]
    if (severity !== undefined && !BUG_SEVERITIES.has(severity)) {
      problems.push(`_backlog/bugs/${name}: severity ${severity} is outside the P0/P1/P2 vocabulary`)
    }
    if (!index.includes(name)) problems.push(`_backlog/bugs/${name}: not listed in _backlog/bugs/README.md`)
  }
  return problems
}

const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/

/**
 * Gate 16 (skill half): every skill folder carries matching kebab-case frontmatter and a
 * description, and model-facing curated skills stay English-only.
 * @param {{ curatedSkillsDir: string, devSkillsDir: string }} input
 * @returns {string[]}
 */
export function skillsHomeProblems({ curatedSkillsDir, devSkillsDir }) {
  /** @type {string[]} */
  const problems = []

  /**
   * @param {string} root
   * @param {boolean} requireEnglish
   */
  const checkSkillHome = (root, requireEnglish) => {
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
      const desc = /^description:\s*(.+)$/m.exec(fm)?.[1]?.trim()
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
