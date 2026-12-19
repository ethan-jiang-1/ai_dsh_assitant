---
status: 排查中
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-709：SourceLinkedReader 在 verificationTrust === undefined 时渲染绿色「机械复核结果」，且 row.ok 未校验宿主复算

> 严重级别：P1（UI 信任态 fail-open，未经宿主复算的数据也可显示绿标）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/product.md` 的核验信任态合同与 `source-linked-reader.tsx`，静态确认仅 `seat-declared` 才告警、其余含 `undefined` 渲染绿标，且 `row.ok === true` 未经 `verificationTrust` 校验。

## 现象与现场证据
- 读码检查 [source-linked-reader.tsx](../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx#L90-L97) 与 [source-linked-reader.tsx](../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx#L204-L224)：仅 `verificationTrust === "seat-declared"` 渲染警告，其余（含 `undefined`）渲染绿色 `styles.cOk` 与「机械复核结果」，且任意 `row.ok === true` 直接加粗变绿。
- 读码检查 [reader-model.ts](../../packages/dsh-smart-assistant/src/client/reader/reader-model.ts#L151-L159)：`buildVerifyRows` 输出不含 `verificationTrust`。

## 根因（读码确认）
- UI 信任态判定写成黑名单（`=== "seat-declared"` 才告警）而非白名单（`=== "host-recomputed"` 才变绿）。

## 复现
1. 构造 `V4SourceLinkedReader` 传入 `verificationTrust: undefined` 与 `verificationRows: [{ label: "Total", value: "100", ok: true }]`。
2. 渲染 `SourceLinkedReader`，观察显示绿色「机械复核结果」及绿色 `cOk` 单元格。

## 修复方案（候选，未选定）
- 方案 A：改为白名单 `const isHostVerified = reader.verificationTrust === "host-recomputed"`，仅其为真时渲染绿标与行级绿勾（代价：无）。
- 方案 B：将 `verificationTrust` 在类型上设为必填字段，移除 `undefined`（代价：需补齐全部构造点类型）。
