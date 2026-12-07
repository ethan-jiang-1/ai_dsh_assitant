/**
 * Shared filesystem and parsing helpers for V2 gate modules.
 * Not re-exported by `checks/verify/verify-checks.mjs`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'

/**
 * Refuse to run as a bare script.
 *
 * Every `checks/gates/*.mjs` is a library: the sampling lives in `checks/verify/run.mjs`, and only
 * that entry point can run a gate. Executing one directly used to print nothing and exit 0 —
 * indistinguishable from "the gate passed", which is how a false green got reported and trusted
 * (BUG-118). Exit 2 rather than 0 so the mistake is loud.
 * @param {string} moduleUrl - the calling module's `import.meta.url`.
 * @returns {void}
 */
export function guardDirectExecution(moduleUrl) {
  const entry = process.argv[1]
  if (!entry) return
  if (moduleUrl !== pathToFileURL(resolve(entry)).href) return
  console.error('本文件是 gate 库模块，不能单独执行。请用 `pnpm verify` 或 `node checks/verify/run.mjs`（加 `--fast` 跳过重构建门）。')
  process.exit(2)
}

const CORDIS_JS_TAG = {
  tag: 'tag:yaml.org,2002:js',
  identify: () => false,
  /** @param {string} value */
  resolve: value => value,
}

export class CordisJsExpr {
  /** @param {string} expr */
  constructor(expr) {
    this.expr = expr
  }
}

const CORDIS_JS_MARKER_TAG = {
  tag: 'tag:yaml.org,2002:js',
  /** @param {unknown} v */
  identify: v => v instanceof CordisJsExpr,
  /** @param {string} value */
  resolve: value => new CordisJsExpr(value),
}

/**
 * Parse Cordis patch YAML including DSH's `!!js` expression scalar tag.
 * @param {string} text
 * @returns {unknown}
 */
export function parseCordisYaml(text) {
  return parseYaml(text, { customTags: [CORDIS_JS_TAG] })
}

/**
 * Parse Cordis YAML preserving `!!js` scalar expressions as {@link CordisJsExpr} markers so gates
 * can syntax-check `disabled: !!js` and forbid `!!js` in non-interpolated metadata fields.
 * @param {string} text
 * @returns {unknown}
 */
export function parseCordisYamlWithJsMarkers(text) {
  return parseYaml(text, { customTags: [CORDIS_JS_MARKER_TAG] })
}

/**
 * Fail-loud empty-corpus self-guard so refactored directories never silently turn a gate into a no-op.
 * @param {string} label
 * @param {readonly unknown[]} items
 * @returns {string[]}
 */
export function nonEmptyCorpusProblems(label, items) {
  return items.length === 0 ? [`${label}: corpus matched 0 files — check directory layout or scan glob`] : []
}

/**
 * Read a UTF-8 text file synchronously.
 * @param {string} path
 * @returns {string}
 */
export const read = path => readFileSync(path, 'utf8')

export const MAINTENANCE_SCAN_ROOTS = ['checks', 'probes', 'tools']

/**
 * Recursively list files under `directory` filtered by extension, skipping VCS and node_modules.
 * @param {string} directory
 * @param {string[]} extensions
 * @returns {string[]}
 */
export function walk(directory, extensions) {
  if (!existsSync(directory)) return []
  const found = []
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === '.git') continue
    const path = join(directory, name)
    if (statSync(path).isDirectory()) found.push(...walk(path, extensions))
    else if (extensions.some(extension => name.endsWith(extension))) found.push(path)
  }
  return found.sort()
}

/**
 * Extract the YAML frontmatter block between leading `---` delimiters, or undefined if absent.
 * @param {string} text
 * @returns {string | undefined}
 */
export function frontmatterBlock(text) {
  const firstLineEnd = text.indexOf('\n')
  if (firstLineEnd < 0 || text.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return undefined
  let lineStart = firstLineEnd + 1
  while (lineStart <= text.length) {
    const nextNewline = text.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? text.length : nextNewline
    if (text.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') return text.slice(firstLineEnd + 1, lineStart)
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

const REGEX_START_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'instanceof', 'of', 'await', 'yield', 'new', 'else', 'do',
])

/** @param {string} source */
function stripHashComments(source) {
  let out = ''
  let state = 'code'
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i]
    if (state === 'code') {
      if (c === '#' && (i === 0 || /[\s;(&|]/.test(source[i - 1]))) { state = 'line'; continue }
      if (c === "'") state = 'single'
      else if (c === '"') state = 'double'
      out += c
    } else if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code' }
    } else if (state === 'single') {
      out += c
      if (c === "'") state = 'code'
    } else {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if (c === '"') state = 'code'
    }
  }
  return out
}

/**
 * Strip comments by language (`#` for shell/Python/YAML; `//` and `/* ... *\/` for JS/TS)
 * while preserving strings and JS regex literals (BUG-311).
 * @param {string} source
 * @param {string} [filePath]
 * @returns {string}
 */
export function stripCodeComments(source, filePath = '') {
  if (/\.css$/i.test(filePath)) return source.replace(/\/\*[\s\S]*?\*\//g, '')
  if (/\.(?:sh|bash|zsh|py|ya?ml)$/i.test(filePath)) return stripHashComments(source)
  let out = ''
  let state = 'code'
  let inRegexClass = false
  let allowRegex = true
  let word = ''
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (c === '/' && next === '/') { state = 'line'; i += 1; word = ''; continue }
      if (c === '/' && next === '*') { state = 'block'; i += 1; word = ''; continue }
      if (c === '/' && allowRegex) { state = 'regex'; inRegexClass = false; out += c; word = ''; continue }
      if (c === "'") { state = 'single'; word = '' }
      else if (c === '"') { state = 'double'; word = '' }
      else if (c === '`') { state = 'template'; word = '' }
      else if (/[A-Za-z0-9_$]/.test(c)) {
        word += c
        allowRegex = false
      } else {
        if (word !== '') {
          allowRegex = REGEX_START_KEYWORDS.has(word)
          word = ''
        }
        if (!/\s/.test(c)) {
          allowRegex = '=(,[!&|?:;{}~^+-*%<>'.includes(c)
        }
      }
      out += c
    } else if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code'; allowRegex = true }
    } else if (state === 'block') {
      if (c === '*' && next === '/') { i += 1; state = 'code' }
      else if (c === '\n') { out += '\n'; allowRegex = true }
    } else if (state === 'regex') {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if (c === '[') inRegexClass = true
      else if (c === ']' && inRegexClass) inRegexClass = false
      else if (c === '/' && !inRegexClass) { state = 'code'; allowRegex = false }
      else if (c === '\n') { state = 'code'; allowRegex = true }
    } else {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if ((state === 'single' && c === "'") || (state === 'double' && c === '"') || (state === 'template' && c === '`')) {
        state = 'code'
        allowRegex = false
      }
    }
  }
  return out
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
