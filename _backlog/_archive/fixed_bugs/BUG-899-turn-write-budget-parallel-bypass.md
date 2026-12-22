---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-899：TurnWriteBudget 缺失在途预留，单步并发 10 个 write/edit 可整体绕过 hardLimit 与审批

> 严重级别：P1（并发竞态 / 预算绕过）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/ifc/budget.ts:62-135` 与 `src/host/ifc-hooks.ts:548-580,843-866`。

## 现象与现场证据
- 源码 `ifc-hooks.ts:548`（`tools/pre-execute`）只读取当前计数判断 `nextCount`，不做 in-flight 占位。
- 计数仅在 `tools/post-execute`（`:844`）执行完成后才调用 `recordCommittedWrite`。
- 当 `currentCount === 0` 时同一步并发 10 个 `write`/`edit`，全部评估为 `nextCount = 1 <= freeLimit (3)` 并静默放行，越过 `hardLimit (6)` 与 `ask-pre` 审批。

## 根因（读码确认）
- 检查（Check）与记账（Commit）分离在两个异步钩子阶段，中间缺少并发安全的预留（reserve）与失败/取消释放（release）。

## 复现
1. 在单回合（`count = 0`）并行发出 10 个指向授权区外或工作台内的 `write`/`edit` 工具调用。
2. 观察全部 10 个调用在 `pre-execute` 均返回 `silent`，完成后计数一次性跳至 10，期间零审批弹窗与零超额审计。

## 修复方案（候选，未选定）
- 方案 A：在 `TurnWriteBudget` 中增加 `inFlight` 预留计数（按 `callId` 在 `pre-execute` 占位，在 `tools/result` 或 `post-execute` 结算/释放）（代价：需确保中止/抛错路径不泄露 `inFlight`）。
- 方案 B：在 `pre-execute` 直接递增值，失败/拒绝时回滚（代价：逻辑等价但需细化多处异常出口）。

## 修好定义
- 值域：`tests/core/ifc-and-calc.spec.ts` `BUG-893 / BUG-894 / BUG-899 / BUG-902` — 覆盖并发预留、重复 callId 去重、commit 释放与 abort 释放。
- 表示：同上 `it()` — c1/c2/c3/c4 依次 `silent/silent/warn-post/ask-pre`。
- 时序：同上 `it()` — 验证 `recordCommittedWrite` 释放 inFlight 后总数不变。
- 相反证据：既有单线程写预算与 `never`-approval overflow 测试全绿。
