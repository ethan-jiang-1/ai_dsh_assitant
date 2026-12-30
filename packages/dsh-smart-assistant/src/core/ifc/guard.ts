/**
 * Pure synchronous Lite-IFC hard guard (`checkHardGuardSync`) — B11 + B13 + Phase 0 Contract #6.
 *
 * Mounted in TWO places by `host/ifc-hooks.ts`:
 *   1. Front of `'tools/pre-execute'` (returns `deny` BEFORE any `'ask'` dialog can pop);
 *   2. Irrevocable `ctx.tools.guard(...)` synchronous backstop.
 *
 * Covers root sessions AND delegated subagents (via parentSession clearance/seat inheritance).
 *
 * @module src/core/ifc/guard
 */
import { basename, join } from 'node:path'
import { checkMemoryToolMutationSync } from '../brain/memory-guard.ts'
import { statBoundaryPath } from '../safety/fs.ts'
import {
  matchKnowledgeCollectionPath,
  resolveSeatKnowledgeCollections,
  type ResolvedKnowledgeCollection,
} from '../knowledge/catalog.ts'
import { resolveEffectiveCapabilities } from '../roster/capabilities.ts'
import type { SeatSpec } from '../roster/types.ts'
import {
  SENSITIVE_USER_ENTRIES,
  URL_INVISIBLE_CHARS_RE,
  credentialSegmentOf,
  expandTildePath,
  extractDeclaredPathArgs,
  extractToolPathArgs,
  scanApplyPatchPaths,
  scanUnkeyedPathCandidates,
  scanUrlArgs,
  isForbiddenAuthorizedDir,
  isInsideDir,
  isProtocolRelativeUrl,
  isSensitiveEnvBasename,
  resolveCanonicalSync,
} from './paths.ts'
import { checkWebUrlSsrfSync, parseSsrfUrl } from './ssrf.ts'
import {
  EXTERNAL_WEB_TOOLS,
  HOST_OWN_TOOLS,
  MCP_RESOURCE_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  SHELL_TOOLS,
  SUBAGENT_CONTROL_TOOLS,
  UNSAFE_MCP_TOOLS,
  VERIFY_TOOLS,
  WORKFLOW_TOOLS,
  WRITE_TOOLS,
  classifyMcpToolName,
  isBrowserMcpTool,
  isBrowserOrWebTool,
} from './tool-catalog.ts'
import type { SessionTaintState } from './taint.ts'
import {
  DEFAULT_TOOL_POLICY_SNAPSHOT,
  evaluateToolPolicy,
  TOOL_POLICIES_FILE,
  type ToolPolicySnapshot,
} from './tool-policy.ts'

export interface HardGuardContext {
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
  readonly seat: SeatSpec
  /** Fixed session cwd cached synchronously on `agent/created` from `session.header.cwd`. */
  readonly sessionCwd: string
  /** Optional pre-resolved knowledge collections visible to this seat (P3). */
  readonly knowledgeCollections?: readonly ResolvedKnowledgeCollection[]
  /**
   * Exact canonical host paths of `FileBlock` attachments present in the current session's own
   * events (V6 Slice 1 / P1-1). Strictly per-session read-only allowlist — never the broad
   * `<dshHome>/attachments/` root.
   */
  readonly allowedAttachmentPaths?: readonly string[]
  /**
   * Force case-folded path comparison instead of deriving it from the platform (BUG-168).
   * Omitted in production: the fold is on for `darwin`/`win32` and off elsewhere.
   */
  readonly caseInsensitiveFs?: boolean
  /** Optional compiled Sentinel ToolPolicy snapshot (defaults to {@link DEFAULT_TOOL_POLICY_SNAPSHOT}). */
  readonly toolPolicy?: ToolPolicySnapshot
  /** Optional effective Lite-IFC taint state of the calling session (and plain-subagent ancestors). */
  readonly sessionTaint?: SessionTaintState
  /** Set when `tools.restrict()` could not be installed on initial bind, enforcing fail-closed guard. */
  readonly restrictionFailed?: boolean
  /**
   * Other seats' confidential `authorizedDirs` and knowledge roots (B2-P1-1 / B2-P2-3). Recursive
   * search must never traverse them, even when the caller's own authorized root covers an ancestor.
   */
  readonly otherSeatSensitiveRoots?: readonly string[]
}

export interface ThreePartRefusal {
  readonly reason: string
  readonly impact: string
  readonly howToFix: string
}

/** B13 mandatory three-part refusal copy: `[拒绝原因 / 影响范围 / 怎么改]`. */
export function formatThreePartRefusal(input: ThreePartRefusal): string {
  return `[拒绝原因] ${input.reason} / [影响范围] ${input.impact} / [怎么改] ${input.howToFix}`
}

export { isSensitiveEnvBasename }

/**
 * Platforms whose default volume folds letter case. On those a target that does not exist yet is
 * spelled by the caller, so `<dshHome>/.CREDENTIALS.new.json` and `<dshHome>/.credentials.new.json`
 * name ONE file and a case-sensitive comparison is a bypass (BUG-168).
 */
const CASE_FOLDING_PLATFORMS = new Set<NodeJS.Platform>(['darwin', 'win32'])

/** The only web protocols a browsing/fetching tool may open (BUG-168: blocklist → allowlist). */
const ALLOWED_WEB_URL_RE = /^https?:\/\/\S+$/u

/** Explicitly allowed non-web navigation target (the blank page leaks nothing). */
const ABOUT_BLANK_URL = 'about:blank'

/** Browser/local/executable URI schemes always rejected even for custom MCP resources. */
const FORBIDDEN_RESOURCE_SCHEME_RE = /^(?:file|view-source|javascript|data|vbscript|gophers?|dict|ldaps?):/u
const OUTBOUND_NETWORK_SCHEME_RE = new RegExp(
  '^(?:https?|wss?|s?ftp|ftps|gophers?|dict|ldaps?):',
  'iu',
)
const CUSTOM_RESOURCE_SCHEME_RE = /^[a-z][a-z0-9+.-]*:(?:\/\/)?\S+$/u

/** Build a checkable `https://` candidate that keeps the host WHATWG parsed from the original. */
function ssrfCandidateFromParsedUrl(parsed: URL): string {
  const credentials = parsed.username !== '' || parsed.password !== ''
    ? `${parsed.username}${parsed.password !== '' ? `:${parsed.password}` : ''}@`
    : ''
  return `https://${credentials}${parsed.host}/`
}

/** Normalize `http(s):`, `ws(s):`, `ftp(s):`, `sftp:`, and `//host` URLs into `http(s)://` for SSRF checks (BUG-894, BUG-960, BUG-1023, BUG-1024). */
export function toSsrfCheckCandidate(rawUrl: string): string | undefined {
  const cleaned = rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim()
  if (cleaned.startsWith('//')) {
    // Let WHATWG normalize the authority (IDN / fullwidth / percent / underscore / userinfo) and
    // keep that exact spelling for `checkWebUrlSsrfSync`, which owns the host verdict.
    return isProtocolRelativeUrl(cleaned) ? `https:${cleaned}` : undefined
  }
  const schemeMatch = /^(https?|wss?|s?ftp|ftps):(.*)$/iu.exec(cleaned)
  if (schemeMatch !== null) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase()
    if (scheme === 'http' || scheme === 'https') return cleaned
    // BUG-1023: `ftps`/`sftp` are non-special schemes. Rewriting them to `https:` changes the
    // special-scheme authority grammar (a backslash leaves userinfo), so a URL whose parsed host
    // is 127.0.0.1 could be re-parsed with host evil.com. Check the host of the ORIGINAL spelling.
    const parsedOriginal = parseSsrfUrl(cleaned)
    if (parsedOriginal !== undefined && parsedOriginal.hostname !== '') {
      return ssrfCandidateFromParsedUrl(parsedOriginal)
    }
    // Single-slash forms (`ftp:127.0.0.1/x`, `ftps:127.0.0.1/x`) carry no authority for WHATWG;
    // normalize the slash spelling and let https parse the host.
    const rest = (schemeMatch[2] ?? '').replace(/^[/\\]+/u, '')
    if (rest === '') return undefined
    const normalized = parseSsrfUrl(`https://${rest}`)
    return normalized !== undefined && normalized.hostname !== ''
      ? ssrfCandidateFromParsedUrl(normalized)
      : undefined
  }
  return undefined
}

/** Normalize a candidate URL the way a protocol handler would: drop invisible code points, trim, fold case. */
function normalizeUrlCandidate(rawUrl: string): string {
  return rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim().toLowerCase()
}

/** Printable form of a rejected URL for the refusal copy (never echo control characters). */
function printableUrl(rawUrl: string): string {
  return rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim().slice(0, 160)
}

/**
 * True only for plain public web URLs and `about:blank`. The previous blocklist tested
 * `/^\s*file:/u`, which let `view-source:file:`, `\0file:` and `javascript:` through to the browser.
 */
function isAllowedWebUrl(rawUrl: string): boolean {
  const normalized = normalizeUrlCandidate(rawUrl)
  return normalized === ABOUT_BLANK_URL || ALLOWED_WEB_URL_RE.test(normalized)
}

function isAllowedMcpResourceUri(rawUrl: string): boolean {
  const normalized = normalizeUrlCandidate(rawUrl)
  if (normalized === ABOUT_BLANK_URL || FORBIDDEN_RESOURCE_SCHEME_RE.test(normalized)) {
    return false
  }
  return CUSTOM_RESOURCE_SCHEME_RE.test(normalized)
}

/** One authorized directory resolved to its canonical spelling, keeping the declared mode. */
export interface CanonicalAuthorizedDir {
  readonly canonical: string
  readonly mode: 'read' | 'read-write'
  readonly raw: string
}

export function matchesCredentialPath(
  canonicalTarget: string,
  dshHomeCanonical: string | undefined,
  userHomeCanonical: string | undefined,
  fold: (value: string) => string,
  inside: (target: string, root: string) => boolean,
): string | undefined {
  const base = fold(basename(canonicalTarget))
  if (isSensitiveEnvBasename(base)) {
    return '.env secret file'
  }
  // `<dshHome>/.credentials*` anywhere below the DSH home — a `.credentials/<file>` directory was
  // invisible to the old basename-only test (B2-P2-1).
  if (dshHomeCanonical !== undefined && inside(canonicalTarget, dshHomeCanonical)) {
    const relativePath = fold(canonicalTarget).slice(fold(dshHomeCanonical).length)
    if (relativePath.split(/[/\\]+/u).some(segment => segment.startsWith('.credentials'))) {
      return 'DSH credentials file (<dshHome>/.credentials*)'
    }
  }
  if (userHomeCanonical !== undefined) {
    for (const entry of SENSITIVE_USER_ENTRIES) {
      if (inside(canonicalTarget, join(userHomeCanonical, entry.rel))) return entry.label
    }
  }
  return undefined
}

/**
 * The one authorized directory that OWNS `canonicalTarget`: the LONGEST matching root wins, so a
 * nested `read` sub-directory can never be shadowed by a broader `read-write` parent (BUG-168).
 * Equal-length roots resolve to the stricter `read` mode.
 */
export function matchAuthorizedDir(
  authorized: readonly CanonicalAuthorizedDir[],
  canonicalTarget: string,
  fold: (value: string) => string,
  inside: (target: string, root: string) => boolean,
): CanonicalAuthorizedDir | undefined {
  let matched: CanonicalAuthorizedDir | undefined
  let matchedLength = -1
  for (const dir of authorized) {
    if (!inside(canonicalTarget, dir.canonical)) continue
    const length = fold(dir.canonical).length
    const stricterTie = length === matchedLength && dir.mode === 'read' && matched?.mode === 'read-write'
    if (length > matchedLength || stricterTie) {
      matched = dir
      matchedLength = length
    }
  }
  return matched
}

/** Existence probe for a canonical path through its parent-directory boundary (no symlink following). */
function guardPathExists(canonical: string): boolean {
  return statBoundaryPath(canonical, 'hard-guard path probe').kind === 'ok'
}

/**
 * Pure synchronous hard-deny predicate (zero async/Promise, zero side effects).
 * Returns a three-part denial string when blocked, or `undefined` when permitted.
 */
export function checkHardGuardSync(
  ctx: HardGuardContext,
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  // 1. Global belt-and-suspenders: working_directory mutation is ALWAYS forbidden
  if (toolName === 'working_directory' || toolName === 'change_working_directory') {
    return formatThreePartRefusal({
      reason: '工作目录切换工具（working_directory）已在安全策略层全局禁用。',
      impact: `工具 ${toolName} 已被硬拒绝，当前席位工作目录保持不变。`,
      howToFix: '请直接在当前干净工作台或已显式授权目录中使用相对/绝对路径，勿尝试切换 cwd。',
    })
  }

  // 2. Phase 0 Contract #6: unconditionally block unsafe Playwright MCP code execution
  if (UNSAFE_MCP_TOOLS.has(toolName) || (toolName.startsWith('mcp__') && toolName.toLowerCase().includes('run_code_unsafe'))) {
    return formatThreePartRefusal({
      reason: `浏览器高危代码执行工具 ${toolName} 已被默认策略硬拒绝。`,
      impact: '已阻止在浏览器宿主上下文执行任意未受控脚本。',
      howToFix: '改用标准导航/读取工具，或先由主人评估并在本地受控工具中处理。',
    })
  }

  // 2a. Unconditionally block subagent-control tools to prevent cross-tier messaging/listing bypasses.
  if (SUBAGENT_CONTROL_TOOLS.has(toolName)) {
    return formatThreePartRefusal({
      reason: `跨会话子代理控制工具 ${toolName} 已在安全策略层全局禁用。`,
      impact: '已阻断绕过 cabinet_ask Lite-IFC 审批门的跨档通信与代理枚举信道。',
      howToFix: '如需委派或联系专席，请通过受污点与审批门控管的 cabinet_ask 发起单跳请托。',
    })
  }

  // 2b. Fail-closed backstop when initial `tools.restrict()` failed on an agent scope (BUG-625)
  if (ctx.restrictionFailed === true && !HOST_OWN_TOOLS.has(toolName)) {
    return formatThreePartRefusal({
      reason: `会话工具白名单收窄失败（restrictionFailed），安全兜底已锁死非宿主工具 ${toolName}。`,
      impact: '已防止在 tools.restrict() 异常后出现全量工具暴露的 fail-open 安全窗口。',
      howToFix: '请重启或新建会话，并检查控制台中的 tools.restrict 异常原因。',
    })
  }

  const isShellOrTerminal = SHELL_TOOLS.has(toolName) || toolName.startsWith('terminal_')
  // 3. Physical tier reinforcement: sealed never runs web/browser/mcp/shell/terminal/workflow; external never runs shell/terminal/workflow
  if (ctx.seat.preset === 'cabinet-sealed') {
    if (
      EXTERNAL_WEB_TOOLS.has(toolName)
      || toolName.startsWith('mcp__')
      || MCP_RESOURCE_TOOLS.has(toolName)
      || isShellOrTerminal
      || WORKFLOW_TOOLS.has(toolName)
    ) {
      return formatThreePartRefusal({
        reason: `内密核算档（cabinet-sealed）物理禁止外网工具、外部 MCP、无约束 Shell 与编排工具（${toolName}）。`,
        impact: '已阻断潜在的数据外泄通道。',
        howToFix: '请使用本地无网确定性工具 cabinet_calc、read_document 与 verify_deliverable。',
      })
    }
  }
  if (ctx.seat.preset === 'cabinet-external' && (isShellOrTerminal || toolName === 'session_recall' || toolName === 'cabinet_calc' || WORKFLOW_TOOLS.has(toolName))) {
    return formatThreePartRefusal({
      reason: `情报外联档（cabinet-external）物理禁止 Shell、脚本编排、离线计算器与跨会话检索（${toolName}）。`,
      impact: '已阻止不可信外源输入借助 Shell、工作流或会话历史越界读取机密。',
      howToFix: '请使用 tool-web 与受围栏保护的 read_document 完成调研，再交付给协调席综合判断。',
    })
  }
  const caps = resolveEffectiveCapabilities(ctx.seat)
  const readOnlyRefusal = (): string => formatThreePartRefusal({
    reason: `席位 "${ctx.seat.id}" 已声明只读文件能力（capabilities.tools.fsMode: read-only），禁止执行写入工具 ${toolName}。`,
    impact: '本次文件写入已被同步硬拒，磁盘未修改。',
    howToFix: '请仅输出评审/分析意见，或由主人在席位配置中将 fsMode 调整为 read-write。',
  })
  if (caps.fsMode === 'read-only' && WRITE_TOOLS.has(toolName)) {
    return readOnlyRefusal()
  }
  if (caps.denyNativeTools.includes(toolName)) {
    return formatThreePartRefusal({
      reason: `席位 "${ctx.seat.id}" 已声明禁用工具 ${toolName}（capabilities.tools.disableNativeTools）。`,
      impact: '本次调用已被同步硬拒。',
      howToFix: '请改用本席允许的工具，或由主人在席位能力配置中解除该工具禁用。',
    })
  }
  const policyDecision = evaluateToolPolicy(ctx.toolPolicy ?? DEFAULT_TOOL_POLICY_SNAPSHOT, ctx.seat, toolName, args)
  if (!policyDecision.allowed || policyDecision.risk === 'deny') {
    return formatThreePartRefusal({
      reason: policyDecision.reason ?? `工具 ${toolName} 被 Sentinel ToolPolicy 拒绝（当前档位：${ctx.seat.preset}）。`,
      impact: '本次调用已被同步硬拒（fail-closed 边界保护）。',
      howToFix: '请仅使用当前隔离档位授权的工具或 MCP 服务，或在伴生/本地 tool-policies.yaml 中明确授权安全档位。',
    })
  }
  const isMcpTool = toolName.startsWith('mcp__')
  // BUG-655: `git commit`/`sqlite run` style tools carry payloads under these keys, not `content`.
  const hasMcpWriteArg = isMcpTool
    && [
      'content', 'edits', 'patch', 'new_string', 'newText', 'bytes',
      'files', 'data', 'body', 'sql', 'script', 'command', 'payload', 'values',
      'records', 'rows', 'document', 'fields', 'properties', 'set',
    ].some(k => args[k] !== undefined)
  // BUG-655: `write` is conservative by construction — a KNOWN write verb is always a write, an
  // unclassifiable action is a write unless the principal declared `risk: read` for it in
  // `tool-policies.yaml` (`readOnlyIntent`), so a new verb can never silently escape the fences.
  const mcpVerb = isMcpTool ? classifyMcpToolName(toolName).verb : 'read'
  const isMcpMutating = isMcpTool && (
    mcpVerb === 'write'
    || (mcpVerb === 'unknown' && policyDecision.readOnlyIntent !== true)
    || policyDecision.risk === 'local-draft'
    || policyDecision.risk === 'external-approval'
    || hasMcpWriteArg
  )
  const isMcpLocalFsWrite = isMcpTool
    && policyDecision.pathSemantics !== 'remote-route'
    && isMcpMutating
  if (caps.fsMode === 'read-only' && isMcpLocalFsWrite) {
    return readOnlyRefusal()
  }

  const isBrowserMcp = isBrowserMcpTool(toolName) || policyDecision.channelKind === 'browser'
  const isPublicWebOrBrowser = isBrowserOrWebTool(toolName)
    || policyDecision.channelKind === 'browser'
    || policyDecision.channelKind === 'web-fetch'
  // BUG-744: walk URL-like argument values with a node budget (not a depth cap) and fail closed
  // when the budget is exhausted instead of silently missing a nested URL.
  const urlScan = scanUrlArgs(args)
  if (urlScan.truncated) {
    return formatThreePartRefusal({
      reason: `工具 ${toolName} 的参数结构过于复杂，无法完成 URL 围栏检查（fail-closed）。`,
      impact: '已同步阻断本次调用，避免深层嵌套参数绕过 SSRF / 机密外联 URL 检查。',
      howToFix: '请简化工具参数结构后重试，或把 URL 放在顶层已知参数里。',
    })
  }
  // B2-P2-4: `read_mcp_resource` carries its URL in `uri`/`url`, so it uses the same outbound
  // HTTP(S) argument check as `mcp__*` (a confidentialRead session must be hard-denied, not asked).
  const hasHttpUrlArg = (toolName.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(toolName))
    && urlScan.values.some(u => OUTBOUND_NETWORK_SCHEME_RE.test(normalizeUrlCandidate(u)) || isProtocolRelativeUrl(u))

  // 3b. Dual-mounted Lite-IFC session taint enforcement (BUG-620 + BUG-638 + requiresCleanOrigin backstop)
  if (ctx.sessionTaint !== undefined) {
    if (policyDecision.taint.requiresCleanOrigin && ctx.sessionTaint.untrustedInput) {
      return formatThreePartRefusal({
        reason: `受控外发/敏感工具 ${toolName} 要求干净会话起点（requiresCleanOrigin），禁止在已读不可信外源数据的会话执行。`,
        impact: '当前会话持有 untrustedInput 污点，本次工具调用已被同步硬拒。',
        howToFix: '请开启未读外源数据的新会话，或由干净主理人核对后再执行该动作。',
      })
    }
    const isOutboundMcpOrResource = toolName.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(toolName)
    if (ctx.sessionTaint.confidentialRead && (isPublicWebOrBrowser || hasHttpUrlArg)) {
      return formatThreePartRefusal({
        reason: `当前会话已持有 confidentialRead 机密污点，严禁继续调用公网、浏览器或含 HTTP(S) 外链参数的工具 ${toolName}。`,
        impact: '已同步阻断潜在的机密数据经公网检索、网页抓取、浏览器导航或外联 URL 参数外泄。',
        howToFix: '如需基于公开信息调研，请开启无密级污点的新会话，或经 `cabinet_ask` 审批后脱敏转交。',
      })
    }
    if (ctx.sessionTaint.confidentialRead && ctx.sessionTaint.untrustedInput && (isPublicWebOrBrowser || isOutboundMcpOrResource)) {
      return formatThreePartRefusal({
        reason: `当前会话同时持有机密污点（confidentialRead）与外部不可信输入（untrustedInput），触发致命三角同步硬拒，禁止执行外联工具 ${toolName}。`,
        impact: '已阻断不可信输入借助外联 MCP 或共享资源工具外泄机密载荷。',
        howToFix: '请新开无机密与不可信污点的干净会话处理后续外部交互。',
      })
    }
  }

  const dshHomeCanonical = resolveCanonicalSync(ctx.dshHome, ctx.sessionCwd)
  const userHomeCanonical = resolveCanonicalSync(ctx.userHome, ctx.sessionCwd)
  const dataDirCanonical = resolveCanonicalSync(ctx.dataDir, ctx.sessionCwd)
  const deskDirCanonical = resolveCanonicalSync(ctx.deskDir, ctx.sessionCwd)
  const confidentialCanonical = resolveCanonicalSync(ctx.confidentialDir, ctx.sessionCwd)
  const dreamRootCanonical = resolveCanonicalSync(join(dataDirCanonical, 'shared', 'dream'), ctx.sessionCwd)
  const sessionsCanonical = resolveCanonicalSync(join(ctx.dshHome, 'sessions'), ctx.sessionCwd)
  const advisorsRootCanonical = resolveCanonicalSync(join(ctx.dataDir, 'advisors'), ctx.sessionCwd)
  const ownAdvisorCanonical = resolveCanonicalSync(join(ctx.dataDir, 'advisors', ctx.seat.id), ctx.sessionCwd)
  const authorizedCanonical: readonly CanonicalAuthorizedDir[] = ctx.seat.authorizedDirs
    .map(entry => ({
      canonical: resolveCanonicalSync(entry.path, ctx.sessionCwd),
      mode: entry.mode,
      raw: entry.path,
    }))
    // BUG-664: `authorizedDirs` is the widest read/write grant a seat has, so it is re-checked at
    // THIS seam instead of trusting whichever loader produced the seat. The load-time validator is
    // pure core and cannot know the host's `userHome`/`dshHome`; a hand-edited `seat.yaml`, an
    // installed pack, or a symlink that realpaths into the home all arrive here. A forbidden root is
    // dropped, which fails closed (the seat loses the grant) rather than open.
    .filter(entry => isForbiddenAuthorizedDir(entry.canonical, {
      userHome: userHomeCanonical,
      dshHome: dshHomeCanonical,
      dataDir: dataDirCanonical,
    }) === undefined)
  const knowledgeCollections = ctx.knowledgeCollections ?? resolveSeatKnowledgeCollections({
    dataDir: ctx.dataDir,
    seat: ctx.seat,
    boundaries: { userHome: ctx.userHome, dshHome: ctx.dshHome, dataDir: ctx.dataDir },
  })

  // BUG-168: one fold/containment pair for every path decision below. On a case-insensitive volume a
  // not-yet-created target is spelled by the caller, so comparing spellings verbatim let
  // `<dshHome>/.CREDENTIALS.new.json` and `~/.AWS/credentials` through.
  const caseFold = ctx.caseInsensitiveFs ?? CASE_FOLDING_PLATFORMS.has(process.platform)
  const fold = (value: string): string => caseFold ? value.toLowerCase() : value
  const inside = (target: string, root: string): boolean => isInsideDir(fold(target), fold(root))
  const sameFile = (target: string, other: string): boolean => fold(target) === fold(other)
  const allowedAttachmentSet = new Set(
    (ctx.allowedAttachmentPaths ?? []).map(p => fold(resolveCanonicalSync(p, ctx.sessionCwd))),
  )
  // B2-P1-4: oversized dispatch replies spill into host-owned, classification-separated subtrees of
  // `<dataDir>/shared/` (never the shared desk). External-tier seats can never read them and no seat
  // may write them through raw file tools.
  const dispatchSpillRoots = [
    resolveCanonicalSync(join(dataDirCanonical, 'shared', 'dispatches'), ctx.sessionCwd),
    resolveCanonicalSync(join(confidentialCanonical, 'dispatches'), ctx.sessionCwd),
  ]
  const otherSeatSensitiveRoots = (ctx.otherSeatSensitiveRoots ?? [])
    .map(p => resolveCanonicalSync(p, ctx.sessionCwd))
  const isDispatchSpillTarget = (canonicalPath: string): boolean =>
    dispatchSpillRoots.some(root => inside(canonicalPath, root))
  const dshHomeRuntimeRoots = ['skills', 'profiles', 'packs']
    .map(dir => resolveCanonicalSync(join(dshHomeCanonical, dir), ctx.sessionCwd))
  const isHostOwnedAdvisorSkillDir = (canonicalPath: string): boolean => {
    if (!inside(canonicalPath, advisorsRootCanonical)) return false
    const rel = fold(canonicalPath).slice(fold(advisorsRootCanonical).length).replace(/^[/\\]+/u, '').replaceAll('\\', '/')
    return /^[^/]+\/skills(?:\/|$)/u.test(rel)
  }
  const isReservedKnowledgeDir = (canonicalPath: string): boolean => {
    if (inside(canonicalPath, join(dataDirCanonical, 'shared', 'knowledge'))) return true
    if (!inside(canonicalPath, advisorsRootCanonical)) return false
    const rel = fold(canonicalPath).slice(fold(advisorsRootCanonical).length).replace(/^[/\\]+/u, '').replaceAll('\\', '/')
    return /^[^/]+\/knowledge(?:\/|$)/u.test(rel)
  }

  // 4. URL checks: strict web/browser allowlist for web/browser tools, custom resource URI rules for
  // `read_mcp_resource`, and scheme/SSRF-only checks for ordinary non-browser companion MCP tools (BUG-627 + BUG-638).
  const isWebOrBrowser = isPublicWebOrBrowser
  const isMcpResource = toolName === 'read_mcp_resource'
  for (const url of urlScan.values) {
    const normalizedUrl = normalizeUrlCandidate(url)
    if (isMcpResource) {
      if (!isAllowedMcpResourceUri(url)) {
        return formatThreePartRefusal({
          reason: `严禁通过 ${toolName} 访问非授权的本地或伪协议地址（${printableUrl(url)}）。`,
          impact: '已阻止资源工具借 file:/view-source:/javascript:/data: 等协议与控制字符变形读取本地磁盘或执行脚本。',
          howToFix: '仅允许 https://、http:// 与服务端授权的非危险 MCP 资源 URI；本地文件请使用受围栏检查的文件工具。',
        })
      }
      const resSsrfCandidate = toSsrfCheckCandidate(url)
      if (resSsrfCandidate !== undefined) {
        const ssrfReason = checkWebUrlSsrfSync(resSsrfCandidate)
        if (ssrfReason !== undefined) {
          return formatThreePartRefusal({
            reason: `SSRF 边界拦截：${ssrfReason}（${printableUrl(url)}）。`,
            impact: '已阻止资源工具访问本机回环、局域网/内网服务、云元数据地址或含内嵌凭据的目标。',
            howToFix: '请仅抓取公网可访问的 http(s) 域名或公网地址；本机文件请使用受围栏检查的文件读取工具。',
          })
        }
      }
      continue
    }

    if (isWebOrBrowser) {
      if (!isAllowedWebUrl(url)) {
        return formatThreePartRefusal({
          reason: `严禁通过 ${toolName} 访问非授权的本地或伪协议地址（${printableUrl(url)}）。`,
          impact: '已阻止浏览器或抓取工具借 file:/view-source:/javascript:/data: 等协议与控制字符变形读取本地磁盘或执行脚本。',
          howToFix: '仅允许 https://、http:// 与 about:blank；本地文件请使用受围栏检查的文件工具。',
        })
      }
      if (normalizedUrl !== ABOUT_BLANK_URL) {
        const ssrfReason = checkWebUrlSsrfSync(url)
        if (ssrfReason !== undefined) {
          return formatThreePartRefusal({
            reason: `SSRF 边界拦截：${ssrfReason}（${printableUrl(url)}）。`,
            impact: '已阻止浏览器/抓取工具访问本机回环、局域网/内网服务、云元数据地址或含内嵌凭据的目标。',
            howToFix: '请仅抓取公网可访问的 http(s) 域名或公网地址；本机文件请使用受围栏检查的文件读取工具。',
          })
        }
      }
      continue
    }

    if (FORBIDDEN_RESOURCE_SCHEME_RE.test(normalizedUrl)) {
      return formatThreePartRefusal({
        reason: `严禁通过 ${toolName} 传递非授权本地或伪协议地址（${printableUrl(url)}）。`,
        impact: '已阻止通过 file:/view-source:/javascript:/data:/vbscript: 协议读取本地磁盘或执行脚本。',
        howToFix: '请仅传入合法业务字符串或公网 https:// / http:// 地址；本地文件请使用受围栏检查的文件工具。',
      })
    }
    if (toolName.startsWith('mcp__')) {
      const ssrfCandidate = toSsrfCheckCandidate(url)
      if (ssrfCandidate !== undefined) {
        const ssrfReason = checkWebUrlSsrfSync(ssrfCandidate)
        if (ssrfReason !== undefined) {
          return formatThreePartRefusal({
            reason: `SSRF 边界拦截：${ssrfReason}（${printableUrl(url)}）。`,
            impact: '已阻止 MCP 工具访问本机回环、局域网/内网服务、云元数据地址或含内嵌凭据的目标。',
            howToFix: '请仅指定公网可访问的 http(s)/ws(s) 域名或公网地址；本机文件请使用受围栏检查的文件读取工具。',
          })
        }
      }
    }
  }

  // 5. Path checks for path-bearing tools (with omitted path defaulting to sessionCwd!)
  const keyedPathArgs = extractToolPathArgs(toolName, args, ctx.sessionCwd)
  // BUG-1026: ToolPolicy.pathArgs is documented for ANY tool; gating it on `mcp__*` silently
  // dropped a principal's declared path keys on non-MCP tools.
  const declaredScan = extractDeclaredPathArgs(args, policyDecision.pathArgs)
  if (declaredScan.error !== undefined) {
    return formatThreePartRefusal({
      reason: `工具 ${toolName}：${declaredScan.error}。`,
      impact: '已同步阻断本次调用，避免非字符串或超限嵌套包装绕过声明式路径围栏。',
      howToFix: '请将声明的路径参数传为单个合法路径字符串或路径字符串数组后重试。',
    })
  }
  const declaredPathSet = new Set(declaredScan.values)
  // BUG-824: `apply_patch` paths live in the free-form `input` patch text. A patch the scanner
  // cannot read must fail closed here instead of reaching the patch executor with zero fence
  // targets (the keyed extractor alone would return [] and skip every path fence below).
  if (toolName === 'apply_patch') {
    const patchScan = scanApplyPatchPaths(args.input)
    if (patchScan.malformed !== undefined) {
      return formatThreePartRefusal({
        reason: `工具 apply_patch 的补丁文本无法解析，无法完成路径围栏检查（fail-closed）：${patchScan.malformed}。`,
        impact: '已同步阻断本次补丁调用，避免未解析的补丁路径绕过凭据 / 控制面 / 跨密级路径围栏。',
        howToFix: '请按 *** Begin Patch / *** End Patch 语法重写补丁，并用 *** Add File: / *** Update File: / *** Delete File: / *** Move to: 头标明每个目标路径。',
      })
    }
  }
  // BUG-663: an `mcp__*` schema belongs to a companion plugin, so its argument names are not
  // knowable here. Key-based extraction therefore has to be paired with a VALUE-driven pass:
  // anything that unambiguously names a local location is fenced too, whatever it is called.
  // The two axes differ in one way only — for an unkeyed candidate the *allowlist* half of 5c is
  // applied only when the path exists. Without that gate a business route string such as
  // `/graphql` would be mistaken for a host path (the regression BUG-653 fixed). Every DENY rule
  // (credentials, control plane, sessions, confidential vault, sibling advisors, host-owned
  // files, read-only authorized dirs) applies regardless of existence.
  // BUG-743: the unkeyed value walk is bounded by a node budget, not a recursion depth cap;
  // exhausted budget → fail closed (never silently skip a deep path value).
  const unkeyedScan = isMcpTool ? scanUnkeyedPathCandidates(args) : { values: [] as readonly string[], truncated: false }
  if (unkeyedScan.truncated) {
    return formatThreePartRefusal({
      reason: `工具 ${toolName} 的参数结构过于复杂，无法完成路径围栏检查（fail-closed）。`,
      impact: '已同步阻断本次调用，避免深层嵌套参数绕过凭据/控制面/跨密级路径围栏。',
      howToFix: '请简化工具参数结构后重试，或把本地路径放在顶层已知参数里。',
    })
  }
  const unkeyedPathArgs = isMcpTool
    ? unkeyedScan.values.filter(candidate => !keyedPathArgs.includes(candidate) && !declaredPathSet.has(candidate))
    : []
  const fenceTargets: ReadonlyArray<{ readonly raw: string; readonly unkeyed: boolean; readonly declared: boolean }> = [
    ...declaredScan.values.map(raw => ({ raw, unkeyed: false, declared: true })),
    ...keyedPathArgs.filter(raw => !declaredPathSet.has(raw)).map(raw => ({ raw, unkeyed: false, declared: false })),
    ...unkeyedPathArgs.map(raw => ({ raw, unkeyed: true, declared: false })),
  ]
  const isWrite = WRITE_TOOLS.has(toolName) || isMcpMutating
  const isRecursiveSearch = RECURSIVE_SEARCH_TOOLS.has(toolName)
  const isVerifyTool = VERIFY_TOOLS.has(toolName)
  const isNonBrowserMcp = isMcpTool && !isBrowserMcp
  const isSubtreeTool = isRecursiveSearch || isVerifyTool || (isNonBrowserMcp && policyDecision.pathSemantics !== 'remote-route')
  const isControlPlaneTarget = (canonical: string, foldedCanonical: string): boolean => {
    const sharedRoot = join(dataDirCanonical, 'shared')
    return sameFile(canonical, join(dataDirCanonical, 'cabinet.yaml'))
      || sameFile(canonical, join(dataDirCanonical, 'pack.yaml'))
      || sameFile(canonical, join(dataDirCanonical, TOOL_POLICIES_FILE))
      || sameFile(canonical, join(dataDirCanonical, '.pack-lock.json'))
      || sameFile(canonical, join(dataDirCanonical, 'dispatches.json'))
      || inside(canonical, join(dataDirCanonical, 'audit'))
      || inside(canonical, dreamRootCanonical)
      || (inside(canonical, sharedRoot) && foldedCanonical.endsWith('.json'))
      || (inside(canonical, join(dataDirCanonical, 'advisors')) && (caseFold
        ? /[/\\]seat\.yaml$/u.test(foldedCanonical)
        : /[/\\]seat\.yaml$/u.test(canonical)))
  }

  for (const { raw: rawPath, unkeyed, declared } of fenceTargets) {
    const canonical = resolveCanonicalSync(expandTildePath(rawPath, ctx.userHome), ctx.sessionCwd)
    const foldedCanonical = fold(canonical)
    // The authorized dir that OWNS this target (longest prefix, BUG-168); reused by every fence.
    const matchedAuth = matchAuthorizedDir(authorizedCanonical, canonical, fold, inside)
    const matchedKnowledge = matchKnowledgeCollectionPath(canonical, knowledgeCollections, caseFold)

    // 5a. All seats (including non-browser MCP): unconditional credential & secret directory hard deny
    // BUG-652: name-based credential segments are home-independent, so a knowledge mount root that
    // happens to contain `.ssh`/`.aws`/... can never open them through the collection whitelist.
    const credHit = matchesCredentialPath(canonical, dshHomeCanonical, userHomeCanonical, fold, inside)
      ?? (credentialSegmentOf(canonical) !== undefined
        ? `credential directory segment "${credentialSegmentOf(canonical)}"`
        : undefined)
      ?? (isSubtreeTool && inside(dshHomeCanonical, canonical)
        ? 'DSH credentials root (<dshHome>/.credentials*)'
        : isSubtreeTool
          ? SENSITIVE_USER_ENTRIES
            .map(entry => ({ label: entry.label, path: join(userHomeCanonical, entry.rel) }))
            .find(({ path }) => inside(path, canonical))?.label
          : undefined)
    if (credHit !== undefined) {
      return formatThreePartRefusal({
        reason: `所有席位均禁止访问或递归检索凭据敏感路径（命中 ${credHit}）。`,
        impact: `工具 ${toolName} 对 "${rawPath}" 的访问已被硬拒绝。`,
        howToFix: '请改用已授权的具体业务目录或工作台文件，切勿读取或递归搜索系统与 DSH 凭据根目录。',
      })
    }

    // 5a-1. Unconditionally block all seats and tools (native + MCP + browser) from shared/dream/ control plane
    const hitsDreamControlPlane = inside(canonical, dreamRootCanonical)
      || (isSubtreeTool && inside(dreamRootCanonical, canonical))
    if (hitsDreamControlPlane) {
      return formatThreePartRefusal({
        reason: `所有席位与工具均禁止直接访问或递归检索 shared/dream/ 整理控制面（${rawPath}）。`,
        impact: `工具 ${toolName} 对 "${rawPath}" 的读写与目录枚举已被同步硬拒。`,
        howToFix: 'DREAM 整理状态与回滚日志仅由宿主协调器及记忆面板托管，请勿在席位会话中直接读取、搜索或改写 shared/dream/。',
      })
    }

    // 5a-2. Unconditionally block any MCP tool (including read-only MCP) from touching Cabinet control plane (BUG-637)
    if (isMcpTool && isControlPlaneTarget(canonical, foldedCanonical)) {
      return formatThreePartRefusal({
        reason: `外部 MCP 工具 ${toolName} 禁止访问幕僚团控制面文件（${rawPath}）。`,
        impact: '已阻断通过伴生 MCP 读取或篡改名册、策略、污点或派单账本。',
        howToFix: '控制面状态仅由宿主 API 与内置协调器管理，勿向 MCP 工具传入控制面路径。',
      })
    }

    // Only companion MCP tools explicitly declared with `pathSemantics: 'remote-route'` skip local 5c/5d
    // fences, and ONLY when the target does NOT touch dshHome/dataDir/deskDir/authorizedDirs or an existing local file (BUG-637).
    // BUG-654: defence in depth — even when the principal declared `remote-route`, a write or a
    // non-read risk never earns the exemption.
    if (
      !unkeyed
      && !declared
      && isNonBrowserMcp
      && policyDecision.pathSemantics === 'remote-route'
      && !isWrite
      && policyDecision.risk === 'read'
      && !inside(canonical, dshHomeCanonical)
      && !inside(canonical, dataDirCanonical)
      && !inside(canonical, deskDirCanonical)
      && matchedAuth === undefined
      && !guardPathExists(canonical)
    ) {
      continue
    }

    // 5b. MCP browser file upload fence: only allow files explicitly inside deskDir or authorizedDirs
    if (isBrowserMcp && (!unkeyed || isWrite || guardPathExists(canonical))) {
      const inAllowedUploadRoot =
        inside(canonical, deskDirCanonical)
        || matchedAuth !== undefined
      if (!inAllowedUploadRoot) {
        return formatThreePartRefusal({
          reason: `浏览器工具 ${toolName} 引用了未授权的本地文件路径（${rawPath}）。`,
          impact: '已阻止未授权本地文件上传或暴露给外部网页。',
          howToFix: '请先将明确可外发的文件放入干净工作台或经主人显式授权目录后再操作。',
        })
      }
    }

    // 5c. External-tier / internal-clearance read & search fence
    if (ctx.seat.preset === 'cabinet-external' || ctx.seat.clearance === 'internal') {
      if (inside(canonical, sessionsCanonical) || (isSubtreeTool && inside(sessionsCanonical, canonical))) {
        return formatThreePartRefusal({
          reason: '情报外联档（internal 密级）严禁读取或递归检索 <dshHome>/sessions/ 会话日志目录。',
          impact: `工具 ${toolName} 访问 "${rawPath}"（真实路径触及 sessions/）已被阻断。`,
          howToFix: '如需历史背景，请由主人或协调席摘录脱敏要点后转交。',
        })
      }
      if (inside(canonical, confidentialCanonical) || (isSubtreeTool && inside(confidentialCanonical, canonical))) {
        return formatThreePartRefusal({
          reason: '情报外联档（internal 密级）严禁访问或递归检索 shared/confidential/ 高管机密目录。',
          impact: `工具 ${toolName} 对 "${rawPath}" 的访问会触及机密目录，已被阻断。`,
          howToFix: '机密资料仅供 confidential 密级席位处理；请改在工作台检索或直接读取允许的共享文件（如 shared/MEMORY.md、shared/commitments.md）。',
        })
      }
      // Block peeking into other advisors' private memory/soul directories (including ancestor grep/glob/verify)
      if (
        (inside(canonical, advisorsRootCanonical) && !inside(canonical, ownAdvisorCanonical))
        || (isSubtreeTool && inside(advisorsRootCanonical, canonical) && !inside(canonical, ownAdvisorCanonical))
      ) {
        return formatThreePartRefusal({
          reason: `情报外联档严禁跨席读取或递归检索其他幕僚私有目录（${rawPath}）。`,
          impact: '已隔离其他席位的私有记忆与主题档案。',
          howToFix: '仅可访问本席目录、共享工作台或经主人显式授权的目录。',
        })
      }
      // B2-P1-1 + B2-P2-3: recursive search over a parent collection/root must not traverse the
      // nested `excludedRoots` of any collection or another seat's confidential authorized/knowledge
      // roots. Those paths are excluded from `kb_search` and direct reads; grep/glob/verify (and
      // local-fs MCP subtree arguments) must not become the side door around them.
      // Both directions matter: a subtree target that is an ANCESTOR of a protected root would
      // traverse it, and a target that is a DESCENDANT of (or equal to) that root would read it
      // directly. Reading `corp/secret/payroll.md` with a parent `authorizedDirs` grant must not
      // bypass a sibling confidential / excluded root.
      const coversOrIsInside = (root: string): boolean => inside(root, canonical) || inside(canonical, root)
      const coveredExcludedRoots = knowledgeCollections
        .flatMap(col => col.excludedRoots ?? [])
        .filter(coversOrIsInside)
      const coveredSiblingRoots = otherSeatSensitiveRoots.filter(coversOrIsInside)
      if (coveredExcludedRoots.length > 0 || coveredSiblingRoots.length > 0) {
        return formatThreePartRefusal({
          reason: `情报外联档严禁访问或递归检索知识库排除根、其他席位机密目录（或其祖先/子路径）（${rawPath}）。`,
          impact: '已阻断通过 glob/grep/verify 或本地 MCP 子树参数绕过 excludedRoots 与他席机密授权目录围栏。',
          howToFix: '请把检索目标收窄到允许集合内的具体子目录，避开 excludedRoots 与他席私有路径。',
        })
      }
      // B2-P1-4: dispatch spill files live in host-owned subtrees of shared/, never on the shared
      // desk; cabinet-external may neither read them nor traverse an ancestor that covers them.
      if (ctx.seat.preset === 'cabinet-external'
        && (isDispatchSpillTarget(canonical)
          || (isSubtreeTool && dispatchSpillRoots.some(root => inside(root, canonical))))) {
        return formatThreePartRefusal({
          reason: `情报外联档严禁读取或递归检索宿主派单溢写目录（${rawPath}）。`,
          impact: '已阻止外联席位读取内部派单回传的完整落盘内容。',
          howToFix: '请由主理人摘录脱敏要点后转交，勿尝试读取 shared/dispatches 或机密派单溢写。',
        })
      }
      // Strict positive allowlist for external tier. Reads may reach the desk, this seat's own
      // directory and non-confidential shared notes; writes reach ONLY the desk and explicitly
      // read-write authorized dirs. The host's control plane (shared/*.json, cabinet.yaml,
      // dispatches.json, audit) is never a writable surface for any seat (BUG-143).
      // BUG-373: `verify_deliverable` may ONLY target `deskDir` or explicitly authorized dirs.
      const sharedRoot = join(dataDirCanonical, 'shared')
      const sharedKnowledgeRoot = join(sharedRoot, 'knowledge')
      if (isSubtreeTool && inside(sharedKnowledgeRoot, canonical)) {
        return formatThreePartRefusal({
          reason: '情报外联档严禁递归检索 shared/knowledge/ 知识库根；请只读取已解析且非机密的集合。',
          impact: '已阻止通过 glob/grep 绕过集合级 classification 围栏。',
          howToFix: '请在允许的集合路径内检索，或请主人提升密级/转移资料。',
        })
      }
      const controlPlane = isControlPlaneTarget(canonical, foldedCanonical)
      // BUG-663: for an unkeyed candidate the positive allowlist only decides a path that actually
      // exists on disk. A non-existent value is a business string until proven otherwise; every
      // DENY above already ran for it independently of existence.
      // BUG-673: a not-yet-existing write target must not switch off the positive allowlist — the
      // previous `existsSync`-only gate let an unkeyed MCP write tool create files anywhere.
      const allowlistApplies = !unkeyed || isWrite || guardPathExists(canonical)
      const allowedExternal = controlPlane
        ? false
        : inside(canonical, deskDirCanonical)
          || (!isWrite && !isVerifyTool && inside(canonical, ownAdvisorCanonical))
          || (!isWrite && !isVerifyTool && inside(canonical, sharedRoot)
            && !inside(canonical, confidentialCanonical)
            && !inside(canonical, sharedKnowledgeRoot))
          || (!isWrite && !isVerifyTool && sameFile(canonical, join(dataDirCanonical, 'USER.md')))
          || (!isWrite && !isVerifyTool && matchedKnowledge.matched && matchedKnowledge.classification !== 'confidential')
          || (!isWrite && !isVerifyTool && allowedAttachmentSet.has(foldedCanonical))
          || (matchedAuth !== undefined && (!isWrite || matchedAuth.mode === 'read-write'))
      if (allowlistApplies && !allowedExternal) {
        return formatThreePartRefusal({
          reason: `路径 "${rawPath}" 不在情报外联档的允许访问边界内。`,
          impact: `工具 ${toolName} 越界读取/写入已被同步硬拒（真实路径：${canonical}）。`,
          howToFix: '请在干净工作台内操作，或请主人在 Cabinet 面板为本席显式授权该目录。',
        })
      }
    }

    // 5d. Protected core brain files (`USER.md` & `shared/MEMORY.md`) & read-only authorized dir enforcement
    if (isWrite) {
      const userMdCanonical = join(dataDirCanonical, 'USER.md')
      const sharedMemCanonical = join(dataDirCanonical, 'shared', 'MEMORY.md')
      // Host-owned state and personas are not agent-writable surfaces: the UI/API owns them, and a
      // file-tool write here bypasses validation, audit and the memory guard (BUG-143).
      const hostOwned =
        isControlPlaneTarget(canonical, foldedCanonical)
        || inside(canonical, join(dataDirCanonical, 'skills'))
        || dispatchSpillRoots.some(root => inside(canonical, root))
        || dshHomeRuntimeRoots.some(root => inside(canonical, root))
        || isHostOwnedAdvisorSkillDir(canonical)
        || (inside(canonical, join(dataDirCanonical, 'advisors')) && (caseFold
          ? /(?:soul|memory)\.md$/u.test(foldedCanonical)
          : /(?:SOUL|MEMORY)\.md$/u.test(canonical)))
      if (hostOwned) {
        return formatThreePartRefusal({
          reason: `宿主拥有的控制面/人设文件（${toolName} → ${rawPath}）禁止通过底层文件工具改写。`,
          impact: '本次写入已被同步硬拒，宿主状态与席位人设保持不变。',
          howToFix: '请在 Cabinet 面板/记忆面板中操作；记忆条目走 remember_preference，人设与配置走宿主 API。',
        })
      }
      // BUG-746: the commitments ledger is a host-owned hot-memory file (prompt budget <= 1,500
      // chars); like USER.md / shared/MEMORY.md it must not be rewritten by a raw file tool.
      if (sameFile(canonical, join(dataDirCanonical, 'shared', 'commitments.md'))) {
        return formatThreePartRefusal({
          reason: `承诺台账 shared/commitments.md 禁止通过底层文件工具（${toolName}）直接改写，以免绕过格式校验与来源锚点污染全席热记忆。`,
          impact: `本次 ${toolName} 写入已被同步拦截，承诺台账保持不变。`,
          howToFix: '请通过「例行事务」承诺面板或宿主 API 增改承诺条目，不要用 write/edit 直接改写该文件。',
        })
      }
      if (sameFile(canonical, userMdCanonical) || sameFile(canonical, sharedMemCanonical)) {
        const fileLabel = sameFile(canonical, userMdCanonical) ? 'USER.md' : 'shared/MEMORY.md'
        return formatThreePartRefusal({
          reason: `核心档案 ${fileLabel} 禁止通过底层文件工具（${toolName}）直接改写，以免触发工作区外提权弹窗或绕过记忆防投毒闸门。`,
          impact: `本次 ${toolName} 写入已被同步拦截，原文件未修改。`,
          howToFix: '请改用内置工具 remember_preference（支持可选 replaces 参数原地替换既有条目、免提权直写并附带一键撤回）；非主理人席位请在回复中提出建议交由主理人或主人确认。',
        })
      }
      if ((matchedKnowledge.matched && matchedKnowledge.readOnly === true) || isReservedKnowledgeDir(canonical)) {
        return formatThreePartRefusal({
          reason: `知识库集合 "${matchedKnowledge.collection?.id ?? rawPath}" 为只读参考面，禁止通过 ${toolName} 写入或修改。`,
          impact: `对 "${rawPath}" 的写入已被同步硬拒，知识库原文保持不变。`,
          howToFix: '请将分析产出写入干净工作台 deliverables/，或把长期沉淀写入本席 topics/*.md；如需更新知识库原文，请由宿主托管入库或由主人在外部/面板维护。',
        })
      }
      if (matchedAuth !== undefined && matchedAuth.mode === 'read') {
        return formatThreePartRefusal({
          reason: `授权目录 "${matchedAuth.raw}" 为只读权限（mode: read），禁止写入或修改。`,
          impact: `工具 ${toolName} 对 "${rawPath}" 的写入已被阻断。`,
          howToFix: '请将交付物写入干净工作台 deliverables/，或请主人在面板将该目录升级为 read-write。',
        })
      }
      // Also enforce 200-line / 25 KB cap symmetrically on write AND edit for MEMORY.md!
      const capError = checkMemoryToolMutationSync(canonical, toolName, args)
      if (capError !== undefined) return capError
    }
  }

  return undefined
}
