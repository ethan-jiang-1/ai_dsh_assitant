/**
 * Rung 2 — zero-cost prompt/tool/skill/knowledge preview (`buildPromptPreviewReport`) and
 * `cordis.patch.yml` preset persona extraction.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  buildPromptPreviewReport,
  extractPresetPersonaPrefix,
  formatPromptPreviewReport,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'

const repoRoot = resolve(import.meta.dirname, '..', '..')
const pkgRoot = resolve(repoRoot, 'packages/dsh-smart-assistant')
const packDir = resolve(pkgRoot, 'packs/executive-cabinet')
const curatedSkillsDir = resolve(pkgRoot, 'presets/assistant/skills')
const cordisPatchText = readFileSync(resolve(pkgRoot, 'cordis.patch.yml'), 'utf8')

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('cabinet prompt preview kernel', () => {
  it('extractPresetPersonaPrefix parses cordis.patch.yml (including !!js) for all 3 isolation tiers', () => {
    const general = extractPresetPersonaPrefix(cordisPatchText, 'cabinet-general')
    const external = extractPresetPersonaPrefix(cordisPatchText, 'cabinet-external')
    const sealed = extractPresetPersonaPrefix(cordisPatchText, 'cabinet-sealed')
    expect(general).toContain('long-lived personal advisor')
    expect(external).toContain('external-tier intelligence advisor')
    expect(sealed).toContain('sealed-tier confidential advisor')
  })

  it('assembles complete preview for all 4 executive-cabinet seats and role modes', () => {
    const chief = buildPromptPreviewReport({
      rootDir: packDir,
      seatId: 'chief',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(chief.ok).toBe(true)
    expect(chief.mode).toBe('pack')
    expect(chief.presetPersonaPrefix).toContain('long-lived personal advisor')
    expect(chief.frozenSnapshot).toContain('Delegatable Peer Roster')
    expect(chief.frozenSnapshot).toContain('secretary')
    expect(chief.frozenSnapshot).toContain('research')
    expect(chief.frozenSnapshot).toContain('finance')
    expect(chief.frozenSnapshotChars).toBeGreaterThan(0)
    expect(chief.frozenSnapshotChars).toBeLessThanOrEqual(chief.frozenSnapshotBudget)
    expect(chief.effectiveTools).toEqual(expect.arrayContaining(['cabinet_ask', 'cabinet_open_matter', 'remember_preference', 'session_recall']))
    expect(chief.visibleSkills.map(s => s.name)).toContain('decision-routing')
    expect(chief.metadataOnlyFields.routingCannotHandle).toBeTruthy()
    expect(formatPromptPreviewReport(chief)).toContain('Layer 2: Frozen Prompt Snapshot')

    const secretaryMatter = buildPromptPreviewReport({
      rootDir: packDir,
      seatId: 'secretary',
      sessionRole: 'matter',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(secretaryMatter.ok).toBe(true)
    expect(secretaryMatter.frozenSnapshot).toContain('Dedicated isolated Matter thread')
    expect(secretaryMatter.effectiveTools).not.toContain('cabinet_open_matter')
    expect(secretaryMatter.visibleSkills.map(s => s.name)).toEqual(
      expect.arrayContaining(['morning-brief', 'workspace-discovery']),
    )
    expect(secretaryMatter.filteredSkills.some(f => f.reason.includes('mode=scoped'))).toBe(true)

    const research = buildPromptPreviewReport({
      rootDir: packDir,
      seatId: 'research',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(research.ok).toBe(true)
    expect(research.effectiveTools).toEqual(expect.arrayContaining(['web_search', 'web_fetch']))
    expect(research.effectiveTools).not.toContain('session_recall')
    expect(research.effectiveTools).not.toContain('cabinet_calc')
    expect(research.knowledgeCollections.some(k => k.classification === 'confidential')).toBe(false)

    const finance = buildPromptPreviewReport({
      rootDir: packDir,
      seatId: 'finance',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(finance.ok).toBe(true)
    expect(finance.effectiveTools).toContain('cabinet_calc')
    expect(finance.effectiveTools).not.toContain('web_search')
    expect(finance.knowledgeCollections.some(k => k.id === 'finance-standards' && k.classification === 'confidential')).toBe(true)

    const ephemeral = buildPromptPreviewReport({
      rootDir: packDir,
      seatId: 'chief',
      sessionRole: 'ephemeral',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(ephemeral.ok).toBe(true)
    expect(ephemeral.frozenSnapshot).toContain('Ephemeral Ad-Hoc Session')
    expect(ephemeral.frozenSnapshot).not.toContain('Seat Charter (SOUL)')
    expect(ephemeral.effectiveTools).not.toContain('cabinet_open_matter')
    expect(ephemeral.effectiveTools).not.toContain('remember_preference')
    expect(ephemeral.effectiveTools).not.toContain('propose_skill')
  })

  it('supports active <cabinetHome> directories and fails loudly on unknown seats', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cab-preview-'))
    tempDirs.push(tmp)
    const dataDir = join(tmp, 'cabinet')
    const deskDir = join(tmp, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: packDir })

    const homeReport = buildPromptPreviewReport({
      rootDir: dataDir,
      seatId: 'finance',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(homeReport.ok).toBe(true)
    expect(homeReport.mode).toBe('home')
    expect(homeReport.deskDir).toBe(join(dataDir, 'desk'))

    const explicitDeskReport = buildPromptPreviewReport({
      rootDir: dataDir,
      seatId: 'finance',
      deskDir,
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(explicitDeskReport.ok).toBe(true)
    expect(explicitDeskReport.deskDir).toBe(deskDir)

    const missing = buildPromptPreviewReport({
      rootDir: dataDir,
      seatId: 'nonexistent',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(missing.ok).toBe(false)
    expect(missing.errors[0]).toContain('unknown seat "nonexistent"')
    expect(formatPromptPreviewReport(missing)).toContain('Prompt Preview FAILED')
  })
})
