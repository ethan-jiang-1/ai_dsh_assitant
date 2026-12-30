/**
 * Verification trust model (BUG-116): the reader must not present a seat's own
 * `verification.json` as a host-verified result. A bundle is `host-recomputed` only when the host
 * itself can tie every declared number back to the delivered text; otherwise the panel and the
 * source-linked reader say「席位自报」and stop implying that anything was checked.
 *
 * Uses single-pass parse-and-compare ({@link extractDocumentNumbers}) instead of enumerating
 * string variants per declared number, closing spacing/precision/rounding drift by construction.
 * Pure and filesystem-free so both the host routes and the browser bundle can share it.
 *
 * @module src/core/verify/verification-trust
 */

/** One number a delivery claims, as read from its own verification record. */
export interface DeclaredNumber {
  readonly label: string
  readonly value: number
  readonly kind: 'figure' | 'total'
}

/** Why one declared number is not trustworthy. */
export interface DeclaredNumberMismatch {
  readonly label: string
  readonly value: number
  readonly kind: 'figure' | 'total'
  readonly reason: 'not-in-document' | 'not-finite'
}

/** Outcome of tying declared numbers back to the document body. */
export interface DeclaredNumberCheck {
  readonly checked: number
  readonly verified: readonly string[]
  readonly mismatches: readonly DeclaredNumberMismatch[]
}

/** `host-recomputed` means the host found the evidence itself; `seat-declared` means it did not. */
export type VerificationTrust = 'host-recomputed' | 'seat-declared'

const RELATIVE_TOLERANCE = 1e-9
const VALID_COMMA_GROUPING_RE = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/u
const LEADING_GAP_RE = /^[ \t\u00A0\u3000]*/u
const SPACED_EXPONENT_RE = /^[eE][+-]?\d/u
const SI_FINANCE_SUFFIX_RE = /^(?:[kmbt]|mn|bn|mm)(?![a-z])/iu
/**
 * Compound Chinese units that begin with a magnitude character but are NOT multipliers (`20 百分点`,
 * `3.5 千克`, `500 千瓦`). Checked before {@link OTHER_CN_MAGNITUDE_RE} so their mantissa is kept.
 */
const NON_MULTIPLIER_CN_UNIT_RE = /^(?:百分点|千克|千米|千瓦|千伏|千赫|千焦|千卡|千字节|兆瓦|兆赫|兆字节)/u
const PERCENT_MAGNITUDE_RE = /^[%％]/u
const PERMILLE_MAGNITUDE_RE = /^[‰]/u
const BASIS_POINT_MAGNITUDE_RE = /^(?:bps|bp)(?![a-z])/iu
const OTHER_CN_MAGNITUDE_RE = /^[兆千百十]/u
const AFTER_WAN_COMPOUND_RE = /^[\d亿兆千百十]/u
const AFTER_YI_COMPOUND_RE = /^[\d兆万千百十]/u

/**
 * Single-pass numeric token scanner over normalized document text:
 * - Branch 1 skips ISO dates (`YYYY-MM-DD`) wholesale so year/month/day never leak as numbers.
 * - Branch 2 skips multi-dot versions/IPs (`12.500.1`, `12.0.1`) wholesale.
 * - Branch 3 captures optional minus, unsigned mantissa (with optional comma groups & fraction),
 *   and optional tight scientific exponent (`1e-21`, `12.5e3`).
 */
const DATE_TIME_SUFFIX = String.raw`(?:(?:T\s*)?\s*\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?|\s*(?:上午|下午|凌晨|早上|晚上|中午)?\s*\d{1,2}\s*[时点時]\s*(?:\d{1,2}\s*分?)?(?:\s*\d{1,2}\s*秒)?)?`

const DOCUMENT_NUMBER_SCAN_RE = new RegExp(
  [
    String.raw`\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?!\d|\.\d)`,
    // BUG-917: ISO year-month (`2026-12`) must not leak year/month/time as numeric evidence.
    String.raw`(?<!\d)(?:19|20|21)\d{2}-(?:0?[1-9]|1[0-2])${DATE_TIME_SUFFIX}(?!\d|-\d)`,
    // BUG-848: CJK dates (`2026年12月3日`, `2026年度`, `2026年12月3号`) and slash dates
    // (`2026/12/03`, `2026 / 12 / 03`, full-width `／`) are dates, not numeric evidence.
    // Bare month/day fragments (`12月`, `3日`) are matched too; a preceding-digit lookbehind
    // keeps `500 日元` / `3 个月` / `5 年` out of the date branches.
    String.raw`(?<!\d)\d{4}\s*年(?:\s*(?:0?[1-9]|1[0-2])\s*月(?:\s*(?:0?[1-9]|[12]\d|3[01])\s*[日号])?)?${DATE_TIME_SUFFIX}`,
    // BUG-917: constrain slash-date years to 1900..2199, months to 1..12, days to 1..31 so ratios
    // like `1200/12` stay intact, and also match US `MM/DD/YYYY` dates.
    String.raw`(?<!\d)(?:19|20|21)\d{2}\s*[/／]\s*(?:0?[1-9]|1[0-2])(?:\s*[/／]\s*(?:0?[1-9]|[12]\d|3[01]))?${DATE_TIME_SUFFIX}(?!\d|\.\d)`,
    String.raw`(?<!\d)(?:0?[1-9]|1[0-2])\s*[/／]\s*(?:0?[1-9]|[12]\d|3[01])\s*[/／]\s*(?:19|20|21)\d{2}${DATE_TIME_SUFFIX}(?!\d|\.\d)`,
    String.raw`(?<!\d)(?:0?[1-9]|1[0-2])\s*月(?:\s*(?:0?[1-9]|[12]\d|3[01])\s*[日号])?`,
    String.raw`(?<!\d)(?:0?[1-9]|[12]\d|3[01])\s*(?:日|号)(?!\p{L})`,
    String.raw`\d+(?:\.\d+){2,}`,
    String.raw`(-?)(\d+(?:,\d+)*(?:\.\d+)?)([eE][+-]?\d+)?`,
  ].join('|'),
  'gu',
)

function normalizeForNumberScan(text: string): string {
  // BUG-981: treat en-dash / em-dash / double-hyphen between numbers (and spaced ` - ` range
  // separators) as non-space `;` range delimiters so both positive bounds remain intact and
  // `100万 - 200万` / `100亿 - 200亿` never trigger compound CJK rejection.
  // Single tight ASCII `-` is left untouched so ISO dates (`2026-12-03`) stay intact.
  let norm = text.replace(/(\d(?:[ \t]*[%万亿])?)[ \t]*(?:--|\u2013|\u2014)[ \t]*(?=[$¥€£￥]?[ \t]*\d)/gu, '$1 ; ')
  norm = norm.replace(/(\d(?:[ \t]*[%万亿])?)[ \t]+-[ \t]+(?=[$¥€£￥]?[ \t]*\d)/gu, '$1 ; ')
  norm = norm.replace(/[\u2212\u2013\uFF0D]/gu, '-')
  // Move currency-adjacent signs next to digits without inserting whitespace so range hyphens
  // (`$100-$500`, `100-¥500`) remain attached to the preceding digit and stay rejected.
  norm = norm.replace(/-\s*[$¥€£￥]\s*(?=\d)/gu, '-')
  norm = norm.replace(/[$¥€£￥]\s*-\s*(?=\d)/gu, '-')
  // BUG-916 / BUG-981: skip footnote/reference prefixes (`注(1)`, `注(-1)`, `注(1)至(2)`,
  // `附录(2)`, `表(3)`, `编号(100)`, `例(50)`, `见(10)`, `Note (-1)`), and require an explicit
  // minus sign, currency symbol, financial unit, or tight loss cue directly preceding the paren
  // (never broad words like `成本`/`利润`/`总计` with digits between) before negating.
  const NON_FINANCE_PAREN_PREFIX_RE = new RegExp(
    '(?:注|表|图|附录|式|条|项|第|编号|序号|示例|例|参见|详见|参考|见|章|节|款|目|页|行|列'
    + '|\\b(?:note|fig|figure|table|eq|appendix|sec|section|ref|ex|example|see|item|no|num|number|page|row|col|line|ch|chapter|part|step))'
    + '(?:\\s*(?:[（(]-?\\d+[)）]|至|到|和|及|、|,|，|-|~))*\\s*$',
    'iu',
  )
  const ACCOUNTING_PAREN_CUE_RE = /(?:亏损|净亏|赤字|扣减|净流出|\b(?:loss|deficit|net[ \t]+loss|outflow))[ \t:：]*$/iu
  const FINANCE_UNIT_RE = /(?:[万亿兆千百十]|人民币|美元|港元|欧元|日元|英镑|元|圆|块)/u
  const TRAILING_FINANCE_UNIT_RE = /^[ \t\u00A0\u3000]*(?:[万亿兆千百十]|人民币|美元|港元|欧元|日元|英镑|元|圆|块)/u
  const PAREN_NUMBER_RE = new RegExp(
    '[（(]\\s*(-?)\\s*[$¥€£￥]?\\s*(-?)\\s*'
    + '(\\d+(?:,\\d+)*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?'
    + '(?:\\s*(?:[万亿兆千百十](?:\\s*(?:人民币|美元|港元|欧元|日元|英镑|元|圆|块))?'
    + '|人民币|美元|港元|欧元|日元|英镑|元|圆|块))?)\\s*[)）]',
    'gu',
  )
  norm = norm.replace(
    PAREN_NUMBER_RE,
    (full: string, signA: string, signB: string, inner: string, offset: number, source: string) => {
      const before = source.slice(Math.max(0, offset - 24), offset)
      if (NON_FINANCE_PAREN_PREFIX_RE.test(before)) return ' '
      const hasExplicitMinus = signA === '-' || signB === '-'
      const hasCurrency = /[$¥€£￥]/u.test(full)
      const hasInnerUnit = FINANCE_UNIT_RE.test(inner)
      const hasTrailingUnit = TRAILING_FINANCE_UNIT_RE.test(source.slice(offset + full.length))
      const hasAccountingCue = ACCOUNTING_PAREN_CUE_RE.test(before)
      if (hasExplicitMinus || hasCurrency || hasInnerUnit || hasTrailingUnit || hasAccountingCue) {
        return ` -${inner}`
      }
      return ' '
    },
  )
  return norm
}

function resolveMagnitudeMultiplier(rest: string): number | undefined {
  if (/^\.\d/u.test(rest)) return undefined
  const afterGap = rest.replace(LEADING_GAP_RE, '')
  if (SPACED_EXPONENT_RE.test(afterGap)) return undefined
  if (SI_FINANCE_SUFFIX_RE.test(afterGap)) return undefined
  // Ratio units share the arithmetic gate's decimal convention: 12.5% == 0.125, 50bps == 0.005.
  if (PERCENT_MAGNITUDE_RE.test(afterGap)) return 0.01
  if (PERMILLE_MAGNITUDE_RE.test(afterGap)) return 0.001
  if (BASIS_POINT_MAGNITUDE_RE.test(afterGap)) return 0.0001
  if (NON_MULTIPLIER_CN_UNIT_RE.test(afterGap)) return 1
  if (OTHER_CN_MAGNITUDE_RE.test(afterGap)) return undefined
  if (afterGap.startsWith('万')) {
    const tail = afterGap.slice(1).replace(LEADING_GAP_RE, '')
    return AFTER_WAN_COMPOUND_RE.test(tail) ? undefined : 10_000
  }
  if (afterGap.startsWith('亿')) {
    const tail = afterGap.slice(1).replace(LEADING_GAP_RE, '')
    return AFTER_YI_COMPOUND_RE.test(tail) ? undefined : 100_000_000
  }
  return 1
}

/**
 * Extract every standalone numeric magnitude printed in `text` via a single parse-and-normalize pass.
 * Rejects ISO dates, multi-dot version strings, malformed comma groupings, spaced exponents,
 * uppercase SI finance suffixes (`K`/`M`/`B`), non-`万`/`亿` Chinese magnitudes, and compound
 * Chinese quantifiers (`5万3千`, `5万亿`, `1亿2千`).
 *
 * @param text - Raw delivered document text.
 * @returns Normalized finite numbers in document order.
 */
export function extractDocumentNumbers(text: string): readonly number[] {
  const normText = normalizeForNumberScan(text)
  const values: number[] = []
  DOCUMENT_NUMBER_SCAN_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = DOCUMENT_NUMBER_SCAN_RE.exec(normText)) !== null) {
    const mantissa = match[2]
    if (mantissa === undefined) continue
    const negative = match[1] === '-'
    const prev = match.index > 0 ? normText[match.index - 1] ?? '' : ''
    if (prev !== '' && (negative ? /[\d.,]/u : /[\d.,-]/u).test(prev)) continue
    // Reject digits following a CJK magnitude char (tight `100万3` or spaced `100万 3`, BUG-981).
    // Ranges (`100万 - 200万`) are separated by `;` during normalization so both bounds stay valid.
    if (/[万亿兆千百十][ \t\u00A0\u3000]*$/u.test(normText.slice(Math.max(0, match.index - 8), match.index))) continue
    if (mantissa.includes(',') && !VALID_COMMA_GROUPING_RE.test(mantissa)) continue
    const rest = normText.slice(match.index + match[0].length)
    const multiplier = resolveMagnitudeMultiplier(rest)
    if (multiplier === undefined) continue
    const exponent = match[3] ?? ''
    const base = Number(mantissa.replaceAll(',', '') + exponent)
    if (!Number.isFinite(base)) continue
    const scaled = (negative ? -base : base) * multiplier
    if (!Number.isFinite(scaled)) continue
    values.push(scaled === 0 ? 0 : scaled)
  }
  return values
}

/**
 * Compare a parsed document number against a declared expectation with strict zero/sign separation
 * and a `1e-9` relative tolerance.
 *
 * @param actual - Numeric magnitude parsed from the document text.
 * @param expected - Numeric value claimed in the verification record.
 * @returns `true` only when signs match, zero only matches zero, and relative error is within `1e-9`.
 */
export function numbersMatchWithinTolerance(actual: number, expected: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false
  if (expected === 0) return actual === 0
  if (actual === 0) return false
  if (Math.sign(actual) !== Math.sign(expected)) return false
  return Math.abs(actual - expected) <= Math.abs(expected) * RELATIVE_TOLERANCE
}

/**
 * Format a host-verified number for a receipt/verification row (BUG-850). `toLocaleString`
 * rounds tiny non-zero values to "0" — if the formatted string does not round-trip back to the
 * value within the same tolerance, fall back to the exact `String(value)`.
 *
 * @param value - Verified numeric value.
 * @returns Display string that still denotes the verified value.
 */
export function formatVerifiedNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const formatted = value.toLocaleString('en-US')
  const parsed = Number(formatted.replaceAll(',', ''))
  if (!Number.isFinite(parsed)) return String(value)
  if (parsed === 0 && value !== 0) return String(value)
  if (Math.abs(parsed - value) > Math.abs(value) * RELATIVE_TOLERANCE) return String(value)
  return formatted
}

/**
 * Whether the delivered text prints this number as a standalone token (not as part of a longer
 * number, a negative number, a hyphenated date, or a dotted version string).
 * Handles `7500`, `7,500`, `1,500 万`, `1,200 亿`, trailing zeros, Unicode minus, and accounting parens.
 */
export function documentPrintsNumber(text: string, value: number): boolean {
  if (!Number.isFinite(value)) return false
  return extractDocumentNumbers(text).some(actual => numbersMatchWithinTolerance(actual, value))
}

/**
 * Tie every declared number back to the document body. A figure that never appears in the text is a
 * self-declaration the host cannot stand behind — the exact "少报一条错数 = 免检" hole (BUG-115/116).
 */
export function crossCheckDeclaredNumbers(
  documentText: string,
  declared: readonly DeclaredNumber[],
): DeclaredNumberCheck {
  const extracted = extractDocumentNumbers(documentText)
  const verified: string[] = []
  const mismatches: DeclaredNumberMismatch[] = []
  for (const entry of declared) {
    if (!Number.isFinite(entry.value)) {
      mismatches.push({ label: entry.label, value: entry.value, kind: entry.kind, reason: 'not-finite' })
      continue
    }
    if (extracted.some(actual => numbersMatchWithinTolerance(actual, entry.value))) verified.push(entry.label)
    else mismatches.push({ label: entry.label, value: entry.value, kind: entry.kind, reason: 'not-in-document' })
  }
  return { checked: declared.length, verified, mismatches }
}

/**
 * Pure numeric cross-check verdict for one bundle's self-declared record. F4=A: this is NOT the
 * display trust source — `parseDeliverableVerification` only uses its `downgradeReason` and awards
 * `host-recomputed` solely from an intact host `verify_deliverable` receipt.
 */
export interface SeatVerificationAssessment extends DeclaredNumberCheck {
  readonly trust: VerificationTrust
  /** Human-facing reason for a downgrade, empty when host-recomputed. */
  readonly downgradeReason?: string
}

/**
 * Recompute whether every declared number can be re-derived from the delivered text (pure numeric
 * evidence). A missing number, non-finite value, or empty declaration yields a downgrade reason;
 * under F4=A this helper never grants display trust by itself — only a host receipt can.
 */
export function assessSeatVerification(input: {
  readonly documentText: string
  readonly declared: readonly DeclaredNumber[]
  readonly declaredTotalProblems?: readonly string[]
}): SeatVerificationAssessment {
  const check = crossCheckDeclaredNumbers(input.documentText, input.declared)
  const totalProblems = input.declaredTotalProblems ?? []
  const [firstMismatch] = check.mismatches
  if (firstMismatch !== undefined) {
    const reason = firstMismatch.reason === 'not-finite'
      ? `「${firstMismatch.label}」不是有限数字`
      : `「${firstMismatch.label}」= ${String(firstMismatch.value)} 在交付正文里找不到，宿主无法复算`
    return { ...check, trust: 'seat-declared', downgradeReason: reason }
  }
  const [firstTotalProblem] = totalProblems
  if (firstTotalProblem !== undefined) {
    return { ...check, trust: 'seat-declared', downgradeReason: firstTotalProblem }
  }
  if (check.checked === 0) {
    return { ...check, trust: 'seat-declared', downgradeReason: '核验记录没有声明任何可复算的数字' }
  }
  return { ...check, trust: 'host-recomputed' }
}
