/**
 * V2 Group D — Lightweight Docs & Collaboration Gates (Gates 13–16):
 *  13. Current docs relative links & backticked repo paths exist.
 *  14. `docs/` never links back into exploratory `_backlog/`.
 *  15. `_backlog/` active issue cards & research topics match their README indexes.
 *  16. `notes/` lifecycle directories & naming + skill frontmatter & pure-English curated skills.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { frontmatterBlock, read } from './shared.mjs'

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
      const clean = token.replace(/\/+$/, '')
      if (!existsSync(join(repoRoot, clean))) {
        problems.push(`${where}: backticked repo path \`${token}\` does not exist`)
      }
    }
  }
  return problems
}

/**
 * Gate 14: `docs/` must never link back into `_backlog/` (one-way dependency hierarchy).
 * @param {Array<{ file: string, where: string }>} docsFiles
 * @returns {string[]}
 */
export function docsBacklogLinkProblems(docsFiles) {
  const problems = []
  for (const { file, where } of docsFiles) {
    const prose = read(file).replace(/```[\s\S]*?```/g, '')
    for (const match of prose.matchAll(LINK_RE)) {
      const target = match[1] ?? ''
      if (target.includes('_backlog/')) {
        problems.push(`${where}: links back into exploratory _backlog/ (${target})`)
      }
    }
  }
  return problems
}

/**
 * Gate 15: Active `_backlog/issues/` cards have `status:` and index membership;
 * `_backlog/research/` topic directories match `_backlog/research/README.md`.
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
  return problems
}

const ALLOWED_NOTE_DIRS = new Set(['proposed', 'implemented', 'archived', 'rejected'])
const NOTE_FILENAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]*\.md$/
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/

/**
 * Gate 16: `notes/` lifecycle directories & filename grammar + skill frontmatter & English-only curated skills.
 * @param {{ notesRoot: string, curatedSkillsDir: string, devSkillsDir: string }} input
 * @returns {string[]}
 */
export function notesAndSkillsProblems({ notesRoot, curatedSkillsDir, devSkillsDir }) {
  const problems = []

  if (existsSync(notesRoot)) {
    for (const entry of readdirSync(notesRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && !ALLOWED_NOTE_DIRS.has(entry.name)) {
        problems.push(`notes/${entry.name}/: unexpected top-level directory (allowed: proposed, implemented, archived, rejected)`)
      }
    }
    for (const dir of ALLOWED_NOTE_DIRS) {
      const fullDir = join(notesRoot, dir)
      if (!existsSync(fullDir)) continue
      for (const name of readdirSync(fullDir).sort()) {
        if (name === 'README.md' || name === '.gitkeep') continue
        if (!NOTE_FILENAME.test(name)) {
          problems.push(`notes/${dir}/${name}: filename must follow YYYY-MM-DD-topic.md`)
        }
      }
    }
  }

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
