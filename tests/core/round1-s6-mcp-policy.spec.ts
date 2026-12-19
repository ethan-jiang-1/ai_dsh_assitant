/**
 * Round-1 S6 MCP policy regressions: resource tool derivation inherits strict risk/taint and
 * explicit deny rules (BUG-690); MCP name classification splits camelCase and treats disk-writing
 * verbs as writes (BUG-691).
 */
import { describe, expect, it } from 'vitest'
import {
  classifyMcpToolName,
  compileToolPolicySnapshot,
  evaluateToolPolicy,
  type CabinetPresetId,
  type SeatSpec,
} from 'cabinet-core'

function seat(preset: CabinetPresetId): Pick<SeatSpec, 'id' | 'preset'> {
  return { id: 'test', preset }
}

describe('Round-1 S6 MCP policy regressions', () => {
  it('BUG-690: read_mcp_resource derives external-approval + requiresCleanOrigin and honours an explicit deny', () => {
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

    const denied = compileToolPolicySnapshot({
      userRules: [{
        id: 'deny-resource',
        match: '*_mcp_resource*',
        allowedTiers: ['cabinet-general'],
        risk: 'deny',
      }],
    })
    expect(evaluateToolPolicy(denied, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).allowed).toBe(false)
    expect(evaluateToolPolicy(denied, seat('cabinet-general'), 'read_mcp_resource', { server: 'crm' }).risk).toBe('deny')
  })

  it('BUG-691: camelCase names are split and download/export/screenshot count as writes', () => {
    for (const name of ['mcp__fs__download_file', 'mcp__crm__export_csv', 'mcp__chrome__screenshot', 'mcp__fs__writeFile_status']) {
      expect(classifyMcpToolName(name), name).toMatchObject({ mutating: true, verb: 'write' })
    }
    expect(classifyMcpToolName('mcp__webFetch__get')).toMatchObject({ web: true, mutating: false, verb: 'read' })
    expect(classifyMcpToolName('mcp__crm__readDeal')).toMatchObject({ mutating: false, verb: 'read' })
  })
})
