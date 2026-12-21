/**
 * Round-4 R2 IFC regressions (BUG-823 / BUG-825 / BUG-826).
 *
 * - BUG-823: an `mcp__<server>__*` wildcard must not drop the strictest per-tool risk /
 *   requiresCleanOrigin of that server, and an explicit external-approval rule must not be
 *   silently downgraded to read.
 * - BUG-825: a known native tool with no matching rule must still respect TOOL_CATALOG.tiers.
 * - BUG-826: a non-`mcp__`-spelled explicit resource rule must not grant an arbitrary server
 *   nor drop the untrusted taint of MCP resource content.
 */
import { describe, expect, it } from 'vitest'
import {
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  isToolAllowedInSeatSurface,
  MCP_RESOURCE_TOOLS,
  TOOL_CATALOG,
  type CabinetPresetId,
  type SeatSpec,
} from 'cabinet-core'

type Seat = Pick<SeatSpec, 'id' | 'preset'>

function seat(preset: CabinetPresetId): Seat {
  return { id: 'probe', preset }
}

const PRESETS: readonly CabinetPresetId[] = ['cabinet-general', 'cabinet-external', 'cabinet-sealed']

function catalogTierAllows(entry: (typeof TOOL_CATALOG)[number], preset: CabinetPresetId): boolean {
  return entry.tiers === 'all' || (Array.isArray(entry.tiers) && entry.tiers.includes(preset))
}

describe('Round-4 R2 IFC policy regressions', () => {
  it('BUG-823 值域: wildcard keeps the strictest per-tool risk and requiresCleanOrigin', () => {
    const snapshot = compileToolPolicySnapshot({
      userRules: [
        { id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
        {
          id: 'strict-tool',
          match: 'mcp__crm__read_deal',
          allowedTiers: ['cabinet-general'],
          risk: 'external-approval',
          taint: { requiresCleanOrigin: true },
        },
      ],
    })
    const strict = evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(strict.allowed).toBe(true)
    expect(strict.risk).toBe('external-approval')
    expect(strict.taint.requiresCleanOrigin).toBe(true)
    expect(strict.matchedRuleIds).toEqual(expect.arrayContaining(['wild', 'strict-tool']))

    // An explicit resource-tool rule's external-approval must not be downgraded to read when a
    // wildcard for the same server exists.
    const explicitApproval = compileToolPolicySnapshot({
      userRules: [
        { id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
        {
          id: 'res-approval',
          match: 'read_mcp_resource',
          allowedTiers: ['cabinet-general'],
          risk: 'external-approval',
          taint: { requiresCleanOrigin: true },
        },
      ],
    })
    const explicit = evaluateToolPolicy(explicitApproval, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(explicit.allowed).toBe(true)
    expect(explicit.risk).toBe('external-approval')
    expect(explicit.taint.requiresCleanOrigin).toBe(true)

    // A plain read wildcard alone stays read; an approval wildcard alone stays external-approval.
    const readWildcard = compileToolPolicySnapshot({
      userRules: [{ id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
    })
    const readOnly = evaluateToolPolicy(readWildcard, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(readOnly.allowed).toBe(true)
    expect(readOnly.risk).toBe('read')
    expect(readOnly.taint.requiresCleanOrigin).toBe(false)

    const approvalWildcard = compileToolPolicySnapshot({
      userRules: [{ id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'external-approval' }],
    })
    expect(evaluateToolPolicy(approvalWildcard, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).risk)
      .toBe('external-approval')

    // An explicit resource-tool deny still wins over a permissive wildcard.
    const explicitDeny = compileToolPolicySnapshot({
      userRules: [
        { id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
        { id: 'res-deny', match: 'read_mcp_resource', allowedTiers: ['cabinet-general'], risk: 'deny' },
      ],
    })
    expect(evaluateToolPolicy(explicitDeny, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).allowed)
      .toBe(false)
  })

  it('BUG-823 表示: four resource authorization spellings converge on the strictest decision', () => {
    const strictTool = {
      id: 'strict-tool',
      match: 'mcp__crm__read_deal',
      allowedTiers: ['cabinet-general'] as CabinetPresetId[],
      risk: 'external-approval' as const,
      taint: { requiresCleanOrigin: true },
    }
    const spellings: Record<string, ReturnType<typeof compileToolPolicySnapshot>> = {
      'wildcard+per-tool': compileToolPolicySnapshot({
        userRules: [
          { id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
          strictTool,
        ],
      }),
      'resource+per-tool': compileToolPolicySnapshot({
        userRules: [
          { id: 'crm-resource', match: 'mcp-resource:crm', allowedTiers: ['cabinet-general'], risk: 'read' },
          strictTool,
        ],
      }),
      'explicit+wildcard': compileToolPolicySnapshot({
        userRules: [
          { id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'read' },
          {
            id: 'res-approval',
            match: 'read_mcp_resource',
            allowedTiers: ['cabinet-general'],
            risk: 'external-approval',
            taint: { requiresCleanOrigin: true },
          },
        ],
      }),
      'per-tool only': compileToolPolicySnapshot({ userRules: [strictTool] }),
    }
    for (const [spelling, snapshot] of Object.entries(spellings)) {
      const decision = evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
      expect(decision, spelling).toMatchObject({
        allowed: true,
        risk: 'external-approval',
        taint: { requiresCleanOrigin: true, producesUntrusted: true },
      })
    }
  })

  it('BUG-823 相反证据: BUG-690 per-tool derivation and wildcard-only external-approval stay intact', () => {
    const perToolOnly = compileToolPolicySnapshot({
      userRules: [{
        id: 'crm-read-deal',
        match: 'mcp__crm__read_deal',
        mcpServer: 'crm',
        allowedTiers: ['cabinet-general'],
        risk: 'external-approval',
        taint: { requiresCleanOrigin: true },
      }],
    })
    const derived = evaluateToolPolicy(perToolOnly, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(derived.allowed).toBe(true)
    expect(derived.risk).toBe('external-approval')
    expect(derived.taint.requiresCleanOrigin).toBe(true)

    const approvalWildcard = compileToolPolicySnapshot({
      userRules: [{ id: 'wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'], risk: 'external-approval' }],
    })
    const wild = evaluateToolPolicy(approvalWildcard, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(wild.allowed).toBe(true)
    expect(wild.risk).toBe('external-approval')
  })

  it('BUG-825 值域: no-rule known natives obey TOOL_CATALOG tiers across the three presets', () => {
    const snapshot = compileToolPolicySnapshot()
    const expectations: ReadonlyArray<readonly [string, readonly CabinetPresetId[] | 'none']> = [
      ['schedule_create', ['cabinet-general']],
      ['schedule_list', ['cabinet-general']],
      ['schedule_view', ['cabinet-general']],
      ['schedule_edit', ['cabinet-general']],
      ['ask_user_question', ['cabinet-general']],
      ['browser_navigate', 'none'],
      ['browser_click', 'none'],
      ['cabinet_ask', ['cabinet-general']],
      ['remember_preference', ['cabinet-general']],
      ['revise_memory', ['cabinet-general']],
      ['cabinet_open_matter', ['cabinet-general']],
    ]
    for (const [toolName, tiers] of expectations) {
      for (const preset of PRESETS) {
        const expected = tiers === 'none' ? false : tiers.includes(preset)
        expect(evaluateToolPolicy(snapshot, seat(preset), toolName).allowed, `${toolName}@${preset}`).toBe(expected)
        expect(isToolAllowedInSeatSurface(snapshot, seat(preset), toolName), `${toolName}@${preset} surface`)
          .toBe(expected)
      }
    }
  })

  it('BUG-825 表示: isToolAllowedInSeatSurface agrees with catalog tiers for every catalog entry', () => {
    const snapshot = compileToolPolicySnapshot()
    for (const preset of PRESETS) {
      for (const entry of TOOL_CATALOG) {
        // Shared MCP resource tools are gated per `arguments.server`; BUG-826 covers that axis.
        if (MCP_RESOURCE_TOOLS.has(entry.name)) continue
        const expected = catalogTierAllows(entry, preset)
        expect(evaluateToolPolicy(snapshot, seat(preset), entry.name).allowed, `${entry.name}@${preset}`).toBe(expected)
        expect(isToolAllowedInSeatSurface(snapshot, seat(preset), entry.name), `${entry.name}@${preset} surface`)
          .toBe(expected)
      }
    }

    // A user rule can tighten but must not widen a native tool past its catalog tier ceiling.
    const widened = compileToolPolicySnapshot({
      userRules: [
        {
          id: 'widen-ask-user',
          match: 'ask_user_question',
          allowedTiers: ['cabinet-general', 'cabinet-external', 'cabinet-sealed'],
          risk: 'read',
        },
        { id: 'widen-browser', match: 'browser_navigate', allowedTiers: ['cabinet-general'], risk: 'read' },
      ],
    })
    for (const preset of PRESETS) {
      expect(evaluateToolPolicy(widened, seat(preset), 'ask_user_question').allowed, `ask_user_question@${preset}`)
        .toBe(preset === 'cabinet-general')
      expect(evaluateToolPolicy(widened, seat(preset), 'browser_navigate').allowed, `browser_navigate@${preset}`)
        .toBe(false)
    }
  })

  it('BUG-825 相反证据: unknown native fail-closed and tiers=all natives stay allowed', () => {
    const snapshot = compileToolPolicySnapshot()
    for (const preset of PRESETS) {
      expect(evaluateToolPolicy(snapshot, seat(preset), 'dsh_unknown_new_tool').allowed).toBe(false)
    }
    for (const preset of PRESETS) {
      for (const name of ['read', 'write', 'edit', 'glob', 'grep', 'apply_patch', 'todo_write', 'present']) {
        expect(evaluateToolPolicy(snapshot, seat(preset), name).allowed, `${name}@${preset}`).toBe(true)
      }
    }
  })

  it('BUG-826 值域: explicit resource rule without server-level grant fails closed', () => {
    const snapshot = compileToolPolicySnapshot({
      userRules: [
        { id: 'res-read', match: 'read_mcp_resource', allowedTiers: ['cabinet-general'], risk: 'read' },
        { id: 'other-server', match: 'mcp-resource:other', allowedTiers: ['cabinet-general'], risk: 'read' },
      ],
    })
    // The explicit rule cannot authorize an arbitrary server by itself.
    const unlisted = evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: 'unlisted' })
    expect(unlisted.allowed).toBe(false)
    expect(unlisted.risk).toBe('deny')

    // The server that does have a server-level grant stays readable and carries untrusted taint.
    const granted = evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: 'other' })
    expect(granted.allowed).toBe(true)
    expect(granted.taint.producesUntrusted).toBe(true)

    // Missing / blank server still fail closed.
    expect(evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', {}).allowed).toBe(false)
    expect(evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: '   ' }).allowed).toBe(false)
  })

  it('BUG-826 表示: explicit, wildcard and per-tool spellings all produce untrusted taint with server-scoped auth', () => {
    const wildcard = { id: 'crm-wild', match: 'mcp__crm__*', allowedTiers: ['cabinet-general'] as CabinetPresetId[], risk: 'read' as const }
    const explicit = { id: 'res-read', match: 'read_mcp_resource', allowedTiers: ['cabinet-general'] as CabinetPresetId[], risk: 'read' as const }
    const snapshots: Record<string, ReturnType<typeof compileToolPolicySnapshot>> = {
      wildcard: compileToolPolicySnapshot({ userRules: [wildcard] }),
      resource: compileToolPolicySnapshot({
        userRules: [{ id: 'crm-resource', match: 'mcp-resource:crm', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }),
      perTool: compileToolPolicySnapshot({
        userRules: [{ id: 'crm-deal', match: 'mcp__crm__read_deal', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }),
      'explicit+wildcard': compileToolPolicySnapshot({ userRules: [wildcard, explicit] }),
      'explicit+resource': compileToolPolicySnapshot({
        userRules: [
          { id: 'crm-resource', match: 'mcp-resource:crm', allowedTiers: ['cabinet-general'], risk: 'read' },
          explicit,
        ],
      }),
      'explicit+perTool': compileToolPolicySnapshot({
        userRules: [
          { id: 'crm-deal', match: 'mcp__crm__read_deal', allowedTiers: ['cabinet-general'], risk: 'read' },
          explicit,
        ],
      }),
      'explicit+mcpServer': compileToolPolicySnapshot({
        userRules: [
          { id: 'res-bound-read', match: 'read_mcp_resource', mcpServer: 'crm', allowedTiers: ['cabinet-general'], risk: 'read' },
          { id: 'res-bound-list', match: 'list_mcp_resources', mcpServer: 'crm', allowedTiers: ['cabinet-general'], risk: 'read' },
          { id: 'res-bound-templates', match: 'list_mcp_resource_templates', mcpServer: 'crm', allowedTiers: ['cabinet-general'], risk: 'read' },
        ],
      }),
    }
    for (const [label, snapshot] of Object.entries(snapshots)) {
      for (const toolName of MCP_RESOURCE_TOOLS) {
        const decision = evaluateToolPolicy(snapshot, seat('cabinet-general'), toolName, { server: 'crm' })
        expect(decision.allowed, `${label}/${toolName}`).toBe(true)
        expect(decision.taint.producesUntrusted, `${label}/${toolName}`).toBe(true)
      }
    }

    // A bare explicit rule cannot make a server visible on its own.
    const explicitOnly = compileToolPolicySnapshot({ userRules: [explicit] })
    expect(evaluateToolPolicy(explicitOnly, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).allowed)
      .toBe(false)

    // A `read_*` wildcard is another non-`mcp__` spelling; it cannot grant an unlisted server either.
    const readWildcard = compileToolPolicySnapshot({
      userRules: [{ id: 'read-any', match: 'read_*', allowedTiers: ['cabinet-general'], risk: 'read' }],
    })
    expect(evaluateToolPolicy(readWildcard, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).allowed)
      .toBe(false)
  })

  it('BUG-826 相反证据: BUG-690 derived risk/requiresCleanOrigin and explicit deny remain green', () => {
    const snapshot = compileToolPolicySnapshot({
      userRules: [{
        id: 'crm-read-deal',
        match: 'mcp__crm__read_deal',
        mcpServer: 'crm',
        allowedTiers: ['cabinet-general'],
        risk: 'external-approval',
        taint: { requiresCleanOrigin: true },
      }],
    })
    const derived = evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' })
    expect(derived.allowed).toBe(true)
    expect(derived.risk).toBe('external-approval')
    expect(derived.taint.requiresCleanOrigin).toBe(true)
    expect(derived.taint.producesUntrusted).toBe(true)

    const denied = compileToolPolicySnapshot({
      userRules: [{ id: 'deny-resource', match: '*_mcp_resource*', allowedTiers: ['cabinet-general'], risk: 'deny' }],
    })
    expect(evaluateToolPolicy(denied, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).allowed)
      .toBe(false)
  })
})
