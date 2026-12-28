---
status: 排查中
severity: P2
opened: 2026-12-29
source: audit
classes: [M6, M8]
---

# BUG-1121：事实与依据 同时是 memo Facts 与证据节：计算步骤被当引用判 missing-local-file

> 严重级别：P2｜发现：2026-12-29（audit）｜状态：排查中

## 抓法
- 第三轮 live 失败 `l2-budget-report-verify-present` t1 的 transcript：模型在 `## 事实与依据` 下写 `### 计算过程` 无引用算式 bullet，`verify_deliverable` 回 `VERIFICATION FAILED … citation "总预算 = 1000 + 500 = **1500**" invalid (missing-local-file)`。
- 直接探针：`citationsFromRecord('## 事实与依据\n- 总预算 = 1000 + 500 = **1500**')` 把整条 bullet 文本当 citation target；而 `checkDecisionMemo` 同时把 `## 事实与依据` 当合法 Facts 节。

## 最早可拦截层
- 层：L3（`verify_deliverable` 的行为测试）。缺一条「同一标题双门语义」的跨门契约测试。

## 现象与现场证据
- `core/verify/memo-gate.ts:27`：`MEMO_SECTION_ALIASES.Facts` 含 `事实与依据`。
- `core/verify/citations.ts:354-364`：`isEvidenceHeading` 按 `与` 拆复合标题，`依据` 命中 `EVIDENCE_HEADINGS_PREFIX` → 同一标题又是证据节。
- `core/verify/citations.ts:515`：证据节 bullet 无路径/链接时 fallback 把整段文本当 citation target（`missing-local-file`）。
- `core/verify/citations.ts:499-510`：证据节内的 `### 计算过程` 子标题不结束证据节 → 算式 bullet 被逐条当引用。
- 现场：`runtime/reports/evals/eval-live-2026-12-28T13-43-58-202Z.json` → `l2-budget-report-verify-present` t1 `failureDetails`。

## 根因（读码确认）
- 同一标题被两门同时拥有且语义不同：memo Facts 允许计算/假设/未引用 prose，证据节要求每条 bullet 都是引用。第三轮试过两种修法都被 fresh-context 对抗审查证伪并已回退：① 让 `事实与依据` 只归 memo gate → 该节引用不再被核验（false green，审查 P1）；② 软证据（该节只提取明确路径）→ 丢 bare path / 含空格文件名 / `file:` / 绝对路径等（回归）。故只留卡，未修。

## 复现
1. `citationsFromRecord('## 事实与依据\n- 总预算 = 1000 + 500 = **1500**')` → target 为整条 bullet 文本。
2. 对一份含 `## 事实与依据` + `### 计算过程` 算式 bullet 的交付物跑 `verify_deliverable` → 报 missing-local-file。

## 修复方案（候选，未选定）
- 方案 A：在契约层裁所有权（`事实与依据` 归 memo Facts，证据列表改用 `## 证据`），citations 只认证据节，并加模型可见指引 + 跨门不变量测试（代价：该节引用不再被核验，需另补 Facts 引用核验）。
- 方案 B：软证据（只提取明确路径，不把 prose 当 target）——需解决 bare path / 空格文件名 / 绝对路径 / scheme 的 target 识别回归后再议（本轮已证伪）。
- 本轮只做 C：`verify_deliverable` 工具描述 + `work-delivery` skill 已加指引「证据节每条 bullet 必须是真引用；算式推导放独立顶级 `## 计算过程` 节」。
