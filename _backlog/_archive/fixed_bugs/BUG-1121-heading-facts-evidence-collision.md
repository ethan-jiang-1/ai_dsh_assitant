---
status: 已修
severity: P2
opened: 2026-12-29
source: audit
classes: [M6, M8]
---

# BUG-1121：事实与依据 同时是 memo Facts 与证据节：计算步骤被当引用判 missing-local-file

> 严重级别：P2｜发现：2026-12-29（audit）｜状态：已修｜审查：agent（fresh-context 4-shot 对抗复核 3c26cd05 证伪 mixed 启发式并拦截 4 项 P1；复审 da8d9ff1 修正 (?<!不涉)(?<!未涉)及 与空标题归一化后 PASS）｜去向：none

## 抓法
- 第三轮 live 失败 `l2-budget-report-verify-present` t1 的 transcript：模型在 `## 事实与依据` 下写 `### 计算过程` 无引用算式 bullet，`verify_deliverable` 回 `VERIFICATION FAILED … citation "总预算 = 1000 + 500 = **1500**" invalid (missing-local-file)`。
- 直接探针：`citationsFromRecord('## 事实与依据\n- 总预算 = 1000 + 500 = **1500**')` 把整条 bullet 文本当 citation target；而 `checkDecisionMemo` 同时把 `## 事实与依据` 当合法 Facts 节。

## 最早可拦截层
- 层：L3（`verify_deliverable` 的行为测试）。缺一条「同一标题双门语义」的跨门契约测试。

## 现象与现场证据
- 修复前 `core/verify/memo-gate.ts:27`：`MEMO_SECTION_ALIASES.Facts` 含 `事实与依据`。
- 修复前 `core/verify/citations.ts:354-364`：`isEvidenceHeading` 按 `与` 拆复合标题，`依据` 命中 `EVIDENCE_HEADINGS_PREFIX` → 同一标题又是证据节。
- `core/verify/citations.ts` 证据节 bullet 无路径/链接时 fallback 把整段文本当 citation target（`missing-local-file`）。
- 证据节内的 `### 计算过程` 子标题不结束证据节 → 算式 bullet 被逐条当引用。
- 现场：`runtime/reports/evals/eval-live-2026-12-28T13-43-58-202Z.json` → `l2-budget-report-verify-present` t1 `failureDetails`。

## 根因（读码确认）
- 同一标题被两门同时拥有且语义不同，且两门各自维护一套标题规范化与复合切分逻辑（M6 + M8）：`memo-gate.ts` 的 `MEMO_SECTION_ALIASES.Facts` 主动宣传复合标题 `事实与依据`，把作者引导进同时触发严格引用核验的双主标题。
- 三轮独立对抗审查已证伪两种备选修法：① 让 `事实与依据` 只归 memo gate → 该节引用不再被核验（false green，审查 P1）；② `mixed` / 软证据正则启发式（首轮 4 枪复核 `3c26cd05`）→ 在 IFC 硬门/污点绕过（`#section=`/`#page=`、空格/中文/反斜杠路径、`tel:`/`vbscript:`、裸目录）、`trimUnbalancedClosing` 平方级 DoS、H5/H6 降级与 prose 误报（`` `cloud` — … ``、`` `MB/s` ``、`` `Node.js` ``、`Q3:1500`、`CI/CD`）间存在不可约冲突。

## 复现
1. 修复前 `missingMemoSectionMessage('Facts', ['假设'])` 输出包含 `事实与依据`，引导模型使用双主标题。
2. `citationsFromRecord('## 事实与依据\n- 总预算 = 1000 + 500 = **1500**')` → 仍按严格模式将该条视为引用（兼容保留，防止跳过核验/污点检查）。

## 修复方案（已选定）
- **L1 标题所有权分治（零启发式、零绕过）**：
  1. 新建零依赖纯模块 `packages/dsh-smart-assistant/src/core/verify/headings.ts` 统一 `MEMO_SECTIONS`、`MEMO_SECTION_ALIASES`、`normalizeVerifyHeading`（含 `unwrapHeadingOuter`，修复前导空白、嵌套强调编号与空标题 `## `）与 `classifyVerifyHeading`；`memo-gate.ts` 与 `citations.ts` 均改消费同一单源模块。
  2. 从 `MEMO_SECTION_ALIASES.Facts` 移除 `'事实与依据'`（现为 `['Facts', '事实', '已知事实', '现状']`），使对外宣传的 memo 别名与证据标题彻底不相交（`missingMemoSectionMessage` 不再引导作者进入双主标题）；同时 `## 事实与依据` 仍通过 `事实` + `与` 复合切分保持 `checkDecisionMemo` 向后兼容，并在 `citations.ts` 保持 100% 严格引用 / 硬门 / 污点核验。
  3. 复合切分保留两门忠实契约：`MEMO_COMPOUND_SPLIT_RE` 不含 `及`（防止 `## 未涉及假设` / `## 涉及事实` 假过），`EVIDENCE_COMPOUND_SPLIT_RE` 使用 `(?<!不涉)(?<!未涉)及`（保留 `## 涉及证据*` 严格核验，排除 `## 不涉及证据` / `## 未涉及证据`）。
  4. **已知延后微文案（不阻断）**：`verify-deliverable-tool.ts:199`（及 10 份 prompt snapshot）中 `"the memo Facts alias ## 事实与依据 counts too"` 仍对运行态成立（复合标题仍计 `Facts` 且严格核验引用），为保持 `pins.prompt_sha`（`461599b`）鲜活、避免无 live 重跑橡皮图章，本次刻意不改该句；留待下次 prompt / Track C live 刷新周期顺手改为 `"compound heading"`。

## 修好定义
- 值域：`tests/core/citations-heading.spec.ts` 覆盖 `MEMO_SECTION_ALIASES` 全桶与 `classifyVerifyHeading(...).isEvidence === false`、`missingMemoSectionMessage('Facts', ['假设'])` 不含 `事实与依据`、`## 事实与依据` 双门兼容，以及 `## 涉及证据*` / `## 不涉及证据` / `## 未涉及证据` / `## 证据不可用` / `## 事实与依据不可用`
- 表示：`tests/core/citations-heading.spec.ts` 覆盖 `  ## 证据`、`## **证据：**`、`## 一、证据：`、`## **1. 证据**：`、`## 1. **一、证据**：`、`### 2. **证据**：`、`## ` 等归一化形态；`citations.ts:10` 模块注释同步去误导
- 时序：纯同步无状态标题分类与文档扫描，无并发/异步状态（已确认 `core/verify/headings.ts` 零共享可变状态、零 `node:*`、零 `@deepseek-ai/*`）
- 相反证据：`tests/core/citations-heading.spec.ts` 验证 `## 事实` + `### 计算过程` 算式返回 `[]` 且 `## 证据` / `## 事实与依据` 仍严格抓获 `` `confidential/secret-deal.md#section=CONFIDENTIAL` ``、`` `inbox/budget.xlsx#page=2` ``、`` `evidence` ``、`file:///etc/passwd`、`/etc/passwd`、`../outside.md`、`##### 附注\n- data/missing.csv`；`## 未涉及假设` / `## 涉及事实` 返回 `[]`；4 项突变校验均会打红对应断言
- 升维：无法在 `citations.ts` 内部靠软证据/mixed 正则猜自然语言 prose（经 3 轮对抗审查证伪：存在不可约的安全绕过与 prose 误报冲突），因此升维为 L1 单源标题分类器 + 消除双主别名宣传 + 严格引用核验不降级
- L1重构：新增单源纯模块 `src/core/verify/headings.ts` 收口 `memo-gate.ts` 与 `citations.ts` 两套重复标题规范化/分类实现（M6），并从 `MEMO_SECTION_ALIASES.Facts` 删除双主标题 `'事实与依据'`、用 `citations-heading.spec.ts` 跨门不相交不变量固化（M8）
