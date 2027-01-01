/**
 * Single source of truth for Cabinet tool inventory, three-tier availability, restrictability,
 * Lite-IFC security/taint classifications, and Gate 4 forbidden plugin packages.
 *
 * Consumed by:
 * - `src/core/roster/capabilities.ts` (`HOST_OWN_TOOLS`, `RESTRICTABLE_NATIVE_TOOLS_BY_TIER`, `effectiveToolSetForSeat`)
 * - `src/core/roster/pack.ts` (`BOUND_ONLY_HOST_TOOLS`)
 * - `src/core/ifc/{guard,budget,write-approver}.ts` (hard-guard / budget / approver tool sets)
 * - `src/host/ifc-hooks.ts` (via `src/core/ifc/index.ts` barrel: `UNTRUSTED_PRODUCER_TOOLS`, `READ_TOOLS`, `RECURSIVE_SEARCH_TOOLS`)
 * - `checks/gates/architecture-boundary.ts` (Gate 4 `TIER_FORBIDDEN_PLUGIN_PACKAGES`)
 * - `tools/build/gen-customization-atlas.ts` (generated Customization Atlas matrix)
 *
 * Zero `@deepseek-ai/*`, zero `node:*`, and zero hardcoded showcase seat IDs.
 *
 * @module src/core/ifc/tool-catalog
 */
import type { CabinetPresetId } from '../safety/primitives.ts'

export type ToolLayerKind =
  | 'host-own'
  | 'native-common'
  | 'native-tier'
  | 'mcp-shared'
  | 'forbidden-runtime'
  | 'unsafe-mcp'

export type ToolPolicyTag =
  | 'write'
  | 'read'
  | 'recursive-search'
  | 'verify'
  | 'external-web'
  | 'shell'
  | 'workflow'
  | 'subagent-control'
  | 'untrusted-producer'
  | 'unsafe-mcp'
  | 'mcp-resource'
  | 'bound-only'
  | 'matter-hidden'

export interface ToolCatalogEntry {
  readonly name: string
  readonly layer: ToolLayerKind
  readonly tiers: readonly CabinetPresetId[] | 'all' | 'none'
  readonly restrictable: boolean
  readonly baselineEffective: boolean
  readonly tags: readonly ToolPolicyTag[]
  readonly availabilityRule: string
  readonly guardSummary: string
}

/**
 * Canonical inventory of every host-owned, inherited native DSH, and guarded runtime/MCP tool.
 * Derived sets below are computed strictly from this table so policies never drift across layers.
 */
export const TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  // ── 1. Host-owned tools registered in agent.ctx scope (exempt from DSH tools.restrict()) ──
  {
    name: 'read_document',
    layer: 'host-own',
    tiers: 'all',
    restrictable: false,
    baselineEffective: true,
    tags: ['read'],
    availabilityRule: 'All tiers (bound + ephemeral)',
    guardSummary: 'Read-only PDF/Office extractor fenced by checkHardGuardSync & taint-tracked',
  },
  {
    name: 'kb_search',
    layer: 'host-own',
    tiers: 'all',
    restrictable: false,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (bound + ephemeral)',
    guardSummary: 'Lazy FTS5/lexical search scoped by seat knowledge clearance & trust',
  },
  {
    name: 'verify_deliverable',
    layer: 'host-own',
    tiers: 'all',
    restrictable: false,
    baselineEffective: true,
    tags: ['verify'],
    availabilityRule: 'All tiers (bound + ephemeral)',
    guardSummary: 'Deterministic figure/total/citation verification fenced to desk/deliverables',
  },
  {
    name: 'propose_skill',
    layer: 'host-own',
    tiers: 'all',
    restrictable: false,
    baselineEffective: true,
    tags: ['bound-only'],
    availabilityRule: 'Bound / primary-topic sessions on all tiers (omitted in ephemeral)',
    guardSummary: 'Writes pending skill growth proposal (requires explicit principal confirmation)',
  },
  {
    name: 'ingest_knowledge',
    layer: 'host-own',
    tiers: 'all',
    restrictable: false,
    baselineEffective: true,
    tags: ['bound-only'],
    availabilityRule: 'Bound / primary-topic sessions on all tiers (omitted in ephemeral)',
    guardSummary: 'Stages source file ingestion proposal; source path validated before write',
  },
  {
    name: 'cabinet_calc',
    layer: 'host-own',
    tiers: ['cabinet-general', 'cabinet-sealed'],
    restrictable: false,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-sealed (default on); cabinet-general (opt-in tools.calc); forbidden on cabinet-external',
    guardSummary: 'Offline node:vm sandbox evaluator; physically banned on cabinet-external',
  },
  {
    name: 'session_recall',
    layer: 'host-own',
    tiers: ['cabinet-general'],
    restrictable: false,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general when tools.sessionRecall !== false; forbidden on external/sealed',
    guardSummary: 'Queries derived FTS5 session index; sealed & external cannot enable',
  },
  {
    name: 'cabinet_ask',
    layer: 'host-own',
    tiers: ['cabinet-general'],
    restrictable: false,
    baselineEffective: false,
    tags: ['bound-only'],
    availabilityRule: 'cabinet-general seats with canDispatch=true in matter, primary-topic, or non-primary bound-seat sessions (Web cabinet-roster; hidden in primary Lobby and ephemeral)',
    guardSummary: 'Single-hop specialist dispatch gated by cross-seat Lite-IFC ask & taint propagation',
  },
  {
    name: 'remember_preference',
    layer: 'host-own',
    tiers: ['cabinet-general'],
    restrictable: false,
    baselineEffective: false,
    tags: ['bound-only'],
    availabilityRule: 'Primary cabinet-general seat only (omitted in ephemeral)',
    guardSummary: 'Stages durable preference proposal against USER.md / shared/MEMORY.md',
  },
  {
    name: 'revise_memory',
    layer: 'host-own',
    tiers: ['cabinet-general'],
    restrictable: false,
    baselineEffective: false,
    tags: ['bound-only'],
    availabilityRule: 'Primary cabinet-general seat only (omitted in ephemeral)',
    guardSummary: 'Edits or deletes a single matched durable memory bullet via MemoryWriteFacade (asks when ambiguous; rejects untrusted turns)',
  },
  {
    name: 'cabinet_open_matter',
    layer: 'host-own',
    tiers: ['cabinet-general'],
    restrictable: false,
    baselineEffective: false,
    tags: ['bound-only', 'matter-hidden'],
    availabilityRule: 'Primary cabinet-general seat in Lobby/primary-topic (hidden in matter/ephemeral)',
    guardSummary: 'Opens/continues Matter thread; initial specialist dispatch passes Lite-IFC transfer gate',
  },

  // ── 2. Common inherited native DSH tools restrictable via capabilities.tools.disableNativeTools ──
  {
    name: 'read',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: ['read'],
    availabilityRule: 'All tiers (inherited from global tool-fs)',
    guardSummary: 'Blocked from credential/home/control-plane secrets; marks confidential/untrusted taint',
  },
  {
    name: 'write',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: ['write'],
    availabilityRule: 'All tiers when fsMode=read-write (hidden when fsMode=read-only)',
    guardSummary: 'Fenced by checkHardGuardSync + 5-condition WriteApprover + TurnWriteBudget',
  },
  {
    name: 'edit',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: ['write'],
    availabilityRule: 'All tiers when fsMode=read-write (hidden when fsMode=read-only)',
    guardSummary: 'Fenced by checkHardGuardSync + 5-condition WriteApprover + TurnWriteBudget',
  },
  {
    name: 'read_image',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: false,
    tags: ['read'],
    availabilityRule: 'All tiers (when provider supports vision & tool not denied)',
    guardSummary: 'Subject to path containment and confidential/untrusted read taint tracking',
  },
  {
    name: 'apply_patch',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: false,
    tags: ['write'],
    availabilityRule: 'Disabled globally by tool-fs.config.applyPatch=false; restrictable at runtime',
    guardSummary: 'Disabled in cabinet host composition in favor of fenced write/edit',
  },
  {
    name: 'skill',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (scoped by per-seat SkillProvider)',
    guardSummary: 'Loads curated/seat skills matching tiers, requires-tools, and seat allowlist',
  },
  {
    name: 'glob',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: ['read', 'recursive-search'],
    availabilityRule: 'All tiers (inherited from tool-fs-search)',
    guardSummary: 'Reverse-containment checked against confidential roots and secret subtrees',
  },
  {
    name: 'grep',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: ['read', 'recursive-search'],
    availabilityRule: 'All tiers (inherited from tool-fs-search)',
    guardSummary: 'Reverse-containment checked against confidential roots and secret subtrees',
  },
  {
    name: 'todo_write',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (inherited from tool-todo)',
    guardSummary: 'Per-session scratch checklist only',
  },
  {
    name: 'present',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (inherited from tool-present)',
    guardSummary: 'Deliverable presentation helper (respects file path checks)',
  },
  {
    name: 'subagent',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (maxDepth-limited; no agentPreset/allowedAgentPresets escalation)',
    guardSummary: 'Inherits parent tier & session taint; cannot cross physical isolation tiers',
  },
  {
    name: 'list_subagent_models',
    layer: 'native-common',
    tiers: 'all',
    restrictable: true,
    baselineEffective: true,
    tags: [],
    availabilityRule: 'All tiers (mounted by tool-subagent in every preset)',
    guardSummary: 'Read-only metadata helper',
  },
  {
    name: 'send_message',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['subagent-control'],
    availabilityRule: 'Forbidden on all cabinet tiers and headless (tool-subagent-control removed to close cross-tier messaging bypass)',
    guardSummary: 'Unconditionally hard-denied by ToolPolicy and checkHardGuardSync; delegate via cabinet_ask instead',
  },
  {
    name: 'interrupt_agent',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['subagent-control'],
    availabilityRule: 'Forbidden on all cabinet tiers and headless (tool-subagent-control removed)',
    guardSummary: 'Unconditionally hard-denied by ToolPolicy and checkHardGuardSync',
  },
  {
    name: 'list_agents',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['subagent-control'],
    availabilityRule: 'Forbidden on all cabinet tiers and headless (tool-subagent-control removed to prevent cross-tier discovery)',
    guardSummary: 'Unconditionally hard-denied by ToolPolicy and checkHardGuardSync',
  },
  {
    name: 'wait_agent',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['subagent-control'],
    availabilityRule: 'Forbidden on all cabinet tiers and headless (tool-subagent-control removed)',
    guardSummary: 'Unconditionally hard-denied by ToolPolicy and checkHardGuardSync',
  },
  {
    name: 'session_send_message',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['subagent-control'],
    availabilityRule: 'Forbidden on all cabinet tiers and headless (tool-session-control cross-session messaging disabled)',
    guardSummary: 'Unconditionally hard-denied by ToolPolicy and checkHardGuardSync; delegate via cabinet_ask instead',
  },

  // ── 3. Tier-specific restrictable native DSH tools ────────────────────────────────────────
  {
    name: 'schedule_create',
    layer: 'native-tier',
    tiers: ['cabinet-general'],
    restrictable: true,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general only (preset plugin tool-schedule)',
    guardSummary: 'Creates DSH schedule job on cabinet-general',
  },
  {
    name: 'schedule_list',
    layer: 'native-tier',
    tiers: ['cabinet-general'],
    restrictable: true,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general only (preset plugin tool-schedule)',
    guardSummary: 'Lists DSH schedule jobs',
  },
  {
    name: 'schedule_view',
    layer: 'native-tier',
    tiers: ['cabinet-general'],
    restrictable: true,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general only (preset plugin tool-schedule)',
    guardSummary: 'Inspects one DSH schedule job',
  },
  {
    name: 'schedule_edit',
    layer: 'native-tier',
    tiers: ['cabinet-general'],
    restrictable: true,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general only (preset plugin tool-schedule)',
    guardSummary: 'Edits/toggles DSH schedule job',
  },
  {
    name: 'ask_user_question',
    layer: 'native-tier',
    tiers: ['cabinet-general'],
    restrictable: true,
    baselineEffective: false,
    tags: [],
    availabilityRule: 'cabinet-general only (preset plugin tool-ask-user)',
    guardSummary: 'Native structured clarification chip card for principal decision',
  },
  {
    name: 'web_search',
    layer: 'native-tier',
    tiers: ['cabinet-external'],
    restrictable: true,
    baselineEffective: false,
    tags: ['external-web', 'untrusted-producer'],
    availabilityRule: 'cabinet-external only (preset plugin tool-web)',
    guardSummary: 'Blocked if session holds confidentialRead taint; marks untrustedInput on return',
  },
  {
    name: 'web_fetch',
    layer: 'native-tier',
    tiers: ['cabinet-external'],
    restrictable: true,
    baselineEffective: false,
    tags: ['external-web', 'untrusted-producer'],
    availabilityRule: 'cabinet-external only (preset plugin tool-web)',
    guardSummary: 'SSRF/private-IP/non-HTTPS blocked + confidentialRead blocked; marks untrustedInput',
  },

  // ── 4. Shared DSH MCP resource tools (per-server gated by Sentinel ToolPolicy) ──────────
  {
    name: 'list_mcp_resources',
    layer: 'mcp-shared',
    tiers: ['cabinet-general', 'cabinet-external'],
    restrictable: false,
    baselineEffective: false,
    tags: ['mcp-resource'],
    availabilityRule: 'Visible when seat ToolPolicy permits >= 1 MCP server (restricted on sealed)',
    guardSummary: 'Checked by Sentinel ToolPolicy on target server argument; marks untrusted',
  },
  {
    name: 'list_mcp_resource_templates',
    layer: 'mcp-shared',
    tiers: ['cabinet-general', 'cabinet-external'],
    restrictable: false,
    baselineEffective: false,
    tags: ['mcp-resource'],
    availabilityRule: 'Visible when seat ToolPolicy permits >= 1 MCP server (restricted on sealed)',
    guardSummary: 'Checked by Sentinel ToolPolicy on target server argument; marks untrusted',
  },
  {
    name: 'read_mcp_resource',
    layer: 'mcp-shared',
    tiers: ['cabinet-general', 'cabinet-external'],
    restrictable: false,
    baselineEffective: false,
    tags: ['mcp-resource'],
    availabilityRule: 'Visible when seat ToolPolicy permits >= 1 MCP server (restricted on sealed)',
    guardSummary: 'Checked synchronously via checkHardGuardSync & ToolPolicy on server arg',
  },

  // ── 5. Guarded / forbidden runtime & unsafe MCP tools ─────────────────────────────────────
  {
    name: 'browser_navigate',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['external-web'],
    availabilityRule: 'Disabled across shipped presets (optional Web browser plugin)',
    guardSummary: 'Only https/http/about:blank allowed; blocks file:/javascript:/view-source & private IPs',
  },
  {
    name: 'browser_click',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['external-web'],
    availabilityRule: 'Disabled across shipped presets (optional Web browser plugin)',
    guardSummary: 'Blocked on confidentialRead or disallowed URL/outbound target',
  },
  {
    name: 'bash',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['shell'],
    availabilityRule: 'Forbidden on cabinet presets (shell stripped by all 3 tiers & headless)',
    guardSummary: 'Hard-denied by checkHardGuardSync if injected via ambient overlay/plugin',
  },
  {
    name: 'pwsh',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['shell'],
    availabilityRule: 'Forbidden on cabinet presets (shell stripped by all 3 tiers & headless)',
    guardSummary: 'Hard-denied by checkHardGuardSync if injected via ambient overlay/plugin',
  },
  {
    name: 'shell',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['shell'],
    availabilityRule: 'Forbidden on cabinet presets',
    guardSummary: 'Hard-denied by checkHardGuardSync on confidentialRead or unsafe state',
  },
  {
    name: 'workflow',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['workflow'],
    availabilityRule: 'Forbidden across cabinet tiers (workflow packages removed upstream; ambient tool fails closed)',
    guardSummary: 'Hard-denied on external/sealed or confidentialRead/untrusted combinations',
  },
  {
    name: 'run_workflow',
    layer: 'forbidden-runtime',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['workflow'],
    availabilityRule: 'Forbidden across cabinet tiers (workflow packages removed upstream; ambient tool fails closed)',
    guardSummary: 'Hard-denied on external/sealed or confidentialRead/untrusted combinations',
  },
  {
    name: 'mcp__playwright-mcp__browser_run_code_unsafe',
    layer: 'unsafe-mcp',
    tiers: 'none',
    restrictable: false,
    baselineEffective: false,
    tags: ['unsafe-mcp'],
    availabilityRule: 'Unconditionally forbidden (arbitrary host code execution)',
    guardSummary: 'Unconditionally blocked by checkHardGuardSync',
  },
]

function setByLayer(layer: ToolLayerKind): ReadonlySet<string> {
  return new Set(TOOL_CATALOG.filter(t => t.layer === layer).map(t => t.name))
}

function setByTag(tag: ToolPolicyTag): ReadonlySet<string> {
  return new Set(TOOL_CATALOG.filter(t => t.tags.includes(tag)).map(t => t.name))
}

/**
 * True when `preset` is inside the catalog entry's declared tier ceiling (BUG-825: the same
 * predicate backs `restrictableNativeToolsForPreset` and the `evaluateToolPolicy` default path).
 * @param entry - Catalog entry whose `tiers` is the physical ceiling.
 * @param preset - Seat preset to test.
 * @returns True when the preset may see the tool per the catalog.
 */
export function tierIncludes(entry: ToolCatalogEntry, preset: CabinetPresetId): boolean {
  return entry.tiers === 'all' || (Array.isArray(entry.tiers) && entry.tiers.includes(preset))
}

function restrictableForTier(preset: CabinetPresetId): ReadonlySet<string> {
  return new Set(TOOL_CATALOG.filter(t => t.restrictable && tierIncludes(t, preset)).map(t => t.name))
}

function tierExtraForPreset(preset: CabinetPresetId): readonly string[] {
  return TOOL_CATALOG
    .filter(t => t.layer === 'native-tier' && Array.isArray(t.tiers) && t.tiers.includes(preset))
    .map(t => t.name)
}

/**
 * Host-owned tools registered directly in each agent's own scope (`agent.ctx.tools.register`).
 * DSH `tools.restrict()` only restricts inherited (global + preset ancestor) tools and exempts
 * own-layer registrations; host tools are controlled via dedicated switches (`calc`, `sessionRecall`,
 * `canDispatch`, `primary`) instead of `disableNativeTools`.
 */
export const HOST_OWN_TOOLS: ReadonlySet<string> = setByLayer('host-own')

/** Common inherited native DSH tools restrictable across all three cabinet tiers. */
export const COMMON_RESTRICTABLE_NATIVE_TOOLS: readonly string[] = TOOL_CATALOG
  .filter(t => t.layer === 'native-common')
  .map(t => t.name)

/**
 * Single source of truth for inherited native DSH tools (global ∪ preset ancestor layers) that
 * `capabilities.tools.disableNativeTools` may downward-prune via `agent.ctx.tools.restrict()`.
 */
export const RESTRICTABLE_NATIVE_TOOLS_BY_TIER: Readonly<Record<CabinetPresetId, ReadonlySet<string>>> = {
  'cabinet-general': restrictableForTier('cabinet-general'),
  'cabinet-external': restrictableForTier('cabinet-external'),
  'cabinet-sealed': restrictableForTier('cabinet-sealed'),
}

/** Baseline effective tools present on every cabinet seat before tier/capability switches & denies. */
export const BASE_EFFECTIVE_TOOLS_ALL_TIERS: readonly string[] = TOOL_CATALOG
  .filter(t => t.baselineEffective)
  .map(t => t.name)

/** Tier-specific native DSH tools automatically added for a seat's preset before denies. */
export const TIER_EXTRA_NATIVE_TOOLS: Readonly<Record<CabinetPresetId, readonly string[]>> = {
  'cabinet-general': tierExtraForPreset('cabinet-general'),
  'cabinet-external': tierExtraForPreset('cabinet-external'),
  'cabinet-sealed': tierExtraForPreset('cabinet-sealed'),
}

/** Host tools hidden from ephemeral ad-hoc sessions outside the managed desk. */
export const BOUND_ONLY_HOST_TOOLS: readonly string[] = TOOL_CATALOG
  .filter(t => t.tags.includes('bound-only'))
  .map(t => t.name)

export const WRITE_TOOLS: ReadonlySet<string> = setByTag('write')
export const READ_TOOLS: ReadonlySet<string> = setByTag('read')
export const RECURSIVE_SEARCH_TOOLS: ReadonlySet<string> = setByTag('recursive-search')
export const VERIFY_TOOLS: ReadonlySet<string> = setByTag('verify')
export const EXTERNAL_WEB_TOOLS: ReadonlySet<string> = setByTag('external-web')
export const SHELL_TOOLS: ReadonlySet<string> = setByTag('shell')
export const SUBAGENT_CONTROL_TOOLS: ReadonlySet<string> = setByTag('subagent-control')
export const WORKFLOW_TOOLS: ReadonlySet<string> = setByTag('workflow')
export const UNTRUSTED_PRODUCER_TOOLS: ReadonlySet<string> = setByTag('untrusted-producer')
export const UNSAFE_MCP_TOOLS: ReadonlySet<string> = setByTag('unsafe-mcp')
/** Shared DSH MCP resource tools (`@deepseek-ai/dsh-mcp-resources`) gated per target server by ToolPolicy. */
export const MCP_RESOURCE_TOOLS: ReadonlySet<string> = setByLayer('mcp-shared')

const BROWSER_SERVICE_TOKENS = new Set([
  'browser', 'playwright', 'puppeteer', 'selenium', 'chrome', 'chromium', 'cdp', 'devtools',
  'edge', 'firefox', 'webkit', 'safari',
])
/**
 * Service-name tokens that identify a public web / fetch / search service (BUG-653). Matched against
 * the `mcp__<server>__` segment ONLY: an action verb such as `search_deals` is business logic, not a
 * web channel, so matching the whole tool name made every CRM/issue-tracker search tool a public
 * web tool and killed it under the URL allowlist and `confidentialRead` fences.
 */
const WEB_SERVICE_TOKENS = new Set([
  'fetch', 'web', 'http', 'https', 'url', 'curl', 'scrape', 'scraper', 'crawl', 'crawler',
  'search', 'brave', 'tavily', 'exa', 'firecrawl', 'perplexity', 'serper', 'serp',
])
/** Action names that are unambiguously a web/browser channel even on a business-named server. */
const WEB_ACTION_NAMES = new Set(['fetch', 'fetch_url', 'web_search', 'http_fetch', 'navigate', 'goto', 'open_url'])

/** MCP action verbs that only ever read or query (first verb only; BUG-963). */
const MCP_READ_VERBS = new Set([
  'read', 'get', 'list', 'search', 'query', 'find', 'describe', 'show', 'inspect', 'preview',
  'count', 'fetch', 'lookup', 'recall',
  'summarize', 'open', 'resolve', 'check', 'view',
  'explain', 'validate', 'render', 'scroll',
])
/**
 * Single-token standalone read queries (e.g. `mcp__git__log` / `status` / `diff`). Never matched
 * in multi-token compound names so nouns cannot shadow unknown or destructive verbs (BUG-963).
 */
const MCP_STANDALONE_READ_NOUNS = new Set([
  'log', 'logs', 'status', 'diff', 'tree', 'stats', 'metrics',
])
/**
 * MCP action verbs with write / mutate / execute semantics (BUG-655, BUG-963). The list is a HINT,
 * not the contract: an action whose leading verb is not in `MCP_READ_VERBS` is treated as mutating
 * (fail-closed), so a verb this table has never seen cannot slip past the write fences.
 */
const MCP_WRITE_VERBS = new Set([
  'write', 'edit', 'patch', 'create', 'update', 'delete', 'remove', 'unlink', 'rmdir', 'mkdir',
  'move', 'rename', 'copy', 'append', 'put', 'set', 'save', 'upsert', 'modify', 'truncate',
  'chmod', 'chown', 'replace', 'commit', 'push', 'store', 'insert', 'add', 'apply', 'upload',
  'send', 'post', 'publish', 'unpublish', 'import', 'reset', 'restore', 'merge', 'run', 'execute', 'exec',
  'archive', 'tag', 'checkout', 'deploy', 'install', 'uninstall', 'drop', 'revoke', 'grant',
  'approve', 'reject', 'submit', 'assign', 'close', 'reopen', 'label', 'comment', 'reply',
  'transfer', 'sync', 'flush', 'purge', 'migrate', 'seed', 'cancel', 'retry', 'trigger', 'invoke',
  'call', 'notify', 'webhook', 'dispatch', 'emit', 'signal', 'kill', 'start', 'stop', 'restart',
  // BUG-691: these verbs write a local file / capture a screenshot even though they look read-ish.
  'download', 'export', 'screenshot', 'dump',
  // BUG-963: destructive/mutating verbs previously shadowed by noun tokens in `MCP_READ_VERBS`.
  'clear', 'destroy', 'wipe', 'erase', 'overwrite', 'trash', 'prune', 'shred', 'mutate', 'clean',
  'ban', 'lock', 'unlock', 'empty', 'nuke', 'revert', 'rollback', 'quarantine', 'disable', 'enable', 'toggle',
])

/**
 * Compound-action connectors (`read_file_and_exfil`, `get_and_frobnicate`, `list_with_hook`).
 * When present without a known write verb, classification fails closed to `'unknown'` (mutating)
 * so a leading read verb can never mask a chained action (F5 / BUG-963).
 */
const MCP_COMPOUND_CONNECTORS = new Set(['and', 'then', 'with'])
function nameTokens(value: string): readonly string[] {
  // BUG-691: camelCase/PascalCase names (`writeFile`, `webFetch`) must split on case boundaries
  // as well as separators — otherwise the action's verb is never found and fail-closed misses it.
  return value
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2')
    .split(/[-_\s]/u)
    .filter(part => part !== '')
    .map(part => part.toLowerCase())
}

/** Split `mcp__<server>__<action>` into its two segments (`action` is `''` for a bare server tool). */
export function splitMcpToolName(toolName: string): { readonly server: string; readonly action: string } | undefined {
  if (!toolName.startsWith('mcp__')) return undefined
  const rest = toolName.slice('mcp__'.length)
  const sepIdx = rest.indexOf('__')
  if (sepIdx < 0) return { server: rest, action: '' }
  return { server: rest.slice(0, sepIdx), action: rest.slice(sepIdx + 2) }
}

/** Which side of the write fence an MCP action name falls on (`unknown` is treated as a write). */
export type McpActionVerb = 'read' | 'write' | 'unknown'

/** One-shot classification of an `mcp__<server>__<action>` tool name. */
export interface McpToolClassification {
  /** Browser automation service (Playwright/Chrome/CDP/...): subject to the upload fence. */
  readonly browser: boolean
  /** Public web/fetch/search channel: subject to the URL allowlist and SSRF fences. */
  readonly web: boolean
  /** Action carries write/execute semantics, or could not be classified (fail-closed). */
  readonly mutating: boolean
  /** Raw verb verdict, so callers can distinguish "known write" from "we do not know". */
  readonly verb: McpActionVerb
}

/**
 * The single source of truth for what an `mcp__<server>__<action>` tool name means (BUG-637/653/655).
 *
 * Both `tool-policy.ts` and `guard.ts` read this; deriving the answer twice is how `session_recall`
 * and the web-name regex drifted apart in the first place.
 *
 * @param toolName - Candidate tool name.
 * @returns Classification; non-MCP names classify as `{ browser: false, web: false, mutating: false, verb: 'read' }`.
 */
export function classifyMcpToolName(toolName: string): McpToolClassification {
  const parts = splitMcpToolName(toolName)
  if (parts === undefined) return { browser: false, web: false, mutating: false, verb: 'read' }
  const serverTokens = nameTokens(parts.server)
  const actionLower = parts.action.toLowerCase()
  const browser = parts.server === 'playwright-mcp' || serverTokens.some(token => BROWSER_SERVICE_TOKENS.has(token))
  const web = browser
    || serverTokens.some(token => WEB_SERVICE_TOKENS.has(token))
    || WEB_ACTION_NAMES.has(actionLower)
  const actionTokens = nameTokens(parts.action)
  const firstToken = actionTokens[0]
  const hasCompoundConnector = actionTokens.some(token => MCP_COMPOUND_CONNECTORS.has(token))
  const verb: McpActionVerb = actionTokens.some(token => MCP_WRITE_VERBS.has(token))
    ? 'write'
    : hasCompoundConnector
      ? 'unknown'
      : firstToken !== undefined && (
        MCP_READ_VERBS.has(firstToken)
        || (actionTokens.length === 1 && MCP_STANDALONE_READ_NOUNS.has(firstToken))
      )
        ? 'read'
        : 'unknown'
  return { browser, web, mutating: verb !== 'read', verb }
}

/**
 * Return whether `toolName` is a browser automation MCP tool subject to browser upload/URL fences.
 * @param toolName - Tool identifier to classify.
 * @returns True for Playwright/browser automation MCP tools, false for ordinary business MCP tools.
 */
export function isBrowserMcpTool(toolName: string): boolean {
  return classifyMcpToolName(toolName).browser
}

/**
 * Return whether `toolName` is a public web/browser tool whose URL-like parameters must be strictly
 * web-URL and SSRF fenced (`web_fetch`, `browser_*`, Playwright/Chrome/fetch MCP tools).
 * @param toolName - Tool identifier to classify.
 * @returns True when `toolName` opens web pages or fetches HTTP(S) URLs.
 */
export function isBrowserOrWebTool(toolName: string): boolean {
  if (EXTERNAL_WEB_TOOLS.has(toolName) || toolName.startsWith('browser_')) return true
  return classifyMcpToolName(toolName).web
}

/**
 * Return whether an `mcp__<server>__<action>` tool name indicates mutating/write filesystem or state semantics.
 * @param toolName - MCP tool identifier to inspect.
 * @returns True when the action is a write/execute verb OR cannot be classified (fail-closed).
 */
export function isMcpMutatingToolName(toolName: string): boolean {
  return classifyMcpToolName(toolName).mutating
}

const EXTERNAL_FORBIDDEN_PLUGIN_SLUGS = [
  'dsh-tool-bash',
  'dsh-tool-pwsh',
  'dsh-tool-jobs',
  'dsh-tool-workflow',
  'dsh-tool-agent-team',
  'dsh-tool-subagent-control',
  'dsh-tool-session-control',
  'dsh-plan-mode',
  'dsh-tool-session-query',
  'dsh-browser-use',
  'dsh-tool-goal',
  'dsh-command-goal',
  'dsh-command-compact',
  // BUG-825: tool-ask-user is cabinet-general only (presets.md matrix) — Gate 4 must catch it.
  'dsh-tool-ask-user',
] as const

/**
 * Native DSH plugin slugs (under the host vendor scope) forbidden per tier (enforced by Gate 4).
 * BUG-770: cabinet-general must also be covered — its matrix says no tool-web / shell / goal /
 * cross-session query plugin (schedule is allowed there, so the list is not the external set).
 */
export const TIER_FORBIDDEN_PLUGIN_SLUGS: Readonly<Record<'cabinet-general' | 'cabinet-external' | 'cabinet-sealed', ReadonlySet<string>>> = {
  'cabinet-general': new Set([
    'dsh-tool-web', 'dsh-tool-bash', 'dsh-tool-pwsh', 'dsh-tool-jobs', 'dsh-tool-workflow',
    'dsh-tool-agent-team', 'dsh-tool-subagent-control', 'dsh-tool-session-control', 'dsh-plan-mode', 'dsh-browser-use', 'dsh-tool-session-query',
    'dsh-tool-goal', 'dsh-command-goal', 'dsh-command-compact',
  ]),
  'cabinet-external': new Set([...EXTERNAL_FORBIDDEN_PLUGIN_SLUGS, 'dsh-tool-schedule']),
  'cabinet-sealed': new Set(['dsh-tool-web', ...EXTERNAL_FORBIDDEN_PLUGIN_SLUGS, 'dsh-tool-schedule']),
}

/**
 * Coding rows `./headless.patch.yml` disables (shared SSOT between `headless-guard.ts` and Gate 8).
 * Lives beside `TIER_FORBIDDEN_PLUGIN_SLUGS` so pure Node 24 strip-only checks can import it directly.
 */
export const HEADLESS_CODING_ROWS = [
  'tool-bash',
  'tool-pwsh',
  'tool-jobs',
  'tool-web',
  'plan-mode',
  'tool-subagent-fork',
  'tool-subagent-control',
  'tool-goal',
  'command-goal',
  'command-compact',
  'tool-agent-team',
  'tool-plugin-manager',
] as const
