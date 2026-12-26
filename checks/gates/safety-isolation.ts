/**
 * V2 Group C — Safety & Isolation Gates (Gates 9, 10, 11b):
 *   9. Dual-home iron rule: maintenance scripts never inherit ambient `DSH_HOME` / `~/.dsh`.
 *  10. Temp files stay inside `runtime/tmp/` via `tools/dev/tmp.ts`: scripts never write to `/tmp`,
 *      bare `os.tmpdir()`, or manual `join(..., 'runtime', 'tmp', ...)`.
 *  11b. No machine-local absolute user home paths in tracked files.
 */
import ts from 'typescript'
import { guardDirectExecution, stripCodeComments, type SourceFileInput } from './shared.ts'

const HOST_ABS_PATH = /(?:\/Users\/[^/\s"'`]+\/|\/home\/[^/\s"'`]+\/|[A-Za-z]:\\Users\\[^\\\s"'`]+\\)/
const JS_TS_FILE_RE = /\.[cm]?[jt]sx?$/i
const SHELL_FILE_RE = /\.(?:sh|bash|zsh)$/i
const PROCESS_SPECIFIERS = new Set(['process', 'node:process'])
const OS_SPECIFIERS = new Set(['os', 'node:os'])
const PATH_SPECIFIERS = new Set(['path', 'node:path'])
const TMP_PATH_LITERAL_RE = /(?:^|[^\w/])\/tmp(?:\/|(?=[\s"'`;&|<>]|$))/m
const RUNTIME_TMP_SINGLE_RE = /(?:^|[/\\])runtime[/\\]tmp(?:[/\\]|$)/

function normalizeRepoPath(filePath: string): string {
  return filePath.replaceAll('\\', '/').replace(/^\.\//, '')
}

function scriptKindFor(filePath: string): ts.ScriptKind {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (filePath.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.[cm]?js$/i.test(filePath)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function unwrapExpr(expr: ts.Expression): ts.Expression {
  let cur = expr
  while (
    ts.isParenthesizedExpression(cur)
    || ts.isNonNullExpression(cur)
    || ts.isAsExpression(cur)
    || ts.isAwaitExpression(cur)
  ) {
    cur = cur.expression
  }
  return cur
}

function evalStaticString(expr: ts.Expression): string | undefined {
  const cur = unwrapExpr(expr)
  if (ts.isStringLiteral(cur) || ts.isNoSubstitutionTemplateLiteral(cur)) return cur.text
  if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = evalStaticString(cur.left)
    const right = evalStaticString(cur.right)
    if (left !== undefined && right !== undefined) return left + right
  }
  return undefined
}

function bindingPropKey(el: ts.BindingElement): string | undefined {
  if (el.propertyName === undefined) return ts.isIdentifier(el.name) ? el.name.text : undefined
  if (ts.isIdentifier(el.propertyName)) return el.propertyName.text
  if (ts.isStringLiteral(el.propertyName)) return el.propertyName.text
  if (ts.isComputedPropertyName(el.propertyName)) return evalStaticString(el.propertyName.expression)
  return undefined
}

function collectShadowNames(pattern: ts.BindingName, target: Map<string, 'process' | 'env' | 'shadow'>): void {
  if (ts.isIdentifier(pattern)) {
    target.set(pattern.text, 'shadow')
    return
  }
  for (const el of pattern.elements) {
    if (!ts.isOmittedExpression(el)) collectShadowNames(el.name, target)
  }
}

function hasDirectDshHomeReadAst(filePath: string, sourceText: string): boolean {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKindFor(filePath))
  type BindingKind = 'process' | 'env' | 'shadow'
  const rootScope = new Map<string, BindingKind>([['process', 'process']])
  const scopes: Array<Map<string, BindingKind>> = [rootScope]
  let found = false

  const currentScope = (): Map<string, BindingKind> => scopes[scopes.length - 1] ?? rootScope
  const lookup = (name: string): BindingKind | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const hit = scopes[i]?.get(name)
      if (hit !== undefined) return hit
    }
    return undefined
  }

  const isGlobalThis = (expr: ts.Expression): boolean => {
    const cur = unwrapExpr(expr)
    return ts.isIdentifier(cur) && cur.text === 'globalThis'
  }

  const isProcessModuleCall = (expr: ts.Expression): boolean => {
    const cur = unwrapExpr(expr)
    if (!ts.isCallExpression(cur)) return false
    const isReq = ts.isIdentifier(cur.expression) && cur.expression.text === 'require'
    const isDynImp = cur.expression.kind === ts.SyntaxKind.ImportKeyword
    if (!isReq && !isDynImp) return false
    const spec = cur.arguments[0] !== undefined ? evalStaticString(cur.arguments[0]) : undefined
    return spec !== undefined && PROCESS_SPECIFIERS.has(spec)
  }

  const isProcessObject = (expr: ts.Expression): boolean => {
    const cur = unwrapExpr(expr)
    if (ts.isIdentifier(cur)) return lookup(cur.text) === 'process'
    if (ts.isPropertyAccessExpression(cur) && cur.name.text === 'process' && isGlobalThis(cur.expression)) return true
    if (ts.isElementAccessExpression(cur) && evalStaticString(cur.argumentExpression) === 'process' && isGlobalThis(cur.expression)) {
      return true
    }
    return isProcessModuleCall(cur)
  }

  const isEnvObject = (expr: ts.Expression): boolean => {
    const cur = unwrapExpr(expr)
    if (ts.isIdentifier(cur)) return lookup(cur.text) === 'env'
    if (ts.isPropertyAccessExpression(cur) && cur.name.text === 'env') return isProcessObject(cur.expression)
    if (ts.isElementAccessExpression(cur) && evalStaticString(cur.argumentExpression) === 'env') {
      return isProcessObject(cur.expression)
    }
    if (ts.isObjectLiteralExpression(cur)) {
      return cur.properties.some(prop => ts.isSpreadAssignment(prop) && isEnvObject(prop.expression))
    }
    if (
      ts.isCallExpression(cur)
      && ts.isPropertyAccessExpression(cur.expression)
      && ts.isIdentifier(cur.expression.expression)
      && cur.expression.expression.text === 'Object'
      && cur.expression.name.text === 'assign'
    ) {
      return cur.arguments.some(arg => isEnvObject(arg))
    }
    return false
  }

  const bindFromPattern = (pattern: ts.BindingName, kind: 'process' | 'env', scope: Map<string, BindingKind>): void => {
    if (ts.isIdentifier(pattern)) {
      scope.set(pattern.text, kind)
      return
    }
    if (!ts.isObjectBindingPattern(pattern)) return
    for (const el of pattern.elements) {
      const key = bindingPropKey(el)
      if (kind === 'env' && key === 'DSH_HOME') {
        found = true
        return
      }
      if (kind === 'process' && key === 'env') {
        bindFromPattern(el.name, 'env', scope)
        continue
      }
      collectShadowNames(el.name, scope)
    }
  }

  const visit = (node: ts.Node): void => {
    if (found) return

    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && PROCESS_SPECIFIERS.has(node.moduleSpecifier.text)) {
      const clause = node.importClause
      if (clause !== undefined) {
        if (clause.name !== undefined) rootScope.set(clause.name.text, 'process')
        if (clause.namedBindings !== undefined) {
          if (ts.isNamespaceImport(clause.namedBindings)) {
            rootScope.set(clause.namedBindings.name.text, 'process')
          } else if (ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              const imported = (el.propertyName ?? el.name).text
              rootScope.set(el.name.text, imported === 'env' ? 'env' : 'shadow')
            }
          }
        }
      }
      return
    }

    if (
      ts.isFunctionDeclaration(node)
      || ts.isFunctionExpression(node)
      || ts.isArrowFunction(node)
      || ts.isMethodDeclaration(node)
      || ts.isConstructorDeclaration(node)
      || ts.isGetAccessorDeclaration(node)
      || ts.isSetAccessorDeclaration(node)
    ) {
      const fnScope = new Map<string, BindingKind>()
      if (node.name !== undefined && ts.isIdentifier(node.name)) {
        if (ts.isFunctionDeclaration(node)) currentScope().set(node.name.text, 'shadow')
        else fnScope.set(node.name.text, 'shadow')
      }
      scopes.push(fnScope)
      for (const param of node.parameters) {
        if (param.initializer !== undefined) visit(param.initializer)
        collectShadowNames(param.name, fnScope)
      }
      if (node.body !== undefined) visit(node.body)
      scopes.pop()
      return
    }

    if (ts.isBlock(node)) {
      scopes.push(new Map<string, BindingKind>())
      ts.forEachChild(node, visit)
      scopes.pop()
      return
    }

    if (ts.isCatchClause(node)) {
      const catchScope = new Map<string, BindingKind>()
      if (node.variableDeclaration !== undefined) collectShadowNames(node.variableDeclaration.name, catchScope)
      scopes.push(catchScope)
      visit(node.block)
      scopes.pop()
      return
    }

    if (ts.isVariableDeclaration(node)) {
      if (node.initializer !== undefined) {
        visit(node.initializer)
        if (found) return
        if (isProcessObject(node.initializer)) {
          bindFromPattern(node.name, 'process', currentScope())
          return
        }
        if (isEnvObject(node.initializer)) {
          bindFromPattern(node.name, 'env', currentScope())
          return
        }
      }
      collectShadowNames(node.name, currentScope())
      return
    }

    if (ts.isPropertyAccessExpression(node) && node.name.text === 'DSH_HOME' && isEnvObject(node.expression)) {
      // Writing an already-isolated temp home into the environment is not inheriting one.
      // `checks/test/preload.ts` and the eval trial harness are the two current writers.
      const parent = node.parent
      if (
        ts.isBinaryExpression(parent)
        && parent.left === node
        && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
        && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        return
      }
      found = true
      return
    }
    if (ts.isElementAccessExpression(node) && isEnvObject(node.expression)) {
      if (evalStaticString(node.argumentExpression) === 'DSH_HOME') {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/**
 * Gate 9: Scripts that reference `DSH_HOME` or spawn `dsh` must never fall back to `~/.dsh` or
 * silently inherit ambient `DSH_HOME`.
 */
export function dshHomeInheritanceProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    const normalized = normalizeRepoPath(file.path)
    const code = stripCodeComments(file.text, file.path)
    if (/process\.env\.DSH_HOME\s*(?:\|\||\?\?)\s*.*(?:\.dsh|homedir)/.test(code)) {
      problems.push(`${file.path}: falls back to daily ~/.dsh when DSH_HOME is unset — pin runtime/harness-home or runtime/tmp instead`)
      continue
    }
    // The launcher has an explicit override warning; `tools/dev/dsh-home-env.ts` is the single
    // scope owner for intentionally swapped, caller-supplied isolated homes. Everything
    // else in checks/tools/probes is scanned by the gate caller.
    if (normalized === 'tools/dev/dsh.ts' || normalized === 'tools/dev/dsh-home-env.ts') continue
    if (JS_TS_FILE_RE.test(normalized)) {
      if (hasDirectDshHomeReadAst(file.path, file.text)) {
        problems.push(`${file.path}: inherits ambient process.env.DSH_HOME directly — use ASSISTANT_DSH_HOME or runtime/harness-home`)
      }
      continue
    }
    if (SHELL_FILE_RE.test(normalized)) {
      if (normalized === 'tools/dev/env.sh') continue
      const readsHome = /\bDSH_HOME\b/.test(code)
      const sourcesEnv = /(?:^|\n)\s*(?:source|\.)\s+[^\n]*tools\/dev\/env\.sh\b/.test(code)
      if (readsHome && !sourcesEnv) {
        problems.push(
          `${file.path}: reads $DSH_HOME without sourcing tools/dev/env.sh — `
          + 'source the canonical isolated-home entry (or use ASSISTANT_DSH_HOME)',
        )
      }
      continue
    }
    const processEnvAccess = String.raw`\bprocess\s*(?:(?:\.|\?\.)\s*env|(?:\?\.)?\s*\[\s*['"]env['"]\s*\])`
    const directRead = new RegExp(
      `${processEnvAccess}\\s*(?:(?:\\.|\\?\\.)\\s*DSH_HOME\\b|(?:\\?\\.)?\\s*\\[\\s*['"]DSH_HOME['"]\\s*\\])`,
    )
    const destructured = /\{[^{}]*\bDSH_HOME\b[^{}]*\}\s*=\s*process\.env\b/
    if (directRead.test(code) || destructured.test(code)) {
      problems.push(`${file.path}: inherits ambient process.env.DSH_HOME directly — use ASSISTANT_DSH_HOME or runtime/harness-home`)
    }
  }
  return problems
}

const SCRATCH_EXEMPT_FILES = new Set([
  'tools/dev/tmp.ts',
  'tools/maintenance/sweep.ts',
  'checks/gates/safety-isolation.ts',
])

const TMP_ROOT_OWNER_ALLOWLIST = new Set([
  'tools/dev/tmp.ts',
  'tools/dev/dsh.ts',
  'tools/maintenance/sweep.ts',
  'checks/test/run.ts',
  'checks/test/preload.ts',
  'checks/gates/safety-isolation.ts',
  'checks/verify/run.ts',
  'checks/release/handoff-core.ts',
])

const MANUAL_RUNTIME_TMP_JOIN = /\b(?:join|resolve)\s*\([^)]*['"]runtime['"]\s*,\s*['"]tmp['"]/

function scanScratchAst(filePath: string, sourceText: string): { tmpdirCall: boolean; tmpLiteral: boolean; manualRuntimeTmpJoin: boolean } {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKindFor(filePath))
  const osBindings = new Set<string>(['os'])
  const tmpdirBindings = new Set<string>(['tmpdir'])
  const pathBindings = new Set<string>(['path'])
  const joinResolveBindings = new Set<string>(['join', 'resolve'])
  const stringConsts = new Map<string, string>()

  const moduleSpecifierOf = (expr: ts.Expression | undefined): string | undefined => {
    if (expr === undefined) return undefined
    let cur: ts.Expression = expr
    while (ts.isParenthesizedExpression(cur) || ts.isAwaitExpression(cur) || ts.isAsExpression(cur)) cur = cur.expression
    if (!ts.isCallExpression(cur)) return undefined
    const callee = cur.expression
    const isRequire = ts.isIdentifier(callee) && callee.text === 'require'
    const isImport = callee.kind === ts.SyntaxKind.ImportKeyword
    if (!isRequire && !isImport) return undefined
    const arg = cur.arguments[0]
    if (arg === undefined) return undefined
    const direct = evalStaticString(arg)
    if (direct !== undefined) return direct
    const unwrappedArg = unwrapExpr(arg)
    return ts.isIdentifier(unwrappedArg) ? stringConsts.get(unwrappedArg.text) : undefined
  }

  const collectImports = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      const clause = node.importClause
      if (OS_SPECIFIERS.has(spec) && clause !== undefined) {
        if (clause.name !== undefined) osBindings.add(clause.name.text)
        if (clause.namedBindings !== undefined) {
          if (ts.isNamespaceImport(clause.namedBindings)) osBindings.add(clause.namedBindings.name.text)
          else if (ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              if ((el.propertyName ?? el.name).text === 'tmpdir') tmpdirBindings.add(el.name.text)
            }
          }
        }
      } else if (PATH_SPECIFIERS.has(spec) && clause !== undefined) {
        if (clause.name !== undefined) pathBindings.add(clause.name.text)
        if (clause.namedBindings !== undefined) {
          if (ts.isNamespaceImport(clause.namedBindings)) pathBindings.add(clause.namedBindings.name.text)
          else if (ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              const imp = (el.propertyName ?? el.name).text
              if (imp === 'join' || imp === 'resolve') joinResolveBindings.add(el.name.text)
            }
          }
        }
      }
    } else if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      if (ts.isIdentifier(node.name)) {
        const value = evalStaticString(node.initializer)
        const list = node.parent
        const isConst = ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0
        if (value !== undefined && isConst) stringConsts.set(node.name.text, value)
        const init = unwrapExpr(node.initializer)
        if (ts.isIdentifier(init)) {
          if (osBindings.has(init.text)) osBindings.add(node.name.text)
          if (pathBindings.has(init.text)) pathBindings.add(node.name.text)
          if (tmpdirBindings.has(init.text)) tmpdirBindings.add(node.name.text)
          if (joinResolveBindings.has(init.text)) joinResolveBindings.add(node.name.text)
        }
      }
      // `const o = require('node:os')` / `const o = await import('node:os')` (BUG-1076).
      const spec = moduleSpecifierOf(node.initializer)
      if (spec !== undefined && (OS_SPECIFIERS.has(spec) || PATH_SPECIFIERS.has(spec))) {
        const isOs = OS_SPECIFIERS.has(spec)
        const namespaceSet = isOs ? osBindings : pathBindings
        const namedSet = isOs ? tmpdirBindings : joinResolveBindings
        if (ts.isIdentifier(node.name)) {
          namespaceSet.add(node.name.text)
        } else if (ts.isObjectBindingPattern(node.name)) {
          for (const el of node.name.elements) {
            if (!ts.isIdentifier(el.name)) continue
            const prop = (el.propertyName ?? el.name).getText(sf).replaceAll(/['"]/gu, '')
            if (isOs && prop === 'tmpdir') namedSet.add(el.name.text)
            if (!isOs && (prop === 'join' || prop === 'resolve')) namedSet.add(el.name.text)
          }
        }
      }
    }
    ts.forEachChild(node, collectImports)
  }
  collectImports(sf)

  let tmpdirCall = false
  let tmpLiteral = false
  let manualRuntimeTmpJoin = false

  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (TMP_PATH_LITERAL_RE.test(node.text)) tmpLiteral = true
    } else if (ts.isTemplateExpression(node)) {
      if (TMP_PATH_LITERAL_RE.test(node.head.text)) tmpLiteral = true
      for (const span of node.templateSpans) {
        if (TMP_PATH_LITERAL_RE.test(span.literal.text)) tmpLiteral = true
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const isTmpdirDirect = ts.isIdentifier(callee) && tmpdirBindings.has(callee.text)
      const isOsTmpdir = ts.isPropertyAccessExpression(callee)
        && ts.isIdentifier(callee.expression)
        && osBindings.has(callee.expression.text)
        && callee.name.text === 'tmpdir'
      const isJoinResolveDirect = ts.isIdentifier(callee) && joinResolveBindings.has(callee.text)
      const isPathJoinResolve = ts.isPropertyAccessExpression(callee)
        && ts.isIdentifier(callee.expression)
        && pathBindings.has(callee.expression.text)
        && (callee.name.text === 'join' || callee.name.text === 'resolve')
      if ((isTmpdirDirect || isOsTmpdir) && node.arguments.length === 0) {
        tmpdirCall = true
      } else if (isJoinResolveDirect || isPathJoinResolve) {
        const strArgs = node.arguments.map(a => evalStaticString(a))
        for (let i = 0; i < strArgs.length; i += 1) {
          const cur = strArgs[i]
          if (cur !== undefined && RUNTIME_TMP_SINGLE_RE.test(cur)) {
            manualRuntimeTmpJoin = true
            break
          }
          if (cur === 'runtime' && strArgs[i + 1] === 'tmp') {
            manualRuntimeTmpJoin = true
            break
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { tmpdirCall, tmpLiteral, manualRuntimeTmpJoin }
}

/**
 * Gate 10: Owned maintenance/check/probe scripts keep temporary artifacts inside `runtime/tmp/`,
 * never writing directly to `/tmp/` or bare `os.tmpdir()`, and never bypassing `tools/dev/tmp.ts`
 * with ad-hoc `join(..., 'runtime', 'tmp', ...)` paths.
 */
export function scratchPathProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    const normalized = normalizeRepoPath(file.path)
    if (SCRATCH_EXEMPT_FILES.has(normalized)) continue
    if (JS_TS_FILE_RE.test(normalized)) {
      const hits = scanScratchAst(file.path, file.text)
      if (hits.tmpdirCall) {
        problems.push(`${file.path}: calls os.tmpdir() — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
      }
      if (hits.tmpLiteral) {
        problems.push(`${file.path}: hardcodes /tmp/ — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
      }
      if (!TMP_ROOT_OWNER_ALLOWLIST.has(normalized) && hits.manualRuntimeTmpJoin) {
        const msg = 'constructs runtime/tmp/ directly — use tmpDir()/mkTmpDir()/scratchDir() from tools/dev/tmp.ts instead'
        problems.push(`${file.path}: ${msg}`)
      }
      continue
    }
    const code = stripCodeComments(file.text, file.path)
    if (/\btmpdir\s*\(\s*\)/.test(code)) {
      problems.push(`${file.path}: calls os.tmpdir() — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
    }
    if (TMP_PATH_LITERAL_RE.test(code)) {
      problems.push(`${file.path}: hardcodes /tmp/ — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
    }
    if (!TMP_ROOT_OWNER_ALLOWLIST.has(normalized) && MANUAL_RUNTIME_TMP_JOIN.test(code)) {
      problems.push(`${file.path}: constructs runtime/tmp/ directly — use tmpDir()/mkTmpDir()/scratchDir() from tools/dev/tmp.ts instead`)
    }
  }
  return problems
}

/**
 * Gate 11b: Tracked text/data/code files must not embed machine-local home paths.
 */
export function machineLocalPathProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    if (file.path.endsWith('safety-isolation.ts') || file.path.endsWith('handoff-core.ts')) continue
    if (HOST_ABS_PATH.test(file.text)) {
      problems.push(`${file.path}: embeds a machine-local absolute home path`)
    }
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
