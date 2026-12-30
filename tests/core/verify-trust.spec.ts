/**
 * Round-5 S2 (BUG-848/849/850/851) verification trust-chain regressions.
 *
 * 848: CJK / slash dates must not count as numeric evidence.
 * 849: accounting parentheses with a currency unit word are still negative.
 * 850: host-recomputed receipt rows must not round 1e-21 to "0".
 * 851: checkCitations and readCitedSource must accept the same citation path spellings.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkCitations,
  crossCheckDeclaredNumbers,
  documentPrintsNumber,
  readCitedSource,
  resolveCitationWorkspacePaths,
} from 'cabinet-core'
import { parseDeliverableVerification } from '../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts'

const roots: string[] = []
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

function writeTinyBundle(root: string, markdown: string, figures: readonly Record<string, unknown>[]) {
  const dataDir = join(root, 'cabinet')
  const deskDir = join(root, 'desk')
  const dirRel = 'deliverables/tiny'
  const dir = join(deskDir, dirRel)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'README.md'), markdown, 'utf8')
  writeFileSync(join(dir, 'verification.json'), JSON.stringify({ arithmetic: { figures } }), 'utf8')
  return parseDeliverableVerification(dataDir, deskDir, dirRel, ['README.md', 'verification.json'], markdown)
}

describe('Round-5 S2 BUG-848 date tokens are not numeric evidence', () => {
  it('值域: 中文与斜杠日期的年月日不作数字证据', () => {
    const cn = '截至 2026年12月3日，营收 500 万元。'
    for (const value of [2026, 12, 3]) expect(documentPrintsNumber(cn, value)).toBe(false)
    expect(documentPrintsNumber(cn, 5_000_000)).toBe(true)
    expect(documentPrintsNumber('截至 2026/12/03。', 2026)).toBe(false)
    expect(documentPrintsNumber('截至 2026/12/03。', 12)).toBe(false)
    expect(documentPrintsNumber('截至 2026/12/03。', 3)).toBe(false)
    expect(documentPrintsNumber('2026年度', 2026)).toBe(false)
  })

  it('表示: 时间后缀与全角斜杠、号字日期同样跳过', () => {
    expect(documentPrintsNumber('截至 2026年12月3日 12:30。', 12)).toBe(false)
    expect(documentPrintsNumber('截至 2026年12月3日 12:30。', 30)).toBe(false)
    expect(documentPrintsNumber('2026 / 12 / 03', 2026)).toBe(false)
    expect(documentPrintsNumber('2026／12／03', 2026)).toBe(false)
    expect(documentPrintsNumber('2026年12月3号', 3)).toBe(false)
    expect(documentPrintsNumber('12月', 12)).toBe(false)
    expect(documentPrintsNumber('3日', 3)).toBe(false)
  })

  it('值域: 小额日元与 CJK 时间/时区后缀、逗号后斜杠日期', () => {
    expect(documentPrintsNumber('价格 50 日元。', 50)).toBe(true)
    expect(documentPrintsNumber('价格 5 日元。', 5)).toBe(true)
    const times = [
      '2026年12月3日 12时30分',
      '2026年12月3日 12时30分30秒',
      '2026年12月3日 12:30:00+08:00',
      '2026/12/03 12:30:00+08:00',
      '2026/12/03T01:00:00Z',
      '2026年12月3日T12:30',
    ]
    for (const text of times) {
      for (const value of [12, 30, 8]) expect(documentPrintsNumber(text, value), `${text} ${value}`).toBe(false)
    }
    expect(documentPrintsNumber('日期,2026/12/03', 2026)).toBe(false)
    expect(documentPrintsNumber('日期,2026/12/03', 12)).toBe(false)
    expect(documentPrintsNumber('日期,2026/12/03', 3)).toBe(false)
  })

  it('值域: 非 ASCII 空白、CJK 逗号日期与中文时间拼写', () => {
    for (const sep of ['\t', '\n', '\u3000', '\u00a0']) {
      expect(documentPrintsNumber(`2026年12月3日${sep}12:30`, 12), JSON.stringify(sep)).toBe(false)
      expect(documentPrintsNumber(`2026/12/03${sep}12:30`, 12), JSON.stringify(sep)).toBe(false)
    }
    expect(documentPrintsNumber('日期,2026年12月3日 12:30', 12)).toBe(false)
    expect(documentPrintsNumber('日期,2026年12月3日 12时30分', 12)).toBe(false)
    expect(documentPrintsNumber('日期,2026年12月3日 12:30:00+08:00', 8)).toBe(false)
    for (const text of ['2026年12月3日 12时30', '2026年12月3日 12点30分', '2026年12月3日 下午3点']) {
      expect(documentPrintsNumber(text, 12), text).toBe(false)
      expect(documentPrintsNumber(text, 3), text).toBe(false)
    }
    expect(documentPrintsNumber('20 日均线', 20)).toBe(true)
    expect(documentPrintsNumber('5 日线', 5)).toBe(true)
    expect(documentPrintsNumber('50 日本企业', 50)).toBe(true)
  })

  it('值域: 期限与货币单位不被日期分支误伤', () => {
    const text = '合同期 5 年，期限 3 个月，价格 500 日元。'
    expect(documentPrintsNumber(text, 5)).toBe(true)
    expect(documentPrintsNumber(text, 3)).toBe(true)
    expect(documentPrintsNumber(text, 500)).toBe(true)
    expect(documentPrintsNumber('亏损 (500日元)', -500)).toBe(true)
  })

  it('表示: 四种日期拼写同判跳过', () => {
    const spellings = ['2026-12-03', '2026/12/03', '2026.12.03', '2026年12月3日']
    for (const date of spellings) {
      expect(documentPrintsNumber(`报告日期 ${date}。`, 2026), date).toBe(false)
    }
    expect(documentPrintsNumber('报告日期 2026-12-03T01:00:00Z。', 2026)).toBe(false)
  })

  it('时序: 日期年份不再让 host-recomputed 成立', () => {
    const check = crossCheckDeclaredNumbers('截至 2026年12月3日。', [{ label: '年份', value: 2026, kind: 'figure' }])
    expect(check.verified).toEqual([])
    expect(check.mismatches).toHaveLength(1)
    const root = tempRoot('r5-848-')
    const v = writeTinyBundle(root, '# 报告\n\n截至 2026年12月3日。\n', [
      { label: '年份', value: 2026, script: '2000+26' },
    ])
    expect(v?.trust).toBe('seat-declared')
  })
})

describe('Round-5 S2 BUG-849 accounting parens with unit words', () => {
  it('值域: 括号内带单位仍按负数', () => {
    expect(documentPrintsNumber('亏损 (500元)', -500)).toBe(true)
    expect(documentPrintsNumber('亏损 (500元)', 500)).toBe(false)
    expect(documentPrintsNumber('亏损 (500万元)', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (¥1,200元)', -1200)).toBe(true)
  })

  it('表示: 括号内外单位写法同判', () => {
    expect(documentPrintsNumber('亏损 (500) 万元', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500万元)', -5_000_000)).toBe(true)
    expect(documentPrintsNumber('亏损 (500元)', -500)).toBe(true)
  })

  it('表示: 其它货币单位同判', () => {
    for (const unit of ['人民币', '美元', '港元', '欧元', '日元', '英镑', '圆', '块']) {
      expect(documentPrintsNumber(`亏损 (500${unit})`, -500), unit).toBe(true)
      expect(documentPrintsNumber(`亏损 (500${unit})`, 500), unit).toBe(false)
    }
  })

  it('时序: 括号带单位的负声明可被 host-recomputed 接受', () => {
    const check = crossCheckDeclaredNumbers('亏损 (500元)。', [{ label: '亏损', value: -500, kind: 'figure' }])
    expect(check.verified).toEqual(['亏损'])
    expect(crossCheckDeclaredNumbers('亏损 (500元)。', [{ label: '亏损', value: 500, kind: 'figure' }]).mismatches).toHaveLength(1)
  })
})

describe('Round-5 S2 BUG-850 host-recomputed receipt row display', () => {
  it('值域: 1e-21 回执值保留原值', () => {
    const root = tempRoot('r5-850-value-')
    const v = writeTinyBundle(root, '# 概率报告\n\n概率 1e-21。\n', [
      { label: '概率', value: 1e-21, script: '0.000000000000000000001' },
    ])
    // F4=A: seat-written verification.json is display-only → seat-declared (no green badge).
    expect(v?.trust).toBe('seat-declared')
    expect(v?.rows?.[0]?.value).not.toBe('0')
    expect(v?.rows?.[0]?.value).toBe(String(1e-21))
  })

  it('表示: 两处回执行同一 formatter', () => {
    const root = tempRoot('r5-850-repr-')
    const v = writeTinyBundle(root, '# 报告\n\n数值 1234.5。\n', [
      { label: '数值', value: 1234.5, script: '1234.5' },
    ])
    expect(v?.rows?.[0]?.value).toBe('1,234.5')
    const tiny = writeTinyBundle(tempRoot('r5-850-repr2-'), '# 概率报告\n\n概率 1e-21。\n', [
      { label: '概率', value: 1e-21, script: '0.000000000000000000001' },
    ])
    expect(tiny?.rows?.[0]?.value).toBe(String(1e-21))
  })

  it('时序: 席位自报行保留真值但不再授绿标（F4=A）', () => {
    const root = tempRoot('r5-850-time-')
    const v = writeTinyBundle(root, '# 概率报告\n\n概率 1e-21。\n', [
      { label: '概率', value: 1e-21, script: '0.000000000000000000001' },
    ])
    expect(v?.trust).toBe('seat-declared')
    expect(v?.rows?.[0]?.ok).toBeUndefined()
    expect(v?.trustReason).toContain('verify_deliverable')
    expect(Number(v?.rows?.[0]?.value)).toBeCloseTo(1e-21, 30)
  })
})

describe('Round-5 S2 BUG-851 citation path spelling parity', () => {
  function setupWorkspace(): string {
    const ws = tempRoot('r5-851-')
    mkdirSync(join(ws, 'sub'), { recursive: true })
    writeFileSync(join(ws, 'plain.md'), 'line 1\nline 2\n', 'utf8')
    writeFileSync(join(ws, 'sub', 'inner.md'), 'inner 1\n', 'utf8')
    return ws
  }

  function citationsOk(ws: string, target: string): boolean {
    const verdict = checkCitations(ws, [{ target, claim: 'x' }])
    return verdict.kind === 'ok' && verdict.value.problems.length === 0
  }

  it('值域: 六种拼写两路同判接受', () => {
    const ws = setupWorkspace()
    const spellings = ['./plain.md', 'sub/../plain.md', 'sub/./inner.md', join(ws, 'plain.md'), 'sub//inner.md', 'sub\\inner.md']
    for (const target of spellings) {
      expect(citationsOk(ws, target), target).toBe(true)
      expect(readCitedSource(ws, target).ok, target).toBe(true)
    }
  })

  it('表示: 越界与缺失两路同判拒绝', () => {
    const ws = setupWorkspace()
    for (const target of ['../escape.md', 'missing.md', '']) {
      expect(citationsOk(ws, target), target).toBe(false)
      expect(readCitedSource(ws, target).ok, target).toBe(false)
    }
    expect(citationsOk(ws, 'plain.md')).toBe(true)
    expect(readCitedSource(ws, 'plain.md').ok).toBe(true)
  })

  it('表示: 点开头合法文件名不被当作越界', () => {
    const ws = setupWorkspace()
    writeFileSync(join(ws, '..hidden.md'), 'hidden line\n', 'utf8')
    expect(citationsOk(ws, '..hidden.md')).toBe(true)
    expect(readCitedSource(ws, '..hidden.md').ok).toBe(true)
  })

  it('表示: %20 解码后的真实文件路径被 helper 选中', () => {
    const ws = tempRoot('r5-851-pct-')
    mkdirSync(join(ws, 'sources'), { recursive: true })
    writeFileSync(join(ws, 'sources', 'Q3 Budget.md'), 'x\n', 'utf8')
    expect(resolveCitationWorkspacePaths(ws, 'sources/Q3%20Budget.md')).toContain(join(ws, 'sources', 'Q3 Budget.md'))
    expect(readCitedSource(ws, 'sources/Q3%20Budget.md').ok).toBe(true)
  })

  it('时序: 检查器通过的拼写阅读器可打开', () => {
    const ws = setupWorkspace()
    expect(citationsOk(ws, './plain.md')).toBe(true)
    const read = readCitedSource(ws, './plain.md')
    expect(read.ok).toBe(true)
    if (read.ok) expect(read.content).toContain('line 1')
  })
})
