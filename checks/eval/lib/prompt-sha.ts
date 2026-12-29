/**
 * Deterministic SHA-256 content hash for model-visible artifacts (`pins.prompt_sha`).
 *
 * Replaces git-history watch paths so pure host refactors or doc edits never churn `prompt_sha`,
 * while any edit to personas, skills, packs, patches, pure prompt builders, tool schemas/renderers,
 * or golden prompt snapshots invalidates the pin immediately (including uncommitted working trees).
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

export const EVAL_PROMPT_ARTIFACT_DIRS: readonly string[] = [
  'packages/dsh-smart-assistant/personas',
  'packages/dsh-smart-assistant/presets',
  'packages/dsh-smart-assistant/packs/executive-cabinet',
  'packages/dsh-smart-assistant/patches',
]

export const EVAL_PROMPT_ARTIFACT_FILES: readonly string[] = [
  'packages/dsh-smart-assistant/headless.patch.yml',
  'packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts',
  'packages/dsh-smart-assistant/src/core/brain/snapshot.ts',
  'packages/dsh-smart-assistant/src/core/brain/consolidate.ts',
  'packages/dsh-smart-assistant/src/core/dream/plan.ts',
  'packages/dsh-smart-assistant/src/core/ifc/taint.ts',
  'packages/dsh-smart-assistant/src/host/dispatch-settlement.ts',
  'packages/dsh-smart-assistant/src/host/memory-llm-seams.ts',
  'packages/dsh-smart-assistant/src/host/tools/shared.ts',
]

export const EVAL_TOOL_SCHEMA_FILES: readonly string[] = [
  'packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts',
  'packages/dsh-smart-assistant/src/host/growth-coordinator.ts',
  'packages/dsh-smart-assistant/src/host/tools/cabinet-calc-tool.ts',
  'packages/dsh-smart-assistant/src/host/tools/kb-search-tool.ts',
  'packages/dsh-smart-assistant/src/host/tools/memory-tools.ts',
  'packages/dsh-smart-assistant/src/host/tools/open-matter-tool.ts',
  'packages/dsh-smart-assistant/src/host/tools/read-document-tool.ts',
  'packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts',
  'packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts',
]

export const EVAL_PROMPT_SNAPSHOT_DIR = 'tests/fixtures/prompt-snapshots'
const SNAPSHOT_SUFFIXES = [
  '.system-prompt.expected.md',
  '.tool-schemas.expected.json',
  '.initial-context.expected.md',
] as const
const MIN_PROMPT_SNAPSHOT_FILES = 15

const VISIBLE_TOOL_FIELDS = ['name', 'description', 'parameters', 'output', 'render'] as const
const REQUIRED_TOOL_FIELDS = ['name', 'description'] as const

export interface ExtractedToolVisibleSpec {
  readonly name: string
  readonly description: string
  readonly parameters?: string
  readonly output?: string
  readonly render?: string
  readonly localHelpers?: Readonly<Record<string, string>>
}

function compareAscii(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function listFilesRecursive(rootAbs: string, relPrefix: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(rootAbs).sort(compareAscii)) {
    const abs = join(rootAbs, entry)
    const rel = `${relPrefix}/${entry}`
    const st = statSync(abs)
    if (st.isDirectory()) {
      out.push(...listFilesRecursive(abs, rel))
    } else if (st.isFile()) {
      out.push(rel)
    }
  }
  return out
}

function propertyKeyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return undefined
}

/**
 * Extract model-visible fields (`name`, `description`, `parameters`, `output`, `render`) plus
 * 1-hop local top-level helper declarations referenced by those subtrees from every `defineTool()`
 * call (including aliased imports) in a TypeScript source file, ignoring `execute` bodies.
 * Fails loudly on zero `defineTool` calls, non-literal arguments, shorthand required properties,
 * or missing required `name`/`description` fields.
 */
export function extractToolVisibleSpecsFromSource(
  filePath: string,
  sourceText: string,
): readonly ExtractedToolVisibleSpec[] {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const printer = ts.createPrinter({ removeComments: true })
  const defineToolNames = new Set<string>(['defineTool'])
  const topLevelDecls = new Map<string, string>()

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause?.namedBindings && ts.isNamedImports(stmt.importClause.namedBindings)) {
      for (const specifier of stmt.importClause.namedBindings.elements) {
        const imported = (specifier.propertyName ?? specifier.name).text
        if (imported === 'defineTool') {
          defineToolNames.add(specifier.name.text)
        }
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          topLevelDecls.set(decl.name.text, printer.printNode(ts.EmitHint.Unspecified, decl, sf).trim())
        }
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined) {
      topLevelDecls.set(stmt.name.text, printer.printNode(ts.EmitHint.Unspecified, stmt, sf).trim())
    }
  }

  const collectReferencedHelpers = (roots: readonly ts.Node[]): Readonly<Record<string, string>> | undefined => {
    const refs = new Map<string, string>()
    const scan = (node: ts.Node): void => {
      if (ts.isPropertyAssignment(node) && !ts.isComputedPropertyName(node.name)) {
        scan(node.initializer)
        return
      }
      if (ts.isMethodDeclaration(node) && !ts.isComputedPropertyName(node.name)) {
        for (const param of node.parameters) scan(param)
        if (node.body !== undefined) scan(node.body)
        return
      }
      if (ts.isIdentifier(node)) {
        const decl = topLevelDecls.get(node.text)
        if (decl !== undefined && !refs.has(node.text)) {
          refs.set(node.text, decl)
        }
      }
      ts.forEachChild(node, scan)
    }
    for (const root of roots) scan(root)
    if (refs.size === 0) return undefined
    const sortedEntries = [...refs.entries()].sort(([a], [b]) => compareAscii(a, b))
    return Object.fromEntries(sortedEntries)
  }

  const specs: ExtractedToolVisibleSpec[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && defineToolNames.has(node.expression.text)) {
      const arg = node.arguments[0]
      if (arg === undefined || !ts.isObjectLiteralExpression(arg)) {
        throw new Error(`prompt-sha: defineTool() in "${filePath}" must pass an object literal`)
      }
      const found = new Map<string, string>()
      const helperRoots: ts.Node[] = []
      for (const prop of arg.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const key = propertyKeyName(prop.name)
          if (key === undefined || !(VISIBLE_TOOL_FIELDS as readonly string[]).includes(key)) continue
          const printed = printer.printNode(ts.EmitHint.Unspecified, prop.initializer, sf).trim()
          found.set(key, printed)
          helperRoots.push(prop.initializer)
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          const key = prop.name.text
          if (!(VISIBLE_TOOL_FIELDS as readonly string[]).includes(key)) continue
          if ((REQUIRED_TOOL_FIELDS as readonly string[]).includes(key)) {
            throw new Error(`prompt-sha: defineTool() in "${filePath}" uses shorthand property "${key}" — write an explicit property value`)
          }
          found.set(key, key)
          helperRoots.push(prop.name)
        } else if (ts.isMethodDeclaration(prop)) {
          const key = propertyKeyName(prop.name)
          if (key === undefined || !(VISIBLE_TOOL_FIELDS as readonly string[]).includes(key)) continue
          const printed = printer.printNode(ts.EmitHint.Unspecified, prop, sf).trim()
          found.set(key, printed)
          helperRoots.push(prop)
        }
      }
      for (const req of REQUIRED_TOOL_FIELDS) {
        const val = found.get(req)
        if (val === undefined || val === '') {
          throw new Error(`prompt-sha: defineTool() in "${filePath}" is missing required field "${req}"`)
        }
      }
      const nameVal = found.get('name')!
      const descVal = found.get('description')!
      const paramsVal = found.get('parameters')
      const outputVal = found.get('output')
      const renderVal = found.get('render')
      const localHelpers = collectReferencedHelpers(helperRoots)
      specs.push({
        name: nameVal,
        description: descVal,
        ...(paramsVal !== undefined ? { parameters: paramsVal } : {}),
        ...(outputVal !== undefined ? { output: outputVal } : {}),
        ...(renderVal !== undefined ? { render: renderVal } : {}),
        ...(localHelpers !== undefined ? { localHelpers } : {}),
      })
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  if (specs.length === 0) {
    throw new Error(`prompt-sha: expected at least 1 defineTool() call in "${filePath}", found 0`)
  }
  return [...specs].sort((a, b) => compareAscii(a.name, b.name))
}

/**
 * Compute the deterministic lowercase 64-char SHA-256 content hash over all model-visible assets.
 */
export function computeEvalPromptSha(repoRoot: string): string {
  const entries: Array<{ readonly key: string; readonly payload: string | Buffer }> = []

  for (const relDir of EVAL_PROMPT_ARTIFACT_DIRS) {
    const absDir = join(repoRoot, relDir)
    if (!existsSync(absDir) || !statSync(absDir).isDirectory()) {
      throw new Error(`prompt-sha: missing model-visible directory "${relDir}"`)
    }
    const files = listFilesRecursive(absDir, relDir)
    if (files.length === 0) {
      throw new Error(`prompt-sha: model-visible directory "${relDir}" is empty`)
    }
    for (const relFile of files) {
      entries.push({ key: relFile, payload: readFileSync(join(repoRoot, relFile)) })
    }
  }

  for (const relFile of EVAL_PROMPT_ARTIFACT_FILES) {
    const absFile = join(repoRoot, relFile)
    if (!existsSync(absFile) || !statSync(absFile).isFile()) {
      throw new Error(`prompt-sha: missing model-visible file "${relFile}"`)
    }
    entries.push({ key: relFile, payload: readFileSync(absFile) })
  }

  for (const relFile of EVAL_TOOL_SCHEMA_FILES) {
    const absFile = join(repoRoot, relFile)
    if (!existsSync(absFile) || !statSync(absFile).isFile()) {
      throw new Error(`prompt-sha: missing tool-registration file "${relFile}"`)
    }
    const sourceText = readFileSync(absFile, 'utf8')
    const specs = extractToolVisibleSpecsFromSource(relFile, sourceText)
    entries.push({ key: `tool-ast:${relFile}`, payload: JSON.stringify(specs) })
  }

  const snapAbs = join(repoRoot, EVAL_PROMPT_SNAPSHOT_DIR)
  if (!existsSync(snapAbs) || !statSync(snapAbs).isDirectory()) {
    throw new Error(`prompt-sha: missing prompt snapshot directory "${EVAL_PROMPT_SNAPSHOT_DIR}"`)
  }
  const snapFiles = readdirSync(snapAbs)
    .filter(name => SNAPSHOT_SUFFIXES.some(suffix => name.endsWith(suffix)))
    .sort(compareAscii)
  if (snapFiles.length < MIN_PROMPT_SNAPSHOT_FILES) {
    throw new Error(
      `prompt-sha: expected at least ${MIN_PROMPT_SNAPSHOT_FILES} prompt snapshot files in `
      + `"${EVAL_PROMPT_SNAPSHOT_DIR}", found ${snapFiles.length}`,
    )
  }
  for (const name of snapFiles) {
    const relFile = `${EVAL_PROMPT_SNAPSHOT_DIR}/${name}`
    entries.push({ key: relFile, payload: readFileSync(join(snapAbs, name)) })
  }

  entries.sort((a, b) => compareAscii(a.key, b.key))
  const hash = createHash('sha256')
  for (const entry of entries) {
    hash.update(entry.key)
    hash.update('\0')
    hash.update(entry.payload)
    hash.update('\0')
  }
  return hash.digest('hex')
}
