#!/usr/bin/env node
/**
 * Handoff scan for an agent artifact (a package directory or a packed tarball).
 *
 * The tarball's own inventory already forbids source/tests/vendor; this scan answers the other
 * half: no user state, credentials, harness-home data, machine-local paths, or obvious live
 * secrets. Run it before handing a directory to another person, and in the release scripts so a
 * tarball cannot regress unnoticed.
 *
 * Usage:
 *   node checks/release/handoff-scan.ts <dir|tarball>
 *
 * Exit 0 = clean; 1 = findings; 2 = usage/read failure.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { handoffProblems, type HandoffFileInput } from './handoff-core.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const target = process.argv[2]
if (target === undefined) {
  console.error('usage: node checks/release/handoff-scan.ts <dir|tarball>')
  process.exit(2)
}

const abs = resolve(target)
if (!existsSync(abs)) {
  console.error(`handoff-scan: not found: ${abs}`)
  process.exit(2)
}

const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.jsonl', '.yml', '.yaml', '.js', '.mjs', '.cjs', '.map',
  '.ts', '.tsx', '.css', '.html', '.svg', '.xml', '.patch', '.sh', '.toml', '.ini', '.cfg', '.conf', '.npmrc',
])
const MAX_TEXT_BYTES = 16 * 1024 * 1024
const entries: string[] = []
const files: HandoffFileInput[] = []
const extraProblems: string[] = []

function scanTree(root: string, prefix = ''): void {
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    entries.push(rel)
    if (entry.isSymbolicLink()) {
      extraProblems.push(`${rel} is a symlink; handoff artifacts must be plain files`)
      continue
    }
    if (entry.isDirectory()) {
      scanTree(root, rel)
      continue
    }
    const filePath = join(root, rel)
    const info = statSync(filePath)
    const extension = extname(entry.name).toLowerCase()
    const isTextCandidate = extension === '' || TEXT_EXTENSIONS.has(extension) || entry.name.startsWith('.env.')
    if (!isTextCandidate) continue
    if (info.size > MAX_TEXT_BYTES) {
      extraProblems.push(`${rel} exceeds text scan limit (${info.size} > ${MAX_TEXT_BYTES} bytes); refusing to skip uninspected artifact`)
      continue
    }
    const bytes = readFileSync(filePath)
    files.push({ path: rel, text: bytes.toString('utf8') })
  }
}

let scanRoot = abs
let tempDir: string | undefined
try {
  if (statSync(abs).isFile()) {
    tempDir = mkTmpDir('release/handoff-scan', 'scan-')
    const extracted = spawnSync('tar', ['-xzf', abs, '-C', tempDir], { encoding: 'utf8' })
    if (extracted.status !== 0) {
      console.error(`handoff-scan: cannot extract ${abs}: ${(extracted.stderr ?? '').trim()}`)
      process.exit(2)
    }
    scanRoot = join(tempDir, 'package')
    if (!existsSync(scanRoot)) scanRoot = tempDir
  }
  scanTree(scanRoot)
} finally {
  if (tempDir !== undefined) rmSync(tempDir, { recursive: true, force: true })
}

const problems = [...extraProblems, ...handoffProblems({ entries, files })]
console.log(`handoff-scan: ${abs}`)
console.log(`  ${entries.length} entries, ${files.length} text file(s) inspected`)
if (problems.length === 0) {
  console.log('  ok   no user data, credentials, host paths or live-secret shapes')
  process.exit(0)
}
for (const problem of problems) console.error(`  FAIL ${problem}`)
process.exit(1)
