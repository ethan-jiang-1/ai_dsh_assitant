---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-915：extractDocumentNumbers 将 $5k/$5m/$5b/$5T/$5bn/$5mn/$5MM 误解析为 5，假数字获 host-recomputed

> 严重级别：P1（核验可信度伪造 / 数量级错 10³–10¹² 倍）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
对 `src/core/verify/verification-trust.ts:43,86-96` 执行边界变异探针（Node 24 实跑）。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/verify/verification-trust.ts:43`：`const SI_FINANCE_SUFFIX_RE = /^[KMB](?![A-Za-z])/u`（仅大写单字母，漏小写与复合后缀）。
- 实跑探针输出：`P_VTRUST: {"m":[5],"k":[5],"T":[5],"bn":[5],...,"spoof":"host-recomputed"}`。
- `assessSeatVerification({ documentText: "营收 $5m", declared: [{ label: "rev", value: 5, kind: "figure" }] })` 直接返回 `trust: "host-recomputed"`。

## 根因（读码确认）
- 正则未覆盖小写 `k/m/b`、`T/t`、`bn/mn/MM/K/M/B` 等金融量纲后缀，导致剥离失败并将裸系数 `5` 当作文档证据。

## 复现
1. 调用 `assessSeatVerification({ documentText: "营收 $5m", declared: [{ label: "rev", value: 5, kind: "figure" }] })`。
2. 确认返回 `trust: "host-recomputed"`。

## 修复方案（候选，未选定）
- 方案 A：扩展量纲表统一大小写不敏感匹配 `k/m/b/t/mn/bn/mm` 并按真实乘数展开（或至少将未知紧随字母后缀的数值排除在裸数证据外）（代价：需确认不误伤普通英文单词）。
- 方案 B：仅给 `SI_FINANCE_SUFFIX_RE` 加 `i` 标志并补 `T`（代价：仍漏 `bn`/`mn`/`MM`）。

## 修好定义
- 值域：`tests/core/verify-invariants.spec.ts` `BUG-915 / BUG-916 / BUG-917` — 全 7 种后缀均返回 `[]` 且 `seat-declared`。
- 表示：注：财务信任链路优先防量级伪造，小写 `m`/`mm` 亦统一拒为歧义后缀（`ms`/`km`/`min`/`kg` 仍放行）。
- 时序：不适用 + 理由：纯词法解析。
- 相反证据：200 轮随机 Mulberry32 属性测试全绿。
