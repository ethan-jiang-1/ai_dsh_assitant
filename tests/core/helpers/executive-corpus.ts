/**
 * Shared realistic Chinese-executive + financial + adversarial corpus (not a `*.spec.ts`, per
 * `test-asset-ladder`: helpers live outside test include globs).
 *
 * Consumed by both `tests/core/executive-corpus-invariants.spec.ts` and
 * `tests/client/markdown-corpus.spec.ts` so every verifier, parser, and renderer stays honest
 * against real bilingual executive prose, financial numbers, code blocks, and hostile inputs.
 */

export const EXECUTIVE_MEMO_CORPUS = `# 推荐方案：Q4 预算与采购策略

## 1. 事实
### 1.1 核心财务事实
- 预算总额 7.5万元（¥75,000.00），单价 ¥300.00，精确单耗 1,234.567 元，营收规模 5亿元。
- 利润率满足 0 < margin && margin > 0.15 时触发分红，占比 12.50%，余额 0.00 元。
- 联系财务总监 <cfo@example.com> 确认最终打款口径；参考 [100%预算](100%_budget.md) 与 [报告](%E6%8A%A5%E5%91%8A.md)。

\`\`\`ts
# Assumptions
// TODO: example code comment — must be ignored by memo/link gates
const budgets = new Map<string, number>()
const one = 1800000
const online = true
// [示例断链](does-not-exist.md)
\`\`\`

## 2. 假设
### 2.1 汇率与税率假设
- 汇率维持稳定，税率口径沿用上季标准。

## 3. 备选方案
### 方案 A：内部核算并分阶段采购
- 总成本 7.5万元，风险可控。

### 方案 B：外部直采
- 交付更快但单价高 12.50%。

## 4. 建议
- 采纳方案 A，兼顾成本纪律与交付节奏。

## 5. 未决问题
- 请拍板首批预算释放时间窗口。

## 依据
- \`100%_budget.md\` — 费用拆解底表
`

export const RFC4180_MULTILINE_CSV = [
  '\uFEFFitem,note,amount',
  '"研发服务器","第一行说明',
  '第二行含""引号""与逗号,补充","1,234.56"',
  '"办公采购","正常单行","500"',
  '',
].join('\n')

export const FINANCIAL_NUMBER_CASES: ReadonlyArray<{
  readonly label: string
  readonly value: number
  readonly printedText: string
  readonly expression: string
}> = [
  { label: '总额万无空格', value: 75_000, printedText: '预算总额 7.5万元', expression: '750000 / 10' },
  { label: '营收亿无空格', value: 500_000_000, printedText: '营收规模 5亿元', expression: '1000000000 / 2' },
  { label: '财务两位尾零', value: 300, printedText: '单价 ¥300.00', expression: '7500 / 25' },
  { label: '千分位两位尾零', value: 75_000, printedText: '总额 ¥75,000.00', expression: '(50000 + 25000) / 1' },
  { label: '百分位尾零', value: 12.5, printedText: '占比 12.50%', expression: '25 / 2' },
  { label: '三位小数千分位', value: 1234.567, printedText: '精确单耗 1,234.567 元', expression: '1234.567' },
  { label: '零值两位尾零', value: 0, printedText: '余额 0.00 元', expression: '100 - 100' },
]
