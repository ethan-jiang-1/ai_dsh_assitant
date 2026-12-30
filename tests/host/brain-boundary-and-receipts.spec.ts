/**
 * Permanent domain invariant suite for host memory write boundaries and verification receipts:
 * - `remember_preference`, `revise_memory`, and `consolidateSessionNow` read/write strictly
 *   through `SafeBoundaryFs` and fail closed on leaf/parent symlink escapes, unreadable files,
 *   and post-LLM TOCTOU swaps instead of collapsing errors to `''`.
 * - `recordHostVerificationReceipt` and `readMatchingHostVerificationReceipt` validate every
 *   field of `verification-receipts.json` at the boundary and refuse prototype-polluting keys.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  appendQuarantineDrafts,
  getVerificationReceiptsSignature,
  readMatchingHostVerificationReceipt,
  recordHostVerificationReceipt,
} from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { MemoryWriteFacade } from '../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts'
import { openBrainBoundary, readBrainFile } from '../../packages/dsh-smart-assistant/src/host/routes/shared.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import {
  createRealCabinetHarness,
  textStreamChunks,
  type RealCabinetHarness,
} from './helpers/real-cabinet-harness.ts'

const activeHarnesses: RealCabinetHarness[] = []
const tempRoots: string[] = []

function makeRoot(prefix: string): string {
  const dir = mkTmpDir('vitest', prefix)
  tempRoots.push(dir)
  return dir
}

function restorePermissionsRecursively(dir: string): void {
  if (!existsSync(dir)) return
  try { chmodSync(dir, 0o755) } catch { /* ignore */ }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) restorePermissionsRecursively(abs)
    else {
      try { chmodSync(abs, 0o644) } catch { /* ignore */ }
    }
  }
}

afterEach(async () => {
  await Promise.all(activeHarnesses.splice(0).map(async (h) => {
    restorePermissionsRecursively(h.dataDir)
    await h.dispose()
  }))
  while (tempRoots.length > 0) {
    const root = tempRoots.pop()!
    restorePermissionsRecursively(root)
    rmSync(root, { recursive: true, force: true })
  }
})

describe('host brain-hooks SafeBoundaryFs fail-closed invariants', () => {
  it('fails closed on leaf symlinks, parent symlinks, and unreadable files for remember_preference and revise_memory while preserving absent-file creation', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!

    // 0. Absent file happy path: deleting USER.md allows fresh creation via remember_preference
    const userPath = join(harness.dataDir, 'USER.md')
    rmSync(userPath, { force: true })
    const freshWrite = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('remember-absent-user'),
      name: 'remember_preference',
      arguments: {
        targetFile: 'USER.md',
        bullet: '周报风格：先给结论再给数据',
        sourceQuote: '周报风格：先给结论再给数据',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(freshWrite.content)).toContain('[remember_preference applied')
    expect(readFileSync(userPath, 'utf8')).toContain('先给结论再给数据')

    // 1. Leaf symlink escaping `<cabinetHome>` for USER.md
    const outsideDir = makeRoot('brain-outside-')
    const outsideUser = join(outsideDir, 'outside-user.md')
    writeFileSync(outsideUser, '- 沟通风格：保持精炼\n', 'utf8')
    rmSync(userPath, { force: true })
    symlinkSync(outsideUser, userPath)

    const rememberSym = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('remember-sym-user'),
      name: 'remember_preference',
      arguments: {
        targetFile: 'USER.md',
        bullet: '沟通风格：改为超长展开',
        sourceQuote: '沟通风格：改为超长展开',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(rememberSym.content)).toContain('[remember_preference rejected')
    expect(lstatSync(userPath).isSymbolicLink()).toBe(true)
    expect(readFileSync(outsideUser, 'utf8')).toBe('- 沟通风格：保持精炼\n')

    // Tainted-session remember_preference must ALSO reject before queuing a pending proposal
    // (fault-enforcing for brain-hooks.ts pre-facade readBoundedBrainFile check).
    harness.host.taint.markUntrusted(chiefSeat.currentSessionId!, 'test:external-input')
    const taintedRememberSym = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('remember-sym-user-tainted'),
      name: 'remember_preference',
      arguments: {
        targetFile: 'USER.md',
        bullet: '沟通风格：来自不可信输入的改写',
        sourceQuote: '沟通风格：来自不可信输入的改写',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(taintedRememberSym.content)).toContain('[remember_preference rejected')
    expect(JSON.stringify(taintedRememberSym.content)).not.toContain('pending_confirmation')

    const reviseSymEdit = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('revise-sym-user-edit'),
      name: 'revise_memory',
      arguments: {
        action: 'edit',
        targetFile: 'USER.md',
        query: '沟通风格',
        newBullet: '沟通风格：改写外部文件',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(reviseSymEdit.content)).toContain('[revise_memory rejected')
    expect(readFileSync(outsideUser, 'utf8')).toBe('- 沟通风格：保持精炼\n')
  })

  it('fails closed on unreadable shared/MEMORY.md and parent directory symlinks (`shared/` -> outside)', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)

    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!

    // 1. Unreadable shared/MEMORY.md (chmod 000)
    if (process.getuid?.() !== 0) {
      const sharedMemPath = join(harness.dataDir, 'shared', 'MEMORY.md')
      writeFileSync(sharedMemPath, '- 预算审批：超过五万需要复核\n', 'utf8')
      chmodSync(sharedMemPath, 0o000)

      const rememberUnread = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('remember-unreadable-shared'),
        name: 'remember_preference',
        arguments: {
          targetFile: 'shared/MEMORY.md',
          bullet: '预算审批：放宽到十万',
          sourceQuote: '预算审批：放宽到十万',
        },
        agent: chief,
        signal: new AbortController().signal,
      })
      expect(JSON.stringify(rememberUnread.content)).toContain('[remember_preference rejected')

      const reviseUnread = await executeSingleTool(harness.ctx, {
        callId: ToolCallId('revise-unreadable-shared'),
        name: 'revise_memory',
        arguments: {
          action: 'delete',
          targetFile: 'shared/MEMORY.md',
          query: '预算审批',
        },
        agent: chief,
        signal: new AbortController().signal,
      })
      expect(JSON.stringify(reviseUnread.content)).toContain('[revise_memory rejected')

      chmodSync(sharedMemPath, 0o644)
      expect(readFileSync(sharedMemPath, 'utf8')).toBe('- 预算审批：超过五万需要复核\n')
    }

    // 2. Parent symlink (`shared/` -> outside) fails closed for remember_preference & revise_memory
    const outsideShared = makeRoot('brain-outside-shared-')
    const outsideSharedMem = join(outsideShared, 'MEMORY.md')
    writeFileSync(outsideSharedMem, '- 审批纪律：外部只读内容\n', 'utf8')
    const sharedDir = join(harness.dataDir, 'shared')
    rmSync(sharedDir, { recursive: true, force: true })
    symlinkSync(outsideShared, sharedDir)

    harness.host.taint.markUntrusted(chiefSeat.currentSessionId!, 'test:external-parent-sym')
    const rememberParentSym = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('remember-parent-sym-shared'),
      name: 'remember_preference',
      arguments: {
        targetFile: 'shared/MEMORY.md',
        bullet: '审批纪律：不可透过父符号链接写入',
        sourceQuote: '审批纪律：不可透过父符号链接写入',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(rememberParentSym.content)).toContain('[remember_preference rejected')
    expect(JSON.stringify(rememberParentSym.content)).not.toContain('pending_confirmation')

    const reviseParentSym = await executeSingleTool(harness.ctx, {
      callId: ToolCallId('revise-parent-sym-shared'),
      name: 'revise_memory',
      arguments: {
        action: 'edit',
        targetFile: 'shared/MEMORY.md',
        query: '审批纪律',
        newBullet: '审批纪律：试图改写外部',
      },
      agent: chief,
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(reviseParentSym.content)).toContain('[revise_memory rejected')
    expect(lstatSync(sharedDir).isSymbolicLink()).toBe(true)
    expect(readFileSync(outsideSharedMem, 'utf8')).toBe('- 审批纪律：外部只读内容\n')
  })

  it('aborts background consolidation on advisor MEMORY.md escape, USER.md escape, unreadable file, and post-LLM TOCTOU swap', async () => {
    const consolidationJson = JSON.stringify({
      operations: [{ op: 'append', text: '新巩固的长期偏好', importance: 4 }],
    })
    const harness = await createRealCabinetHarness({
      reconcileRoster: true,
    })
    activeHarnesses.push(harness)
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks(consolidationJson) },
        { kind: 'chunks', chunks: textStreamChunks(consolidationJson) },
      ],
    })

    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!
    chief.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '记住以后所有汇报都附风险清单' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })

    const brain = harness.ctx.cabinetBrain
    expect(brain).toBeDefined()
    if (brain === undefined) return

    const outsideDir = makeRoot('consolidate-outside-')
    const outsideMem = join(outsideDir, 'outside-memory.md')
    const outsideUser = join(outsideDir, 'outside-user.md')
    writeFileSync(outsideMem, '- 外部既有内容\n', 'utf8')
    writeFileSync(outsideUser, '- 外部用户档案\n', 'utf8')
    const seatMemPath = join(harness.dataDir, 'advisors', chiefSeat.id, 'MEMORY.md')
    const userPath = join(harness.dataDir, 'USER.md')

    // 1. Advisor MEMORY.md symlink escape -> aborts BEFORE calling LLM
    rmSync(seatMemPath, { force: true })
    symlinkSync(outsideMem, seatMemPath)
    const symMemResult = await brain.consolidateSessionNow(chief, chiefSeat)
    expect(symMemResult.appliedCount).toBe(0)
    expect(symMemResult.validJson).toBe(false)
    expect(readFileSync(outsideMem, 'utf8')).toBe('- 外部既有内容\n')

    // 2. USER.md symlink escape -> aborts BEFORE calling LLM
    rmSync(seatMemPath, { force: true })
    writeFileSync(seatMemPath, '# 席位记忆\n- 既有条目\n', 'utf8')
    const origUser = readFileSync(userPath, 'utf8')
    rmSync(userPath, { force: true })
    symlinkSync(outsideUser, userPath)
    const symUserResult = await brain.consolidateSessionNow(chief, chiefSeat)
    expect(symUserResult.appliedCount).toBe(0)
    expect(symUserResult.validJson).toBe(false)
    expect(readFileSync(outsideUser, 'utf8')).toBe('- 外部用户档案\n')

    // Restore USER.md; test unreadable seat MEMORY.md (chmod 000) -> aborts BEFORE calling LLM
    rmSync(userPath, { force: true })
    writeFileSync(userPath, origUser, 'utf8')
    if (process.getuid?.() !== 0) {
      chmodSync(seatMemPath, 0o000)
      const unreadResult = await brain.consolidateSessionNow(chief, chiefSeat)
      expect(unreadResult.appliedCount).toBe(0)
      expect(unreadResult.validJson).toBe(false)
      chmodSync(seatMemPath, 0o644)
    }

    // 3. Post-LLM TOCTOU swap: hold brain:all lock while LLM finishes, swap seatMemPath to symlink
    // before persistWork runs -> MUST throw CabinetDomainError(409) without unhandled rejection,
    // without touching outsideMem, and without advancing lastReflectedCount watermark.
    let releaseLock!: () => void
    const lockHeld = new Promise<void>((resolveLock) => { releaseLock = resolveLock })
    let lockAcquired!: () => void
    const waitedLock = new Promise<void>((resolveAcq) => { lockAcquired = resolveAcq })
    const blocker = harness.host.writeQueue.run('brain:all', async () => {
      lockAcquired()
      await lockHeld
    })
    await waitedLock
    const toctouPromise = brain.consolidateSessionNow(chief, chiefSeat)
    // Wait a tick for LLM replay #1 to complete and queue behind brain:all, then swap file to symlink
    await new Promise(resolveTick => setTimeout(resolveTick, 40))
    rmSync(seatMemPath, { force: true })
    symlinkSync(outsideMem, seatMemPath)
    releaseLock()
    await blocker
    await expect(toctouPromise).rejects.toThrow(/escaped.*refusing background consolidation overwrite/)
    expect(readFileSync(outsideMem, 'utf8')).toBe('- 外部既有内容\n')

    // 4. Restore real file: watermark did NOT advance on any failed attempt -> replay #2 succeeds
    rmSync(seatMemPath, { force: true })
    writeFileSync(seatMemPath, '# 席位记忆\n- 既有条目\n', 'utf8')
    const okResult = await brain.consolidateSessionNow(chief, chiefSeat)
    expect(okResult.validJson).toBe(true)
    expect(okResult.appliedCount).toBe(1)
    const updated = readFileSync(seatMemPath, 'utf8')
    expect(updated).toContain('既有条目')
    expect(updated).toContain('新巩固的长期偏好')
    replay.assertConsumed()
  })

  it('captures the consolidation watermark before awaiting the own-events read', async () => {
    const consolidationJson = JSON.stringify({ operations: [] })
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    activeHarnesses.push(harness)
    const replay = harness.installReplay({
      entries: [
        { kind: 'chunks', chunks: textStreamChunks(consolidationJson) },
        { kind: 'chunks', chunks: textStreamChunks(consolidationJson) },
      ],
    })
    const chiefSeat = harness.host.getManifest().seats.find(s => s.primary)!
    const chief = harness.ctx.agents.get(SessionId(chiefSeat.currentSessionId!))!
    chief.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '记住第一件需要长期关注的事' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })

    const originalRead = chief.session.readEvents.bind(chief.session)
    let readStarted!: () => void
    const started = new Promise<void>((resolve) => { readStarted = resolve })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const readSpy = vi.spyOn(chief.session, 'readEvents').mockImplementation(async (...args) => {
      const snapshot = await originalRead(...args)
      readStarted()
      await gate
      return snapshot
    })
    const brain = harness.ctx.cabinetBrain
    if (brain === undefined) throw new Error('cabinetBrain missing')

    const first = brain.consolidateSessionNow(chief, chiefSeat)
    await started
    chief.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '第二件应该由下一轮反思看到的事' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    release()
    expect((await first).validJson).toBe(true)
    readSpy.mockRestore()

    const second = await brain.consolidateSessionNow(chief, chiefSeat)
    expect(second.validJson).toBe(true)
    replay.assertConsumed()
  })
})

describe('host verification-receipts.json entry validation invariants', () => {
  it('rejects malformed verification-receipts.json entries on every field and refuses prototype keys without self-bricking', () => {
    const root = makeRoot('receipt-boundary-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(root, 'desk')
    const targetFile = join(deskDir, 'deliverables', 'q4', 'report.md')
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    mkdirSync(join(deskDir, 'deliverables', 'q4'), { recursive: true })
    writeFileSync(targetFile, '# Q4\nTotal: 100\n', 'utf8')

    const validEntry = {
      dir: 'deliverables/old',
      contentSha256: 'abc',
      verifiedAt: '2026-12-26T00:00:00Z',
      seatId: 'finance',
      header: '1/1',
      rows: [{ label: 'a', value: '1', ok: true }],
    }
    const receiptsPath = join(dataDir, 'shared', 'verification-receipts.json')
    const badPayloads: readonly [string, string][] = [
      ['missing verifiedAt', JSON.stringify({ 'deliverables/old': { ...validEntry, verifiedAt: undefined } })],
      ['blank verifiedAt', JSON.stringify({ 'deliverables/old': { ...validEntry, verifiedAt: '   ' } })],
      ['numeric verifiedAt', JSON.stringify({ 'deliverables/old': { ...validEntry, verifiedAt: 12345 } })],
      ['blank dir', JSON.stringify({ 'deliverables/old': { ...validEntry, dir: ' ' } })],
      ['blank contentSha256', JSON.stringify({ 'deliverables/old': { ...validEntry, contentSha256: '' } })],
      ['non-string seatId', JSON.stringify({ 'deliverables/old': { ...validEntry, seatId: 42 } })],
      ['non-string header', JSON.stringify({ 'deliverables/old': { ...validEntry, header: null } })],
      ['row ok false', JSON.stringify({ 'deliverables/old': { ...validEntry, rows: [{ label: 'a', value: '1', ok: false }] } })],
      ['row bad label', JSON.stringify({ 'deliverables/old': { ...validEntry, rows: [{ label: 1, value: '1', ok: true }] } })],
      ['row bad value', JSON.stringify({ 'deliverables/old': { ...validEntry, rows: [{ label: 'a', value: null, ok: true }] } })],
      ['non-string fileName', JSON.stringify({ 'deliverables/old': { ...validEntry, fileName: 99 } })],
      ['__proto__ key', `{"__proto__":${JSON.stringify(validEntry)}}`],
      ['constructor key', `{"constructor":${JSON.stringify(validEntry)}}`],
      ['prototype key', `{"prototype":${JSON.stringify(validEntry)}}`],
    ]

    for (const [label, raw] of badPayloads) {
      writeFileSync(receiptsPath, raw, 'utf8')
      const sigBefore = getVerificationReceiptsSignature(dataDir)
      expect(
        readMatchingHostVerificationReceipt(dataDir, 'deliverables/old', '# Q4\nTotal: 100\n'),
        `${label}: read fails closed`,
      ).toBeUndefined()
      expect(() => {
        recordHostVerificationReceipt(dataDir, deskDir, targetFile, {
          documentText: '# Q4\nTotal: 100\n',
          seatId: 'finance',
          header: '1/1',
          rows: [{ label: 'total', value: '100', ok: true }],
        })
      }, `${label}: write rejects as corrupt`).toThrow(/verification-receipts\.json is corrupt/)
      expect(readFileSync(receiptsPath, 'utf8'), `${label}: original file untouched`).toBe(raw)
      expect(getVerificationReceiptsSignature(dataDir), `${label}: epoch unchanged`).toBe(sigBefore)
    }

    // Prototype-key directories inside deskDir must be ignored by recordHostVerificationReceipt
    // so they can never self-brick subsequent reads/writes.
    rmSync(receiptsPath, { force: true })
    for (const dangerousDir of ['constructor', 'prototype', '__proto__']) {
      const dangerousFile = join(deskDir, dangerousDir, 'report.md')
      mkdirSync(join(deskDir, dangerousDir), { recursive: true })
      writeFileSync(dangerousFile, '# dangerous\n', 'utf8')
      recordHostVerificationReceipt(dataDir, deskDir, dangerousFile, {
        documentText: '# dangerous\n',
        seatId: 'finance',
        header: '1/1',
        rows: [{ label: 'total', value: '1', ok: true }],
      })
    }
    expect(existsSync(receiptsPath)).toBe(false)

    // Legacy pre-BUG-909 valid receipt without `fileName` remains accepted
    const docText = '# Q4\nTotal: 100\n'
    recordHostVerificationReceipt(dataDir, deskDir, targetFile, {
      documentText: docText,
      seatId: 'finance',
      header: '1/1',
      rows: [{ label: 'total', value: '100', ok: true }],
    })
    const saved = JSON.parse(readFileSync(receiptsPath, 'utf8')) as Record<string, Record<string, unknown>>
    // New receipts are keyed `<relDir>::<fileName>`; move the row back to the legacy `relDir`
    // key to prove backward-compatible reads of pre-multi-file ledgers.
    const savedEntries = Object.entries(saved)
    expect(savedEntries).toHaveLength(1)
    const [savedKey, savedEntry] = savedEntries[0] ?? ['', {}]
    expect(savedKey.startsWith('deliverables/q4::')).toBe(true)
    const legacyEntry = { ...savedEntry }
    delete legacyEntry.fileName
    writeFileSync(receiptsPath, JSON.stringify({ 'deliverables/q4': legacyEntry }, null, 2), 'utf8')
    const matched = readMatchingHostVerificationReceipt(dataDir, 'deliverables/q4', docText)
    expect(matched?.seatId).toBe('finance')
  })

  it('guards appendQuarantineDrafts against symlink escapes and seatId traversal', () => {
    const root = makeRoot('quarantine-drafts-')
    const dataDir = join(root, 'cabinet')
    const outside = join(root, 'outside')
    mkdirSync(join(dataDir, 'advisors', 'chief'), { recursive: true })
    mkdirSync(outside, { recursive: true })

    // 1. Leaf symlink
    const outsideLeaf = join(outside, 'leaf.md')
    writeFileSync(outsideLeaf, 'sentinel-leaf\n', 'utf8')
    symlinkSync(outsideLeaf, join(dataDir, 'advisors', 'chief', 'pending-drafts.md'))
    expect(appendQuarantineDrafts(dataDir, 'chief', ['- injected leaf'])).toBe(false)
    expect(readFileSync(outsideLeaf, 'utf8')).toBe('sentinel-leaf\n')

    // 2. Seat directory parent symlink
    const outsideSeat = join(outside, 'seat-dir')
    mkdirSync(outsideSeat, { recursive: true })
    symlinkSync(outsideSeat, join(dataDir, 'advisors', 'finance'))
    expect(appendQuarantineDrafts(dataDir, 'finance', ['- injected parent'])).toBe(false)
    expect(existsSync(join(outsideSeat, 'pending-drafts.md'))).toBe(false)

    // 3. Traversal seatId
    expect(appendQuarantineDrafts(dataDir, '../outside', ['- injected traversal'])).toBe(false)
    expect(existsSync(join(outside, 'pending-drafts.md'))).toBe(false)

    // 4. Normal write inside boundary succeeds
    expect(appendQuarantineDrafts(dataDir, 'legal', ['- legitimate draft'])).toBe(true)
    expect(readFileSync(join(dataDir, 'advisors', 'legal', 'pending-drafts.md'), 'utf8')).toContain('legitimate draft')

    // 5. Unwritable quarantine draft surfaces error via onError and returns false
    const readonlyDir = join(dataDir, 'advisors', 'ops')
    mkdirSync(readonlyDir, { recursive: true })
    const readonlyDraft = join(readonlyDir, 'pending-drafts.md')
    writeFileSync(readonlyDraft, '- seed\n', 'utf8')
    const reported: Array<{ err: unknown; path: string }> = []
    if (process.getuid?.() !== 0) {
      chmodSync(readonlyDraft, 0o444)
      try {
        expect(appendQuarantineDrafts(dataDir, 'ops', ['- blocked'], (err, path) => {
          reported.push({ err, path })
        })).toBe(false)
        expect(reported).toHaveLength(1)
        expect(reported[0]?.path).toBe(realpathSync(readonlyDraft))
      } finally {
        chmodSync(readonlyDraft, 0o644)
      }
    }
  })

  it('MemoryWriteFacade boot recovery refuses to quarantine or write journal through escaped/unreadable dream state', async () => {
    // 1. Escaped `shared/dream` symlink -> outside directory
    const escapedHarness = await createRealCabinetHarness({ reconcileRoster: false })
    activeHarnesses.push(escapedHarness)
    const outsideDream = makeRoot('dream-boot-outside-')
    writeFileSync(join(outsideDream, 'state.json'), '{"schemaVersion":1,"lastRunId":null,"runs":[]}\n', 'utf8')
    const dreamDir = join(escapedHarness.dataDir, 'shared', 'dream')
    rmSync(dreamDir, { recursive: true, force: true })
    mkdirSync(join(escapedHarness.dataDir, 'shared'), { recursive: true })
    symlinkSync(outsideDream, dreamDir)

    const escapedFacade = new MemoryWriteFacade(escapedHarness.host)
    await escapedFacade.whenReady()
    expect(escapedFacade.getIndexCorruption().corrupt).toBe(true)
    expect(lstatSync(dreamDir).isSymbolicLink()).toBe(true)
    expect(existsSync(join(outsideDream, 'state.json'))).toBe(true)
    expect(readdirSync(outsideDream).some(n => n.includes('.corrupt'))).toBe(false)
    expect(existsSync(join(outsideDream, 'journal.jsonl'))).toBe(false)

    // 2. Unreadable `shared/dream/state.json` (chmod 000) is not quarantined
    if (process.getuid?.() !== 0) {
      const unreadableHarness = await createRealCabinetHarness({ reconcileRoster: false })
      activeHarnesses.push(unreadableHarness)
      const uDreamDir = join(unreadableHarness.dataDir, 'shared', 'dream')
      mkdirSync(uDreamDir, { recursive: true })
      const uState = join(uDreamDir, 'state.json')
      writeFileSync(uState, '{"schemaVersion":1,"lastRunId":null,"runs":[]}\n', 'utf8')
      chmodSync(uState, 0o000)
      try {
        const unreadableFacade = new MemoryWriteFacade(unreadableHarness.host)
        await unreadableFacade.whenReady()
        expect(unreadableFacade.getIndexCorruption().corrupt).toBe(true)
        expect(existsSync(uState)).toBe(true)
        expect(readdirSync(uDreamDir).some(n => n.includes('.corrupt'))).toBe(false)
      } finally {
        chmodSync(uState, 0o644)
      }
    }
  })

  it('openBrainBoundary + readBrainFile returns refused (500) instead of absent when dataDir is not a directory', () => {
    const root = makeRoot('brain-boundary-nondir-')
    const regularFile = join(root, 'not-a-directory')
    writeFileSync(regularFile, 'occupied', 'utf8')
    const fakeHost = { dataDir: regularFile } as Parameters<typeof openBrainBoundary>[0]
    const boundary = openBrainBoundary(fakeHost, false)
    expect(boundary.kind).toBe('unreadable')
    const read = readBrainFile(boundary, 'USER.md')
    expect(read.kind).toBe('refused')
    if (read.kind === 'refused') {
      expect(read.status).toBe(500)
    }

    // Absent dataDir still cleanly reports absent
    const missingHost = { dataDir: join(root, 'does-not-exist-yet') } as Parameters<typeof openBrainBoundary>[0]
    expect(readBrainFile(openBrainBoundary(missingHost, false), 'USER.md')).toEqual({ kind: 'absent' })
  })
})
