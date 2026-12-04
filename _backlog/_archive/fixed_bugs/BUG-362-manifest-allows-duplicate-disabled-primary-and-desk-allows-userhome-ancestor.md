---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-362：`validateCabinetManifest` 放行失效 `primary`/幽灵 `canConsult`，且 `validateDeskDir` 放行 `userHome` 祖先目录

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `validateCabinetManifest` 仅检查是否存在至少一个 `primary: true` 席位，却允许同时存在多个 `primary: true`（包含已 `disabled: true` 的席位）、允许 `canConsult` 指向根本不存在的幽灵席位 ID、也允许不存在的 `skills` 名称通过清单校验（返回 `kind: 'ok'`）。
2. 当用户自定义 `DSH_HOME` 位于 `userHome` 之外时，`validateDeskDir` 只检查了 `deskDir === userHome` 与 `isInsideDir(sessionsDir, deskDir)`，未检查 `isInsideDir(userHome, deskDir)`，导致将干净工作台设在 `userHome` 的祖先目录（例如 `/Users`）竟返回 `{ ok: true }`，把所有用户的家目录文档暴露进工作台。

## 复现线索

1. 源码位置：[store.ts](../../../packages/cabinet-core/src/roster/store.ts#L96-L210) 与 [store.ts](../../../packages/cabinet-core/src/roster/store.ts#L347-L420)。
2. `tsx` 直接实测输出：
   - `[CORE8B] manifestDisabledPrimaryAndGhostConsult: "ok"`（1 个禁用 `primary: true` + 1 个启用 `primary: true` + `canConsult: ['ghost-id']` + `skills: ['nonexistent-skill']`）。
   - `[CORE10] deskAtParentOfUserHome: { ok: true, canonicalPath: '/Users', warnings: [] }`。

## 修复方案（候选，未选定）

- `validateCabinetManifest` 校验 `primary: true` 唯一且未禁用，且 `canConsult` 元素均指向清单内真实未删席位。
- `validateDeskDir` 对任何包住 `userHome`、`dshHome` 或 `dataDir` 的父/祖先目录一并拦截。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
