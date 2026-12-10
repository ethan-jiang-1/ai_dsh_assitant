/**
 * Rung 2 — declarative customization JSON Schema ⇄ core validator sync contract.
 *
 * The schema files (packages/dsh-smart-assistant/schema/*.json) are editor/Agent aids; the core
 * validators are the SOLE runtime authority. This test extracts the core key whitelists from source
 * and asserts the schema properties stay in lock-step (no shadow-validator drift, per the explicit
 * blueprint note's rejection of double sources of truth), round-trips the demo pack/seat through both,
 * and proves `$schema` is allowed yet stripped (never enters the typed seat/manifest → never the prompt).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { parseAndValidatePackManifest, parseAndValidateSeatYaml } from '../../packages/dsh-smart-assistant/src/core/roster/pack.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..')
const coreDir = resolve(repoRoot, 'packages/dsh-smart-assistant/src/core')
const schemaDir = resolve(repoRoot, 'packages/dsh-smart-assistant/schema')
const packDir = resolve(repoRoot, 'packages/dsh-smart-assistant/packs/executive-cabinet')

function coreKeys(file: string, constName: string): Set<string> {
  const src = readFileSync(resolve(coreDir, file), 'utf8')
  const m = new RegExp(`const ${constName} = new Set\\(\\[([\\s\\S]*?)\\]\\)`).exec(src)
  if (m === null) throw new Error(`core key set ${constName} not found in ${file}`)
  return new Set([...(m[1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1] ?? ''))
}

function schemaProps(file: string): Set<string> {
  const schema = JSON.parse(readFileSync(resolve(schemaDir, file), 'utf8')) as { properties: Record<string, unknown> }
  return new Set(Object.keys(schema.properties))
}

function schemaNode(file: string, ...path: string[]): Record<string, unknown> {
  let node = JSON.parse(readFileSync(resolve(schemaDir, file), 'utf8')) as Record<string, unknown>
  for (const seg of path) node = node[seg] as Record<string, unknown>
  return node
}

describe('customization JSON Schema ⇄ core validator sync', () => {
  it('seat.schema properties == SEAT_KEYS ∪ SEAT_YAML_EXTRA_KEYS', () => {
    const expected = new Set([...coreKeys('roster/store.ts', 'SEAT_KEYS'), ...coreKeys('roster/pack.ts', 'SEAT_YAML_EXTRA_KEYS')])
    expect(schemaProps('seat.schema.json')).toEqual(expected)
  })

  it('pack.schema properties == PACK_KEYS; organization == ORG_KEYS; group == GROUP_KEYS', () => {
    expect(schemaProps('pack.schema.json')).toEqual(coreKeys('roster/pack.ts', 'PACK_KEYS'))
    const org = schemaNode('pack.schema.json', 'properties', 'organization') as { properties: Record<string, unknown> }
    expect(new Set(Object.keys(org.properties))).toEqual(coreKeys('roster/pack.ts', 'ORG_KEYS'))
    const group = schemaNode('pack.schema.json', 'properties', 'organization', 'properties', 'groups', 'items') as { properties: Record<string, unknown> }
    expect(new Set(Object.keys(group.properties))).toEqual(coreKeys('roster/pack.ts', 'GROUP_KEYS'))
  })

  it('knowledge-index.schema single-collection properties == COLLECTION_KEYS', () => {
    const schema = JSON.parse(readFileSync(resolve(schemaDir, 'knowledge-index.schema.json'), 'utf8')) as { oneOf: Array<{ properties: Record<string, unknown> }> }
    const first = schema.oneOf[0]
    if (first === undefined) throw new Error('knowledge-index schema must declare oneOf[0]')
    expect(new Set(Object.keys(first.properties))).toEqual(coreKeys('knowledge/catalog.ts', 'COLLECTION_KEYS'))
  })

  it('demo pack.yaml round-trips: core accepts and keys ⊆ schema', () => {
    const raw = parse(readFileSync(resolve(packDir, 'pack.yaml'), 'utf8')) as Record<string, unknown>
    expect(parseAndValidatePackManifest(raw).kind).toBe('ok')
    const allowed = schemaProps('pack.schema.json')
    for (const key of Object.keys(raw)) expect(allowed.has(key)).toBe(true)
  })

  it('demo chief seat.yaml round-trips: core accepts and keys ⊆ schema', () => {
    const raw = parse(readFileSync(resolve(packDir, 'advisors/chief/seat.yaml'), 'utf8')) as Record<string, unknown>
    expect(parseAndValidateSeatYaml(raw, 'chief').kind).toBe('ok')
    const allowed = schemaProps('seat.schema.json')
    for (const key of Object.keys(raw)) expect(allowed.has(key)).toBe(true)
  })

  it('$schema is allowed yet stripped from typed seat and manifest (never enters prompt)', () => {
    const seatRaw = parse(readFileSync(resolve(packDir, 'advisors/chief/seat.yaml'), 'utf8')) as Record<string, unknown>
    const seatRes = parseAndValidateSeatYaml({ ...seatRaw, $schema: '../schema/seat.schema.json' }, 'chief')
    expect(seatRes.kind).toBe('ok')
    if (seatRes.kind === 'ok') expect('$schema' in seatRes.value.seat).toBe(false)

    const packRaw = parse(readFileSync(resolve(packDir, 'pack.yaml'), 'utf8')) as Record<string, unknown>
    const packRes = parseAndValidatePackManifest({ ...packRaw, $schema: './schema/pack.schema.json' })
    expect(packRes.kind).toBe('ok')
    if (packRes.kind === 'ok') expect('$schema' in packRes.value).toBe(false)
  })
})
