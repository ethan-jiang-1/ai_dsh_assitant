#!/usr/bin/env node
/**
 * `pnpm mistake:classes` — keep `_backlog/ledgers/mistake-classes.md` honest against the cards on disk.
 *
 * The registry is a ledger, not a gate: adding a gate for it would be exactly the mistake the
 * seven-round forensics recorded (16 gates, zero product defects caught). What this command does
 * is make the *arithmetic* checkable so nobody has to trust a hand-maintained count:
 *
 * 1. every class id declared in the registry table exists nowhere else and is unique;
 * 2. every card's frontmatter `classes:` names only known ids (or `未归类`);
 * 3. a class whose archived-card count has reached its circuit-breaker threshold is reported, so
 *    the next card in that class cannot quietly become patch number N+1;
 * 4. `--recount` re-derives the historical counts with the forensics keyword rules and prints the
 *    drift against the table, without writing anything.
 *
 * Usage: `pnpm mistake:classes [--recount] [--json]`
 * Exit: 0 = consistent; 1 = registry/card problem; 2 = bad usage.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { UNCLASSIFIED, cardClasses } from './bug-card.ts'

export interface MistakeClass {
  readonly id: string
  readonly title: string
  readonly declaredCount: number
  readonly knownGap: string
  readonly breaker: number
}

/** Keyword rules per class, reused verbatim from the forensics material. */
const CLASS_RULES: Record<string, RegExp> = {
  M1: /Gate\s*\d+|门禁|handoff-scan|handoff-core|probe:gates|eval.*(误判|假绿|PROMOTE|校准)|negative control|负控/iu,
  M2: /机密|污点|taint|隔离|越权|SSRF|密级|泄漏|脱敏|注入|confidential|untrusted/iu,
  M3: /软链|symlink|符号链接|路径穿越|\.\.\/|包含校验|逃逸|realpath|lstat|statNoFollow/iu,
  M4: /fail-open|静默回落|回落|损坏|当成空|视作空|空数组|空串.*覆盖|corrupt/iu,
  M5: /大小写|toLowerCase|百分号编码|decodeURIComponent|全半角|别名|归一化|NFC|NFKC|Unicode|UTF-16|码元|编码/iu,
  M6: /ParseGap|解析分歧|围栏|scheme|正则|CommonMark|双重解析|解析器/iu,
  M7: /竞态|并发|乱序|单飞|幂等|二次进入|乐观锁|409|RMW|丢失更新|覆盖.*旧/iu,
  M8: /双投影|双实现|SSOT|单一事实源|各写一套|派生键|漂移|未同步|漏改|不一致/iu,
  M9: /撤销|重试|取消|重启|dispose|残留|陈旧|生命周期|清理|undo/iu,
  M10: /截断|上限|预算|无界|DoS|超长|溢出|truncat/iu,
  M11: /无障碍|sr-only|读屏|本地化|i18n|错误态|空态|谎报|Toast|渲染/iu,
  M12: /断言.*(错行为|期望|锁)|夹具|假绿测试|测试.*(从未|漏|没跑)|\.skip|快照刷绿|旧断言/iu,
}


/**
 * Cards at or below this id predate the registry; they are counted by the keyword rules instead of
 * by a declared `classes:` frontmatter. Backfilling 409 archived cards by hand would be a guess
 * dressed as data, so the historical counts come from `--recount` and only new cards must declare.
 */
export const REGISTRY_WATERMARK = 1013

export function readRegistry(registryPath: string): MistakeClass[] {
  const text = readFileSync(registryPath, 'utf8')
  const classes: MistakeClass[] = []
  for (const line of text.split('\n')) {
    const match = /^\|\s*(M\d+)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|\s*(\d+)\s*\|/u.exec(line)
    if (match === null) continue
    const [, id, title, , , knownGap, breaker] = match
    classes.push({
      id: id!,
      title: title!.trim(),
      declaredCount: Number.NaN,
      knownGap: knownGap!.trim(),
      breaker: Number(breaker),
    })
  }
  return classes
}

/** Historical recount using the forensics keyword rules over each card's root-cause prose. */
export function recountClass(cardText: string): string[] {
  const scope = cardText.split('## 修好定义')[0] ?? cardText
  return Object.entries(CLASS_RULES)
    .filter(([, rule]) => rule.test(scope))
    .map(([id]) => id)
}

export interface RegistryReport {
  readonly problems: readonly string[]
  readonly warnings: readonly string[]
  readonly counts: ReadonlyMap<string, number>
}

function countFingerprintBaseline(filePath: string): { readonly files: number; readonly sites: number } {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('expected JSON object baseline')
  }
  let files = 0
  let sites = 0
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (key.startsWith('_')) continue
    files += 1
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const count of Object.values(value as Record<string, unknown>)) {
        if (typeof count === 'number' && Number.isFinite(count) && count >= 0) sites += count
      }
    }
  }
  return { files, sites }
}

function countAssetDisciplineBaseline(filePath: string): { readonly roundFiles: number; readonly bugTitles: number } {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('expected JSON object baseline')
  }
  const rec = parsed as { readonly roundFiles?: unknown; readonly bugTitledTests?: unknown }
  const roundFiles = Array.isArray(rec.roundFiles) ? rec.roundFiles.length : 0
  let bugTitles = 0
  if (rec.bugTitledTests !== null && typeof rec.bugTitledTests === 'object' && !Array.isArray(rec.bugTitledTests)) {
    for (const count of Object.values(rec.bugTitledTests)) {
      if (typeof count === 'number' && Number.isFinite(count) && count >= 0) bugTitles += count
    }
  }
  return { roundFiles, bugTitles }
}

const FINGERPRINT_BASELINE_MAP: ReadonlyArray<{ readonly classId: string; readonly relPath: string }> = [
  { classId: 'M3', relPath: 'checks/gates/raw-fs-imports.baseline.json' },
  { classId: 'M4', relPath: 'checks/gates/fail-open-collapses.baseline.json' },
]

/**
 * Verify numeric baseline claims written in `mistake-classes.md`'s known-gap column agree with
 * the canonical JSON ratchet baselines on disk (zero shadow counts; skips absent files in minimal fixtures).
 */
export function ratchetBaselineDriftProblems(repoRoot: string, classes: readonly MistakeClass[]): string[] {
  const problems: string[] = []
  const byId = new Map(classes.map(entry => [entry.id, entry]))

  for (const { classId, relPath } of FINGERPRINT_BASELINE_MAP) {
    const entry = byId.get(classId)
    const fullPath = join(repoRoot, relPath)
    if (entry === undefined || !existsSync(fullPath)) continue
    let actual: { readonly files: number; readonly sites: number }
    try {
      actual = countFingerprintBaseline(fullPath)
    } catch (err) {
      problems.push(`mistake-classes.md: ${relPath} is unreadable (${err instanceof Error ? err.message : String(err)})`)
      continue
    }
    for (const match of entry.knownGap.matchAll(/(\d+)\s*个?(?:历史)?(文件|站点)/gu)) {
      const claimed = Number(match[1])
      const unit = match[2]
      const expected = unit === '文件' ? actual.files : actual.sites
      if (claimed !== expected) {
        problems.push(
          `mistake-classes.md: ${classId} claims ${claimed} ${unit}, but ${relPath} has ${expected} — update the ledger or cite the baseline file directly`,
        )
      }
    }
  }

  const m12 = byId.get('M12')
  const assetRel = 'checks/test/asset-discipline.baseline.json'
  const assetPath = join(repoRoot, assetRel)
  if (m12 !== undefined && existsSync(assetPath)) {
    let actual: { readonly roundFiles: number; readonly bugTitles: number }
    try {
      actual = countAssetDisciplineBaseline(assetPath)
    } catch (err) {
      problems.push(`mistake-classes.md: ${assetRel} is unreadable (${err instanceof Error ? err.message : String(err)})`)
      return problems
    }
    for (const match of m12.knownGap.matchAll(/(\d+)\s*个?(?:历史)?round\s*文件/giu)) {
      const claimed = Number(match[1])
      if (claimed !== actual.roundFiles) {
        problems.push(
          `mistake-classes.md: M12 claims ${claimed} round 文件, but ${assetRel} has ${actual.roundFiles}`,
        )
      }
    }
    for (const match of m12.knownGap.matchAll(/(\d+)\s*个?(?:历史)?BUG\s*标题/giu)) {
      const claimed = Number(match[1])
      if (claimed !== actual.bugTitles) {
        problems.push(
          `mistake-classes.md: M12 claims ${claimed} BUG 标题, but ${assetRel} has ${actual.bugTitles}`,
        )
      }
    }
  }

  return problems
}

export function auditRegistry(repoRoot: string, options: { readonly recount: boolean }): RegistryReport {
  const registryPath = join(repoRoot, '_backlog', 'ledgers', 'mistake-classes.md')
  const problems: string[] = []
  const warnings: string[] = []
  const classes = readRegistry(registryPath)
  const known = new Set(classes.map(entry => entry.id))
  problems.push(...ratchetBaselineDriftProblems(repoRoot, classes))

  const seen = new Set<string>()
  for (const entry of classes) {
    if (seen.has(entry.id)) problems.push(`mistake-classes.md: duplicate class id ${entry.id}`)
    seen.add(entry.id)
    if (!Number.isSafeInteger(entry.breaker) || entry.breaker < 1) {
      problems.push(`mistake-classes.md: ${entry.id} has an invalid circuit-breaker threshold`)
    }
  }
  for (const id of Object.keys(CLASS_RULES)) {
    if (!known.has(id)) problems.push(`mistake-classes.md: keyword rule for ${id} has no registry row`)
  }

  const cardDirs = [
    join(repoRoot, '_backlog', 'bugs'),
    join(repoRoot, '_backlog', '_archive', 'fixed_bugs'),
  ]
  const counts = new Map<string, number>()
  const drift = new Map<string, number>()
  for (const dir of cardDirs) {
    for (const name of readdirSync(dir)) {
      if (!/^BUG-\d+-.*\.md$/u.test(name)) continue
      const text = readFileSync(join(dir, name), 'utf8')
      const id = Number(/^BUG-(\d+)-/u.exec(name)![1])
      // The forensics material counts the seven audited rounds (BUG-671..BUG-1013); earlier cards
      // predate the audit campaigns and would change the denominator.
      const inAuditWindow = id >= 671 && id <= REGISTRY_WATERMARK
      if (options.recount && inAuditWindow) {
        for (const keyword of recountClass(text)) drift.set(keyword, (drift.get(keyword) ?? 0) + 1)
      }
      const declared = cardClasses(text)
      if (declared === undefined) {
        if (id > REGISTRY_WATERMARK) {
          problems.push(`${name}: frontmatter has no \`classes:\` — every card above BUG-${REGISTRY_WATERMARK} names the mistake class it belongs to (or ${UNCLASSIFIED})`)
        }
        continue
      }
      // `classes: []` is a present-but-empty declaration, not an absent one (BUG-1070).
      if (declared.length === 0) {
        if (id > REGISTRY_WATERMARK) {
          problems.push(`${name}: frontmatter has an empty \`classes: []\` — every card above BUG-${REGISTRY_WATERMARK} must name its mistake class (or ${UNCLASSIFIED})`)
        }
        continue
      }
      for (const id of declared) {
        if (id !== UNCLASSIFIED && !known.has(id)) {
          problems.push(`${name}: declares unknown class ${id} — add it to _backlog/ledgers/mistake-classes.md or fix the typo`)
        }
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }
  }

  for (const entry of classes) {
    const actual = counts.get(entry.id) ?? 0
    if (actual >= entry.breaker) {
      warnings.push(
        `${entry.id} (${entry.title}) has ${actual} cards on disk and a breaker of ${entry.breaker} — `
        + 'the next card in this class must not be another local patch: do the L1 restructure, or state on the card why a higher layer cannot work',
      )
    }
  }

  if (options.recount) {
    for (const entry of classes) {
      const keyword = drift.get(entry.id) ?? 0
      const declared = counts.get(entry.id) ?? 0
      warnings.push(`${entry.id} (${entry.title}): keyword recount ${keyword} · declared on disk ${declared}`)
    }
  }

  return { problems, warnings, counts }
}

function main(): number {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    console.log('usage: pnpm mistake:classes [--recount] [--json]')
    return 0
  }
  const unknown = args.filter(arg => arg !== '--recount' && arg !== '--json')
  if (unknown.length > 0) {
    console.error(`mistake:classes: unknown argument(s): ${unknown.join(', ')}`)
    return 2
  }
  const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const report = auditRegistry(repoRoot, { recount: args.includes('--recount') })

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      problems: report.problems,
      warnings: report.warnings,
      counts: Object.fromEntries([...report.counts].sort(([a], [b]) => (a < b ? -1 : 1))),
    }, null, 2))
  } else {
    for (const problem of report.problems) console.error(`problem: ${problem}`)
    for (const warning of report.warnings) console.error(`warning: ${warning}`)
    if (report.problems.length === 0) {
      const total = [...report.counts.values()].reduce((sum, n) => sum + n, 0)
      console.log(`mistake:classes: ${report.counts.size} class(es) declared across ${total} card declaration(s), registry consistent`)
    }
  }
  return report.problems.length === 0 ? 0 : 1
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main())
}
