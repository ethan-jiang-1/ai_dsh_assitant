---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-927：loadMatters 静默跳过字段异常条目，下次 saveMatters 无隔离永久删除专事

> 严重级别：P1（损坏 fail-open / 静默丢数据）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/roster/matters.ts:108,168` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `matters.ts:108`：`if (!matterId || !title || !originSessionId || !sessionId || status === undefined || !createdAt) continue`。
- 实跑探针输出：`P_MATTERS: {"kind":"ok","ids":["m1"]}`（`status: "typo_status"` 的 `m2` 被静默丢弃，未返回 `corrupt`）。

## 根因（读码确认）
- `loadMatters` 的宽松跳过策略掩盖了单条记录损坏，导致下次 `saveMatters` 绕过 `quarantineCorruptFile` 永久抹除记录。

## 复现
1. 向 `shared/matters.json` 写入 1 条正常专事 `m1` 与 1 条 `status: "typo_status"` 的 `m2`。
2. 调用 `loadMatters(dataDir)`，观察返回 `{ kind: "ok", value: [m1] }`。

## 修复方案（候选，未选定）
- 方案 A：遇任一非法专事条目即返回 `corrupt`（阻止下次静默覆盖，并列出损坏下标/ID）（代价：单条坏数据需经隔离修复后才能写回）。
- 方案 B：保留未知字段条目原样透传或单独落入 `quarantine` 列表（代价：实现较复杂）。
