/**
 * Verification trust model (BUG-116): the reader must not present a seat's own
 * `verification.json` as a host-verified result. A bundle is `host-recomputed` only when the host
 * itself can tie every declared number back to the delivered text; otherwise the panel and the
 * source-linked reader say「席位自报」and stop implying that anything was checked.
 *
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

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

/** Thousands separators for a plain decimal string; `undefined` for exponent or other forms. */
function groupThousands(plain: string): string | undefined {
  if (!/^-?\d+(?:\.\d+)?$/u.test(plain)) return undefined
  const [integer = '', fraction] = plain.split('.')
  const negative = integer.startsWith('-')
  const digits = negative ? integer.slice(1) : integer
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
  return `${negative ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`
}

function localizedNumber(value: number): string | undefined {
  try {
    return Number.isInteger(value)
      ? value.toLocaleString('en-US')
      : value.toLocaleString('en-US', { maximumFractionDigits: 20 })
  } catch {
    return undefined
  }
}

/**
 * BUG-799: `toLocaleString` silently rounds tiny non-zero values to `0` (maxFractionDigits 20).
 * Keep a formatted spelling only when it still parses back to the same value under the relative
 * 1e-9 tolerance — otherwise any plain `0` in the text would prove a `1e-21` declaration.
 */
function formattedTextMatchesValue(text: string, value: number): boolean {
  const parsed = Number(text.replace(/,/gu, ''))
  if (!Number.isFinite(parsed)) return false
  if (value === 0) return parsed === 0
  return Math.abs(parsed - value) <= Math.abs(value) * 1e-9
}

/**
 * Print variants a delivery may use for one number (BUG-136): plain, thousands-grouped with the
 * value's real precision, and the Chinese `万` / `亿` forms WITH or WITHOUT the space. Finance
 * writes `1,234.567` and `7.5万`; forcing two decimals or a space rejected legal documents.
 */
function numberVariants(value: number): readonly string[] {
  const variants = new Set<string>()
  const addPlainForms = (n: number): void => {
    const plain = String(n)
    if (plain !== '') variants.add(plain)
    const grouped = groupThousands(plain)
    if (grouped !== undefined) variants.add(grouped)
    const localized = localizedNumber(n)
    if (localized !== undefined && formattedTextMatchesValue(localized, n)) variants.add(localized)
  }
  const addUnit = (unitValue: number, unit: string): void => {
    if (!Number.isFinite(unitValue)) return
    const forms = new Set<string>([String(unitValue)])
    const rounded = Number(unitValue.toFixed(6))
    // BUG-189: a non-zero number (e.g. `42`) must NEVER round to `0 亿` or `0 万`, which would
    // match any unrelated `0 亿` mention in the report and promote forged figures to host-recomputed.
    // BUG-704: a rounded form may stand in only when it is still within the relative 1e-9
    // tolerance; BUG-798: the exact full-precision spelling is always a legal variant.
    if (!(unitValue !== 0 && rounded === 0)
      && Math.abs(rounded - unitValue) <= Math.max(Math.abs(unitValue), 1) * 1e-9) {
      forms.add(String(rounded))
    }
    // Binary floating division leaves noise in the last digits (`12345.6789 / 10000` is
    // `1.2345678900000001`); a 15-significant-digit rounding is within the contract's relative
    // 1e-9 tolerance and recovers the human spelling (`1.23456789 万`).
    const precision15 = Number(unitValue.toPrecision(15))
    if (Number.isFinite(precision15) && formattedTextMatchesValue(String(precision15), unitValue)) {
      forms.add(String(precision15))
    }
    const localized = localizedNumber(unitValue)
    if (localized !== undefined && formattedTextMatchesValue(localized, unitValue)) forms.add(localized)
    for (const form of [...forms]) {
      const grouped = groupThousands(form)
      if (grouped !== undefined) forms.add(grouped)
    }
    for (const form of forms) {
      variants.add(`${form} ${unit}`)
      variants.add(`${form}${unit}`)
    }
  }
  addPlainForms(value)
  addUnit(value / 10_000, '万')
  addUnit(value / 100_000_000, '亿')
  return [...variants].filter(variant => variant !== '')
}

/**
 * Whether the delivered text prints this number as a standalone token (not as part of a longer
 * number, a negative number, a hyphenated date, or a dotted version string).
 * Handles `7500`, `7,500`, `1,500 万`, and `1,200 亿`.
 */
export function documentPrintsNumber(text: string, value: number): boolean {
  if (!Number.isFinite(value)) return false
  // BUG-370: normalize Unicode minus (`U+2212`) and en-dash (`U+2013`) so `-500` / `−500` / `–500`
  // behave identically, and mask accounting parenthesis negatives `(500)` / `（500）` for >= 0 checks.
  let normText = text.replace(/[\u2212\u2013\uFF0D]/gu, '-')
  // BUG-704: `-¥500`, `-$500`, `￥-500` all print a negative number; move the sign next to the
  // digits so the non-negative lookbehind below sees it.
  normText = normText.replace(/-\s*[$¥€£￥]\s*(?=\d)/gu, '-')
  normText = normText.replace(/[$¥€£￥]\s*-\s*(?=\d)/gu, '-')
  // BUG-801: accounting parentheses are a negative sign for BOTH directions — a negative
  // declaration must match `(500)`, while a positive declaration still must not (the injected `-`
  // stays in the prefix lookbehind's way). The injected leading space keeps the sign isolated
  // from an adjacent digit, and the closing bracket is dropped so a unit AFTER the parens
  // (`(500) 万元` = -5,000,000) still hits the suffix magnitude guard. Keep the currency symbol
  // BEFORE the injected `-` so `(?<![\d.,-])` sees `-` directly before digits for `(¥1,200)`.
  normText = normText.replace(/[（(]\s*([$¥€£￥]?\s*)(\d[\d,]*(?:\.\d+)?(?:\s*[万亿兆千百十])?)\s*[)）]/gu, ' $1-$2')
  // BUG-805: `1.0 万` / `1.50 亿` print the same magnitude as `1 万` / `1.5 亿`; strip trailing
  // decimal zeros before a Chinese unit so the existing unit variants match them.
  normText = normText.replace(/(\d)\.(\d*?)0+(?=\s*[万亿兆千百十])/gu,
    (_match, integer: string, fraction: string) => (fraction === '' ? integer : `${integer}.${fraction}`))
  // BUG-795: collapse horizontal whitespace before a unit to one space so the spaced variants
  // (`1,500 万`) match every gap spelling the suffix guard blocks.
  normText = normText.replace(/[ \t\u00A0\u3000]+(?=[万亿兆千百十])/gu, ' ')
  // For non-negative values, refuse a preceding `-` so `+500` never matches `-500` and `12` never
  // matches `2026-12-03` (BUG-189). Negative variants already start with `-`.
  const prefix = value >= 0 ? '(?<![\\d.,-])' : '(?<![\\d.,])'
  // BUG-795: the suffix guard must also see a unit / SI / scientific suffix after horizontal
  // whitespace — `1,500 万` is 15,000,000 and must never prove `1500`.
  const gap = '[ \\t\\u00A0\\u3000]*'
  for (const variant of numberVariants(value)) {
    const isWan = variant.endsWith('万')
    const isYi = variant.endsWith('亿')
    // `1,234.00` still prints 1234 and `12.50` still prints 12.5; reject multi-dot versions such as
    // `12.500.1` (`\\.\\d`), leading comma-thousands groups (`12,345` matching `12`), compound
    // Chinese quantifiers (`5万3千` / `1亿2千`), SI/finance suffixes (`100千` / `50K` / `50M`), and
    // scientific notation (`12.5e3`) (BUG-370).
    const suffix = isWan
      ? `(?!${gap}[\\d亿兆千百十])`
      : isYi
        ? `(?!${gap}[\\d兆万千百十])`
        : /\.\d+$/u.test(variant)
          ? `0*(?!${gap}[\\d]|${gap}[万亿兆千百十]|${gap}\\.\\d|${gap}[KMB](?![A-Za-z])|${gap}[eE][+-]?\\d)`
          : `(?!(?:\\.0+)?${gap}(?:[万亿兆千百十]|[KMB](?![A-Za-z])|[eE][+-]?\\d)|[\\d,]|\\.\\d*(?:[1-9]|\\.\\d))`
    const pattern = new RegExp(`${prefix}${escapeRegExp(variant)}${suffix}`, 'u')
    if (pattern.test(normText)) return true
  }
  return false
}

/**
 * Tie every declared number back to the document body. A figure that never appears in the text is a
 * self-declaration the host cannot stand behind — the exact "少报一条错数 = 免检" hole (BUG-115/116).
 */
export function crossCheckDeclaredNumbers(
  documentText: string,
  declared: readonly DeclaredNumber[],
): DeclaredNumberCheck {
  const verified: string[] = []
  const mismatches: DeclaredNumberMismatch[] = []
  for (const entry of declared) {
    if (!Number.isFinite(entry.value)) {
      mismatches.push({ label: entry.label, value: entry.value, kind: entry.kind, reason: 'not-finite' })
      continue
    }
    if (documentPrintsNumber(documentText, entry.value)) verified.push(entry.label)
    else mismatches.push({ label: entry.label, value: entry.value, kind: entry.kind, reason: 'not-in-document' })
  }
  return { checked: declared.length, verified, mismatches }
}

/** Verdict the reader/panel renders for one bundle's verification evidence. */
export interface SeatVerificationAssessment extends DeclaredNumberCheck {
  readonly trust: VerificationTrust
  /** Human-facing reason for a downgrade, empty when host-recomputed. */
  readonly downgradeReason?: string
}

/**
 * Decide how much a bundle's own verification record is worth. Anything the host cannot re-derive
 * from the delivered text — a missing number, a non-finite value, or no declared numbers at all —
 * downgrades the whole record to `seat-declared`.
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
