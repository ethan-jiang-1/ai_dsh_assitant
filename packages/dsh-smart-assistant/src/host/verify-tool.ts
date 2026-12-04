/**
 * Host-level per-agent tool registration (`installVerifyTools`):
 * - `verify_deliverable` (all 3 tiers): runs deterministic memo structure, arithmetic, citation
 *   (including `:L<start>-L<end>` & `#p<N>`/`#section=`), and dirty source-freshness gates.
 * - `read_document` (all 3 tiers, fenced by `checkHardGuardSync`): pure read-only text/Office/PDF
 *   extractor returning line/page numbers without requiring a Shell.
 * - `cabinet_calc` (`cabinet-sealed` ONLY): zero-network deterministic `node:vm` calculation tool.
 * - `session_recall` (`cabinet-general` ONLY, Phase 0 Contract #1): queries built-in
 *   `ctx.sessionQuery.searchSessions(...)` (NEVER imports `@deepseek-ai/dsh-tool-session-query`),
 *   wraps external-seat hits with untrusted boundaries, and taints the caller (and its ancestors)
 *   when external content is recalled; `cabinet-sealed`/unlabeled hits mark `confidentialRead`
 *   (BUG-144c).
 *
 * @module dsh-smart-assistant/host/verify-tool
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session-query'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  MEMO_SECTIONS,
  checkArithmetic,
  checkCitations,
  checkDecisionMemo,
  checkHardGuardSync,
  checkRelativeLinks,
  checkSequenceContinuity,
  checkSourceFreshness,
  citationsFromRecord,
  isInsideDir,
  crossCheckDeclaredNumbers,
  extractDocumentText,
  missingMemoSectionMessage,
  parseCitationLocator,
  resolveCanonicalSync,
  runOfflineCalc,
  wrapUntrustedExternalContent,
  type Figure,
  type FigureTotal,
  type SourceFingerprint,
} from 'cabinet-core'
import { cabinetLogger, recordCabinetTrace } from './observability.ts'
import type { CabinetHostService } from './service.ts'

export function installVerifyTools(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'verify')
  const agentDisposers = new Map<string, Array<() => void>>()

  const bindAgent = (agent: Agent): void => {
    const sid = String(agent.id)
    if (agentDisposers.has(sid)) return
    const disposers: Array<() => void> = []
    agentDisposers.set(sid, disposers)

    host.observeAgent(agent)
    const seat = host.resolveEffectiveSeat(agent)
    const cwd = host.resolveSessionCwd(agent)

    // 1. `read_document` — all 3 cabinet presets (read-only, fenced by checkHardGuardSync)
    disposers.push(agent.ctx.tools.register(defineTool({
      name: 'read_document',
      description: 'Read a text, Markdown, CSV, JSON, YAML, DOCX, XLSX, PPTX, or PDF document from the clean desk or authorized directories with line and page numbers (no shell required).',
      parameters: {
        file_path: { type: 'string', required: true, description: 'Path to the document file.' },
        start_line: { type: 'integer', description: '1-based starting line number (default 1).' },
        max_lines: { type: 'integer', description: 'Maximum lines to return (default 200, max 1000).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            path: { type: 'string', required: true },
            format: { type: 'string', required: true },
            totalLines: { type: 'integer', required: true },
            truncated: { type: 'boolean', required: true },
            content: { type: 'string', required: true },
            error: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.ok
            ? `[${value.format} | ${value.path} | lines=${value.totalLines}${value.truncated ? ' (truncated)' : ''}]\n${value.content}`
            : `read_document error: ${value.error ?? 'unknown failure'}`,
        }],
      },
      isConcurrencySafe: () => true,
      execute: async ({ file_path, start_line, max_lines }) => {
        const canonical = resolveCanonicalSync(file_path, cwd)
        const extracted = extractDocumentText(canonical, {
          ...(start_line !== undefined ? { startLine: start_line } : {}),
          ...(max_lines !== undefined ? { maxLines: max_lines } : {}),
        })
        return {
          ok: extracted.ok,
          path: extracted.path,
          format: extracted.format,
          totalLines: extracted.totalLines,
          truncated: extracted.truncated,
          content: extracted.content,
          ...(extracted.error !== undefined ? { error: extracted.error } : {}),
        }
      },
    })))

    // 2. `verify_deliverable` — all 3 cabinet presets (deterministic arithmetic + memo + citations + freshness)
    disposers.push(agent.ctx.tools.register(defineTool({
      name: 'verify_deliverable',
      description: 'Deterministically verify a deliverable document or bundle directory: checks decision-memo structure & standing placeholders, declared arithmetic figures & totals, local/URL citation existence & line bounds, optional source-file freshness, relative-link existence with line numbers, `NN-` label ↔ target-filename agreement (mismatches FAIL), and numbered-file sequence continuity (gaps WARN — legitimate merges must be recorded in the directory README; warnings never flip `ok`). Every declared `figures`/`totals` entry needs a `script` that is either a computable expression (`360+120+90`, `(2500*0.03)+2000`) or a shipped file path (`calc.py`): expressions are really evaluated and compared with `value`, paths must exist in the bundle, and prose such as `3.5kg x 168` is REFUSED. Declared numbers must also appear in the document body, and when no figures are declared the receipt says the numbers were not recomputed.',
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
      execute: async ({ file_path, workspace, check_memo_structure, figures, totals, source_fingerprints }) => {
        const canonicalFile = resolveCanonicalSync(file_path, cwd)
        const baseWorkspace = resolveCanonicalSync(workspace ?? cwd, cwd)
        const deskCanonical = resolveCanonicalSync(host.deskDir, cwd)
        const authRoots = seat.authorizedDirs.map(d => resolveCanonicalSync(d.path, cwd))
        // BUG-373: workspace must stay inside deskDir or explicit seat authorizedDirs (never `<cabinetHome>/shared`).
        if (!isInsideDir(baseWorkspace, deskCanonical) && !authRoots.some(r => isInsideDir(baseWorkspace, r))) {
          return {
            ok: false,
            filePath: canonicalFile,
            summary: 'Workspace outside allowed desk/authorized roots',
            issues: [`Refusing verify_deliverable workspace outside desk/authorized dirs: ${baseWorkspace}`],
            warnings: [],
          }
        }
        // BUG-369: resolve relative `file_path` against session `cwd` (never host `process.cwd()`), and
        // check both the target and any intermediate directory segments under workspace roots for symlinks.
        const lexicalInput = isAbsolute(file_path) ? resolve(file_path) : resolve(cwd, file_path)
        const lexicalRoots = [resolve(cwd), resolve(host.deskDir), ...(workspace !== undefined ? [resolve(cwd, workspace)] : []), ...seat.authorizedDirs.map(d => resolve(cwd, d.path))]
        const findSymlinkSegment = (lexicalPath: string): string | undefined => {
          if (lstatSync(lexicalPath, { throwIfNoEntry: false })?.isSymbolicLink() === true) return lexicalPath
          for (const root of lexicalRoots) {
            if (lexicalPath !== root && !lexicalPath.startsWith(`${root}${sep}`)) continue
            let cur = root
            for (const seg of relative(root, lexicalPath).split(sep)) {
              if (seg === '' || seg === '.') continue
              cur = join(cur, seg)
              if (lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink() === true) return cur
            }
          }
          return undefined
        }
        const inputSymlink = findSymlinkSegment(lexicalInput)
        if (inputSymlink !== undefined) {
          return {
            ok: false,
            filePath: canonicalFile,
            summary: 'Symlinked deliverable target refused',
            issues: [`Refusing symlinked deliverable file: ${inputSymlink}`],
            warnings: [],
          }
        }
        const requestedDir = lstatSync(lexicalInput, { throwIfNoEntry: false })?.isDirectory() === true
        const lexicalTarget = requestedDir ? join(lexicalInput, 'README.md') : lexicalInput
        const targetSymlink = findSymlinkSegment(lexicalTarget)
        if (targetSymlink !== undefined) {
          return {
            ok: false,
            filePath: canonicalFile,
            summary: 'Symlinked deliverable target refused',
            issues: [`Refusing symlinked deliverable file: ${targetSymlink}`],
            warnings: [],
          }
        }
        const targetFile = requestedDir ? join(canonicalFile, 'README.md') : canonicalFile
        const resolvedTarget = resolveCanonicalSync(targetFile, cwd)
        const allowedVerifyRoot = isInsideDir(resolvedTarget, baseWorkspace)
          || isInsideDir(resolvedTarget, deskCanonical)
          || authRoots.some(r => isInsideDir(resolvedTarget, r))
        if (!allowedVerifyRoot) {
          return {
            ok: false,
            filePath: resolvedTarget,
            summary: 'Deliverable target outside workspace fence',
            issues: [`Refusing deliverable target outside workspace/desk: ${targetFile}`],
            warnings: [],
          }
        }
        if (!existsSync(resolvedTarget)) {
          return {
            ok: false,
            filePath: resolvedTarget,
            summary: 'Deliverable file not found',
            issues: [`Missing file: ${resolvedTarget}`],
            warnings: [],
          }
        }
        let targetIsFile = false
        try {
          const st = lstatSync(resolvedTarget)
          targetIsFile = !st.isSymbolicLink() && st.isFile()
        } catch {
          targetIsFile = false
        }
        if (!targetIsFile) {
          return {
            ok: false,
            filePath: resolvedTarget,
            summary: 'Target directory has no README.md',
            issues: [`Directory "${resolvedTarget}" has no README.md; create README.md or pass a specific .md file path.`],
            warnings: [],
          }
        }
        const markdown = readFileSync(resolvedTarget, 'utf8')
        const issues: string[] = []
        const warnings: string[] = []
        let checkedFigures = 0
        let recomputedFigures = 0

        // Relative-link & label-consistency gate (BUG-100/102): broken links and
        // `NN-` label/target mismatches FAIL — both actively mislead the reader.
        const fileDir = dirname(targetFile)
        const linkCheck = checkRelativeLinks(markdown, fileDir)
        for (const p of linkCheck.problems) {
          issues.push(p.reason === 'missing'
            ? `broken relative link "${p.target}" (L${p.line}): file does not exist`
            : `label mismatch (L${p.line}): "${p.label}" points at "${p.target}" — the label's number disagrees with the target file's number`)
        }
        // Sequence continuity (BUG-102): gaps WARN; legitimate merges must be recorded in the README.
        const seqCheck = checkSequenceContinuity(readdirSync(fileDir))
        if (seqCheck.missing.length > 0) {
          warnings.push(`numbering gap: missing ${seqCheck.missing.join(', ')} — if files were merged, record the merge in the directory README`)
        }

        // Arithmetic gate (when figures or totals are supplied, BUG-191)
        const figList: readonly Figure[] = (figures ?? []).map(f => ({ label: f.label, value: f.value, script: f.script }))
        const totList: readonly FigureTotal[] = (totals ?? []).map(t => ({
          label: t.label,
          over: [...t.over],
          value: t.value,
          script: t.script,
        }))
        if (figList.length > 0 || totList.length > 0) {
          const canonicalFileDir = resolveCanonicalSync(fileDir, '/')
          const arith = checkArithmetic(figList, totList, {
            // BUG-115/134/139: the named file must be a real file INSIDE the deliverable directory —
            // an absolute path, a `..` escape or a bare directory name is not a shipped script.
            scriptExists: (scriptPath) => {
              if (isAbsolute(scriptPath)) return false
              const resolved = resolveCanonicalSync(scriptPath, canonicalFileDir)
              if (!isInsideDir(resolved, canonicalFileDir)) return false
              try {
                const st = lstatSync(resolved)
                return !st.isSymbolicLink() && st.isFile()
              } catch {
                return false
              }
            },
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
          // BUG-115/116/191: always cross-check declared numbers even if `figures` was empty and
          // `checkArithmetic` returned `corrupt`, so a `totals`-only call never skips body check.
          const declared = [
            ...figList.map(f => ({ label: f.label, value: f.value, kind: 'figure' as const })),
            ...totList.map(t => ({ label: t.label, value: t.value, kind: 'total' as const })),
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
        if (check_memo_structure === true) {
          const memo = checkDecisionMemo(markdown)
          if (memo.kind !== 'ok') {
            issues.push(`memo structure failed: ${memo.kind === 'corrupt' ? memo.reason : memo.kind}`)
          } else {
            const found = new Set(memo.value.sectionsFound)
            for (const required of MEMO_SECTIONS) {
              // BUG-117: the message names the accepted bilingual headings and what was actually seen.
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
        const guardCtx = host.buildHardGuardContext(agent)
        const safeCitations = citations.filter((c) => {
          const target = c.target.trim()
          if (/^https?:/iu.test(target)) return true
          const loc = parseCitationLocator(target)
          if (/^[a-z][a-z0-9+.-]*:/iu.test(loc.filePath)) return true
          const absCited = isAbsolute(loc.filePath) ? loc.filePath : join(baseWorkspace, loc.filePath)
          const denied = checkHardGuardSync(guardCtx, 'read', { file_path: absCited })
          if (denied !== undefined) {
            issues.push(`citation "${c.target}" refused by hard guard: ${denied}`)
            return false
          }
          const canonicalCited = resolveCanonicalSync(absCited, baseWorkspace)
          if (host.isConfidentialReadTarget(canonicalCited, cwd, seat.id)) {
            host.taint.markConfidential(sid, c.target)
            if (host.getSubagentSeatBinding(sid) === undefined) {
              for (const ancestor of host.parentChainOf(sid)) {
                host.taint.markConfidential(ancestor, `subagent:${c.target}`)
              }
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
        if (source_fingerprints !== undefined && source_fingerprints.length > 0) {
          const snaps: SourceFingerprint[] = source_fingerprints.map(s => ({
            path: s.path,
            mtimeMs: s.mtimeMs,
            sha256: s.sha256,
          }))
          const fresh = checkSourceFreshness(baseWorkspace, snaps)
          for (const entry of fresh.entries) {
            if (entry.status !== 'fresh') {
              issues.push(`stale evidence source "${entry.path}": ${entry.status}`)
            }
          }
        }

        // BUG-115: never imply a recomputation that did not happen.
        const arithmeticNote = checkedFigures > 0
          ? `figures=${String(checkedFigures)} (${String(recomputedFigures)} recomputed from expressions)`
          : 'no arithmetic figures declared — numbers were NOT recomputed'
        const summary = issues.length === 0
          ? `${arithmeticNote}, citations=${String(citations.length)} verified, 0 issues${warnings.length > 0 ? `, ${String(warnings.length)} warning(s)` : ''}.`
          : `${String(issues.length)} issue(s) found across arithmetic/citations/structure/freshness/links.`
        const dirtySource = issues.some(i => i.startsWith('stale evidence source'))
        recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
          tool: 'verify_deliverable',
          pass: issues.length === 0,
          seatId: seat.id,
          errorsCount: issues.length,
          dirtySource,
          summary: summary.slice(0, 160),
        }, { logger: log })
        if (issues.length > 0) {
          log.warn(`verify_deliverable failed seat=${seat.id} issues=${issues.length}: ${issues[0] ?? ''}`)
        }
        return { ok: issues.length === 0, filePath: targetFile, summary, issues, warnings }
      },
    })))

    // 3. `cabinet_calc` — `cabinet-sealed` ONLY (zero-network deterministic VM sandbox)
    if (seat.preset === 'cabinet-sealed') {
      disposers.push(agent.ctx.tools.register(defineTool({
        name: 'cabinet_calc',
        description: 'Execute deterministic offline JavaScript calculations in a network-free VM sandbox. Exposes readText(path), readCsv(path), round(n, digits), sum(arr), and mean(arr) fenced to the clean desk and authorized directories.',
        parameters: {
          code: { type: 'string', required: true, description: 'JavaScript function body returning a JSON-serializable calculation result.' },
          timeout_ms: { type: 'integer', description: 'Optional timeout in milliseconds (100..10000, default 2000).' },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              resultJson: { type: 'string', required: true },
              filesRead: { type: 'array', required: true, items: { type: 'string' } },
              error: { type: 'string' },
            },
          },
          render: (_args, value) => [{
            type: 'text',
            text: value.ok
              ? `CALC RESULT:\n${value.resultJson}`
              : `CALC ERROR: ${value.error ?? 'unknown error'}`,
          }],
        },
        isConcurrencySafe: () => true,
        execute: async ({ code, timeout_ms }) => {
          const roots = [
            host.deskDir,
            join(host.dataDir, 'advisors', seat.id),
            join(host.dataDir, 'shared'),
            join(host.dataDir, 'USER.md'),
            ...seat.authorizedDirs.map(d => d.path),
          ]
          const res = runOfflineCalc(code, roots, cwd, {
            ...(timeout_ms !== undefined ? { timeoutMs: timeout_ms } : {}),
            dshHome: host.dshHome,
            userHome: host.userHome,
            dataDir: host.dataDir,
            allowConfidential: seat.clearance === 'confidential',
          })
          recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
            tool: 'cabinet_calc',
            pass: res.ok,
            seatId: seat.id,
            ...(res.error !== undefined ? { summary: res.error.slice(0, 160) } : {}),
          }, { logger: log })
          if (!res.ok) {
            log.warn(`cabinet_calc failed seat=${seat.id}: ${res.error ?? 'unknown error'}`)
          }
          return {
            ok: res.ok,
            resultJson: res.ok ? JSON.stringify(res.result, null, 2) : 'null',
            filesRead: [...res.filesRead],
            ...(res.error !== undefined ? { error: res.error } : {}),
          }
        },
      })))
    }

    // 4. `session_recall` — `cabinet-general` ONLY (backed by built-in dsh-base `ctx.sessionQuery`, Phase 0 Contract #1)
    if (seat.preset === 'cabinet-general') {
      disposers.push(agent.ctx.tools.register(defineTool({
        name: 'session_recall',
        description: 'Search historical sessions using the built-in DSH full-text sessionQuery engine. Excerpts from external-tier sessions are framed as untrusted data.',
        parameters: {
          query: { type: 'string', required: true, description: 'Plain-text search query (treated strictly as data).' },
          limit: { type: 'integer', description: 'Maximum matching sessions to return (1..20, default 5).' },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              hitCount: { type: 'integer', required: true },
              text: { type: 'string', required: true },
            },
          },
          render: (_args, value) => [{ type: 'text', text: value.text }],
        },
        isConcurrencySafe: () => true,
        execute: async ({ query, limit }, exec) => {
          const engine = ctx.get('sessionQuery')
          if (engine === undefined) {
            return { ok: false, hitCount: 0, text: 'sessionQuery service is unavailable in this composition.' }
          }
          const page = await engine.searchSessions(
            { query, limit: Math.min(Math.max(limit ?? 5, 1), 20) },
            { signal: exec.signal },
          )
          if (page.items.length === 0) {
            return { ok: true, hitCount: 0, text: `No historical sessions matched "${query}".` }
          }
          let touchedExternal = false
          let touchedSealed = false
          const formatted = page.items.map((hit) => {
            const hitSid = String(hit.header.id)
            const rawPreset = hit.header.agentPreset
            const preset = rawPreset === undefined || rawPreset === '' ? 'unknown' : rawPreset
            const hitTaint = host.taint.effective(hitSid, host.parentChainOf(hitSid))
            const isExternal = preset === 'cabinet-external' || hitTaint.untrustedInput
            if (isExternal) touchedExternal = true
            // BUG-144(c) + BUG-204: a `cabinet-sealed` hit or any runtime-tainted session (e.g. a
            // `cabinet-general` session that read confidential files or untrusted web output) must
            // propagate taint into the recalling session so recall never launders taint.
            if (preset === 'cabinet-sealed' || preset === 'unknown' || hitTaint.confidentialRead) {
              touchedSealed = true
            }
            const excerpt = hit.bestMatch.snippet.trim()
            const body = isExternal
              ? wrapUntrustedExternalContent(`session:${hit.header.id}`, excerpt)
              : excerpt
            return `- session=${hit.header.id} (preset=${preset}, seq=${hit.bestMatch.seq}):\n  ${body}`
          })
          if (touchedExternal) {
            host.taint.markUntrusted(sid, 'session_recall:external-session')
            if (host.getSubagentSeatBinding(sid) === undefined) {
              for (const ancestor of host.parentChainOf(sid)) {
                host.taint.markUntrusted(ancestor, 'session_recall:external-session')
              }
            }
          }
          if (touchedSealed) {
            host.taint.markConfidential(sid, 'session_recall:sealed-session')
            // A delegated child can call `session_recall` too (it inherits the general-tier tool
            // surface), so the recall must reach its caller or the parent could launder it.
            // V5 spawned specialist subagents propagate taint exclusively on dispatch settlement.
            if (host.getSubagentSeatBinding(sid) === undefined) {
              for (const ancestor of host.parentChainOf(sid)) {
                host.taint.markConfidential(ancestor, 'session_recall:sealed-session')
              }
            }
          }
          return {
            ok: true,
            hitCount: page.items.length,
            text: formatted.join('\n'),
          }
        },
      })))
    }
  }

  for (const agent of ctx.agents.list()) bindAgent(agent)
  ctx.on('agent/created', ({ agent }) => { bindAgent(agent) })
  ctx.on('agent/disposed', ({ agent }) => { agentDisposers.delete(String(agent.id)) })
  ctx.effect(() => () => {
    for (const list of agentDisposers.values()) {
      for (const dispose of list) dispose()
    }
    agentDisposers.clear()
  }, 'cabinet-host.verifyTools')
}
