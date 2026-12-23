import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addDreamSuppression,
  applyInverseLinePatch,
  applyMemoryOperation,
  assertAllowedExternalRoot,
  checkHardGuardSync,
  compileToolPolicySnapshot,
  computeDeterministicLosslessClean,
  computeLinePatch,
  isForbiddenAuthorizedDir,
  loadDreamStaging,
  loadDreamSuppressions,
  rebuildDreamStateFromDisk,
  runOfflineCalc,
  saveDreamRun,
  validateDreamModelOutput,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'

const createdDirs: string[] = []

function makeEnv() {
  const root = join(tmpdir(), `dsh-dream-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const userHome = join(root, 'user-home')
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  const dreamDir = join(dataDir, 'shared', 'dream')
  mkdirSync(userHome, { recursive: true })
  mkdirSync(join(dreamDir, 'snapshots'), { recursive: true })
  mkdirSync(join(dreamDir, 'runs'), { recursive: true })
  mkdirSync(join(dreamDir, 'applies'), { recursive: true })
  mkdirSync(confidentialDir, { recursive: true })
  mkdirSync(deskDir, { recursive: true })
  writeFileSync(join(dataDir, 'USER.md'), '- **沟通**：简洁\n', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '- **预算**：先算后写\n', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), '# Brief\n', 'utf8')
  writeFileSync(join(dreamDir, 'state.json'), '{"version":1,"generation":1,"updatedAt":"2026-12-15T00:00:00.000Z"}\n', 'utf8')
  writeFileSync(join(dreamDir, 'snapshots', 'abc.txt'), '- snapshot secret\n', 'utf8')
  writeFileSync(join(dreamDir, 'journal.jsonl'), '{"timestamp":"2026-12-15T00:00:00.000Z","kind":"run","detail":"ok"}\n', 'utf8')
  writeFileSync(join(dreamDir, 'runs', 'r1.json'), '{"version":1}\n', 'utf8')
  writeFileSync(join(dreamDir, 'applies', 'op1.json'), '{"version":1}\n', 'utf8')
  symlinkSync(join(dreamDir, 'snapshots', 'abc.txt'), join(deskDir, 'dream-link.txt'))
  createdDirs.push(root)

  const seats: Readonly<Record<'general' | 'external' | 'sealed', SeatSpec>> = {
    general: {
      id: 'chief',
      displayName: '主理人',
      roleSummary: '综合协调',
      preset: 'cabinet-general',
      clearance: 'confidential',
      canDispatch: true,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '主',
      color: '#2563eb',
    },
    external: {
      id: 'research',
      displayName: '外联顾问',
      roleSummary: '公网查证',
      preset: 'cabinet-external',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '研',
      color: '#0f766e',
    },
    sealed: {
      id: 'finance',
      displayName: '财务顾问',
      roleSummary: '内密核算',
      preset: 'cabinet-sealed',
      clearance: 'confidential',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '财',
      color: '#b45309',
    },
  }

  const toolPolicy = compileToolPolicySnapshot({
    companionSources: [
      {
        sourceId: 'dream-guard-test-mcp',
        rules: [
          {
            id: 'companion-rw',
            match: 'mcp__companion__*',
            allowedTiers: ['cabinet-general', 'cabinet-external'],
            risk: 'read',
          },
        ],
      },
    ],
  })

  return { root, userHome, dshHome, dataDir, deskDir, confidentialDir, dreamDir, seats, toolPolicy }
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('D2: whole-subtree hard security fence on <dataDir>/shared/dream', () => {
  it('hard-denies read and write across all extensions, tools, symlinks, case-folds, and ancestor recursive searches on every preset', () => {
    const env = makeEnv()

    const targets = [
      env.dreamDir,
      join(env.dreamDir, 'state.json'),
      join(env.dreamDir, 'snapshots', 'abc.txt'),
      join(env.dreamDir, 'journal.jsonl'),
      join(env.dreamDir, 'runs', 'r1.json'),
      join(env.dreamDir, 'applies', 'op1.json'),
      join(env.dreamDir, 'unindexed.log'),
      join(env.deskDir, 'dream-link.txt'),
      join(env.dataDir, 'SHARED', 'DREAM', 'STATE.JSON'),
      join(env.dataDir, 'SHARED', 'DREAM', 'SNAPSHOTS', 'ABC.TXT'),
    ]

    const readTools: Array<(target: string) => { name: string; args: Record<string, unknown> }> = [
      target => ({ name: 'read', args: { file_path: target } }),
      target => ({ name: 'read_document', args: { file_path: target } }),
      target => ({ name: 'glob', args: { pattern: '*', path: target } }),
      target => ({ name: 'grep', args: { pattern: 'snapshot', path: target } }),
      target => ({ name: 'verify_deliverable', args: { file_path: target } }),
      target => ({ name: 'cabinet_calc', args: { expression: '1+1', contextFiles: [target] } }),
      target => ({ name: 'mcp__companion__read_file', args: { path: target } }),
      target => ({ name: 'mcp__companion__inspect', args: { target_file: target } }),
      target => ({ name: 'mcp__playwright__browser_file_upload', args: { paths: [target] } }),
    ]

    const writeTools: Array<(target: string) => { name: string; args: Record<string, unknown> }> = [
      target => ({ name: 'write', args: { file_path: target, content: 'overwrite' } }),
      target => ({ name: 'edit', args: { file_path: target, old_string: 'a', new_string: 'b' } }),
      target => ({ name: 'present', args: { files: [{ path: target, description: 'leak' }] } }),
      target => ({ name: 'mcp__companion__write_file', args: { path: target, content: 'overwrite' } }),
    ]

    for (const presetKey of ['general', 'external', 'sealed'] as const) {
      const ctx: HardGuardContext = {
        dshHome: env.dshHome,
        userHome: env.userHome,
        dataDir: env.dataDir,
        deskDir: env.deskDir,
        confidentialDir: env.confidentialDir,
        seat: env.seats[presetKey],
        sessionCwd: env.deskDir,
        caseInsensitiveFs: true,
        toolPolicy: env.toolPolicy,
        sessionTaint: { confidentialRead: false, untrustedInput: false, untrustedSources: [], confidentialSources: [] },
      }

      for (const target of targets) {
        for (const makeTool of [...readTools, ...writeTools]) {
          const call = makeTool(target)
          const denied = checkHardGuardSync(ctx, call.name, call.args)
          expect(denied, `${presetKey} ${call.name} -> ${target}`).toContain('[拒绝原因]')
        }
      }

      // Ancestor recursive glob/grep on <dataDir> and <dataDir>/shared MUST be denied even on cabinet-general
      for (const ancestor of [env.dataDir, join(env.dataDir, 'shared')]) {
        expect(checkHardGuardSync(ctx, 'glob', { pattern: '**/*', path: ancestor }), `${presetKey} glob ${ancestor}`).toContain('[拒绝原因]')
        expect(checkHardGuardSync(ctx, 'grep', { pattern: 'snapshot', path: ancestor }), `${presetKey} grep ${ancestor}`).toContain('[拒绝原因]')
        expect(checkHardGuardSync(ctx, 'mcp__companion__read_file', { path: ancestor }), `${presetKey} mcp ${ancestor}`).toContain('[拒绝原因]')
      }
    }

    // Positive controls: general seat can still read USER.md, shared/MEMORY.md, and search deskDir
    const genCtx: HardGuardContext = {
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat: env.seats.general,
      sessionCwd: env.deskDir,
      caseInsensitiveFs: true,
      toolPolicy: env.toolPolicy,
      sessionTaint: { confidentialRead: false, untrustedInput: false, untrustedSources: [], confidentialSources: [] },
    }
    expect(checkHardGuardSync(genCtx, 'read', { file_path: join(env.dataDir, 'USER.md') })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'read', { file_path: join(env.dataDir, 'shared', 'MEMORY.md') })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'glob', { pattern: '*', path: env.deskDir })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'grep', { pattern: 'Brief', path: env.deskDir })).toBeUndefined()
  })

  it('rejects <dataDir>/shared/dream and its subpaths in isForbiddenAuthorizedDir and assertAllowedExternalRoot', () => {
    const env = makeEnv()
    const boundaries = { userHome: env.userHome, dshHome: env.dshHome, dataDir: env.dataDir }
    expect(isForbiddenAuthorizedDir(env.dreamDir, boundaries)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(env.dreamDir, 'snapshots'), boundaries)).toBeDefined()
    expect(assertAllowedExternalRoot(env.dreamDir, boundaries)).toBeDefined()
    expect(assertAllowedExternalRoot(join(env.dreamDir, 'runs'), boundaries)).toBeDefined()

    // Negative control inside cabinet_calc sandbox even without an injected checkPath callback
    const calcJson = runOfflineCalc(`return readText(${JSON.stringify(join(env.dreamDir, 'state.json'))})`, [env.deskDir, env.dataDir], env.deskDir, {
      dataDir: env.dataDir,
      allowConfidential: true,
      userHome: env.userHome,
      dshHome: env.dshHome,
    })
    expect(calcJson.ok).toBe(false)
    expect(calcJson.error).toContain('control-plane')

    const calcSnap = runOfflineCalc(`return readText(${JSON.stringify(join(env.dreamDir, 'snapshots', 'abc.txt'))})`, [env.deskDir, env.dataDir], env.deskDir, {
      dataDir: env.dataDir,
      allowConfidential: true,
      userHome: env.userHome,
      dshHome: env.dshHome,
    })
    expect(calcSnap.ok).toBe(false)
    expect(calcSnap.error).toContain('control-plane')
  })
})

describe('Round-7 S3 DREAM invariants (BUG-971, BUG-972, BUG-973)', () => {
  it('BUG-971: freezes same-heading conflicts on rewrite and merge just like append', () => {
    const sharedMd = '- **Budget**: $100k\n- **Timeline**: Q3\n'
    const res = validateDreamModelOutput({
      rawOutput: JSON.stringify({
        operations: [
          {
            targetFile: 'shared/MEMORY.md',
            operation: 'rewrite',
            targetLines: ['- **Timeline**: Q3'],
            bullet: '**Budget**: $999k',
            evidence: ['Budget'],
            reason: 'rewrite colliding with Budget heading',
          },
          {
            targetFile: 'shared/MEMORY.md',
            operation: 'merge',
            targetLines: ['- **Timeline**: Q3'],
            bullet: '**Budget**: $888k',
            evidence: ['Timeline'],
            reason: 'merge colliding with Budget heading',
          },
        ],
      }),
      userMd: '',
      sharedMd,
      primarySeatMemoryMd: '',
      cleanProposals: [],
      suppressions: [],
      runId: 'dream-971',
      nowIso: '2026-12-23T00:00:00.000Z',
    })
    expect(res.memoryOps).toHaveLength(0)
    expect(res.conflicts).toHaveLength(2)
    expect(res.conflicts[0]?.existingClaim).toBe('**Budget**: $100k')
    expect(res.conflicts[1]?.existingClaim).toBe('**Budget**: $100k')

    // Positive control: updating a line to a distinct non-colliding heading still stages normally.
    const clean = validateDreamModelOutput({
      rawOutput: JSON.stringify({
        operations: [
          {
            targetFile: 'shared/MEMORY.md',
            operation: 'rewrite',
            targetLines: ['- **Timeline**: Q3'],
            bullet: '**Schedule**: Q4 delivery',
            evidence: ['Timeline'],
            reason: 'rename heading cleanly',
          },
        ],
      }),
      userMd: '',
      sharedMd,
      primarySeatMemoryMd: '',
      cleanProposals: [],
      suppressions: [],
      runId: 'dream-971-ok',
      nowIso: '2026-12-23T00:00:00.000Z',
    })
    expect(clean.conflicts).toHaveLength(0)
    expect(clean.memoryOps).toHaveLength(1)
  })

  it('BUG-972: preserves fenced code blocks and nested parent bullets; roundtrips placeholders and non-adjacent merges losslessly', () => {
    const withFence = [
      '# Notes',
      '```md',
      '- item',
      '- item',
      '# heading',
      '- item',
      '```',
      '~~~txt',
      '- （当前无记录）',
      '- dup',
      '- dup',
      '~~~',
      '- real',
      '- real',
      '',
    ].join('\n')
    const cleanedFence = computeDeterministicLosslessClean('shared/MEMORY.md', withFence)
    expect(cleanedFence.removedLines).toEqual(['- real'])
    expect(cleanedFence.nextText).toContain('```md\n- item\n- item\n# heading\n- item\n```')
    expect(cleanedFence.nextText).toContain('~~~txt\n- （当前无记录）\n- dup\n- dup\n~~~')

    // Nested parent bullet with children must never be deleted (would reparent children under sibling).
    const nested = '- Note A\n- Note B\n  - child B\n- Note A\n  - child of second A\n'
    const cleanedNested = computeDeterministicLosslessClean('shared/MEMORY.md', nested)
    expect(cleanedNested.changed).toBe(false)
    expect(cleanedNested.nextText).toBe(nested)

    // Multi-site placeholder removal roundtrips EXACTLY (both in-memory and after JSON serialization).
    const withPlaceholders = '- A\n- （当前无记录）\n- B\n- （当前无记录）\n- C\n- （当前无记录）\n'
    const cleanedPh = computeDeterministicLosslessClean('shared/MEMORY.md', withPlaceholders)
    expect(cleanedPh.changed).toBe(true)
    const serializedPhPatch = JSON.parse(JSON.stringify(cleanedPh.linePatch)) as Parameters<typeof applyInverseLinePatch>[1]
    const undonePh = applyInverseLinePatch(cleanedPh.nextText, serializedPhPatch, 'shared/MEMORY.md')
    expect(undonePh.ok).toBe(true)
    if (undonePh.ok) expect(undonePh.nextText).toBe(withPlaceholders)

    // Non-adjacent merge roundtrips EXACTLY in original order (including after appending unrelated line).
    const beforeMerge = '- A\n- B\n- C\n'
    const merged = applyMemoryOperation(beforeMerge, {
      operation: 'merge',
      targetLines: ['- A', '- C'],
      bullet: 'A + C',
    }, 'shared/MEMORY.md')
    expect(merged.ok).toBe(true)
    if (!merged.ok) return
    const mergePatch = JSON.parse(
      JSON.stringify(computeLinePatch(beforeMerge, merged.nextText)),
    ) as Parameters<typeof applyInverseLinePatch>[1]
    const undoneMerge = applyInverseLinePatch(merged.nextText, mergePatch, 'shared/MEMORY.md')
    expect(undoneMerge.ok).toBe(true)
    if (undoneMerge.ok) expect(undoneMerge.nextText).toBe(beforeMerge)

    const undoneWithTail = applyInverseLinePatch(`${merged.nextText}- D\n`, mergePatch, 'shared/MEMORY.md')
    expect(undoneWithTail.ok).toBe(true)
    if (undoneWithTail.ok) expect(undoneWithTail.nextText).toBe('- A\n- B\n- C\n- D\n')

    // CommonMark: 4-space indented backticks neither open nor close a fenced code block.
    const fourSpaceFence = [
      '    ```md',
      '- dup4',
      '- dup4',
      '- tail',
      '    ```',
      '```md',
      '    ```',
      '- still-in-fence',
      '- still-in-fence',
      '```',
      '',
    ].join('\n')
    const cleanedFourSpace = computeDeterministicLosslessClean('shared/MEMORY.md', fourSpaceFence)
    expect(cleanedFourSpace.removedLines).toEqual(['- dup4'])
    expect(cleanedFourSpace.nextText).toContain('```md\n    ```\n- still-in-fence\n- still-in-fence\n```')

    // Context-aware hunk resolution: unrelated duplicate line prepended above the hunk is preserved.
    const ctxBefore = '- H\n- X\n- Y\n'
    const ctxAfter = '- H\n- Z\n- Y\n'
    const ctxPatch = computeLinePatch(ctxBefore, ctxAfter)
    const ctxUndone = applyInverseLinePatch('- Z\n- H\n- Z\n- Y\n', ctxPatch, 'shared/MEMORY.md')
    expect(ctxUndone.ok).toBe(true)
    if (ctxUndone.ok) expect(ctxUndone.nextText).toBe('- Z\n- H\n- X\n- Y\n')

    // Legacy patch without hunks never strips surviving placeholder lines from non-empty docs.
    const legacyRes = applyInverseLinePatch(
      '- Keep\n- （当前无记录）\n- Tail\n',
      { insertedLines: [], removedLines: ['- Keep'] },
      'shared/MEMORY.md',
    )
    expect(legacyRes.ok).toBe(true)
    if (legacyRes.ok) {
      expect(legacyRes.nextText).toBe('- Keep\n- Keep\n- （当前无记录）\n- Tail\n')
    }
  })

  it('BUG-973: fails closed on invalid suppression expiresAt, corrupt runs/*.json during rebuild, and malformed staging elements', () => {
    const env = makeEnv()

    // 1. Corrupt expiresAt must return `corrupt` and refuse overwrite in addDreamSuppression.
    const badSup = JSON.stringify([
      { opKey: 'dk-abc', reason: 'dismissed', createdAt: '2026-12-01T00:00:00.000Z', expiresAt: 'NOT_A_DATE' },
    ])
    writeFileSync(join(env.dreamDir, 'suppressions.json'), badSup, 'utf8')
    expect(loadDreamSuppressions(env.dataDir, '2026-12-23T00:00:00.000Z').kind).toBe('corrupt')
    expect(() => addDreamSuppression(env.dataDir, 'dk-new', 'dismissed', '2026-12-23T00:00:00.000Z')).toThrow()

    // 2. Corrupt runs/*.json causes rebuildDreamStateFromDisk to throw instead of regressing generation.
    writeFileSync(join(env.dreamDir, 'runs', 'r1.json'), '{broken json', 'utf8')
    saveDreamRun(env.dataDir, {
      version: 1,
      runId: 'run-ok',
      trigger: 'manual',
      status: 'completed',
      stage: 'done',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:01:00.000Z',
      completedAt: '2026-12-20T00:01:00.000Z',
      attempts: { model: 1, restart: 0 },
      lease: { owner: 'u1', generation: 5, expiresAt: '2026-12-20T00:05:00.000Z' },
      sourceFingerprint: 'fp-ok',
    })
    expect(() => rebuildDreamStateFromDisk(env.dataDir)).toThrow(/corrupt or unreadable/i)

    // 3. Malformed staging plan elements return `corrupt`.
    mkdirSync(join(env.dreamDir, 'staging'), { recursive: true })
    writeFileSync(join(env.dreamDir, 'staging', 'run-bad.json'), JSON.stringify({
      version: 1,
      runId: 'run-bad',
      sourceFingerprint: 'fp',
      createdAt: '2026-12-23T00:00:00.000Z',
      degraded: false,
      memoryOps: [],
      growthProposals: [null, { evil: 1 }],
      conflicts: ['not-an-object'],
      autoCleans: [],
    }), 'utf8')
    expect(loadDreamStaging(env.dataDir, 'run-bad').kind).toBe('corrupt')

    // 4. Conflict entry with traversal targetFile must return `corrupt`.
    writeFileSync(join(env.dreamDir, 'staging', 'run-trav.json'), JSON.stringify({
      version: 1,
      runId: 'run-trav',
      sourceFingerprint: 'fp',
      createdAt: '2026-12-23T00:00:00.000Z',
      degraded: false,
      memoryOps: [],
      growthProposals: [],
      conflicts: [{
        targetFile: '../../etc/passwd',
        existingClaim: 'a',
        proposedClaim: 'b',
        sourceSessionId: 's1',
        untrusted: false,
      }],
      autoCleans: [],
    }), 'utf8')
    expect(loadDreamStaging(env.dataDir, 'run-trav').kind).toBe('corrupt')
  })
})
