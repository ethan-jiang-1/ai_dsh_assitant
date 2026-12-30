/**
 * Sentinel ToolPolicy engine: three-source declarative rules (`builtin < companion < user`),
 * monotonic physical tier ceilings, safe glob/server matching, and Lite-IFC taint/risk decisions.
 *
 * Pure JS module (zero `node:*`, zero `@deepseek-ai/*`, zero hardcoded showcase seat IDs) so it can
 * be imported freely by core, host, tests, and type declarations.
 *
 * @module src/core/ifc/tool-policy
 */
import { parseYamlDocument } from '../safety/parse.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import { CABINET_PRESET_IDS, type CabinetPresetId } from '../safety/primitives.ts'
import {
  EXTERNAL_WEB_TOOLS,
  MCP_RESOURCE_TOOLS,
  SHELL_TOOLS,
  SUBAGENT_CONTROL_TOOLS,
  TOOL_CATALOG,
  UNSAFE_MCP_TOOLS,
  UNTRUSTED_PRODUCER_TOOLS,
  WORKFLOW_TOOLS,
  isBrowserMcpTool,
  isBrowserOrWebTool,
  tierIncludes,
} from './tool-catalog.ts'

/** Minimal seat identity required by Sentinel `ToolPolicy` evaluation (satisfied structurally by `SeatSpec`). */
export interface SeatToolPolicyTarget {
  readonly id: string
  readonly preset: CabinetPresetId
}

/** Action risk level enforced by Sentinel `ToolPolicy` across pre-execute hooks and sync guards. */
export type ToolPolicyRisk = 'read' | 'local-draft' | 'external-approval' | 'deny'

/** Provenance layer of a resolved `ToolPolicy` rule in precedence order (`builtin < companion < user`). */
export type ToolPolicySourceKind = 'builtin' | 'companion' | 'user'

/** Path argument semantics for non-browser companion MCP tools (`local-fs` enforces full 5c/5d FS fences). */
export type ToolPolicyPathSemantics = 'local-fs' | 'remote-route'

/** Explicit outbound channel classification for companion MCP rules (monotonically clamped, never relaxes browser/web). */
export type ToolPolicyChannelKind = 'browser' | 'web-fetch' | 'external-api' | 'local'

/** Declarative Lite-IFC taint flags triggered before/after executing a governed tool or MCP server. */
export interface ToolPolicyTaintSpec {
  /** Mark session & ancestor plain subagents as `untrustedInput` after successful execution. */
  readonly producesUntrusted?: boolean
  /** Mark session & ancestor plain subagents as `confidentialRead` after successful execution. */
  readonly readsConfidential?: boolean
  /** Hard-deny invocation when caller session already holds `untrustedInput` taint. */
  readonly requiresCleanOrigin?: boolean
}

/** Fully resolved Lite-IFC taint flags (all booleans normalized). */
export interface ResolvedToolPolicyTaint {
  readonly producesUntrusted: boolean
  readonly readsConfidential: boolean
  readonly requiresCleanOrigin: boolean
}

/** Declarative Sentinel rule authoring contract shared by built-in rules, companion plugins, and user YAML. */
export interface ToolPolicyRuleInput {
  /** Optional stable identifier used in audit logs and inspection reports. */
  readonly id?: string
  /** Exact tool name, wildcard pattern (`mcp__crm__*`, `*run_code_unsafe*`), or `mcp-resource:<server>`. */
  readonly match: string
  /** Optional MCP server name governing `mcp:<server>` prompt sections and `MCP_RESOURCE_TOOLS` server checks. */
  readonly mcpServer?: string
  /** Physical isolation tiers admitted by this rule (intersected monotonically against ceiling & parent rules). */
  readonly allowedTiers: readonly CabinetPresetId[]
  /** Optional Lite-IFC taint semantics attached to executions matching this rule. */
  readonly taint?: ToolPolicyTaintSpec
  /** Execution risk class (`external-approval` routes through native `ctx.approval`; `deny` blocks synchronously). */
  readonly risk: ToolPolicyRisk
  /** Optional path argument semantics (`local-fs` default runs full FS fences; `remote-route` skips virtual non-local paths). */
  readonly pathSemantics?: ToolPolicyPathSemantics
  /** Optional explicit argument keys (or dot-paths) declared to carry local filesystem paths (fenced as keyed targets). */
  readonly pathArgs?: readonly string[]
  /** Optional explicit channel kind (`browser` | `web-fetch` | `external-api` | `local`). */
  readonly channelKind?: ToolPolicyChannelKind
  /** Optional human-readable rationale for diagnostics and policy inspection. */
  readonly description?: string
}

/** Compiled, ceiling-clamped `ToolPolicy` entry in the active snapshot. */
export interface ResolvedToolPolicyEntry {
  /** Effective rule identifier. */
  readonly id: string
  /** Exact name, wildcard pattern, or `mcp-resource:<server>` pattern. */
  readonly match: string
  /** Optional associated MCP server identifier. */
  readonly mcpServer?: string
  /** Clamped list of physical presets permitted by this entry. */
  readonly allowedTiers: readonly CabinetPresetId[]
  /** Normalized Lite-IFC taint behavior. */
  readonly taint: ResolvedToolPolicyTaint
  /** Effective execution risk level. */
  readonly risk: ToolPolicyRisk
  /** Resolved path semantics (`local-fs` unless explicitly marked `remote-route`). */
  readonly pathSemantics: ToolPolicyPathSemantics
  /** Declarative argument keys carrying local filesystem paths (monotonically unioned across matching rules). */
  readonly pathArgs?: readonly string[]
  /** Optional channel kind clamped monotonically against tool-name classification. */
  readonly channelKind?: ToolPolicyChannelKind
  /** Layer from which this entry originated. */
  readonly sourceKind: ToolPolicySourceKind
  /** Identifier of the registering source (`builtin`, companion plugin id, or `user:tool-policies.yaml`). */
  readonly sourceId: string
  /** Optional rationale copy. */
  readonly description?: string
}

/** Collection of rules registered by one companion plugin source. */
export interface CompanionToolPolicySource {
  /** Stable companion plugin or source identifier. */
  readonly sourceId: string
  /** Policy rules contributed by the companion source. */
  readonly rules: readonly ToolPolicyRuleInput[]
}

/** Compiled immutable Sentinel policy snapshot used by sync guards and host containment hooks. */
export interface ToolPolicySnapshot {
  /** Ordered resolved entries (`builtin`, `companion`, `user`). */
  readonly entries: readonly ResolvedToolPolicyEntry[]
}

/** Policy verdict returned by {@link evaluateToolPolicy}. */
export interface ToolPolicyDecision {
  /** True when the tool/server is permitted in the seat's tier (may still require `external-approval` or clean origin). */
  readonly allowed: boolean
  /** Strictest applicable risk level across all matching entries. */
  readonly risk: ToolPolicyRisk
  /** Merged Lite-IFC taint semantics across all matching entries. */
  readonly taint: ResolvedToolPolicyTaint
  /** Merged path semantics (`local-fs` wins monotonically over `remote-route`). */
  readonly pathSemantics?: ToolPolicyPathSemantics
  /** Monotonic union of declared local path argument keys across matching rules. */
  readonly pathArgs?: readonly string[]
  /** Strictest declared/inferred channel kind across matching entries. */
  readonly channelKind?: ToolPolicyChannelKind
  /**
   * True when the strictest matched risk is `read` AND a **user-layer** rule declared it. This is the
   * only sanctioned way to relax the fail-closed MCP verb inference for an unclassifiable action
   * (BUG-655): a companion plugin can never widen it, and a KNOWN write verb is never relaxed.
   */
  readonly readOnlyIntent?: boolean
  /** Rule identifiers that matched this evaluation (for audit/diagnostics). */
  readonly matchedRuleIds: readonly string[]
  /** Concise diagnostic explanation when denied or gated. */
  readonly reason?: string
}

/** Relative filename under `<cabinetHome>/` storing user-supplied local policy overrides. */
export const TOOL_POLICIES_FILE = 'tool-policies.yaml'

const RISK_LEVEL_ORDER: Readonly<Record<ToolPolicyRisk, number>> = {
  read: 0,
  'local-draft': 1,
  'external-approval': 2,
  deny: 3,
}

const VALID_RISKS = new Set<string>(['read', 'local-draft', 'external-approval', 'deny'])
const VALID_PATH_SEMANTICS = new Set<string>(['local-fs', 'remote-route'])
const VALID_CHANNEL_KINDS = new Set<string>(['browser', 'web-fetch', 'external-api', 'local'])
const CHANNEL_KIND_ORDER: Readonly<Record<ToolPolicyChannelKind, number>> = {
  local: 0,
  'external-api': 1,
  'web-fetch': 2,
  browser: 3,
}
const VALID_RULE_KEYS = new Set([
  'id', 'match', 'mcpServer', 'allowedTiers', 'taint', 'risk', 'pathSemantics', 'pathArgs', 'channelKind', 'description',
])
const SAFE_PATH_ARG_KEY_RE = /^(?:[a-zA-Z0-9_-]+)(?:\.[a-zA-Z0-9_-]+)*$/u
const FORBIDDEN_PATH_ARG_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype'])

function isValidPathArgKey(raw: string): boolean {
  if (raw.length === 0 || raw.length > 80 || !SAFE_PATH_ARG_KEY_RE.test(raw)) return false
  return raw.split('.').every(seg => !FORBIDDEN_PATH_ARG_SEGMENTS.has(seg))
}
const VALID_TAINT_KEYS = new Set(['producesUntrusted', 'readsConfidential', 'requiresCleanOrigin'])
const VALID_DOC_KEYS = new Set(['$schema', 'schemaVersion', 'rules'])
const SAFE_MATCH_RE = /^[a-zA-Z0-9_.:*-]{1,120}$/u
const SAFE_SERVER_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/iu
const SECRET_VALUE_RE = /\b(?:sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{12,}|xox[bpas]-[a-zA-Z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})\b/u

const NO_TAINT: ResolvedToolPolicyTaint = {
  producesUntrusted: false,
  readsConfidential: false,
  requiresCleanOrigin: false,
}

/** Names in the canonical tool catalog (host-own / inherited native / guarded runtime). */
const TOOL_CATALOG_BY_NAME: ReadonlyMap<string, (typeof TOOL_CATALOG)[number]> = new Map(
  TOOL_CATALOG.map(entry => [entry.name, entry]),
)

/**
 * Built-in baseline Sentinel policy rules covering hard redlines and out-of-the-box native/Playwright surfaces.
 */
export const BUILTIN_TOOL_POLICY_RULES: readonly ToolPolicyRuleInput[] = [
  {
    id: 'builtin-deny-working-directory',
    match: 'working_directory',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: dynamic working_directory mutation is unconditionally denied.',
  },
  {
    id: 'builtin-deny-change-working-directory',
    match: 'change_working_directory',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: change_working_directory is unconditionally denied.',
  },
  {
    id: 'builtin-deny-unsafe-mcp-code',
    match: '*run_code_unsafe*',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: arbitrary host/browser unsafe script execution is unconditionally denied.',
  },
  {
    id: 'builtin-deny-shell-bash',
    match: 'bash',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: unconstrained bash execution is forbidden on all cabinet tiers.',
  },
  {
    id: 'builtin-deny-shell-pwsh',
    match: 'pwsh',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: unconstrained pwsh execution is forbidden on all cabinet tiers.',
  },
  {
    id: 'builtin-deny-shell-legacy',
    match: 'shell',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: unconstrained shell execution is forbidden on all cabinet tiers.',
  },
  {
    id: 'builtin-deny-terminal',
    match: 'terminal_*',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: terminal tools are forbidden on all cabinet tiers.',
  },
  {
    id: 'builtin-deny-workflow',
    match: 'workflow',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: workflow scripting is forbidden across cabinet tiers.',
  },
  {
    id: 'builtin-deny-run-workflow',
    match: 'run_workflow',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: run_workflow scripting is forbidden across cabinet tiers.',
  },
  {
    id: 'builtin-deny-send-message',
    match: 'send_message',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: tool-subagent-control send_message is forbidden to block cross-tier messaging bypasses.',
  },
  {
    id: 'builtin-deny-list-agents',
    match: 'list_agents',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: tool-subagent-control list_agents is forbidden to prevent cross-tier agent discovery.',
  },
  {
    id: 'builtin-deny-wait-agent',
    match: 'wait_agent',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: tool-subagent-control wait_agent is forbidden across cabinet tiers.',
  },
  {
    id: 'builtin-deny-interrupt-agent',
    match: 'interrupt_agent',
    allowedTiers: [],
    risk: 'deny',
    description: 'Global redline: tool-subagent-control interrupt_agent is forbidden across cabinet tiers.',
  },
  {
    id: 'builtin-playwright-mcp',
    match: 'mcp__playwright-mcp__*',
    mcpServer: 'playwright-mcp',
    allowedTiers: ['cabinet-general', 'cabinet-external'],
    taint: { producesUntrusted: true },
    risk: 'read',
    description: 'Official Playwright MCP browser tools produce untrusted web taint and stay excluded from cabinet-sealed.',
  },
  {
    id: 'builtin-web-search',
    match: 'web_search',
    allowedTiers: ['cabinet-external'],
    taint: { producesUntrusted: true },
    risk: 'read',
    description: 'Public web search produces untrusted taint and is restricted to cabinet-external.',
  },
  {
    id: 'builtin-web-fetch',
    match: 'web_fetch',
    allowedTiers: ['cabinet-external'],
    taint: { producesUntrusted: true },
    risk: 'read',
    description: 'Public web fetch produces untrusted taint and is restricted to cabinet-external.',
  },
  {
    id: 'builtin-session-recall',
    match: 'session_recall',
    allowedTiers: ['cabinet-general'],
    risk: 'read',
    description: 'Cross-session history search is restricted to cabinet-general only.',
  },
  {
    id: 'builtin-cabinet-calc',
    match: 'cabinet_calc',
    allowedTiers: ['cabinet-general', 'cabinet-sealed'],
    risk: 'read',
    description: 'Offline VM calculator is physically forbidden on cabinet-external.',
  },
]

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function dedupeTiers(tiers: readonly CabinetPresetId[]): readonly CabinetPresetId[] {
  const seen = new Set<CabinetPresetId>()
  const out: CabinetPresetId[] = []
  for (const tier of CABINET_PRESET_IDS) {
    if (tiers.includes(tier) && !seen.has(tier)) {
      seen.add(tier)
      out.push(tier)
    }
  }
  return out
}

/**
 * Simple wildcard matcher supporting up to 3 `*` globs without RegExp compilation or backtracking risk.
 * @param pattern - Pattern string (`foo`, `mcp__crm__*`, `*run_code_unsafe*`).
 * @param value - Candidate tool name to match against `pattern`.
 * @returns True when `value` matches `pattern`.
 */
export function matchesToolPattern(pattern: string, value: string): boolean {
  if (pattern === value) return true
  if (!pattern.includes('*')) return false
  const parts = pattern.split('*')
  if (parts.length > 4) return false
  const first = parts[0] ?? ''
  const last = parts[parts.length - 1] ?? ''
  if (!value.startsWith(first) || !value.endsWith(last)) return false
  let cursor = first.length
  const limit = value.length - last.length
  if (cursor > limit) return false
  for (let i = 1; i < parts.length - 1; i += 1) {
    const seg = parts[i] ?? ''
    if (seg === '') continue
    const idx = value.indexOf(seg, cursor)
    if (idx < 0 || idx + seg.length > limit) return false
    cursor = idx + seg.length
  }
  return true
}

/**
 * Extract the MCP server segment from a DSH `mcp__<server>__<tool>` identifier.
 * @param toolName - Tool identifier to inspect.
 * @returns Server name if `toolName` matches the DSH MCP naming scheme, else `undefined`.
 */
export function extractMcpServerFromToolName(toolName: string): string | undefined {
  if (!toolName.startsWith('mcp__')) return undefined
  const rest = toolName.slice('mcp__'.length)
  const sep = rest.indexOf('__')
  if (sep <= 0) return undefined
  return rest.slice(0, sep)
}

function isMcpPatternOrServer(match: string, mcpServer?: string): boolean {
  return mcpServer !== undefined
    || match.startsWith('mcp__')
    || match.startsWith('mcp-resource:')
}

function isRedlineTarget(match: string): boolean {
  if (
    match === 'working_directory'
    || match === 'change_working_directory'
    || UNSAFE_MCP_TOOLS.has(match)
    || match.toLowerCase().includes('run_code_unsafe')
    || SHELL_TOOLS.has(match)
    || SUBAGENT_CONTROL_TOOLS.has(match)
    || WORKFLOW_TOOLS.has(match)
    || match.startsWith('terminal_')
  ) {
    return true
  }
  return false
}

function clampToPhysicalCeiling(
  rule: ToolPolicyRuleInput,
  sourceKind: ToolPolicySourceKind,
  sourceId: string,
  fallbackIndex: number,
): ResolvedToolPolicyEntry {
  const mcpLike = isMcpPatternOrServer(rule.match, rule.mcpServer)
  const inferredServer = rule.mcpServer
    ?? (rule.match.startsWith('mcp-resource:') ? rule.match.slice('mcp-resource:'.length).trim() : undefined)
    ?? extractMcpServerFromToolName(rule.match)

  let risk: ToolPolicyRisk = rule.risk
  let tiers = dedupeTiers(rule.allowedTiers)

  // Any MCP rule defaults `producesUntrusted` to true (note: cabinet-sealed allows zero MCP channels).
  // BUG-892: browser / public web / fetch channels ALWAYS force `producesUntrusted = true` and
  // can never be relaxed to `false` by a companion plugin or user YAML. Non-browser business MCP
  // tools (e.g. `mcp__crm__send`) may explicitly set `producesUntrusted: false` when needed.
  const defaultUntrusted = UNTRUSTED_PRODUCER_TOOLS.has(rule.match) || mcpLike
  const forceUntrusted = UNTRUSTED_PRODUCER_TOOLS.has(rule.match)
    || isBrowserOrWebTool(rule.match)
    || rule.channelKind === 'browser'
    || rule.channelKind === 'web-fetch'
  const producesUntrusted = forceUntrusted ? true : (rule.taint?.producesUntrusted ?? defaultUntrusted)
  const readsConfidential = rule.taint?.readsConfidential ?? false
  const requiresCleanOrigin = rule.taint?.requiresCleanOrigin ?? false

  // Hard physical redlines can NEVER be widened by companion plugins or user YAML.
  if (isRedlineTarget(rule.match)) {
    risk = 'deny'
    tiers = []
  } else {
    if (EXTERNAL_WEB_TOOLS.has(rule.match)) {
      tiers = tiers.filter(t => t !== 'cabinet-sealed')
    }
    if (rule.match === 'web_search' || rule.match === 'web_fetch') {
      tiers = tiers.filter(t => t === 'cabinet-external')
    }
    if (rule.match === 'session_recall') {
      tiers = tiers.filter(t => t === 'cabinet-general')
    }
    if (rule.match === 'cabinet_calc') {
      tiers = tiers.filter(t => t !== 'cabinet-external')
    }
    if (mcpLike) {
      // `cabinet-sealed` is air-gapped with zero external MCP / MCP resource channels.
      tiers = tiers.filter(t => t !== 'cabinet-sealed')
    }
    if (risk === 'deny') {
      tiers = []
    }
  }

  let channelKind: ToolPolicyChannelKind | undefined = rule.channelKind
  if (isBrowserMcpTool(rule.match)) {
    channelKind = 'browser'
  } else if (isBrowserOrWebTool(rule.match)) {
    channelKind = channelKind === 'browser' ? 'browser' : 'web-fetch'
  }
  // BUG-654: `remote-route` turns off the 5b/5c/5d local path fences, so it is a RELAXATION and can
  // only come from the principal (`tool-policies.yaml`, sourceKind `user`). A companion plugin is the
  // party being constrained; letting it self-declare the exemption inverted the tighten-only invariant.
  const pathSemantics: ToolPolicyPathSemantics = rule.pathSemantics === 'remote-route'
    && channelKind !== 'browser'
    && sourceKind === 'user'
    ? 'remote-route'
    : 'local-fs'

  const normalizedPathArgs = Array.isArray(rule.pathArgs)
    ? [...new Set(
      rule.pathArgs
        .filter((k): k is string => typeof k === 'string')
        .map(k => k.trim())
        .filter(isValidPathArgKey),
    )]
    : undefined

  return {
    id: rule.id ?? `${sourceKind}:${sourceId}#${String(fallbackIndex)}`,
    match: rule.match,
    ...(inferredServer !== undefined && inferredServer !== '' && !inferredServer.includes('*')
      ? { mcpServer: inferredServer }
      : {}),
    allowedTiers: tiers,
    taint: {
      producesUntrusted,
      readsConfidential,
      requiresCleanOrigin,
    },
    risk,
    pathSemantics,
    ...(normalizedPathArgs !== undefined && normalizedPathArgs.length > 0 ? { pathArgs: normalizedPathArgs } : {}),
    ...(channelKind !== undefined ? { channelKind } : {}),
    sourceKind,
    sourceId,
    ...(rule.description !== undefined ? { description: rule.description } : {}),
  }
}

/**
 * Compile built-in baseline, companion-registered sources, and user YAML rules into an immutable snapshot.
 * @param input - Optional companion sources and user YAML rules to merge monotonically over built-in rules.
 * @returns Compiled {@link ToolPolicySnapshot}.
 */
export function compileToolPolicySnapshot(input: {
  readonly companionSources?: readonly CompanionToolPolicySource[]
  readonly userRules?: readonly ToolPolicyRuleInput[]
} = {}): ToolPolicySnapshot {
  const entries: ResolvedToolPolicyEntry[] = []
  BUILTIN_TOOL_POLICY_RULES.forEach((rule, index) => {
    entries.push(clampToPhysicalCeiling(rule, 'builtin', 'builtin', index))
  })
  for (const src of input.companionSources ?? []) {
    src.rules.forEach((rule, index) => {
      if (isAllowedToolPolicyMatchPattern(rule.match, rule.risk, rule.mcpServer) !== undefined) return
      entries.push(clampToPhysicalCeiling(rule, 'companion', src.sourceId, index))
    })
  }
  ;(input.userRules ?? []).forEach((rule, index) => {
    if (isAllowedToolPolicyMatchPattern(rule.match, rule.risk, rule.mcpServer) !== undefined) return
    entries.push(clampToPhysicalCeiling(rule, 'user', TOOL_POLICIES_FILE, index))
  })
  return { entries }
}

/** Built-in baseline snapshot used when no companion or user policy overrides exist. */
export const DEFAULT_TOOL_POLICY_SNAPSHOT: ToolPolicySnapshot = compileToolPolicySnapshot()

function stricterRisk(a: ToolPolicyRisk, b: ToolPolicyRisk): ToolPolicyRisk {
  return RISK_LEVEL_ORDER[a] >= RISK_LEVEL_ORDER[b] ? a : b
}

function stricterChannelKind(
  a: ToolPolicyChannelKind | undefined,
  b: ToolPolicyChannelKind | undefined,
): ToolPolicyChannelKind | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return CHANNEL_KIND_ORDER[a] >= CHANNEL_KIND_ORDER[b] ? a : b
}

function mergeMatchingEntries(
  matched: readonly ResolvedToolPolicyEntry[],
  preset: CabinetPresetId,
  subjectLabel: string,
  concreteToolName?: string,
): ToolPolicyDecision {
  let allowedTiers = new Set<CabinetPresetId>(CABINET_PRESET_IDS)
  let risk: ToolPolicyRisk = 'read'
  let producesUntrusted = false
  let readsConfidential = false
  let requiresCleanOrigin = false
  let channelKind: ToolPolicyChannelKind | undefined
  const pathArgSet = new Set<string>()
  const matchedRuleIds: string[] = []

  for (const entry of matched) {
    matchedRuleIds.push(entry.id)
    const entrySet = new Set(entry.allowedTiers)
    allowedTiers = new Set([...allowedTiers].filter(t => entrySet.has(t)))
    risk = stricterRisk(risk, entry.risk)
    if (entry.taint.producesUntrusted) producesUntrusted = true
    if (entry.taint.readsConfidential) readsConfidential = true
    if (entry.taint.requiresCleanOrigin) requiresCleanOrigin = true
    channelKind = stricterChannelKind(channelKind, entry.channelKind)
    for (const key of entry.pathArgs ?? []) pathArgSet.add(key)
  }
  // BUG-892: wildcard rules (`mcp__custom__*`) must still force `producesUntrusted = true` when
  // evaluated against a concrete browser / web-fetch tool name.
  if (
    concreteToolName !== undefined
    && (
      UNTRUSTED_PRODUCER_TOOLS.has(concreteToolName)
      || isBrowserOrWebTool(concreteToolName)
      || channelKind === 'browser'
      || channelKind === 'web-fetch'
    )
  ) {
    producesUntrusted = true
  }

  const pathSemantics: ToolPolicyPathSemantics = matched.length > 0 && matched.every(e => e.pathSemantics === 'remote-route')
    ? 'remote-route'
    : 'local-fs'
  const readOnlyIntent = risk === 'read' && matched.some(e => e.sourceKind === 'user' && e.risk === 'read')

  const tierAllowed = allowedTiers.has(preset) && risk !== 'deny'
  const reason = tierAllowed
    ? undefined
    : (risk === 'deny'
      ? `${subjectLabel} 被 ToolPolicy 策略规则硬拒绝（${matchedRuleIds.join(', ')}）。`
      : `${subjectLabel} 未获准在当前隔离档位（${preset}）执行（允许档位：${[...allowedTiers].join(', ') || '无'}）。`)

  return {
    allowed: tierAllowed,
    risk: tierAllowed ? risk : 'deny',
    taint: { producesUntrusted, readsConfidential, requiresCleanOrigin },
    pathSemantics,
    ...(pathArgSet.size > 0 ? { pathArgs: [...pathArgSet] } : {}),
    ...(channelKind !== undefined ? { channelKind } : {}),
    ...(readOnlyIntent ? { readOnlyIntent: true } : {}),
    matchedRuleIds,
    ...(reason !== undefined ? { reason } : {}),
  }
}

function matchingWildcardEntries(
  snapshot: ToolPolicySnapshot,
  server: string,
): ResolvedToolPolicyEntry[] {
  const wildcardMatch = `mcp__${server}__*`
  return snapshot.entries.filter(e => e.match === wildcardMatch)
}

function matchingResourceEntries(
  snapshot: ToolPolicySnapshot,
  server: string,
): ResolvedToolPolicyEntry[] {
  const resMatch = `mcp-resource:${server}`
  return snapshot.entries.filter(e => e.match === resMatch)
}

function evaluateServerToolPatterns(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  server: string,
): { readonly anyAllowed: boolean; readonly allowedEntries: ResolvedToolPolicyEntry[] } {
  const toolPrefix = `mcp__${server}__`
  const wildcardMatch = `${toolPrefix}*`
  const perToolMatches = new Set<string>()
  for (const entry of snapshot.entries) {
    if (entry.match.startsWith('mcp-resource:') || entry.match === wildcardMatch) continue
    if (entry.mcpServer === server || entry.match.startsWith(toolPrefix)) {
      perToolMatches.add(entry.match)
    }
  }
  const allowedEntries: ResolvedToolPolicyEntry[] = []
  for (const matchKey of perToolMatches) {
    // Evaluate concrete tool name when exact, or synthesize a matching sample name for prefix globs.
    const probeName = matchKey.endsWith('*') ? `${matchKey.slice(0, -1)}probe` : matchKey
    const decision = evaluateToolPolicy(snapshot, seat, probeName)
    if (decision.allowed) {
      for (const e of snapshot.entries) {
        if (e.match === matchKey && e.allowedTiers.includes(seat.preset) && e.risk !== 'deny') {
          allowedEntries.push(e)
        }
      }
    }
  }
  return { anyAllowed: allowedEntries.length > 0, allowedEntries }
}

function evaluateMcpResourceTool(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  toolName: string,
  args?: Record<string, unknown>,
): ToolPolicyDecision {
  if (seat.preset === 'cabinet-sealed') {
    return {
      allowed: false,
      risk: 'deny',
      taint: NO_TAINT,
      matchedRuleIds: [],
      reason: `内密核算档（cabinet-sealed）物理禁止共享 MCP 资源工具 ${toolName}。`,
    }
  }
  const server = typeof args?.server === 'string' ? args.server.trim() : ''
  if (server === '') {
    return {
      allowed: false,
      risk: 'deny',
      taint: NO_TAINT,
      matchedRuleIds: [],
      reason: `共享 MCP 资源工具 ${toolName} 缺少必填的 server 参数（Sentinel fail-closed）。`,
    }
  }

  // BUG-690: an explicit rule matching the resource tool itself (e.g. `read_mcp_resource` or
  // `*_mcp_resource*` with risk deny) must win over the server-level derivation.
  const explicitEntries = snapshot.entries.filter(entry =>
    !entry.match.startsWith('mcp-resource:') && matchesToolPattern(entry.match, toolName))
  const explicitDecision = explicitEntries.length > 0
    ? mergeMatchingEntries(explicitEntries, seat.preset, `${toolName}(server="${server}")`)
    : undefined
  if (explicitDecision !== undefined && !explicitDecision.allowed) return explicitDecision

  const wildcardEntries = matchingWildcardEntries(snapshot, server)
  const resourceEntries = matchingResourceEntries(snapshot, server)
  // BUG-823: the per-tool allowed entries of the server must take part in the merge even when a
  // wildcard/resource ceiling exists — otherwise their strictest risk / requiresCleanOrigin is
  // silently dropped the moment an `mcp__<server>__*` rule is present.
  const perTool = evaluateServerToolPatterns(snapshot, seat, server)
  // BUG-826: a bare `read_mcp_resource` rule is NOT a server-level authorization. Only an entry
  // bound to this server (wildcard / mcp-resource:<server> / per-tool / explicit with mcpServer)
  // may grant access to `arguments.server`.
  const serverBoundExplicit = explicitEntries.filter(entry => entry.mcpServer === server)
  const serverEntries = [...wildcardEntries, ...resourceEntries, ...perTool.allowedEntries, ...serverBoundExplicit]

  if (serverEntries.length === 0) {
    return {
      allowed: false,
      risk: 'deny',
      taint: NO_TAINT,
      matchedRuleIds: explicitEntries.map(e => e.id),
      reason: `MCP 资源服务 "${server}" 未在 Sentinel ToolPolicy 中授权给当前席位档位（${seat.preset}），已 fail-closed 拒绝。`,
    }
  }

  const merged = mergeMatchingEntries(
    [...serverEntries, ...explicitEntries.filter(entry => entry.mcpServer !== server)],
    seat.preset,
    `MCP 资源服务 "${server}"`,
  )
  if (!merged.allowed) return merged
  // BUG-826: MCP resource content is untrusted external data whatever the rule spelling is
  // (`read_mcp_resource` does not start with `mcp__`, so the compile-time mcpLike default missed it).
  // Strip per-tool `pathArgs` inherited from server tool wildcards: `read_mcp_resource` takes `{ server, uri }`.
  const { pathArgs: _dropToolPathArgs, ...resourceDecision } = merged
  return { ...resourceDecision, taint: { ...merged.taint, producesUntrusted: true } }
}

/**
 * Determine whether an MCP server (`mcp:<server>` prompt section or `mcp-resource-servers`) is visible to `seat`.
 * @param snapshot - Active compiled `ToolPolicySnapshot`.
 * @param seat - Effective seat specification.
 * @param server - Target MCP server identifier.
 * @returns True iff `server` has >= 1 matching policy rule allowing `seat.preset` without server-wide deny.
 */
export function isMcpServerVisibleToSeat(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  server: string,
): boolean {
  if (seat.preset === 'cabinet-sealed') return false
  const trimmed = server.trim()
  if (trimmed === '') return false
  const wildcardEntries = matchingWildcardEntries(snapshot, trimmed)
  if (wildcardEntries.length > 0) {
    return mergeMatchingEntries(wildcardEntries, seat.preset, `mcp:${trimmed}`).allowed
  }
  const resourceEntries = matchingResourceEntries(snapshot, trimmed)
  const resourceAllowed = resourceEntries.length > 0
    && mergeMatchingEntries(resourceEntries, seat.preset, `mcp:${trimmed}`).allowed
  return resourceAllowed || evaluateServerToolPatterns(snapshot, seat, trimmed).anyAllowed
}

/**
 * Determine whether a shared MCP resource server may be listed/read by `seat`.
 * @param snapshot - Active compiled `ToolPolicySnapshot`.
 * @param seat - Effective seat specification.
 * @param server - MCP resource server identifier.
 * @returns True when `seat.preset` is allowed to access `server` resources.
 */
export function isMcpResourceServerAllowed(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  server: string,
): boolean {
  return evaluateMcpResourceTool(snapshot, seat, 'read_mcp_resource', { server }).allowed
}

/**
 * Return whether `seat` has access to at least one declared MCP resource server in `snapshot`.
 * @param snapshot - Active compiled `ToolPolicySnapshot`.
 * @param seat - Effective seat specification.
 * @returns True when shared MCP resource tools should remain visible to `seat`.
 */
export function hasAnyAllowedMcpResourceServer(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
): boolean {
  const candidateServers = new Set<string>()
  for (const entry of snapshot.entries) {
    if (entry.mcpServer !== undefined && entry.mcpServer !== '') {
      candidateServers.add(entry.mcpServer)
    } else if (entry.match.startsWith('mcp-resource:')) {
      const s = entry.match.slice('mcp-resource:'.length).trim()
      if (s !== '') candidateServers.add(s)
    } else {
      const parsed = extractMcpServerFromToolName(entry.match)
      if (parsed !== undefined) candidateServers.add(parsed)
    }
  }
  for (const server of candidateServers) {
    if (isMcpResourceServerAllowed(snapshot, seat, server)) return true
  }
  return false
}

/**
 * Return whether `toolName` should remain visible in `seat`'s tool schemas and `tool:<name>` prompt sections.
 * Keeps surface A (`tools.restrict`) and surface B (`system-prompt/assemble`) governed by one shared rule.
 * @param snapshot - Active compiled `ToolPolicySnapshot`.
 * @param seat - Effective seat specification.
 * @param toolName - Tool identifier to check.
 * @returns True when `toolName` is permitted on `seat`'s visible surface.
 */
export function isToolAllowedInSeatSurface(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  toolName: string,
): boolean {
  if (MCP_RESOURCE_TOOLS.has(toolName)) {
    return hasAnyAllowedMcpResourceServer(snapshot, seat)
  }
  return evaluateToolPolicy(snapshot, seat, toolName).allowed
}

/**
 * Evaluate Sentinel `ToolPolicy` for a tool invocation (fail-closed for unknown `mcp__*` & `MCP_RESOURCE_TOOLS`).
 * @param snapshot - Compiled policy snapshot.
 * @param seat - Effective seat holding tier preset identity.
 * @param toolName - Invoked or inspected tool identifier.
 * @param args - Optional runtime tool arguments (used for `server` scoping on `MCP_RESOURCE_TOOLS`).
 * @returns Resolved {@link ToolPolicyDecision}.
 */
export function evaluateToolPolicy(
  snapshot: ToolPolicySnapshot,
  seat: SeatToolPolicyTarget,
  toolName: string,
  args?: Record<string, unknown>,
): ToolPolicyDecision {
  if (MCP_RESOURCE_TOOLS.has(toolName)) {
    return evaluateMcpResourceTool(snapshot, seat, toolName, args)
  }

  const matched = snapshot.entries.filter(entry =>
    !entry.match.startsWith('mcp-resource:') && matchesToolPattern(entry.match, toolName))

  if (isRedlineTarget(toolName)) {
    const matchedRuleIds = matched.map(e => e.id)
    return {
      allowed: false,
      risk: 'deny',
      taint: NO_TAINT,
      matchedRuleIds,
      reason: `工具 ${toolName} 命中全局安全红线，已被 ToolPolicy 硬拒绝。`,
    }
  }

  if (toolName.startsWith('mcp__')) {
    if (seat.preset === 'cabinet-sealed') {
      return {
        allowed: false,
        risk: 'deny',
        taint: { producesUntrusted: true, readsConfidential: false, requiresCleanOrigin: false },
        matchedRuleIds: matched.filter(e => e.risk === 'deny').map(e => e.id),
        reason: `内密核算档（cabinet-sealed）物理禁止外部 MCP 工具 ${toolName}。`,
      }
    }
    const targetServer = extractMcpServerFromToolName(toolName)
    const isServerScoped = (entry: ResolvedToolPolicyEntry): boolean =>
      targetServer !== undefined
      && (entry.mcpServer === targetServer || extractMcpServerFromToolName(entry.match) === targetServer)
    const denyMatches = matched.filter(e => e.risk === 'deny')
    const serverGrants = matched.filter(e => e.risk !== 'deny' && isServerScoped(e))
    if (denyMatches.length > 0) {
      return mergeMatchingEntries(matched, seat.preset, `工具 ${toolName}`, toolName)
    }
    if (serverGrants.length === 0) {
      return {
        allowed: false,
        risk: 'deny',
        taint: { producesUntrusted: true, readsConfidential: false, requiresCleanOrigin: false },
        matchedRuleIds: [],
        reason: `外部 MCP 工具 ${toolName} 未列入 Sentinel ToolPolicy 的具名服务策略（fail-closed），已拒绝执行。`,
      }
    }
    return mergeMatchingEntries(serverGrants, seat.preset, `工具 ${toolName}`, toolName)
  }

  // BUG-825: TOOL_CATALOG.tiers is the physical tier ceiling for known native tools. The old
  // no-rule default returned `allowed: true` without ever reading the catalog entry, so sealed
  // still allowed browser_*/schedule_*/ask_user_question. The ceiling also holds when a rule
  // exists: a user rule may tighten but never widen a tier.
  const catalogEntry = TOOL_CATALOG_BY_NAME.get(toolName)
  if (catalogEntry !== undefined && !tierIncludes(catalogEntry, seat.preset)) {
    return {
      allowed: false,
      risk: 'deny',
      taint: NO_TAINT,
      matchedRuleIds: matched.map(e => e.id),
      reason: `工具 ${toolName} 不在当前隔离档位（${seat.preset}）的物理上限内（TOOL_CATALOG tiers）。`,
    }
  }

  if (matched.length === 0) {
    // BUG-745: a known native tool with no explicit rule keeps the historical default (allowed);
    // a tool name that is in neither the catalog nor any rule (e.g. a new native tool from a DSH
    // upgrade) is fail-closed on every tier instead of silently inheriting `risk: read`.
    if (catalogEntry === undefined) {
      return {
        allowed: false,
        risk: 'deny',
        taint: NO_TAINT,
        matchedRuleIds: [],
        reason: `未知原生工具 ${toolName} 未列入 Sentinel ToolPolicy 与工具目录（fail-closed），已拒绝执行。`,
      }
    }
    return {
      allowed: true,
      risk: 'read',
      taint: NO_TAINT,
      matchedRuleIds: [],
    }
  }

  const baseDecision = mergeMatchingEntries(matched, seat.preset, `工具 ${toolName}`)
  if (!baseDecision.allowed) return baseDecision
  if ((EXTERNAL_WEB_TOOLS.has(toolName) && seat.preset === 'cabinet-sealed')
    || ((toolName === 'web_search' || toolName === 'web_fetch') && seat.preset !== 'cabinet-external')
    || (toolName === 'session_recall' && seat.preset !== 'cabinet-general')
    || (toolName === 'cabinet_calc' && seat.preset === 'cabinet-external')) {
    return {
      ...baseDecision,
      allowed: false,
      risk: 'deny',
      reason: `工具 ${toolName} 超出当前隔离档位（${seat.preset}）物理上限。`,
    }
  }
  return baseDecision
}

function isAllowedToolPolicyMatchPattern(
  match: string,
  risk: ToolPolicyRisk,
  mcpServer?: string,
): string | undefined {
  if (match.startsWith('mcp-resource:')) {
    const serverPart = match.slice('mcp-resource:'.length)
    if (serverPart.includes('*') || !SAFE_SERVER_RE.test(serverPart)) {
      return `match "${match}" must specify a concrete server ID after "mcp-resource:" without wildcards`
    }
    if (mcpServer !== undefined && mcpServer !== serverPart) {
      return `mcpServer "${mcpServer}" disagrees with mcp-resource target "${serverPart}"`
    }
    return undefined
  }

  if (!match.includes('*')) {
    if (match.startsWith('mcp__')) {
      const parsedServer = extractMcpServerFromToolName(match)
      if (parsedServer === undefined || !SAFE_SERVER_RE.test(parsedServer)) {
        return `match "${match}" must follow "mcp__<server>__<tool>" with a valid server ID`
      }
      if (mcpServer !== undefined && mcpServer !== parsedServer) {
        return `mcpServer "${mcpServer}" disagrees with match server "${parsedServer}"`
      }
    }
    return undefined
  }

  if (match.startsWith('mcp__')) {
    const parsedServer = extractMcpServerFromToolName(match)
    if (parsedServer === undefined || parsedServer.includes('*') || !SAFE_SERVER_RE.test(parsedServer)) {
      return `MCP wildcard match "${match}" must bind a concrete server prefix ("mcp__<server>__*")`
    }
    if (mcpServer !== undefined && mcpServer !== parsedServer) {
      return `mcpServer "${mcpServer}" disagrees with match server "${parsedServer}"`
    }
    return undefined
  }

  if (risk === 'deny') return undefined

  const starIdx = match.indexOf('*')
  const staticPrefix = starIdx >= 0 ? match.slice(0, starIdx) : match
  if (
    match.startsWith('*')
    || match.startsWith('mcp')
    || matchesToolPattern(match, 'mcp__probe__tool')
    || staticPrefix.length < 4
    || !staticPrefix.endsWith('_')
  ) {
    return `broad wildcard "${match}" is forbidden for non-deny rules; bind a concrete tool prefix ending with "_" or "mcp__<server>__*"`
  }
  return undefined
}

/**
 * Validate a single declarative {@link ToolPolicyRuleInput} object.
 * @param raw - Unknown parsed YAML/JS candidate entry.
 * @param label - Context label included in corruption diagnostics.
 * @returns Validated {@link ToolPolicyRuleInput} wrapped in {@link ReadResult}.
 */
export function validateToolPolicyRuleInput(raw: unknown, label: string): ReadResult<ToolPolicyRuleInput> {
  if (!isPlainRecord(raw)) return corrupt(`${label} must be a mapping`)
  for (const key of Object.keys(raw)) {
    if (!VALID_RULE_KEYS.has(key)) return corrupt(`${label} has unknown key "${key}"`)
  }
  if (raw.id !== undefined && (typeof raw.id !== 'string' || raw.id.trim() === '')) {
    return corrupt(`${label}.id must be a non-empty string when present`)
  }
  if (typeof raw.match !== 'string' || !SAFE_MATCH_RE.test(raw.match.trim())) {
    return corrupt(`${label}.match must match ${String(SAFE_MATCH_RE)}`)
  }
  const match = raw.match.trim()
  if ((match.match(/\*/gu)?.length ?? 0) > 3) {
    return corrupt(`${label}.match may contain at most 3 wildcards`)
  }
  if (SECRET_VALUE_RE.test(match)) {
    return corrupt(`${label}.match must not embed secret tokens`)
  }

  let mcpServer: string | undefined
  if (raw.mcpServer !== undefined) {
    if (typeof raw.mcpServer !== 'string' || !SAFE_SERVER_RE.test(raw.mcpServer.trim())) {
      return corrupt(`${label}.mcpServer must match ${String(SAFE_SERVER_RE)}`)
    }
    mcpServer = raw.mcpServer.trim()
  }

  if (!Array.isArray(raw.allowedTiers)) {
    return corrupt(`${label}.allowedTiers must be an array of cabinet preset IDs`)
  }
  const rawTiers: readonly unknown[] = raw.allowedTiers
  const allowedTiers: CabinetPresetId[] = []
  for (let i = 0; i < rawTiers.length; i += 1) {
    const tierRaw = rawTiers[i]
    if (typeof tierRaw !== 'string' || !CABINET_PRESET_IDS.includes(tierRaw as CabinetPresetId)) {
      return corrupt(`${label}.allowedTiers[${String(i)}] must be one of ${CABINET_PRESET_IDS.join(', ')}`)
    }
    const tier = tierRaw as CabinetPresetId
    if (!allowedTiers.includes(tier)) allowedTiers.push(tier)
  }

  if (typeof raw.risk !== 'string' || !VALID_RISKS.has(raw.risk)) {
    return corrupt(`${label}.risk must be one of ${[...VALID_RISKS].join(', ')}`)
  }
  const risk = raw.risk as ToolPolicyRisk

  const matchPatternProblem = isAllowedToolPolicyMatchPattern(match, risk, mcpServer)
  if (matchPatternProblem !== undefined) {
    return corrupt(`${label}.${matchPatternProblem}`)
  }

  let taint: ToolPolicyTaintSpec | undefined
  if (raw.taint !== undefined) {
    if (!isPlainRecord(raw.taint)) return corrupt(`${label}.taint must be a mapping`)
    for (const key of Object.keys(raw.taint)) {
      if (!VALID_TAINT_KEYS.has(key)) return corrupt(`${label}.taint has unknown key "${key}"`)
      if (raw.taint[key] !== undefined && typeof raw.taint[key] !== 'boolean') {
        return corrupt(`${label}.taint.${key} must be a boolean`)
      }
    }
    taint = {
      ...(typeof raw.taint.producesUntrusted === 'boolean' ? { producesUntrusted: raw.taint.producesUntrusted } : {}),
      ...(typeof raw.taint.readsConfidential === 'boolean' ? { readsConfidential: raw.taint.readsConfidential } : {}),
      ...(typeof raw.taint.requiresCleanOrigin === 'boolean' ? { requiresCleanOrigin: raw.taint.requiresCleanOrigin } : {}),
    }
  }

  let pathSemantics: ToolPolicyPathSemantics | undefined
  if (raw.pathSemantics !== undefined) {
    if (typeof raw.pathSemantics !== 'string' || !VALID_PATH_SEMANTICS.has(raw.pathSemantics)) {
      return corrupt(`${label}.pathSemantics must be one of ${[...VALID_PATH_SEMANTICS].join(', ')}`)
    }
    pathSemantics = raw.pathSemantics as ToolPolicyPathSemantics
  }

  let pathArgs: string[] | undefined
  if (raw.pathArgs !== undefined) {
    if (!Array.isArray(raw.pathArgs)) return corrupt(`${label}.pathArgs must be an array of argument key names`)
    const seen = new Set<string>()
    for (let i = 0; i < raw.pathArgs.length; i += 1) {
      const item: unknown = raw.pathArgs[i]
      const trimmed = typeof item === 'string' ? item.trim() : ''
      if (typeof item !== 'string' || !isValidPathArgKey(trimmed)) {
        return corrupt(`${label}.pathArgs[${String(i)}] must be a valid non-prototype dot-path key (<= 80 chars)`)
      }
      seen.add(trimmed)
    }
    pathArgs = [...seen]
  }

  let channelKind: ToolPolicyChannelKind | undefined
  if (raw.channelKind !== undefined) {
    if (typeof raw.channelKind !== 'string' || !VALID_CHANNEL_KINDS.has(raw.channelKind)) {
      return corrupt(`${label}.channelKind must be one of ${[...VALID_CHANNEL_KINDS].join(', ')}`)
    }
    channelKind = raw.channelKind as ToolPolicyChannelKind
  }

  let description: string | undefined
  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string' || raw.description.trim() === '') {
      return corrupt(`${label}.description must be a non-empty string when present`)
    }
    if (SECRET_VALUE_RE.test(raw.description)) {
      return corrupt(`${label}.description must not contain literal secret credentials`)
    }
    description = raw.description.trim()
  }

  return ok({
    ...(typeof raw.id === 'string' ? { id: raw.id.trim() } : {}),
    match,
    ...(mcpServer !== undefined ? { mcpServer } : {}),
    allowedTiers,
    ...(taint !== undefined ? { taint } : {}),
    risk,
    ...(pathSemantics !== undefined ? { pathSemantics } : {}),
    ...(pathArgs !== undefined && pathArgs.length > 0 ? { pathArgs } : {}),
    ...(channelKind !== undefined ? { channelKind } : {}),
    ...(description !== undefined ? { description } : {}),
  })
}

/**
 * Parse and validate `<cabinetHome>/tool-policies.yaml` content strictly.
 * @param rawText - UTF-8 YAML source text.
 * @returns Validated list of user {@link ToolPolicyRuleInput} entries wrapped in {@link ReadResult}.
 */
export function parseAndValidateToolPoliciesYaml(rawText: string): ReadResult<readonly ToolPolicyRuleInput[]> {
  const parsed = parseYamlDocument<unknown>(rawText, (v): v is unknown => v !== undefined)
  if (parsed.kind !== 'ok') return parsed
  if (!isPlainRecord(parsed.value)) return corrupt(`${TOOL_POLICIES_FILE} root must be a YAML mapping`)
  for (const key of Object.keys(parsed.value)) {
    if (!VALID_DOC_KEYS.has(key)) return corrupt(`${TOOL_POLICIES_FILE} has unknown root key "${key}"`)
  }
  if (parsed.value.schemaVersion !== 1) {
    return corrupt(`${TOOL_POLICIES_FILE}.schemaVersion must be 1 (got ${String(parsed.value.schemaVersion)})`)
  }
  if (!Array.isArray(parsed.value.rules)) {
    return corrupt(`${TOOL_POLICIES_FILE}.rules must be an array`)
  }
  const rules: ToolPolicyRuleInput[] = []
  const rawRules: readonly unknown[] = parsed.value.rules
  for (let i = 0; i < rawRules.length; i += 1) {
    const res = validateToolPolicyRuleInput(rawRules[i], `${TOOL_POLICIES_FILE}.rules[${String(i)}]`)
    if (res.kind !== 'ok') return res
    rules.push(res.value)
  }
  return ok(rules)
}
