/**
 * Rung 2 — declarative customization JSON Schema ⇄ core validator sync contract.
 *
 * The schema files (packages/dsh-smart-assistant/schema/*.json) are editor/Agent aids; the core
 * validators are the SOLE runtime authority. This test extracts the core key whitelists from source
 * and asserts the schema properties (top-level + nested + required + enums + $ref) stay in lock-step
 * (no shadow-validator drift, per the explicit blueprint note's rejection of double sources of truth),
 * round-trips the entire demo pack (all 4 seats + both knowledge index files), proves `$schema` paths
 * resolve on disk yet strip cleanly, and checks negative controls.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { parseAndValidatePackManifest, parseAndValidateSeatYaml } from '../../packages/dsh-smart-assistant/src/core/roster/pack.ts'
import { validateSeatEntry } from '../../packages/dsh-smart-assistant/src/core/roster/store.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..')
const coreDir = resolve(repoRoot, 'packages/dsh-smart-assistant/src/core')
const schemaDir = resolve(repoRoot, 'packages/dsh-smart-assistant/schema')
const packDir = resolve(repoRoot, 'packages/dsh-smart-assistant/packs/executive-cabinet')

interface JsonSchemaObject {
  readonly description?: string
  readonly properties?: Record<string, unknown>
  readonly required?: readonly string[]
  readonly additionalProperties?: boolean
  readonly enum?: readonly string[]
  readonly $ref?: string
  readonly items?: JsonSchemaObject
  readonly $defs?: Record<string, JsonSchemaObject>
  readonly oneOf?: readonly JsonSchemaObject[]
}

function coreKeys(file: string, constName: string): Set<string> {
  const src = readFileSync(resolve(coreDir, file), 'utf8')
  const m = new RegExp(`const ${constName} = new Set\\(\\[([\\s\\S]*?)\\]\\)`).exec(src)
  if (m === null) throw new Error(`core key set ${constName} not found in ${file}`)
  return new Set([...(m[1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1] ?? ''))
}

function readSchema(file: string): JsonSchemaObject {
  return JSON.parse(readFileSync(resolve(schemaDir, file), 'utf8')) as JsonSchemaObject
}

function propKeys(node: JsonSchemaObject | undefined): Set<string> {
  return new Set(Object.keys(node?.properties ?? {}))
}

function propNode(node: JsonSchemaObject | undefined, key: string): JsonSchemaObject | undefined {
  return node?.properties?.[key] as JsonSchemaObject | undefined
}

describe('customization JSON Schema ⇄ core validator sync', () => {
  it('seat.schema properties, required fields, enums, and nested whitelists match core validators', () => {
    const seatSchema = readSchema('seat.schema.json')
    const expectedTop = new Set([
      ...coreKeys('roster/store.ts', 'SEAT_KEYS'),
      ...coreKeys('roster/pack.ts', 'SEAT_YAML_EXTRA_KEYS'),
    ])
    expect(propKeys(seatSchema)).toEqual(expectedTop)
    expect(seatSchema.additionalProperties).toBe(false)
    expect(new Set(seatSchema.required ?? [])).toEqual(
      new Set(['id', 'displayName', 'roleSummary', 'preset', 'clearance', 'canDispatch', 'badge', 'color']),
    )

    const routing = propNode(seatSchema, 'routing')
    expect(propKeys(routing)).toEqual(coreKeys('roster/store.ts', 'ROUTING_KEYS'))
    expect(routing?.additionalProperties).toBe(false)

    const authDirItem = propNode(seatSchema, 'authorizedDirs')?.items
    expect(propKeys(authDirItem)).toEqual(coreKeys('roster/store.ts', 'AUTH_DIR_KEYS'))
    expect(authDirItem?.additionalProperties).toBe(false)
    expect(new Set(authDirItem?.required ?? [])).toEqual(new Set(['path', 'mode']))
    expect(propNode(authDirItem, 'mode')?.enum).toEqual(['read', 'read-write'])

    const caps = propNode(seatSchema, 'capabilities')
    expect(propKeys(caps)).toEqual(coreKeys('roster/capabilities.ts', 'CAPABILITY_KEYS'))
    expect(caps?.additionalProperties).toBe(false)

    const tools = propNode(caps, 'tools')
    expect(propKeys(tools)).toEqual(coreKeys('roster/capabilities.ts', 'TOOLS_CAP_KEYS'))
    expect(tools?.additionalProperties).toBe(false)

    const skills = propNode(caps, 'skills')
    expect(propKeys(skills)).toEqual(coreKeys('roster/capabilities.ts', 'SKILLS_CAP_KEYS'))
    expect(skills?.additionalProperties).toBe(false)
    expect(propNode(skills, 'mode')?.enum).toEqual(['scoped', 'all'])

    const modelProfile = propNode(caps, 'modelProfile')
    expect(propKeys(modelProfile)).toEqual(coreKeys('roster/capabilities.ts', 'MODEL_CAP_KEYS'))
    expect(modelProfile?.additionalProperties).toBe(false)

    expect(propNode(seatSchema, 'knowledge')?.items?.$ref).toBe('./knowledge-index.schema.json#/$defs/collectionSpec')

    const starterItem = propNode(seatSchema, 'starters')?.items
    expect(propKeys(starterItem)).toEqual(coreKeys('roster/store.ts', 'STARTER_KEYS'))
    expect(starterItem?.additionalProperties).toBe(false)
    expect(new Set(starterItem?.required ?? [])).toEqual(new Set(['kicker', 'title', 'detail', 'prompt']))

    const routineItem = propNode(seatSchema, 'routines')?.items
    expect(routineItem?.additionalProperties).toBe(false)
    expect(new Set(routineItem?.required ?? [])).toEqual(new Set(['id', 'title', 'trigger', 'prompt']))
    expect(propKeys(routineItem)).toEqual(
      new Set(['id', 'title', 'description', 'trigger', 'triggerLabel', 'schedule', 'seatId', 'prompt', 'enabled']),
    )
    expect(propNode(routineItem, 'trigger')?.enum).toEqual(['schedule', 'desk-inbox', 'manual'])
  })

  it('pack.schema properties, organization, group, and knowledge $ref match core validators', () => {
    const packSchema = readSchema('pack.schema.json')
    expect(propKeys(packSchema)).toEqual(coreKeys('roster/pack.ts', 'PACK_KEYS'))
    expect(packSchema.additionalProperties).toBe(false)

    const org = propNode(packSchema, 'organization')
    expect(propKeys(org)).toEqual(coreKeys('roster/pack.ts', 'ORG_KEYS'))
    expect(org?.additionalProperties).toBe(false)

    const group = propNode(org, 'groups')?.items
    expect(propKeys(group)).toEqual(coreKeys('roster/pack.ts', 'GROUP_KEYS'))
    expect(group?.additionalProperties).toBe(false)

    // Honest labeling contract: all 5 metadata-only fields share `[metadata-only / not injected]`.
    const seatSchema = readSchema('seat.schema.json')
    const routing = propNode(seatSchema, 'routing')
    const modelProfile = propNode(propNode(seatSchema, 'capabilities'), 'modelProfile')
    for (const metaNode of [
      propNode(org, 'groups'),
      propNode(routing, 'cannotHandle'),
      propNode(routing, 'typicalOutputs'),
      propNode(modelProfile, 'modelHint'),
      propNode(seatSchema, 'suggestedRhythm'),
      propNode(packSchema, 'recommendedIntegrations'),
      propNode(seatSchema, 'recommendedIntegrations'),
    ]) {
      expect(metaNode?.description).toContain('[metadata-only / not injected]')
    }
    expect(propNode(routing, 'whenToConsult')?.description).toContain('28 chars')

    const integrationDef = seatSchema.$defs?.recommendedIntegration
    expect(propKeys(integrationDef)).toEqual(coreKeys('roster/integrations.ts', 'INTEGRATION_KEYS'))
    expect(integrationDef?.additionalProperties).toBe(false)
    expect(new Set(integrationDef?.required ?? [])).toEqual(new Set(['server', 'summary']))

    // Optional lobbyTriageGuidance validation (valid + negative controls).
    const packRaw = parse(readFileSync(resolve(packDir, 'pack.yaml'), 'utf8')) as Record<string, unknown>
    const orgRaw = packRaw.organization as Record<string, unknown>
    expect(parseAndValidatePackManifest({
      ...packRaw,
      organization: { ...orgRaw, lobbyTriageGuidance: 'Custom triage rule for executive ops.' },
    }).kind).toBe('ok')
    expect(parseAndValidatePackManifest({
      ...packRaw,
      organization: { ...orgRaw, lobbyTriageGuidance: '   ' },
    }).kind).toBe('corrupt')
    expect(parseAndValidatePackManifest({
      ...packRaw,
      organization: { ...orgRaw, lobbyTriageGuidance: 123 },
    }).kind).toBe('corrupt')
    expect(parseAndValidatePackManifest({
      ...packRaw,
      organization: { ...orgRaw, lobbyTriageGuidance: 'x'.repeat(2001) },
    }).kind).toBe('corrupt')

    expect(propNode(packSchema, 'knowledge')?.items?.$ref).toBe('./knowledge-index.schema.json#/$defs/collectionSpec')
  })

  it('tool-policies.schema properties match core tool-policy validators', () => {
    const schema = readSchema('tool-policies.schema.json')
    expect(propKeys(schema)).toEqual(coreKeys('ifc/tool-policy.ts', 'VALID_DOC_KEYS'))
    expect(schema.additionalProperties).toBe(false)
    expect(new Set(schema.required ?? [])).toEqual(new Set(['schemaVersion', 'rules']))

    const ruleItem = propNode(schema, 'rules')?.items
    expect(propKeys(ruleItem)).toEqual(coreKeys('ifc/tool-policy.ts', 'VALID_RULE_KEYS'))
    expect(ruleItem?.additionalProperties).toBe(false)
    expect(new Set(ruleItem?.required ?? [])).toEqual(new Set(['match', 'allowedTiers', 'risk']))
    expect(propNode(ruleItem, 'risk')?.enum).toEqual(['read', 'local-draft', 'external-approval', 'deny'])

    const taintNode = propNode(ruleItem, 'taint')
    expect(propKeys(taintNode)).toEqual(coreKeys('ifc/tool-policy.ts', 'VALID_TAINT_KEYS'))
    expect(taintNode?.additionalProperties).toBe(false)
  })

  it('knowledge-index.schema $defs.collectionSpec and both index.yaml branches match core key sets plus host-written provenance', () => {
    const schema = readSchema('knowledge-index.schema.json')
    const collectionKeys = coreKeys('knowledge/catalog.ts', 'COLLECTION_KEYS')
    // host-fs-gateway writes these per-document provenance registries into both index.yaml forms.
    const provenanceKeys = new Set(['untrustedFiles', 'fileSources'])
    const single = schema.oneOf?.[0]
    if (single === undefined) throw new Error('knowledge-index schema must declare oneOf[0]')
    expect(propKeys(single)).toEqual(new Set([...collectionKeys, ...provenanceKeys]))
    expect(single.additionalProperties).toBe(false)

    const multi = schema.oneOf?.[1]
    if (multi === undefined) throw new Error('knowledge-index schema must declare oneOf[1]')
    // Host-written multi-collection indexes put the shared provenance registries at the ROOT
    // (host-fs-gateway reads/writes `doc.fileSources`, and catalog unions legacy root
    // `untrustedFiles`), never on the collection entries.
    expect(propKeys(multi)).toEqual(new Set(['$schema', 'collections', 'untrustedFiles', 'fileSources']))
    expect(multi.additionalProperties).toBe(false)
    const multiItem = propNode(multi, 'collections')?.items
    if (multiItem === undefined) throw new Error('knowledge-index schema must declare collections.items')
    // `collections[]` entries are collectionSpec minus the seat/mount-only fields, plus their
    // own per-document `untrustedFiles`; entry-level `fileSources` is not a host-written shape.
    expect(propKeys(multiItem)).toEqual(new Set([
      ...[...collectionKeys].filter(k => k !== '$schema' && k !== 'scope' && k !== 'readOnly'),
      'untrustedFiles',
    ]))
    expect(multiItem.additionalProperties).toBe(false)
    expect(new Set(multiItem.required ?? [])).toEqual(new Set(['id', 'title']))
    expect(propKeys(multiItem).has('fileSources')).toBe(false)

    // The host's multi-collection ingest shape (root fileSources + per-entry untrustedFiles)
    // must be fully described by the multi branch: no unknown key at either level.
    const hostWrittenMulti = {
      collections: [{ id: 'market', title: 'Market', path: 'market', classification: 'internal', trust: 'curated', untrustedFiles: ['memo.md'] }],
      fileSources: { 'market/memo.md': 'inbox-memo-md' },
    }
    expect(Object.keys(hostWrittenMulti).every(k => propKeys(multi).has(k))).toBe(true)
    expect(Object.keys(hostWrittenMulti.collections[0] ?? {}).every(k => propKeys(multiItem).has(k))).toBe(true)
    expect(multi.required ?? []).toContain('collections')

    const defSpec = schema.$defs?.collectionSpec
    if (defSpec === undefined) throw new Error('knowledge-index schema must declare $defs.collectionSpec')
    expect(propKeys(defSpec)).toEqual(collectionKeys)
    expect(defSpec.additionalProperties).toBe(false)
    expect(new Set(defSpec.required ?? [])).toEqual(new Set(['id', 'title', 'scope', 'path', 'classification']))
  })

  it('demo pack.yaml, all 4 seat.yaml files, and both knowledge index.yaml files declare valid $schema and round-trip cleanly', () => {
    const packFile = resolve(packDir, 'pack.yaml')
    const packRaw = parse(readFileSync(packFile, 'utf8')) as Record<string, unknown>
    expect(typeof packRaw.$schema).toBe('string')
    expect(resolve(dirname(packFile), String(packRaw.$schema))).toBe(resolve(schemaDir, 'pack.schema.json'))
    expect(existsSync(resolve(dirname(packFile), String(packRaw.$schema)))).toBe(true)

    const packRes = parseAndValidatePackManifest(packRaw)
    expect(packRes.kind).toBe('ok')
    const allowedPack = propKeys(readSchema('pack.schema.json'))
    for (const key of Object.keys(packRaw)) expect(allowedPack.has(key)).toBe(true)

    const seatSchema = readSchema('seat.schema.json')
    const allowedSeat = propKeys(seatSchema)
    const allowedCaps = propKeys(propNode(seatSchema, 'capabilities'))
    const allowedTools = propKeys(propNode(propNode(seatSchema, 'capabilities'), 'tools'))
    const allowedSkills = propKeys(propNode(propNode(seatSchema, 'capabilities'), 'skills'))
    const allowedModel = propKeys(propNode(propNode(seatSchema, 'capabilities'), 'modelProfile'))
    const allowedRouting = propKeys(propNode(seatSchema, 'routing'))

    const seatIds = packRes.kind === 'ok' ? packRes.value.seats : []
    expect(seatIds).toEqual(['chief', 'secretary', 'research', 'finance'])

    for (const seatId of seatIds) {
      const seatFile = resolve(packDir, `advisors/${seatId}/seat.yaml`)
      const raw = parse(readFileSync(seatFile, 'utf8')) as Record<string, unknown>
      expect(typeof raw.$schema, `${seatId} missing $schema`).toBe('string')
      expect(resolve(dirname(seatFile), String(raw.$schema))).toBe(resolve(schemaDir, 'seat.schema.json'))
      expect(existsSync(resolve(dirname(seatFile), String(raw.$schema)))).toBe(true)
      expect(parseAndValidateSeatYaml(raw, seatId).kind, `${seatId} failed core validation`).toBe('ok')

      for (const req of seatSchema.required ?? []) {
        expect(req in raw, `${seatId} missing schema-required key ${req}`).toBe(true)
      }
      for (const key of Object.keys(raw)) expect(allowedSeat.has(key)).toBe(true)

      const rawCaps = raw.capabilities as Record<string, unknown> | undefined
      if (rawCaps !== undefined) {
        for (const k of Object.keys(rawCaps)) expect(allowedCaps.has(k)).toBe(true)
        if (rawCaps.tools !== undefined) {
          for (const k of Object.keys(rawCaps.tools as Record<string, unknown>)) expect(allowedTools.has(k)).toBe(true)
        }
        if (rawCaps.skills !== undefined) {
          for (const k of Object.keys(rawCaps.skills as Record<string, unknown>)) expect(allowedSkills.has(k)).toBe(true)
        }
        if (rawCaps.modelProfile !== undefined) {
          for (const k of Object.keys(rawCaps.modelProfile as Record<string, unknown>)) expect(allowedModel.has(k)).toBe(true)
        }
      }
      if (raw.routing !== undefined) {
        for (const k of Object.keys(raw.routing as Record<string, unknown>)) expect(allowedRouting.has(k)).toBe(true)
      }
    }

    const kbSchemaKeys = propKeys(readSchema('knowledge-index.schema.json').oneOf?.[0])
    for (const rel of ['shared/knowledge/index.yaml', 'advisors/finance/knowledge/index.yaml']) {
      const kbFile = resolve(packDir, rel)
      const kbRaw = parse(readFileSync(kbFile, 'utf8')) as Record<string, unknown>
      expect(typeof kbRaw.$schema, `${rel} missing $schema`).toBe('string')
      expect(resolve(dirname(kbFile), String(kbRaw.$schema))).toBe(resolve(schemaDir, 'knowledge-index.schema.json'))
      expect(existsSync(resolve(dirname(kbFile), String(kbRaw.$schema)))).toBe(true)
      for (const key of Object.keys(kbRaw)) expect(kbSchemaKeys.has(key)).toBe(true)
    }
  })

  it('negative controls: core validator and schema both reject missing required fields, unknown nested keys, and invalid enums', () => {
    const seatSchema = readSchema('seat.schema.json')
    const baseSeat: Record<string, unknown> = {
      id: 'analyst',
      displayName: 'Analyst',
      roleSummary: 'Analyzes data.',
      preset: 'cabinet-general',
      clearance: 'internal',
      canDispatch: false,
      badge: '析',
      color: '#0f766e',
    }
    expect(validateSeatEntry(baseSeat, 'analyst').kind).toBe('ok')

    for (const reqField of ['canDispatch', 'badge', 'color'] as const) {
      const copy = Object.fromEntries(Object.entries(baseSeat).filter(([k]) => k !== reqField))
      expect(validateSeatEntry(copy, 'analyst').kind, `missing ${reqField} must be rejected`).toBe('corrupt')
      expect(seatSchema.required).toContain(reqField)
    }

    const withBadNested = {
      ...baseSeat,
      capabilities: { tools: { fsMode: 'read-only', bogusFlag: true } },
    }
    expect(validateSeatEntry(withBadNested, 'analyst').kind).toBe('corrupt')
    const toolsSchema = propNode(propNode(seatSchema, 'capabilities'), 'tools')
    expect(toolsSchema?.additionalProperties).toBe(false)
    expect(propKeys(toolsSchema).has('bogusFlag')).toBe(false)

    const withBadMode = {
      ...baseSeat,
      authorizedDirs: [{ path: '/tmp/work', mode: 'write-only' }],
    }
    expect(validateSeatEntry(withBadMode, 'analyst').kind).toBe('corrupt')
    const authModeEnum = propNode(propNode(seatSchema, 'authorizedDirs')?.items, 'mode')?.enum ?? []
    expect(authModeEnum).not.toContain('write-only')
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
