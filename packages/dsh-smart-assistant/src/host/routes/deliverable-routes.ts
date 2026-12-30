/**
 * Deliverable bundle indexing, verification trust assessment, and cited-source routes
 * (`/api/cabinet.deliverable`, `/api/cabinet.source`).
 *
 * @module dsh-smart-assistant/host/routes/deliverable-routes
 */
import { extname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { asRelativePath, openExistingBoundaryOrAbsent, readValueOrUndefined } from '../../core/safety/index.ts'
import { resolveCanonicalSync } from '../../core/ifc/index.ts'
import { DELIVERABLES_ROOT, assessSeatVerification, checkArithmetic, formatVerifiedNumber, isBinaryDocumentExtension, parseCitationLocator, readCitedSource, readDeliverableBundle, readDeliverableFile, readDeliverableFileExact } from '../../core/verify/index.ts'
import type { DeclaredNumber, VerificationTrust } from '../../core/verify/index.ts'
import type { DispatchRecord, Figure, FigureTotal, MatterRecord, SeatSpec } from '../../core/types.ts'
import { isReliableMatterDispatchDir, type CabinetDeliverableAttribution } from '../../shared/cabinet-api.ts'
import type { DeliverableGetResponse, SourceGetResponse } from '../../shared/cabinet-routes-contract.ts'
import {
  getDeliverableProvenanceSignature,
  getVerificationReceiptSourceSignature,
  getVerificationReceiptsSignature,
  inspectHostVerificationReceipt,
  isSafeRegularFileInDir,
  readHostDeliverableProvenance,
  readHostVerificationReceiptMeta,
} from '../host-fs-gateway.ts'
import { cabinetLogger } from '../observability.ts'
import type { CabinetRosterService } from '../roster-bridge.ts'
import type { CabinetHostService } from '../service.ts'
import { errorMessage, typedJsonRes } from './shared.ts'

export interface DeliverableVerifyRow {
  readonly label: string
  readonly value: string
  readonly ok?: boolean
}

function countFactBullets(markdown: string): number {
  let inFacts = false
  let count = 0
  for (const raw of markdown.split('\n')) {
    const line = raw.trim()
    if (/^#{1,4}\s+/u.test(line)) {
      const h = line.replace(/^#{1,4}\s+/u, '').toLowerCase()
      inFacts = h.includes('事实') || h.includes('fact')
      continue
    }
    if (inFacts && /^(?:[-*+]|\d+\.)\s+/u.test(line)) count += 1
  }
  return count
}

export interface DeliverableAttributionFallback {
  readonly dispatches?: readonly DispatchRecord[]
  readonly matters?: readonly MatterRecord[]
}

interface ListedDeliverable extends CabinetDeliverableAttribution {
  readonly dir: string
  readonly title: string
  readonly files: readonly string[]
  readonly defaultFile?: string
  readonly updatedAt: string
  readonly verified: boolean
  readonly verificationTrust?: VerificationTrust
  readonly factCount: number
}
interface BundleCacheEntry {
  mtimeMs: number
  fileSig: string
  receiptsSig: string
  sourceSig: string
  provenanceSig: string
  fallbackSig: string
  seatsSig: string
  item: ListedDeliverable
}
const bundleCache = new Map<string, BundleCacheEntry>()

function uniquePush(target: string[], value: string | undefined): void {
  const clean = value?.trim()
  if (clean && !target.includes(clean)) target.push(clean)
}

function resolveDeliverableAttribution(
  dataDir: string,
  dir: string,
  seats: readonly SeatSpec[],
  verify: {
    readonly authorSeatId?: string
    readonly authorLabel?: string
    readonly verifierSeatId?: string
    readonly explicitAuthor?: boolean
    readonly trust: VerificationTrust
    readonly receiptStale?: boolean
  } | undefined,
  fallback?: DeliverableAttributionFallback,
  activeFileName?: string,
): CabinetDeliverableAttribution {
  const prov = readHostDeliverableProvenance(dataDir, dir)
  const receiptMeta = readHostVerificationReceiptMeta(dataDir, dir, activeFileName)
  const matters = fallback?.matters ?? []
  const mattersById = new Map(matters.map(m => [m.matterId, m]))
  const reliableDispatches = (fallback?.dispatches ?? []).filter(d =>
    d.deliverableDir === dir
    && d.status !== 'error'
    && isReliableMatterDispatchDir(dir, d, d.matterId !== undefined ? mattersById.get(d.matterId) : undefined))
  const dispatchSeatIds: string[] = []
  for (const d of reliableDispatches) uniquePush(dispatchSeatIds, d.toSeatId)

  const matchSeat = (id?: string, label?: string): SeatSpec | undefined =>
    (id ? seats.find(s => s.id === id) : undefined) ?? (label ? seats.find(s => s.displayName === label) : undefined)
  const explicitVerifyId = verify?.explicitAuthor === true
    ? (matchSeat(verify.authorSeatId, verify.authorLabel)?.id ?? verify.authorSeatId)
    : undefined
  const authorSeatId = prov?.creatorSeatId
    ?? explicitVerifyId
    ?? dispatchSeatIds[0]
    ?? (matchSeat(verify?.authorSeatId, verify?.authorLabel)?.id ?? verify?.authorSeatId)
    ?? receiptMeta?.seatId
  const authorLabel = (verify?.explicitAuthor === true && authorSeatId === verify.authorSeatId ? verify.authorLabel : undefined)
    ?? (authorSeatId ? seats.find(s => s.id === authorSeatId)?.displayName : undefined)
    ?? (authorSeatId === verify?.authorSeatId ? verify?.authorLabel : undefined)

  // `readHostVerificationReceiptMeta` already filters to the active file (when one is shown);
  // any remaining historical receipt that failed validation marks the bundle stale.
  const receiptStale = verify?.receiptStale === true
    || (verify?.trust !== 'host-recomputed' && receiptMeta !== undefined)
  const verifierSeatId = verify?.trust === 'host-recomputed'
    ? verify.verifierSeatId
    : receiptStale
      ? receiptMeta?.seatId
      : activeFileName === undefined
        ? prov?.verifierSeatIds.at(-1)
        : undefined
  const verifierLabel = verifierSeatId ? seats.find(s => s.id === verifierSeatId)?.displayName : undefined

  const contributorSeatIds: string[] = []
  uniquePush(contributorSeatIds, authorSeatId)
  for (const id of prov?.contributorSeatIds ?? []) uniquePush(contributorSeatIds, id)
  for (const id of dispatchSeatIds) uniquePush(contributorSeatIds, id)
  for (const id of prov?.verifierSeatIds ?? []) uniquePush(contributorSeatIds, id)
  uniquePush(contributorSeatIds, verifierSeatId)
  const contributorLabels = contributorSeatIds.map(id => seats.find(s => s.id === id)?.displayName ?? id)

  const sourceSessionIds = prov?.sourceSessionIds ?? []
  const matterIds: string[] = []
  for (const id of prov?.matterIds ?? []) uniquePush(matterIds, id)
  for (const m of matters) {
    if (m.deliverableDirs.includes(dir)) uniquePush(matterIds, m.matterId)
  }

  return {
    ...(authorSeatId ? { authorSeatId } : {}),
    ...(authorLabel ? { authorLabel } : {}),
    ...(contributorSeatIds.length > 0 ? { contributorSeatIds, contributorLabels } : {}),
    ...(verifierSeatId ? { verifierSeatId } : {}),
    ...(verifierLabel ? { verifierLabel } : {}),
    ...(receiptStale ? { receiptStale: true } : {}),
    ...(sourceSessionIds.length > 0 ? { sourceSessionIds } : {}),
    ...(matterIds.length > 0 ? { matterIds } : {}),
  }
}

/**
 * BUG-796: the bundle view's `primaryContent` is a bounded preview (262,144 chars). The host
 * receipt's SHA-256 and the declared-number assessment need the full text, so read the primary
 * file again without the preview cap. Binary documents keep their extracted preview text.
 */
function readFullBundleText(deskDir: string, dir: string, fileName: string, fallback: string): string {
  if (isBinaryDocumentExtension(extname(fileName).toLowerCase())) return fallback
  const full = readDeliverableFileExact(deskDir, dir, fileName)
  return full.ok ? full.content : fallback
}

const APPENDIX_NAME_RE = /^(?:\d+[-_])?(?:appendix|notes?|supplement|annex)(?:\b|[-_.])/iu

function resolveDefaultDeliverableFile(
  dataDir: string,
  deskDir: string,
  dirRel: string,
  bundle: Extract<ReturnType<typeof readDeliverableBundle>, { readonly ok: true }>,
  fullPrimaryText: string,
  fullReadmeContent: string | undefined,
): string {
  const receiptFile = readHostVerificationReceiptMeta(dataDir, dirRel)?.fileName
  if (receiptFile !== undefined && bundle.files.includes(receiptFile)) {
    return receiptFile
  }
  const mdTrust = (fileName: string, text: string | undefined): VerificationTrust | undefined => {
    if (text === undefined) return undefined
    return parseDeliverableVerification(dataDir, deskDir, dirRel, bundle.files, text, undefined, fileName)?.trust
  }
  if (mdTrust(bundle.primaryFile, fullPrimaryText) === 'host-recomputed') {
    return bundle.primaryFile
  }
  if (bundle.files.includes('README.md') && bundle.primaryFile !== 'README.md') {
    if (mdTrust('README.md', fullReadmeContent) === 'host-recomputed') return 'README.md'
  }
  for (const candidate of bundle.files) {
    if (candidate === bundle.primaryFile || candidate === 'README.md' || !candidate.toLowerCase().endsWith('.md')) continue
    const candText = readFullBundleText(deskDir, dirRel, candidate, '')
    if (candText !== '' && mdTrust(candidate, candText) === 'host-recomputed') return candidate
  }
  if (bundle.files.includes('README.md') && bundle.primaryFile !== 'README.md' && APPENDIX_NAME_RE.test(bundle.primaryFile)) {
    return 'README.md'
  }
  return bundle.primaryFile
}

export function listDeliverableBundles(
  dataDir: string,
  deskDir: string,
  seats: readonly SeatSpec[],
  ctx?: Context,
  fallback?: DeliverableAttributionFallback,
): readonly ListedDeliverable[] {
  const root = join(deskDir, DELIVERABLES_ROOT)
  const dataDirKey = resolveCanonicalSync(dataDir, '/')
  const receiptsSig = getVerificationReceiptsSignature(dataDir)
  const provenanceSig = getDeliverableProvenanceSignature(dataDir)
  const fallbackSig = fallback === undefined
    ? ''
    : [
      ...(fallback.dispatches ?? [])
        .filter(d => d.deliverableDir !== undefined)
        .map(d => `${d.dispatchId}:${d.toSeatId}:${d.status}:${d.matterId ?? ''}:${d.deliverableDir}`),
      ';',
      ...(fallback.matters ?? []).map(m => `${m.matterId}:${m.createdAt}:${m.deliverableDirs.join(',')}`),
    ].join('|')
  const seatsSig = seats.map(s => `${s.id}:${s.displayName}`).join('|')
  const items: (ListedDeliverable & { readonly mtimeMs: number })[] = []
  try {
    const deskBoundary = readValueOrUndefined(openExistingBoundaryOrAbsent(deskDir, 'desk directory'))
    if (deskBoundary === undefined) return []
    const rootRel = asRelativePath(DELIVERABLES_ROOT)
    if (rootRel.kind !== 'ok') throw new Error(rootRel.reason)
    const rootEntries = readValueOrUndefined(deskBoundary.listEntries(rootRel.value))
    if (rootEntries === undefined) return []
    for (const entry of rootEntries) {
      if (entry.kind !== 'directory' || entry.name.startsWith('.')) continue
      const dirRel = `${DELIVERABLES_ROOT}/${entry.name}`
      const full = join(root, entry.name)
      const cacheKey = `${dataDirKey}\0${full}`
      const mtimeMs = entry.mtimeMs
      const sourceSig = getVerificationReceiptSourceSignature(dataDir, deskDir, dirRel)
      const cached = bundleCache.get(cacheKey)
      const sigOf = (files: readonly string[]): string => files.map((f) => {
        const fileRel = asRelativePath(`${dirRel}/${f}`)
        if (fileRel.kind !== 'ok') return `${f}:missing`
        const fileStat = deskBoundary.statRegularFile(fileRel.value)
        return fileStat.kind === 'ok' ? `${f}:${fileStat.value.mtimeMs}` : `${f}:missing`
      }).join('|')
      if (
        cached !== undefined
        && cached.mtimeMs === mtimeMs
        && cached.fileSig === sigOf(cached.item.files)
        && cached.receiptsSig === receiptsSig
        && cached.sourceSig === sourceSig
        && cached.provenanceSig === provenanceSig
        && cached.fallbackSig === fallbackSig
        && cached.seatsSig === seatsSig
      ) {
        items.push({ ...cached.item, mtimeMs })
        continue
      }
      let bundle = readDeliverableBundle(deskDir, dirRel)
      if (!bundle.ok) continue
      let fullPrimaryText = readFullBundleText(deskDir, dirRel, bundle.primaryFile, bundle.primaryContent || bundle.readmeContent || '')
      const fullReadmeContent = bundle.readmeContent === undefined
        ? undefined
        : readFullBundleText(deskDir, dirRel, 'README.md', bundle.readmeContent)
      const preferredFile = resolveDefaultDeliverableFile(dataDir, deskDir, dirRel, bundle, fullPrimaryText, fullReadmeContent)
      if (preferredFile !== bundle.primaryFile) {
        const reloaded = readDeliverableBundle(deskDir, dirRel, preferredFile)
        if (reloaded.ok) {
          bundle = reloaded
          fullPrimaryText = readFullBundleText(deskDir, dirRel, bundle.primaryFile, bundle.primaryContent || bundle.readmeContent || '')
        }
      }
      const heading = /^#\s+(.+)$/mu.exec(bundle.primaryContent)?.[1]?.trim()
      // Bundle list view represents the bundle as a whole (do not filter out a README.md receipt when
      // another markdown appendix sits alphabetically ahead of it).
      const verify = parseDeliverableVerification(
        dataDir,
        deskDir,
        dirRel,
        bundle.files,
        fullPrimaryText,
        fullReadmeContent,
      )
      const attribution = resolveDeliverableAttribution(dataDir, dirRel, seats, verify, fallback)
      const item: ListedDeliverable = {
        dir: dirRel,
        title: heading ?? entry.name,
        files: bundle.files,
        defaultFile: preferredFile,
        updatedAt: new Date(mtimeMs).toISOString(),
        verified: verify?.trust === 'host-recomputed',
        ...(verify !== undefined ? { verificationTrust: verify.trust } : {}),
        factCount: countFactBullets(bundle.primaryContent || bundle.readmeContent || ''),
        ...attribution,
      }
      bundleCache.set(cacheKey, { mtimeMs, fileSig: sigOf(item.files), receiptsSig, sourceSig, provenanceSig, fallbackSig, seatsSig, item })
      items.push({ ...item, mtimeMs })
      if (bundleCache.size > 500) bundleCache.clear()
    }
  } catch (err) {
    cabinetLogger(ctx, 'routes').warn(`failed to list deliverables under ${root}: ${errorMessage(err)}`)
    return []
  }
  return items.sort((a, b) => b.mtimeMs - a.mtimeMs).map(({ mtimeMs: _m, ...rest }) => rest)
}

export function parseDeliverableVerification(
  dataDir: string,
  deskDir: string,
  dir: string,
  files: readonly string[],
  documentText: string,
  readmeContent?: string,
  activeFileName?: string,
): {
  readonly header?: string
  readonly rows: readonly DeliverableVerifyRow[]
  readonly authorSeatId?: string
  readonly authorLabel?: string
  readonly verifierSeatId?: string
  readonly explicitAuthor?: boolean
  /** BUG-116: only `host-recomputed` may be presented as「已机械复核」. */
  readonly trust: VerificationTrust
  readonly trustReason?: string
  /** F4=A: a historical host receipt for this file no longer matches the body/sources. */
  readonly receiptStale?: boolean
} | undefined {
  const verifyFile = files.find(f => /^verif(?:y|ication)\.json$/iu.test(f))
  const candidates = readmeContent !== undefined && readmeContent !== documentText ? [documentText, readmeContent] : [documentText]
  const inspection = inspectHostVerificationReceipt(dataDir, dir, candidates, (fileName) => {
    const f = readDeliverableFileExact(deskDir, dir, fileName)
    return f.ok ? f.content : undefined
  }, activeFileName, deskDir)
  const hostReceipt = inspection.receipt
  // F4=A single trust source: only an intact host `verify_deliverable` receipt may grant
  // `host-recomputed`; a seat-written `verification.json` is always `seat-declared`.
  if (hostReceipt !== undefined) {
    let authorSeatId: string | undefined
    let authorLabel: string | undefined
    if (verifyFile !== undefined) {
      const metaRaw = readDeliverableFile(deskDir, dir, verifyFile)
      if (metaRaw.ok) {
        try {
          const parsedMeta = JSON.parse(metaRaw.content) as Record<string, unknown> | null
          if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
            if (typeof parsedMeta.authorSeatId === 'string' && parsedMeta.authorSeatId.trim() !== '') authorSeatId = parsedMeta.authorSeatId.trim()
            else if (typeof parsedMeta.seatId === 'string' && parsedMeta.seatId.trim() !== '') authorSeatId = parsedMeta.seatId.trim()
            if (typeof parsedMeta.authorLabel === 'string' && parsedMeta.authorLabel.trim() !== '') authorLabel = parsedMeta.authorLabel.trim()
            else if (typeof parsedMeta.author === 'string' && parsedMeta.author.trim() !== '') authorLabel = parsedMeta.author.trim()
          }
        } catch { /* metadata optional when host receipt is intact */ }
      }
    }
    return {
      header: hostReceipt.header,
      rows: hostReceipt.rows,
      authorSeatId: authorSeatId ?? hostReceipt.seatId,
      verifierSeatId: hostReceipt.seatId,
      ...(authorSeatId !== undefined || authorLabel !== undefined ? { explicitAuthor: true } : {}),
      ...(authorLabel === undefined ? {} : { authorLabel }),
      trust: 'host-recomputed',
    }
  }
  const staleReason = inspection.stale ? (inspection.staleReason ?? '正文已变动，原宿主核验回执已失效') : undefined
  if (verifyFile === undefined) {
    if (staleReason === undefined) return undefined
    // Historical host receipt exists for this file but the body (or a referenced source) drifted:
    // fail closed with an explicit seat-declared row instead of silently dropping the warning.
    return { rows: [], trust: 'seat-declared', trustReason: staleReason, receiptStale: true }
  }
  const bundleDir = resolveCanonicalSync(join(deskDir, dir), '/')
  const staleFields = staleReason === undefined ? {} : { receiptStale: true as const, trustReason: staleReason }
  if (!isSafeRegularFileInDir(bundleDir, verifyFile)) {
    return {
      rows: [],
      trust: 'seat-declared',
      ...(staleReason !== undefined
        ? staleFields
        : { trustReason: `${verifyFile} 为软链或非普通文件，拒绝机械核验（已降级为席位自报）` }),
    }
  }
  const raw = readDeliverableFile(deskDir, dir, verifyFile)
  if (!raw.ok) return staleReason === undefined ? undefined : { rows: [], trust: 'seat-declared', ...staleFields }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.content)
  } catch {
    return {
      rows: [],
      trust: 'seat-declared',
      ...(staleReason !== undefined
        ? staleFields
        : { trustReason: `${verifyFile} JSON 损坏或被截断，无法机械核验（已降级为席位自报）` }),
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      rows: [],
      trust: 'seat-declared',
      ...(staleReason !== undefined
        ? staleFields
        : { trustReason: `${verifyFile} 结构非法（非 JSON 对象），已降级为席位自报` }),
    }
  }
  const rec = parsed as Record<string, unknown>
  if (rec.checks !== undefined && !Array.isArray(rec.checks)) {
    return {
      rows: [],
      trust: 'seat-declared',
      ...(staleReason !== undefined
        ? staleFields
        : { trustReason: `${verifyFile} checks 字段格式非法，已降级为席位自报` }),
    }
  }
  const header = typeof rec.summary === 'string' && rec.summary.trim() !== '' ? rec.summary.trim() : undefined
  const authorSeatId = typeof rec.authorSeatId === 'string' && rec.authorSeatId.trim() !== ''
    ? rec.authorSeatId.trim()
    : (typeof rec.seatId === 'string' && rec.seatId.trim() !== '' ? rec.seatId.trim() : undefined)
  const authorLabel = typeof rec.authorLabel === 'string' && rec.authorLabel.trim() !== ''
    ? rec.authorLabel.trim()
    : (typeof rec.author === 'string' && rec.author.trim() !== '' ? rec.author.trim() : undefined)
  const internalRows: Array<{ readonly label: string; readonly value: string; readonly source: 'check' | 'figure' | 'total' }> = []
  const malformedProblems: string[] = []
  let hasFailedCheck = false
  if (Array.isArray(rec.checks)) {
    for (const item of rec.checks) {
      if (item === null || typeof item !== 'object') {
        malformedProblems.push(`${verifyFile} checks 包含非法条目，已降级为席位自报`)
        continue
      }
      const c = item as Record<string, unknown>
      const lbl = typeof c.label === 'string' ? c.label : (typeof c.claim === 'string' ? c.claim : (typeof c.id === 'string' ? c.id : undefined))
      const rawVal = c.value ?? c.result
      const valStr = typeof rawVal === 'string' || typeof rawVal === 'number' || typeof rawVal === 'boolean'
        ? String(rawVal)
        : (Array.isArray(rawVal) ? rawVal.join(', ') : undefined)
      const okFlag = typeof c.ok === 'boolean' ? c.ok : (typeof c.pass === 'boolean' ? c.pass : undefined)
      if (okFlag === false) hasFailedCheck = true
      if (lbl !== undefined && valStr !== undefined) {
        internalRows.push({ label: lbl, value: valStr, source: 'check' })
      }
    }
  }
  const arith = (rec.arithmetic !== null && typeof rec.arithmetic === 'object' ? rec.arithmetic : rec) as Record<string, unknown>
  const figures: Figure[] = []
  const totals: FigureTotal[] = []
  if (arith.totals !== undefined && !Array.isArray(arith.totals)) {
    malformedProblems.push(`${verifyFile} totals 字段格式非法，已降级为席位自报`)
  } else if (Array.isArray(arith.totals)) {
    for (const t of arith.totals) {
      if (t === null || typeof t !== 'object') {
        malformedProblems.push(`${verifyFile} totals 包含非法条目，已降级为席位自报`)
        continue
      }
      const label = (t as { label?: unknown }).label, value = (t as { value?: unknown }).value
      if (typeof label !== 'string' || label.trim() === '' || typeof value !== 'number' || !Number.isFinite(value)) {
        malformedProblems.push(`${verifyFile} totals 包含非数字或空标签条目，已降级为席位自报`)
        continue
      }
      const over = Array.isArray((t as { over?: unknown }).over) ? ((t as { over: unknown[] }).over).filter((x): x is string => typeof x === 'string') : []
      const script = typeof (t as { script?: unknown }).script === 'string' ? (t as { script: string }).script : ''
      totals.push({ label, value, over, script })
    }
  }
  if (arith.figures !== undefined && !Array.isArray(arith.figures)) {
    malformedProblems.push(`${verifyFile} figures 字段格式非法，已降级为席位自报`)
  } else if (Array.isArray(arith.figures)) {
    for (const f of arith.figures) {
      if (f === null || typeof f !== 'object') {
        malformedProblems.push(`${verifyFile} figures 包含非法条目，已降级为席位自报`)
        continue
      }
      const label = (f as { label?: unknown }).label, value = (f as { value?: unknown }).value
      if (typeof label !== 'string' || label.trim() === '' || typeof value !== 'number' || !Number.isFinite(value)) {
        malformedProblems.push(`${verifyFile} figures 包含非数字或空标签条目，已降级为席位自报`)
        continue
      }
      const script = typeof (f as { script?: unknown }).script === 'string' ? (f as { script: string }).script : ''
      figures.push({ label, value, script })
    }
  }
  // BUG-135: a `verification.json` is a CLAIM. Recompute its arithmetic here, inside the bundle
  // directory, instead of trusting the seat's self-reported ticks.
  const arithmetic = figures.length > 0 || totals.length > 0
    ? checkArithmetic(figures, totals, {
      scriptExists: scriptPath => isSafeRegularFileInDir(bundleDir, scriptPath),
    })
    : undefined
  const totalDeclaredArithmetic = figures.length + totals.length
  const arithmeticProblems = arithmetic === undefined
    ? []
    : arithmetic.kind === 'ok'
      ? [
        ...arithmetic.value.problems.map(problem => `算术复核未通过「${problem.label}」（${problem.reason}）：${problem.detail}`),
        ...(totalDeclaredArithmetic > 0 && arithmetic.value.recomputed < totalDeclaredArithmetic && arithmetic.value.problems.length === 0
          ? ['核验包含未在宿主执行的外包脚本（仅校验存在性，未机械复算），降级为「席位自报」']
          : []),
      ]
      : [arithmetic.kind === 'corrupt' ? `算术复核无法执行：${arithmetic.reason}` : `算术复核结论：${arithmetic.kind}`]
  for (const entry of totals) internalRows.push({ label: entry.label, value: formatVerifiedNumber(entry.value), source: 'total' })
  for (const entry of figures) internalRows.push({ label: entry.label, value: formatVerifiedNumber(entry.value), source: 'figure' })
  if (internalRows.length === 0 && malformedProblems.length === 0) {
    return staleReason === undefined ? undefined : { rows: [], trust: 'seat-declared', ...staleFields }
  }
  // BUG-116/135/367: the host re-derives what it can; seat-written `checks[]` never earn `ok: true`
  // even when sharing a label with a verified figure, `rec.summary` never overrides host header, and
  // failed checks or malformed arithmetic entries downgrade the bundle to「席位自报」.
  const declared: DeclaredNumber[] = [
    ...figures.map(entry => ({ label: entry.label, value: entry.value, kind: 'figure' as const })),
    ...totals.map(entry => ({ label: entry.label, value: entry.value, kind: 'total' as const })),
  ]
  const declaredTotalProblems = [
    ...malformedProblems,
    ...(hasFailedCheck ? [`${verifyFile} checks 包含未通过项，已降级为席位自报`] : []),
    ...arithmeticProblems,
  ]
  const assessment = assessSeatVerification({ documentText, declared, declaredTotalProblems })
  // F4=A: a self-written verification.json is a CLAIM for row display + author metadata only.
  // The host may still recompute arithmetic to explain why a claim is weak, but only an intact
  // host receipt (checked above) can award `host-recomputed`; this path is always `seat-declared`.
  const honouredRows: DeliverableVerifyRow[] = internalRows.map(row => ({ label: row.label, value: row.value }))
  const downgradeReason = staleReason
    ?? assessment.downgradeReason
    ?? '仅宿主 verify_deliverable 回执可授予「宿主复算」绿标；verification.json 为席位自报材料'
  return {
    ...(header === undefined ? {} : { header }),
    rows: honouredRows,
    ...(authorSeatId === undefined ? {} : { authorSeatId, explicitAuthor: true }),
    ...(authorLabel === undefined ? {} : { authorLabel }),
    trust: 'seat-declared',
    trustReason: downgradeReason,
    ...(staleReason === undefined ? {} : { receiptStale: true }),
  }
}

export function handleDeliverable(
  host: CabinetHostService,
  request: Request,
  roster?: Pick<CabinetRosterService, 'getDispatches'>,
): Response {
  const sp = new URL(request.url).searchParams
  const dir = sp.get('dir') ?? ''
  const reqFile = sp.get('file')?.trim() || undefined
  const bundle = readDeliverableBundle(host.deskDir, dir, reqFile)
  if (!bundle.ok) {
    // /api error contract: escaped → 403, invalid → 400, missing/unreadable → 404/422.
    const status = bundle.errorCode === 'escaped' ? 403 : bundle.errorCode === 'invalid' ? 400 : bundle.errorCode === 'unreadable' ? 422 : 404
    return typedJsonRes<DeliverableGetResponse>(bundle, status)
  }
  if (reqFile !== undefined && !bundle.files.includes(reqFile)) {
    // An explicit `?file=` that vanished must not silently fall back to the primary file: the
    // client relies on the 404 to keep its bundle-error banner reachable.
    return typedJsonRes<DeliverableGetResponse>({
      ok: false,
      reason: `artifact not found in bundle: ${reqFile}`,
      errorCode: 'not_found',
    }, 404)
  }
  const canonicalDir = bundle.dir
  const fullPrimaryText = readFullBundleText(
    host.deskDir,
    canonicalDir,
    bundle.primaryFile,
    bundle.primaryContent || bundle.readmeContent || '',
  )
  const fullReadmeContent = bundle.readmeContent === undefined
    ? undefined
    : readFullBundleText(host.deskDir, canonicalDir, 'README.md', bundle.readmeContent)
  // `readDeliverableBundle` falls back to its chosen `primaryFile` when `reqFile` is unlisted or
  // unnormalized; always align receipt/attribution parity with the file actually returned.
  const activeFileName = bundle.primaryFile
  const scriptFile = bundle.files.find(f => /\.(?:mjs|js|ts|py|sh)$/iu.test(f))
  const scriptView = scriptFile === undefined ? undefined : readDeliverableFile(host.deskDir, canonicalDir, scriptFile)
  // BUG-909 / BUG-1114: the active file is reqFile when explicitly selected, otherwise the
  // bundle's actual primaryFile. Receipt parity must see the file whose text is being shown.
  const verification = parseDeliverableVerification(
    host.dataDir,
    host.deskDir,
    canonicalDir,
    bundle.files,
    fullPrimaryText,
    fullReadmeContent,
    activeFileName,
  )
  const attribution = resolveDeliverableAttribution(host.dataDir, canonicalDir, host.getManifest().seats, verification, {
    ...(roster !== undefined ? { dispatches: roster.getDispatches() } : {}),
    matters: host.getMatters(),
  }, activeFileName)
  return typedJsonRes<DeliverableGetResponse>({
    ok: true,
    bundle,
    attribution,
    ...(scriptView !== undefined && scriptView.ok ? { scriptFile, scriptContent: scriptView.content } : {}),
    ...(verification !== undefined
      ? {
        verification: {
          ...(verification.header ? { header: verification.header } : {}),
          rows: verification.rows,
          trust: verification.trust,
          ...(verification.trustReason !== undefined ? { trustReason: verification.trustReason } : {}),
          ...(verification.receiptStale === true ? { receiptStale: true } : {}),
        },
      }
      : {}),
  })
}

export function handleSource(host: CabinetHostService, request: Request): Response {
  const q = new URL(request.url).searchParams
  const target = q.get('target') ?? ''
  const dir = q.get('dir') ?? ''
  const cited = readCitedSource(host.deskDir, target)
  if (cited.ok) return typedJsonRes<SourceGetResponse>(cited)
  if (dir !== '') {
    // Preserve `:L<start>-L<end>` / `#L` / `#p` / `#section` locator for bundle-local citations
    const scopedTarget = `${dir.replace(/\/+$/u, '')}/${target.replace(/^\/+/u, '')}`
    const scopedCited = readCitedSource(host.deskDir, scopedTarget)
    if (scopedCited.ok) return typedJsonRes<SourceGetResponse>(scopedCited)
    const bare = parseCitationLocator(target).filePath
    if (bare !== '' && !isBinaryDocumentExtension(extname(bare))) {
      const fallback = readDeliverableFile(host.deskDir, dir, bare)
      if (fallback.ok) return typedJsonRes<SourceGetResponse>(fallback)
    }
  }
  const status = cited.errorCode === 'escaped' ? 403 : cited.errorCode === 'invalid' ? 400 : cited.errorCode === 'unreadable' ? 422 : 404
  return typedJsonRes<SourceGetResponse>(cited, status)
}
