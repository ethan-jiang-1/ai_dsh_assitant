---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-928：growth/telemetry.ts 损坏或数组 JSON fail-open 为空库，任意写操作无隔离清空全部遥测与范例

> 严重级别：P1（损坏 fail-open / 数据清空）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/growth/telemetry.ts:35-55,88,121,142` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `telemetry.ts:35-55` 在 `JSON.parse` 抛错或传入 `[]`（满足 `typeof === 'object'`）时静默返回 `EMPTY_TELEMETRY`。
- 实跑探针输出：`P_TELEMETRY: {"schemaVersion":1,"skills":{},"knowledge":{},"memories":{},"goldenDeliverables":[],"knowledgeGaps":[]}`。
- 所有写函数（`recordGrowthHit` 等）直接读取该空对象并落盘覆写，无 `quarantineCorruptFile`。

## 根因（读码确认）
- `loadGrowthTelemetry` 未采用 `ReadResult` 三态契约，亦未校验 `!Array.isArray(parsed)`。

## 复现
1. 向 `shared/growth-telemetry.json` 写入 `{bad`。
2. 调用 `loadGrowthTelemetry(dataDir)`（或触发 `recordGrowthHit`），确认无报错返回空库并覆盖原文件。

## 修复方案（候选，未选定）
- 方案 A：将 `loadGrowthTelemetry` 升级为 `ReadResult`（拒 `Array.isArray`），损坏时写操作先 `quarantineCorruptFile` 或拒写（代价：小幅改动调用方）。
- 方案 B：在 `loadGrowthTelemetry` 捕获异常后先 `quarantineCorruptFile` 并打 warn 日志（代价：仍可能在瞬时读错时误隔离）。
