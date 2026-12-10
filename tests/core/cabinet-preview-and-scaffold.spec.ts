/**
 * Rung 2 — zero-cost prompt/tool/skill/knowledge preview (`buildPromptPreviewReport`) and
 * `cordis.patch.yml` preset persona extraction.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  bootstrapCabinetHome,
  buildPromptPreviewReport,
  compilePackDirectory,
  extractPresetPersonaPrefix,
  formatPromptPreviewReport,
  inspectCabinetWorkspace,
  resolveBlueprintPackLocation,
  scaffoldPackDirectory,
  scaffoldSeatFiles,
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

  it('S4: resolves blueprint packs across user <dshHome>/packs and bundled packs with explicit missing-pack warnings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cab-resolve-'))
    tempDirs.push(tmp)
    const dshHome = join(tmp, 'dsh-home')
    const userPack = join(dshHome, 'packs', 'custom-legal')
    mkdirSync(userPack, { recursive: true })

    // User-installed pack takes precedence
    const fromUser = resolveBlueprintPackLocation({ packageDir: pkgRoot, dshHome, activePack: 'custom-legal' })
    expect(fromUser.source).toBe('user-home')
    expect(fromUser.packDir).toBe(userPack)
    expect(fromUser.warning).toBeUndefined()

    // Bundled default pack resolves without warning
    const fromBundled = resolveBlueprintPackLocation({ packageDir: pkgRoot, dshHome })
    expect(fromBundled.source).toBe('bundled')
    expect(fromBundled.packDir).toBe(packDir)
    expect(fromBundled.warning).toBeUndefined()

    // Missing named pack falls back to default with an explicit warning
    const missingNamed = resolveBlueprintPackLocation({ packageDir: pkgRoot, dshHome, activePack: 'does-not-exist' })
    expect(missingNamed.source).toBe('fallback-default')
    expect(missingNamed.packDir).toBe(packDir)
    expect(missingNamed.warning).toContain('does-not-exist')
    expect(missingNamed.warning).toContain('executive-cabinet')

    // Invalid activePack id refuses traversal and warns loudly
    const invalidId = resolveBlueprintPackLocation({ packageDir: pkgRoot, dshHome, activePack: '../escape' })
    expect(invalidId.source).toBe('fallback-default')
    expect(invalidId.packDir).toBe(packDir)
    expect(invalidId.warning).toContain('invalid activePack')
  })

  it('S4: scaffoldPackDirectory and scaffoldSeatFiles produce schema-valid packs ready for compile, inspect, and preview-prompt', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cab-scaffold-'))
    tempDirs.push(tmp)
    const customPackDir = join(tmp, 'legal-ops')

    const packRes = scaffoldPackDirectory({
      targetDir: customPackDir,
      id: 'legal-ops',
      name: 'Legal Ops Cabinet',
      primarySeatId: 'lead',
      primaryDisplayName: '总法律协调',
    })
    expect(packRes.kind).toBe('ok')
    if (packRes.kind !== 'ok') return

    const seatRes = scaffoldSeatFiles({
      packDir: customPackDir,
      id: 'tax-auditor',
      displayName: '税务审计官',
      preset: 'cabinet-sealed',
      clearance: 'confidential',
      roleSummary: '离线核对税务凭据与台账一致性',
    })
    expect(seatRes.kind).toBe('ok')

    const compiled = compilePackDirectory(customPackDir)
    expect(compiled.kind).toBe('ok')
    if (compiled.kind === 'ok') {
      expect(compiled.value.pack.id).toBe('legal-ops')
      expect(compiled.value.pack.seats).toEqual(['lead', 'tax-auditor'])
      expect(compiled.value.manifest.seats.map(s => s.id)).toEqual(['lead', 'tax-auditor'])
    }

    const inspected = inspectCabinetWorkspace({ packDir: customPackDir, curatedSkillsDir })
    expect(inspected.ok).toBe(true)
    expect(inspected.errors).toEqual([])
    expect(inspected.seats.map(s => s.id)).toEqual(['lead', 'tax-auditor'])

    const preview = buildPromptPreviewReport({
      rootDir: customPackDir,
      seatId: 'tax-auditor',
      curatedSkillsDir,
      cordisPatchText,
    })
    expect(preview.ok).toBe(true)
    expect(preview.effectiveTools).toContain('cabinet_calc')
    expect(preview.effectiveTools).not.toContain('web_search')

    // Refuses overwrite without force=true and rejects invalid identifiers
    const dupPack = scaffoldPackDirectory({ targetDir: customPackDir, id: 'legal-ops' })
    expect(dupPack.kind).toBe('corrupt')
    const dupSeat = scaffoldSeatFiles({ packDir: customPackDir, id: 'tax-auditor' })
    expect(dupSeat.kind).toBe('corrupt')
    const badSeat = scaffoldSeatFiles({ packDir: customPackDir, id: 'Bad_Id!' })
    expect(badSeat.kind).toBe('corrupt')
  })
})
