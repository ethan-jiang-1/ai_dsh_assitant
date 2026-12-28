/**
 * Zero-dependency core primitive unions & constants shared across `safety/`, `roster/`, and `ifc/`.
 *
 * Pure JS leaf module (zero `node:*`, zero `@deepseek-ai/*`, zero sibling core imports) so `ifc/`
 * and `roster/` share preset/clearance/knowledge constants without type cycles.
 *
 * @module src/core/safety/primitives
 */

/** The three fixed physical capability presets declared in `patches/cabinet-core.patch.yml`. */
export type CabinetPresetId = 'cabinet-general' | 'cabinet-external' | 'cabinet-sealed'

export const CABINET_PRESET_IDS: readonly CabinetPresetId[] = [
  'cabinet-general',
  'cabinet-external',
  'cabinet-sealed',
]

/**
 * Type guard checking whether `value` matches one of the three fixed cabinet preset IDs.
 * @param value - Optional preset string identifier to validate.
 * @returns True when `value` is a valid {@link CabinetPresetId}.
 */
export function isCabinetPreset(value: string | undefined): value is CabinetPresetId {
  return value === 'cabinet-general' || value === 'cabinet-external' || value === 'cabinet-sealed'
}

/** Static security clearance tiers for Lite-IFC. */
export type ClearanceLevel = 'internal' | 'confidential'

export const CLEARANCE_LEVELS: readonly ClearanceLevel[] = ['internal', 'confidential']

/** Knowledge sensitivity classification for refined Lite-IFC (P3). */
export type KnowledgeClassification = 'public' | 'internal' | 'confidential'

export const KNOWLEDGE_CLASSIFICATIONS: readonly KnowledgeClassification[] = [
  'public',
  'internal',
  'confidential',
]

/** Knowledge source trustworthiness for prompt-injection containment (P3). */
export type KnowledgeTrust = 'curated' | 'external-untrusted'

export const KNOWLEDGE_TRUST_LEVELS: readonly KnowledgeTrust[] = [
  'curated',
  'external-untrusted',
]

/** Where a knowledge collection lives relative to `<cabinetHome>`. */
export type KnowledgeScope = 'shared' | 'seat' | 'mount'
