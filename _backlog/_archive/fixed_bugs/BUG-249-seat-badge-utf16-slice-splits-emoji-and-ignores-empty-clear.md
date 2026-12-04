---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-249：`handlePostSeat` 用 UTF-16 `.slice(0, 4)` 截断复合 Emoji 徽章产生残缺代理对，且编辑清空 `badge` 被静默忽略

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 创建、克隆或更新席位时若填入合成 Emoji 徽章（例如 `🧑‍💼`，UTF-16 长度为 5 个码元），后端执行 `badge.trim().slice(0, 4)` 按 UTF-16 下标硬切，将尾部高代理码元截断并保存成畸形字符串 `"🧑‍\ud83d"` 写入 `cabinet.yaml`。
2. 在 `update` 编辑席位时若客户端传空字符串 `badge: ""`，后端因 `body.badge.trim() !== ''` 条件静默回退保留 `existing.badge`，未做校验报错也未重置默认值。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L488-L606)（第 488、544、605 行均使用 `body.badge.trim().slice(0, 4)`）。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs` 传入 `badge: "🧑‍💼"`，随后 `update` 传 `badge: ""`）：
   - `[R2] emojiBadgeRes: {"badgeVal":"🧑‍\ud83d","codeUnits":["1f9d1","200d","d83d"],"hasReplacementOrHalf":true,"afterClearBadge":"🧑‍\ud83d"}`

## 修复方案（候选，未选定）

- 改用字素簇或至少 `Array.from(raw.trim()).slice(0, 2).join('')`（或 `Intl.Segmenter`）截取 `badge`，并在编辑态明确处理空字符串（报错提示必填或重置为 `displayName` 首字，而非悄悄沿用旧值）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
