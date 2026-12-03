/**
 * Gate 7: Dual-end `tsdown` build freshness (Node ESM + `.d.ts` inlining `cabinet-core`, and
 * Browser classic-script IIFE) compared byte-for-byte via `runtime/tmp/` scratch rebuilds,
 * plus classic-script browser bundle safety.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { guardDirectExecution, stripCodeComments, walk } from './shared.mjs'

/**
 * Recursively list sorted relative POSIX file paths under `dir`.
 * @param {string} dir
 * @returns {string[]}
 */
function listFiles(dir) {
  if (!existsSync(dir)) return []
  /** @type {string[]} */
  const out = []
  /** @param {string} current */
  const visit = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name)
      if (statSync(full).isDirectory()) visit(full)
      else out.push(relative(dir, full).replaceAll('\\', '/'))
    }
  }
  visit(dir)
  return out.sort()
}

/**
 * Gate 7a: Rebuild BOTH Node (`tsdown.node.config.ts`) and Browser (`tsdown.config.ts`) bundles
 * into scratch directories under `runtime/tmp/` and verify byte-for-byte parity against `lib/`.
 * @param {{ packageDir: string, scratchDir: string, binDir?: string, label?: string }} input
 * @returns {string[]}
 */
export function packageBuildFreshnessProblems({
  packageDir,
  scratchDir,
  binDir = join(packageDir, 'node_modules', '.bin'),
  label = packageDir,
}) {
  const libDir = join(packageDir, 'lib')
  if (!existsSync(libDir)) return [`\`${label}/lib\` is missing — run \`pnpm build\` first`]
  const tsdown = join(binDir, 'tsdown')
  const problems = []

  const nodeScratch = join(scratchDir, 'node')
  const clientScratch = join(scratchDir, 'client')
  rmSync(nodeScratch, { recursive: true, force: true })
  rmSync(clientScratch, { recursive: true, force: true })
  mkdirSync(nodeScratch, { recursive: true })
  mkdirSync(clientScratch, { recursive: true })

  // 1. Node face (ESM + eager dts inlining cabinet-core)
  if (existsSync(join(packageDir, 'tsdown.node.config.ts'))) {
    try {
      execFileSync(tsdown, ['-c', 'tsdown.node.config.ts', '--out-dir', nodeScratch, '--logLevel', 'silent'], {
        cwd: packageDir,
        stdio: 'ignore',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      problems.push(`\`${label}\`: Node tsdown rebuild failed (${msg.split('\n')[0]})`)
    }
    const nodeFiles = listFiles(nodeScratch).filter(rel => !rel.endsWith('.map'))
    if (nodeFiles.length === 0) {
      problems.push(`\`${label}\`: Node tsdown rebuild produced no files in scratch`)
    }
    for (const rel of nodeFiles) {
      const target = join(libDir, rel)
      if (!existsSync(target)) {
        problems.push(`\`${label}/lib/${rel}\` is missing — run \`pnpm build\``)
        continue
      }
      if (!readFileSync(join(nodeScratch, rel)).equals(readFileSync(target))) {
        problems.push(`\`${label}/lib/${rel}\` is stale compared to fresh Node tsdown build — run \`pnpm build\``)
      }
    }
  }

  // 2. Browser face (classic-script IIFE)
  const clientEntry = join(packageDir, 'src', 'client', 'index.ts')
  const clientBuilt = join(libDir, 'client', 'index.js')
  if (existsSync(clientEntry)) {
    try {
      execFileSync(tsdown, ['--out-dir', clientScratch, '--logLevel', 'silent'], {
        cwd: packageDir,
        stdio: 'ignore',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      problems.push(`\`${label}\`: browser tsdown rebuild failed (${msg.split('\n')[0]})`)
    }
    const rebuilt = join(clientScratch, 'index.js')
    if (!existsSync(rebuilt)) {
      problems.push(`\`${label}\`: browser tsdown rebuild produced no index.js`)
    } else if (!existsSync(clientBuilt)) {
      problems.push(`\`${label}/lib/client/index.js\` is missing — run \`pnpm build\``)
    } else if (!readFileSync(rebuilt).equals(readFileSync(clientBuilt))) {
      problems.push(`\`${label}/lib/client/index.js\` is stale compared to fresh browser tsdown build — run \`pnpm build\``)
    }
  }

  return problems
}

/**
 * Count total physical source lines across all `.ts` / `.tsx` files under `clientDir`.
 * @param {string} clientDir
 * @returns {number}
 */
function countClientSourceLines(clientDir) {
  let totalLines = 0
  for (const file of walk(clientDir, ['.ts', '.tsx'])) {
    const raw = readFileSync(file, 'utf8')
    totalLines += raw === '' ? 0 : raw.split('\n').length - (raw.endsWith('\n') ? 1 : 0)
  }
  return totalLines
}

/**
 * Gate 7b early-warning headroom check: returns an advisory notice once the client source tree
 * reaches `warnRatio` (default 90%, i.e., `2,700 / 3,000` LOC) so thin-UI growth is caught before
 * hitting the hard ceiling. Returns `null` below `warnRatio` or above `maxClientLines` (where the
 * hard Gate 7b failure already fires).
 * @param {{ clientDir: string, maxClientLines?: number, warnRatio?: number }} input
 * @returns {string | null}
 */
export function clientBudgetNotice({ clientDir, maxClientLines = 3000, warnRatio = 0.9 }) {
  const totalLines = countClientSourceLines(clientDir)
  const threshold = Math.floor(maxClientLines * warnRatio)
  if (totalLines >= threshold && totalLines <= maxClientLines) {
    return `client source tree is ${totalLines}/${maxClientLines} LOC (>= ${Math.round(warnRatio * 100)}% threshold ${threshold}) — extract/trim before hitting Gate 7b hard cap`
  }
  return null
}

/**
 * Gate 7b: Client source tree stays free of bare external runtime imports, stays within the
 * `<= 3,000`-line thin-UI budget (V5), registers via `__ModuleLoader__`, and parses cleanly as a
 * classic script (`new Function`).
 * @param {{ clientDir: string, bundlePath: string, maxClientLines?: number }} input
 * @returns {string[]}
 */
export function clientScriptSafetyProblems({ clientDir, bundlePath, maxClientLines = 3000 }) {
  const problems = []
  const sources = walk(clientDir, ['.ts', '.tsx'])
  for (const file of sources) {
    const raw = readFileSync(file, 'utf8')
    const code = stripCodeComments(raw)
    for (const match of code.matchAll(/^\s*import\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
      const spec = match[1] ?? ''
      if (!spec.startsWith('.')) {
        problems.push(`${file}: bare runtime import "${spec}" in browser client tree (use type-only imports or clientRequire)`)
      }
    }
  }
  const totalLines = countClientSourceLines(clientDir)
  if (totalLines > maxClientLines) {
    problems.push(`client source tree is ${totalLines} lines, exceeding the ${maxClientLines}-line thin-UI budget`)
  }
  const entry = join(clientDir, 'index.ts')
  if (existsSync(entry)) {
    const entryText = readFileSync(entry, 'utf8')
    if (!entryText.includes('__ModuleLoader__')) {
      problems.push(`${entry}: client entry must register through __ModuleLoader__`)
    }
    const declaredMatch = /(?:<=|≤)\s*([\d,]+)\s*LOC\b/i.exec(entryText)
    if (declaredMatch !== null) {
      const declared = Number(declaredMatch[1].replace(/,/g, ''))
      if (declared !== maxClientLines) {
        problems.push(`${entry}: header comment declares ${declared} LOC budget, but Gate 7b enforces ${maxClientLines}`)
      }
    }
  }
  if (!existsSync(bundlePath)) {
    problems.push(`${bundlePath}: missing browser bundle — run \`pnpm build\``)
  } else {
    const text = readFileSync(bundlePath, 'utf8')
    try {
      void new Function(text)
    } catch (error) {
      problems.push(`${bundlePath}: does not parse as a classic script (${String(error)})`)
    }
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
