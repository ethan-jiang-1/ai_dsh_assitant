---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-259：`sessionParent` 父子血缘仅存内存且 `agent/created` 监听未判活，宿主重启或热重载后污点继承断裂

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `CabinetHostService` 使用纯内存 `private readonly sessionParent = new Map<string, string>()` 维护子代理到父会话的血缘关系，且仅在当前进程收到 `agent/created` 时登记 `header.parentSession`。一旦插件热重载（HMR）、服务重启或恢复磁盘上已有子代理会话，`parentChainOf(sid)` 对未在本进程重新触发 `agent/created` 的子代返回空数组 `[]`，致使 `host.taint.effective(sid, host.parentChainOf(sid))` 丢失父代/祖父代的外网或非信任数据污点继承。
2. `brain-hooks.ts` 中的 `ctx.on('agent/created')`（第 394 行）未像其它宿主事件那样校验宿主实例活跃守卫（`isActive()`），停用或重载窗口期间的滞留回调仍可能操作旧生命周期绑定。

## 复现线索

1. 源码位置：
   - [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L114) `sessionParent` 声明、第 215 行写入以及第 303–317 行 `parentChainOf`。
   - [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L394-L397) 未判活的 `ctx.on('agent/created')`。

## 修复方案（候选，未选定）

- 为 `parentChainOf` 补充从 DSH 会话头元数据或持久化账本惰性回溯父会话 ID 的兜底（并缓存结果），确保跨重启与 HMR 后血缘链不断裂。
- 在 `brain-hooks.ts` 的事件回调首行补齐生命周期活跃检查，并按生命周期清理监听器。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
