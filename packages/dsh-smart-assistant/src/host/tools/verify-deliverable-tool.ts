/**
 * `verify_deliverable` host tool and built-in `cabinet:builtin-deliverable` verifier registration
 * (all 3 cabinet presets: deterministic structural links, arithmetic, decision memo, citation,
 * and source-freshness gates).
 *
 * @module dsh-smart-assistant/host/tools/verify-deliverable-tool
 */
import { dirname, isAbsolute, join, relative } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { SafeBoundaryFs, describeFailure } from '../../core/safety/index.ts'
import { checkHardGuardSync, isInsideDir, resolveCanonicalSync } from '../../core/ifc/index.ts'
import { MEMO_SECTIONS, checkArithmetic, checkCitations, checkDecisionMemo, checkRelativeLinks, checkSequenceContinuity, checkSourceFreshness, citationsFromRecord, crossCheckDeclaredNumbers, formatVerifiedNumber, missingMemoSectionMessage, parseCitationLocator, resolveCitationWorkspacePaths } from '../../core/verify/index.ts'
import type { DeliverableVerificationContext, DeliverableVerificationOutcome, SourceFingerprint } from '../../core/verify/index.ts'
import type { Figure, FigureTotal } from '../../core/types.ts'
import {
  isSafeRegularFileInDir,
  recordHostDeliverableProvenance,
  recordHostVerificationReceipt,
  resolveAndReadFencedDeliverableTarget,
} from '../host-fs-gateway.ts'
import { recordCabinetTrace, type SubsystemLogger } from '../observability.ts'
import type { CabinetHostService } from '../service.ts'
import {
  isSignalAborted,
  propagateSelfAndAncestorsTaint,
  racePromiseWithAbort,
} from './shared.ts'

function runBuiltinVerification(
  host: CabinetHostService,
  vCtx: DeliverableVerificationContext,
): DeliverableVerificationOutcome {
  const issues: string[] = []
  const warnings: string[] = []
  const { targetFile, baseWorkspace, markdown, seat, deskDir, checkMemoStructure, figures, totals, sourceFingerprints } = vCtx

  // Relative-link & label-consistency gate (BUG-100/102)
  const fileDir = dirname(targetFile)
  const linkCheck = checkRelativeLinks(markdown, fileDir)
  for (const p of linkCheck.problems) {
    issues.push(p.reason === 'missing'
      // BUG-610: one wording for missing, directory, and out-of-bundle paths avoids outside existence oracle.
      ? `broken relative link "${p.target}" (L${p.line}): not a regular file inside this bundle — it is missing, a directory, or outside the bundle (links cannot leave the bundle; cite another bundle as plain backticked \`path:Lx-Ly\` text instead of a link)`
      : `label mismatch (L${p.line}): "${p.label}" points at "${p.target}" — the label's number disagrees with the target file's number`)
  }
  // Sequence continuity (BUG-102): gaps WARN; legitimate merges must be recorded in the README.
  const fileDirBoundary = SafeBoundaryFs.open({ root: fileDir, label: 'deliverable directory' })
  if (fileDirBoundary.kind !== 'ok') {
    throw new Error(describeFailure(fileDirBoundary) ?? 'deliverable directory is unavailable')
  }
  const fileDirListed = fileDirBoundary.value.listEntries()
  if (fileDirListed.kind !== 'ok') {
    throw new Error(describeFailure(fileDirListed) ?? 'deliverable directory cannot be listed')
  }
  const seqCheck = checkSequenceContinuity(fileDirListed.value.map(entry => entry.name))
  if (seqCheck.missing.length > 0) {
    warnings.push(`numbering gap: missing ${seqCheck.missing.join(', ')} — if files were merged, record the merge in the directory README`)
  }

  // Arithmetic gate (when figures or totals are supplied, BUG-191)
  let checkedFigures = 0
  let recomputedFigures = 0
  if (figures.length > 0 || totals.length > 0) {
    const canonicalFileDir = resolveCanonicalSync(fileDir, '/')
    const arith = checkArithmetic(figures, totals, {
      // BUG-115/134/139: delegate to single host-fs-gateway regular-file check inside bundle dir.
      scriptExists: scriptPath => isSafeRegularFileInDir(canonicalFileDir, scriptPath),
    })
    if (arith.kind !== 'ok') {
      issues.push(`arithmetic gate failed: ${arith.kind === 'corrupt' ? arith.reason : arith.kind}`)
    } else {
      checkedFigures = arith.value.figures
      recomputedFigures = arith.value.recomputed
      for (const p of arith.value.problems) {
        issues.push(`arithmetic[${p.label}] (${p.reason}): ${p.detail}`)
      }
    }
    // BUG-115/116/191: always cross-check declared numbers even if `figures` was empty.
    const declared = [
      ...figures.map(f => ({ label: f.label, value: f.value, kind: 'figure' as const })),
      ...totals.map(t => ({ label: t.label, value: t.value, kind: 'total' as const })),
    ]
    for (const mismatch of crossCheckDeclaredNumbers(markdown, declared).mismatches) {
      issues.push(
        mismatch.reason === 'not-finite'
          ? `declared ${mismatch.kind} "${mismatch.label}" is not a finite number`
          : `declared ${mismatch.kind} "${mismatch.label}" = ${String(mismatch.value)} does not appear in the document body — 正文与声明必须对得上`,
      )
    }
  }

  // Memo structure & placeholder gate (optional)
  if (checkMemoStructure) {
    const memo = checkDecisionMemo(markdown)
    if (memo.kind !== 'ok') {
      issues.push(`memo structure failed: ${memo.kind === 'corrupt' ? memo.reason : memo.kind}`)
    } else {
      const found = new Set(memo.value.sectionsFound)
      for (const required of MEMO_SECTIONS) {
        if (!found.has(required)) issues.push(missingMemoSectionMessage(required, memo.value.headings))
      }
      for (const ph of memo.value.placeholders) {
        issues.push(`standing placeholder at L${ph.line}: "${ph.match}" — 裸占位必须写完；若确需回填，请写清缺什么、谁补、影响哪个结论（例：「待补：缺 2025 年工资薪金总额，需财务补，影响 A 档测算」）`)
      }
      for (const bf of memo.value.backfills) {
        warnings.push(`open backfill at L${bf.line}: ${bf.detail.slice(0, 80)}`)
      }
    }
  }

  // Citations gate (including :Lstart-Lend & #pN anchors; BUG-373 runs hard guard per local citation)
  const citations = citationsFromRecord(markdown)
  const guardCtx = {
    dshHome: host.dshHome,
    userHome: host.userHome,
    dataDir: host.dataDir,
    deskDir,
    confidentialDir: host.confidentialDir,
    seat,
    sessionCwd: baseWorkspace,
    knowledgeCollections: host.resolveSeatKnowledge(seat, false),
    toolPolicy: host.listToolPolicies(),
  }
  const safeCitations = citations.filter((c) => {
    const target = c.target.trim()
    if (/^https?:/iu.test(target)) return true
    const loc = parseCitationLocator(target)
    if (/^[a-z][a-z0-9+.-]*:/iu.test(loc.filePath)) return true
    // BUG-914: guard EVERY candidate spelling `checkCitations` may probe, never just the first
    // `existsSync` hit (a `dir%20a/` directory must never mask a fenced `dir a` file).
    const candidatePaths = resolveCitationWorkspacePaths(baseWorkspace, loc.filePath)
    const pathsToCheck = candidatePaths.length > 0
      ? candidatePaths
      : [isAbsolute(loc.filePath) ? loc.filePath : join(baseWorkspace, loc.filePath)]
    for (const absCited of pathsToCheck) {
      const denied = checkHardGuardSync(guardCtx, 'read', { file_path: absCited })
      if (denied !== undefined) {
        issues.push(`citation "${c.target}" refused by hard guard: ${denied}`)
        return false
      }
    }
    return true
  })
  const citVerdict = checkCitations(baseWorkspace, safeCitations)
  if (citVerdict.kind !== 'ok') {
    issues.push(`citations gate failed: ${citVerdict.kind === 'corrupt' ? citVerdict.reason : citVerdict.kind}`)
  } else {
    for (const p of citVerdict.value.problems) {
      issues.push(`citation "${p.citation.target}" invalid (${p.reason})`)
    }
  }

  // Source freshness gate (B15)
  if (sourceFingerprints.length > 0) {
    const fresh = checkSourceFreshness(baseWorkspace, sourceFingerprints)
    for (const entry of fresh.entries) {
      if (entry.status !== 'fresh') {
        issues.push(`stale evidence source "${entry.path}": ${entry.status}`)
      }
    }
  }

  const arithmeticNote = checkedFigures > 0
    ? `figures=${String(checkedFigures)} (${String(recomputedFigures)} recomputed from expressions)`
    : 'no arithmetic figures declared — numbers were NOT recomputed'
  const summaryNote = issues.length === 0
    ? `${arithmeticNote}, citations=${String(citations.length)} verified, 0 issues${warnings.length > 0 ? `, ${String(warnings.length)} warning(s)` : ''}.`
    : `${String(issues.length)} issue(s) found across arithmetic/citations/structure/freshness/links.`
  return {
    issues,
    warnings,
    summaryNote,
    ...(figures.length + totals.length > 0
      ? { arithmetic: { declared: figures.length + totals.length, recomputed: recomputedFigures } }
      : {}),
  }
}

export function registerBuiltinDeliverableVerifier(ctx: Context, host: CabinetHostService): void {
  // Dogfood the DeliverableVerifier seam by registering built-in checks at priority 0.
  ctx.effect(() => host.registerDeliverableVerifier({
    id: 'cabinet:builtin-deliverable',
    description: 'Built-in structural links, arithmetic, decision memo, citation, and freshness checks.',
    priority: 0,
    verify: vCtx => runBuiltinVerification(host, vCtx),
  }), 'cabinet-host.builtinDeliverableVerifier')
}

export function registerVerifyDeliverableTool(
  agent: Agent,
  host: CabinetHostService,
  log: SubsystemLogger,
): () => void {
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'verify_deliverable',
    description: 'Deterministically verify a deliverable document or bundle directory: checks decision-memo structure & standing placeholders, declared arithmetic figures & totals, local/URL citation existence & line bounds, optional source-file freshness, relative-link existence with line numbers (links must stay inside the bundle directory — cite other bundles as plain backticked `path:Lx-Ly` text), `NN-` label ↔ target-filename agreement (mismatches FAIL), and numbered-file sequence continuity (gaps WARN — legitimate merges must be recorded in the directory README; warnings never flip `ok`). Every declared `figures`/`totals` entry needs a `script` that is either a computable expression (`360+120+90`, `(2500*0.03)+2000`) or a shipped file path (`calc.py`): expressions are really evaluated and compared with `value`, paths must exist in the bundle, and prose such as `3.5kg x 168` is REFUSED. Declared `value` must match the recomputed result within a relative tolerance of 1e-9 (so a repeating decimal needs about 10 significant digits, e.g. `166.6666667` not `166.666667`), and declared numbers must also appear in the document body verbatim, and when no figures are declared the receipt says the numbers were not recomputed. Ratio units follow the decimal convention on both sides: declare and print `%` values as decimals (`12.5%` means 0.125), `‰` as ×0.001, and basis points `bp`/`bps` as ×0.0001 (`50bps` means 0.005); `万`/`亿` scale by 10,000/100,000,000. Citation lists are read from dedicated evidence headings (`## 证据`, `## 依据`, `## 引用`, `## Evidence` …; never reuse `## 事实` for citation bullets): every bullet under an evidence heading must be a real citation, so put facts under `## 事实` and arithmetic derivation under its own top-level `## 计算过程` heading rather than inside an evidence list.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Path to the deliverable Markdown file (or README.md inside a deliverable directory).' },
      workspace: { type: 'string', description: 'Base workspace directory for resolving relative citations (defaults to session cwd).' },
      check_memo_structure: { type: 'boolean', description: 'Check 5-section decision memo headings and placeholders (default false).' },
      figures: {
        type: 'array',
        description: 'Optional declared figures { label, value, script } verified by the arithmetic gate.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', required: true },
            value: { type: 'number', required: true },
            script: { type: 'string', required: true },
          },
        },
      },
      totals: {
        type: 'array',
        description: 'Optional claimed totals { label, over, value, script } checked against figures.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', required: true },
            over: { type: 'array', required: true, items: { type: 'string' } },
            value: { type: 'number', required: true },
            script: { type: 'string', required: true },
          },
        },
      },
      source_fingerprints: {
        type: 'array',
        description: 'Optional source fingerprints { path, mtimeMs, sha256 } to verify underlying evidence has not drifted.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true },
            mtimeMs: { type: 'number', required: true },
            sha256: { type: 'string', required: true },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          filePath: { type: 'string', required: true },
          summary: { type: 'string', required: true },
          issues: { type: 'array', required: true, items: { type: 'string' } },
          warnings: { type: 'array', required: true, items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.ok
          ? `VERIFIED OK (${value.filePath}): ${value.summary}`
          : `VERIFICATION FAILED (${value.filePath}):\n${value.issues.map(i => `- ${i}`).join('\n')}`,
      }],
    },
    isConcurrencySafe: () => true,
    timeoutMs: host.resolveToolTimeoutMs('verify_deliverable', 30_000),
    execute: async ({ file_path, workspace, check_memo_structure, figures, totals, source_fingerprints }, exec) => {
      if (exec.signal.aborted) {
        host.emitVerificationOutcome({
          sessionId: sid,
          seatId: host.resolveEffectiveSeat(agent).id,
          ok: false,
          filePath: file_path,
          figuresCount: 0,
          recomputedCount: 0,
          citationsCount: 0,
          issuesCount: 1,
          aborted: true,
        })
        return {
          ok: false,
          filePath: file_path,
          summary: 'verify_deliverable aborted.',
          issues: ['verify_deliverable aborted before verification started.'],
          warnings: [],
        }
      }
      const seat = host.resolveEffectiveSeat(agent)
      const cwd = host.resolveSessionCwd(agent)
      const fenced = resolveAndReadFencedDeliverableTarget({
        filePath: file_path,
        cwd,
        ...(workspace !== undefined ? { workspace } : {}),
        deskDir: host.deskDir,
        authorizedDirs: seat.authorizedDirs,
      })
      if (!fenced.ok) {
        host.emitVerificationOutcome({
          sessionId: sid,
          seatId: seat.id,
          ok: false,
          filePath: fenced.filePath,
          figuresCount: 0,
          recomputedCount: 0,
          citationsCount: 0,
          issuesCount: 1,
          aborted: false,
        })
        return {
          ok: false,
          filePath: fenced.filePath,
          summary: fenced.summary,
          issues: [fenced.issue],
          warnings: [],
        }
      }
      const { targetFile, resolvedTarget, baseWorkspace, markdown } = fenced
      const figList: readonly Figure[] = (figures ?? []).map(f => ({ label: f.label, value: f.value, script: f.script }))
      const totList: readonly FigureTotal[] = (totals ?? []).map(t => ({
        label: t.label,
        over: [...t.over],
        value: t.value,
        script: t.script,
      }))
      const snaps: readonly SourceFingerprint[] = (source_fingerprints ?? []).map(s => ({
        path: s.path,
        mtimeMs: s.mtimeMs,
        sha256: s.sha256,
      }))

      // Track confidential & untrusted taint for the target deliverable itself AND local citations (BUG-900),
      // and auto-inject session-captured read fingerprints for cited in-workspace sources (B15 / M2-A).
      if (host.isConfidentialReadTarget(resolvedTarget, cwd, seat.id)) {
        propagateSelfAndAncestorsTaint(host, sid, 'confidential', `verify_deliverable:${resolvedTarget}`, `subagent:verify_deliverable:${resolvedTarget}`)
      }
      if (host.isUntrustedReadTarget(resolvedTarget, cwd, seat)) {
        propagateSelfAndAncestorsTaint(host, sid, 'untrusted', `verify_deliverable:${resolvedTarget}`, `subagent:verify_deliverable:${resolvedTarget}`)
      }
      const guardCtx = await host.resolveHardGuardContext(agent)
      const citations = citationsFromRecord(markdown)
      const baseWorkspaceCanonical = resolveCanonicalSync(baseWorkspace, '/')
      const sessionReads = host.getSessionFileReads(sid)
      const explicitCanonicals = new Set(snaps.map(s => resolveCanonicalSync(s.path, baseWorkspaceCanonical)))
      const seenAutoCanonicals = new Set<string>()
      const autoSnaps: SourceFingerprint[] = []
      for (const c of citations) {
        const target = c.target.trim()
        if (/^https?:/iu.test(target)) continue
        const loc = parseCitationLocator(target)
        if (/^[a-z][a-z0-9+.-]*:/iu.test(loc.filePath)) continue
        const candidatePaths = resolveCitationWorkspacePaths(baseWorkspace, loc.filePath)
        const pathsToCheck = candidatePaths.length > 0
          ? candidatePaths
          : [isAbsolute(loc.filePath) ? loc.filePath : join(baseWorkspace, loc.filePath)]
        for (const absCited of pathsToCheck) {
          if (checkHardGuardSync(guardCtx, 'read', { file_path: absCited }) !== undefined) continue
          const canonicalCited = resolveCanonicalSync(absCited, baseWorkspace)
          if (host.isConfidentialReadTarget(canonicalCited, cwd, seat.id)) {
            propagateSelfAndAncestorsTaint(host, sid, 'confidential', c.target, `subagent:${c.target}`)
          }
          if (host.isUntrustedReadTarget(canonicalCited, cwd, seat)) {
            propagateSelfAndAncestorsTaint(host, sid, 'untrusted', c.target, `subagent:${c.target}`)
          }
          if (
            sessionReads !== undefined
            && isInsideDir(canonicalCited, baseWorkspaceCanonical)
            && canonicalCited !== resolvedTarget
            && !explicitCanonicals.has(canonicalCited)
            && !seenAutoCanonicals.has(canonicalCited)
          ) {
            const cached = sessionReads.get(canonicalCited)
            if (cached !== undefined) {
              seenAutoCanonicals.add(canonicalCited)
              autoSnaps.push({
                path: relative(baseWorkspaceCanonical, canonicalCited).replaceAll('\\', '/') || loc.filePath,
                mtimeMs: cached.mtimeMs,
                sha256: cached.sha256,
              })
            }
          }
        }
      }

      const allSourceFingerprints = autoSnaps.length > 0 ? [...snaps, ...autoSnaps] : snaps
      const vCtx: DeliverableVerificationContext = {
        targetFile,
        baseWorkspace,
        markdown,
        seat,
        deskDir: host.deskDir,
        checkMemoStructure: check_memo_structure === true,
        figures: figList,
        totals: totList,
        sourceFingerprints: allSourceFingerprints,
        signal: exec.signal,
      }

      const issues: string[] = []
      const warnings: string[] = []
      let builtinNote: string | undefined
      let builtinArithmetic: { readonly declared: number; readonly recomputed: number } | undefined
      const extraNotes: string[] = []
      const COMPANION_VERIFIER_TIMEOUT_MS = 5_000

      for (const verifier of host.listDeliverableVerifiers()) {
        if (isSignalAborted(exec.signal)) break
        if (verifier.id === 'cabinet:builtin-deliverable') {
          if (verifier.match !== undefined && !verifier.match(vCtx)) continue
          const outcome = await racePromiseWithAbort(
            Promise.resolve(verifier.verify(vCtx)),
            exec.signal,
            verifier.id,
          )
          issues.push(...outcome.issues)
          if (outcome.warnings !== undefined) warnings.push(...outcome.warnings)
          if (outcome.summaryNote !== undefined) builtinNote = outcome.summaryNote
          if (outcome.arithmetic !== undefined) builtinArithmetic = outcome.arithmetic
          continue
        }

        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          const matched = verifier.match === undefined ? true : verifier.match(vCtx)
          if (!matched) continue
          const outcome = await Promise.race([
            racePromiseWithAbort(Promise.resolve(verifier.verify(vCtx)), exec.signal, verifier.id),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                reject(new Error(`timed out after ${String(COMPANION_VERIFIER_TIMEOUT_MS)}ms`))
              }, COMPANION_VERIFIER_TIMEOUT_MS)
            }),
          ])
          issues.push(...outcome.issues)
          if (outcome.warnings !== undefined) warnings.push(...outcome.warnings)
          if (outcome.summaryNote !== undefined && outcome.summaryNote.trim() !== '') {
            extraNotes.push(outcome.summaryNote.trim())
          }
        } catch (err) {
          if (isSignalAborted(exec.signal)) break
          const detail = err instanceof Error ? err.message : String(err)
          log.warn(`companion DeliverableVerifier "${verifier.id}" failed: ${detail}`)
          issues.push(`companion verifier "${verifier.id}" failed (${detail}); verification failed closed.`)
        } finally {
          if (timer !== undefined) clearTimeout(timer)
        }
      }

      if (isSignalAborted(exec.signal)) {
        host.emitVerificationOutcome({
          sessionId: sid,
          seatId: seat.id,
          ok: false,
          filePath: targetFile,
          figuresCount: figList.length + totList.length,
          recomputedCount: builtinArithmetic?.recomputed ?? 0,
          citationsCount: citations.length,
          issuesCount: 1,
          aborted: true,
        })
        return {
          ok: false,
          filePath: targetFile,
          summary: 'verify_deliverable aborted.',
          issues: ['verify_deliverable aborted before completion.'],
          warnings,
        }
      }

      const baseSummary = issues.length === 0
        ? (builtinNote ?? 'verification passed, 0 issues.')
        : `${String(issues.length)} issue(s) found across arithmetic/citations/structure/freshness/links.`
      const summary = extraNotes.length > 0 ? `${baseSummary} (${extraNotes.join('; ')})` : baseSummary
      const dirtySource = issues.some(i => i.startsWith('stale evidence source'))
      recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
        tool: 'verify_deliverable',
        pass: issues.length === 0,
        seatId: seat.id,
        errorsCount: issues.length,
        dirtySource,
        summary: summary.slice(0, 160),
      }, { logger: log })
      let receiptSha256: string | undefined
      if (issues.length > 0) {
        log.warn(`verify_deliverable failed seat=${seat.id} issues=${issues.length}: ${issues[0] ?? ''}`)
      } else if (figList.length > 0 || totList.length > 0) {
        const declaredTotal = figList.length + totList.length
        if (builtinArithmetic !== undefined
          && builtinArithmetic.declared === declaredTotal
          && builtinArithmetic.recomputed === declaredTotal) {
          // Persist host-owned receipt outside <deskDir> keyed by content SHA-256 (Slice 2 structural defense).
          const verifiedRows = [
            ...totList.map(t => ({ label: t.label, value: formatVerifiedNumber(t.value), ok: true as const })),
            ...figList.map(f => ({ label: f.label, value: formatVerifiedNumber(f.value), ok: true as const })),
          ]
          // Persist referenced source fingerprints (desk-relative when inside the desk) so a later
          // change to the underlying evidence invalidates the receipt instead of leaving a stale green badge.
          const baseCanonical = resolveCanonicalSync(baseWorkspace, '/')
          const receiptSources = new Map<string, { readonly sha256: string; readonly workspaceRoot: string }>()
          for (const fp of allSourceFingerprints) {
            // Paths are relative to the same workspace that passed the freshness gate. Record the
            // anchor too: an authorizedDirs workspace is outside deskDir, so later drift checks
            // must resolve against that workspace rather than the desk.
            const abs = resolveCanonicalSync(fp.path, baseCanonical)
            const rel = relative(baseCanonical, abs).replaceAll('\\', '/')
            if (rel !== '' && !rel.startsWith('..') && !receiptSources.has(rel)) {
              receiptSources.set(rel, { sha256: fp.sha256, workspaceRoot: baseCanonical })
            }
          }
          receiptSha256 = recordHostVerificationReceipt(host.dataDir, host.deskDir, resolvedTarget, {
            documentText: markdown,
            seatId: seat.id,
            rows: verifiedRows,
            header: `${String(verifiedRows.length)}/${String(verifiedRows.length)} 算术核验通过`,
            ...(receiptSources.size > 0
              ? {
                sourceFingerprints: [...receiptSources.entries()].map(([path, v]) => ({
                  path,
                  sha256: v.sha256,
                  workspaceRoot: v.workspaceRoot,
                })),
              }
              : {}),
          })
          if (receiptSha256 !== undefined) {
            const verifiedMatterId = host.getSubagentSeatBinding(sid)?.matterId ?? host.getMatterBySessionId(sid)?.matterId
            try {
              recordHostDeliverableProvenance(host.dataDir, host.deskDir, resolvedTarget, {
                seatId: seat.id,
                sessionId: sid,
                ...(verifiedMatterId !== undefined ? { matterId: verifiedMatterId } : {}),
                role: 'verifier',
              })
            } catch (err) {
              log.warn(`deliverable provenance record failed seat=${seat.id}: ${err instanceof Error ? err.message : String(err)}`)
            }
          }
        } else {
          // BUG-682: script-path entries are NOT host-recomputed. Withholding the receipt keeps the
          // bundle seat-declared instead of claiming a mechanical verification the host never did.
          warnings.push(
            `host arithmetic receipt withheld: only ${String(builtinArithmetic?.recomputed ?? 0)}/${String(declaredTotal)} declared value(s) were evaluated by the host (script-file entries remain seat-declared)`,
          )
        }
      }
      host.emitVerificationOutcome({
        sessionId: sid,
        seatId: seat.id,
        ok: issues.length === 0,
        filePath: targetFile,
        figuresCount: figList.length + totList.length,
        recomputedCount: builtinArithmetic?.recomputed ?? 0,
        citationsCount: citations.length,
        issuesCount: issues.length,
        ...(receiptSha256 !== undefined ? { receiptSha256 } : {}),
        aborted: false,
      })
      return { ok: issues.length === 0, filePath: targetFile, summary, issues, warnings }
    },
  }))
}
