/**
 * Rung 2 — Single-source tool & security metadata catalog invariants (`src/core/ifc/tool-catalog.ts`).
 *
 * Ensures that `HOST_OWN_TOOLS`, `RESTRICTABLE_NATIVE_TOOLS_BY_TIER`, guard/taint sets,
 * `effectiveToolSetForSeat`, and `TIER_FORBIDDEN_PLUGIN_PACKAGES` stay strictly derived from
 * `TOOL_CATALOG` without duplicate hand-maintained lists across layers.
 */
import { describe, expect, it } from 'vitest'
import {
  CABINET_PRESET_IDS,
  effectiveToolSetForSeat,
  HOST_OWN_TOOLS,
  MCP_RESOURCE_TOOLS,
  READ_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  RESTRICTABLE_NATIVE_TOOLS_BY_TIER,
  TIER_FORBIDDEN_PLUGIN_SLUGS,
  TOOL_CATALOG,
  UNTRUSTED_PRODUCER_TOOLS,
  type SeatSpec,
} from 'cabinet-core'

const byTag = (tag: string): ReadonlySet<string> => new Set(
  TOOL_CATALOG.filter(t => (t.tags as readonly string[]).includes(tag)).map(t => t.name),
)
const COMMON_RESTRICTABLE = TOOL_CATALOG.filter(t => t.layer === 'native-common' && t.restrictable).map(t => t.name)
const BASE_EFFECTIVE = TOOL_CATALOG.filter(t => t.baselineEffective).map(t => t.name)

function makeSeat(overrides: Partial<SeatSpec>): SeatSpec {
  return {
    id: 'test-seat',
    displayName: 'Test Seat',
    roleSummary: 'Test advisor role',
    preset: 'cabinet-general',
    clearance: 'internal',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: '测',
    color: '#2563eb',
    ...overrides,
  }
}

describe('single-source tool & policy catalog invariants', () => {
  it('assigns unique tool names, valid layers, and complete documentation summaries across TOOL_CATALOG', () => {
    const names = TOOL_CATALOG.map(entry => entry.name)
    expect(new Set(names).size).toBe(names.length)
    for (const entry of TOOL_CATALOG) {
      expect(entry.name.trim()).toBe(entry.name)
      expect(entry.availabilityRule.trim().length).toBeGreaterThan(0)
      expect(entry.guardSummary.trim().length).toBeGreaterThan(0)
      if (entry.layer === 'host-own') {
        expect(entry.restrictable, `${entry.name} is host-own and cannot be restricted via tools.restrict()`).toBe(false)
      }
      if (entry.layer === 'native-common' || entry.layer === 'native-tier') {
        expect(entry.restrictable).toBe(true)
      }
    }
  })

  it('keeps HOST_OWN_TOOLS strictly disjoint from restrictable native tool sets across all 3 tiers', () => {
    for (const tier of CABINET_PRESET_IDS) {
      const restrictable = RESTRICTABLE_NATIVE_TOOLS_BY_TIER[tier]
      for (const ownTool of HOST_OWN_TOOLS) {
        expect(restrictable.has(ownTool), `host-own "${ownTool}" leaked into ${tier} restrictable set`).toBe(false)
      }
    }
    expect(COMMON_RESTRICTABLE.length).toBe(12)
    expect(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-general']).toEqual(
      new Set([...COMMON_RESTRICTABLE, 'schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit', 'ask_user_question']),
    )
    expect(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-external']).toEqual(
      new Set([...COMMON_RESTRICTABLE, 'web_search', 'web_fetch']),
    )
    expect(RESTRICTABLE_NATIVE_TOOLS_BY_TIER['cabinet-sealed']).toEqual(
      new Set(COMMON_RESTRICTABLE),
    )
  })

  it('preserves exact IFC guard, taint, and forbidden-plugin closure sets', () => {
    const writeTools = byTag('write')
    const externalWebTools = byTag('external-web')
    expect(writeTools).toEqual(new Set(['write', 'edit', 'apply_patch']))
    expect(RECURSIVE_SEARCH_TOOLS).toEqual(new Set(['grep', 'glob']))
    expect(READ_TOOLS).toEqual(new Set(['read', 'read_image', 'read_document', 'glob', 'grep']))
    for (const r of RECURSIVE_SEARCH_TOOLS) {
      expect(READ_TOOLS.has(r)).toBe(true)
    }
    expect(byTag('verify')).toEqual(new Set(['verify_deliverable']))
    expect(externalWebTools).toEqual(new Set(['web_search', 'web_fetch', 'browser_navigate', 'browser_click']))
    expect(UNTRUSTED_PRODUCER_TOOLS).toEqual(new Set(['web_search', 'web_fetch']))
    for (const u of UNTRUSTED_PRODUCER_TOOLS) {
      expect(externalWebTools.has(u)).toBe(true)
    }
    expect(byTag('shell')).toEqual(new Set(['bash', 'pwsh', 'shell']))
    expect(byTag('subagent-control')).toEqual(new Set(['send_message', 'interrupt_agent', 'list_agents', 'wait_agent', 'session_send_message']))
    expect(byTag('workflow')).toEqual(new Set(['workflow', 'run_workflow']))
    expect(byTag('unsafe-mcp')).toEqual(new Set(['mcp__playwright-mcp__browser_run_code_unsafe']))
    expect(MCP_RESOURCE_TOOLS).toEqual(
      new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']),
    )
    for (const mcpTool of MCP_RESOURCE_TOOLS) {
      for (const tier of CABINET_PRESET_IDS) {
        expect(RESTRICTABLE_NATIVE_TOOLS_BY_TIER[tier].has(mcpTool)).toBe(false)
      }
    }
    expect(byTag('bound-only')).toEqual(
      new Set(['cabinet_ask', 'cabinet_open_matter', 'remember_preference', 'revise_memory', 'propose_skill', 'ingest_knowledge']),
    )

    for (const slug of TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external']) {
      expect(TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-sealed'].has(slug)).toBe(true)
    }
    expect(TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-sealed'].has('dsh-tool-web')).toBe(true)
    expect(TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external'].has('dsh-tool-web')).toBe(false)
    for (const tier of CABINET_PRESET_IDS) {
      expect(TIER_FORBIDDEN_PLUGIN_SLUGS[tier].has('dsh-tool-subagent-control'), tier).toBe(true)
    }
  })

  it('derives effectiveToolSetForSeat across tiers, fsMode=read-only, and disableNativeTools without drift', () => {
    const primary = makeSeat({ id: 'lead', preset: 'cabinet-general', primary: true, canDispatch: true })
    const primaryTools = effectiveToolSetForSeat(primary)
    for (const base of BASE_EFFECTIVE) expect(primaryTools.has(base)).toBe(true)
    const generalExtra = TOOL_CATALOG
      .filter(t => t.layer === 'native-tier' && Array.isArray(t.tiers) && t.tiers.includes('cabinet-general'))
      .map(t => t.name)
    for (const extra of generalExtra) expect(primaryTools.has(extra)).toBe(true)
    expect(primaryTools.has('session_recall')).toBe(true)
    expect(primaryTools.has('cabinet_ask')).toBe(true)
    expect(primaryTools.has('remember_preference')).toBe(true)
    expect(primaryTools.has('revise_memory')).toBe(true)
    expect(primaryTools.has('cabinet_open_matter')).toBe(true)
    expect(primaryTools.has('cabinet_calc')).toBe(false)
    expect(primaryTools.has('web_search')).toBe(false)

    const ext = makeSeat({
      id: 'ext',
      preset: 'cabinet-external',
      capabilities: { tools: { fsMode: 'read-only', disableNativeTools: ['web_fetch'] } },
    })
    const extTools = effectiveToolSetForSeat(ext)
    expect(extTools.has('web_search')).toBe(true)
    expect(extTools.has('web_fetch')).toBe(false)
    expect(extTools.has('write')).toBe(false)
    expect(extTools.has('edit')).toBe(false)
    expect(extTools.has('cabinet_calc')).toBe(false)
    expect(extTools.has('session_recall')).toBe(false)
    expect(extTools.has('revise_memory')).toBe(false)

    const sealed = makeSeat({ id: 'sealed', preset: 'cabinet-sealed', clearance: 'confidential' })
    const sealedTools = effectiveToolSetForSeat(sealed)
    expect(sealedTools.has('cabinet_calc')).toBe(true)
    expect(sealedTools.has('web_search')).toBe(false)
    expect(sealedTools.has('session_recall')).toBe(false)
    expect(sealedTools.has('revise_memory')).toBe(false)
  })
})
