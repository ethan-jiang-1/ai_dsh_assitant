---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-084：左栏「开启新篇章」轮转遇并发更新抛 `revision conflict` 未捕获异常，且旧日程可能在清单提交失败前已被删除

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（73 tests / 17 gates）与核心/客户端回归单测，同步对齐 `docs/contracts/data-model.md` 6 步协议顺序｜去向：none（既定轮转原子性与错误处理对齐）
> 可关闭：是

## 症状

1. 在左栏悬停席位行并点击 `⋯ → 开启新篇章（轮转会话并迁日程）` 时（`runtime/tmp/v2-ux-hunt/shots/h04-sidebar-more-menu.png`、`h05-after-sidebar-rotate.png`），若该席位有历史对话，会先异步运行记忆整理（`onBeforeRotate`），期间按钮关闭菜单后没有任何页面等待提示；
2. 若在轮转在途期间发生并发清单更新（例如紧接着编辑/停用席位），控制台直接抛出未捕获 Promise 异常：`Error: cabinet.yaml revision conflict: expected 2, found 3`（`hunt-report.json` `exceptions[0]`），页面仍停留在旧会话，而此时 Step 3–4 可能已经向新会话重建了日程并从旧会话删除了原日程。

## 根因（已确认）

1. **宿主侧状态机顺序风险**：[rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts) 原在耗时可变的异步 `onBeforeRotate` 之前就锁死了 `input.manifest.revision`，且在 `saveManifest` 乐观锁提交之前就执行了旧会话的 `deleteSchedule`，一旦提交遇到并发 revision 冲突，旧会话日程已被误删。
2. **客户端未捕获异常与无等待反馈**：[sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 的 `RotateSeatMenuItem` 使用 `void store.mutateSeat(...).then(...)` 且未挂错误处理回调，也未在轮转在途给出侧栏行进度反馈。

## 复现

1. 给 `机要秘书` 完成 1 轮对话并创建 1 项日程，点击左栏行 `⋯ → 开启新篇章`。
2. 在异步整理期间触发另一次席位变更（如停用/编辑其他席位），触发浏览器未捕获异常 `cabinet.yaml revision conflict`。

## 修复关联

- [rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts)（`RotationPorts` 新增 `readManifest`；`executeSeatRotation` 与 `executeDeskRelocation` 在 `onBeforeRotate` 后读取最新清单、先重建新日程但不删旧日程、在最新 revision 上乐观重试提交 `cabinet.yaml`、失败时回滚新日程与孤儿会话且绝不触碰旧日程、提交成功后再删旧日程并归档旧会话）
- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)（向轮转与搬家注入 `readManifest: () => host.getManifest()`、单席防重入锁 `rotatingSeats`、有界 8s `onBeforeRotate` 超时）
- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts) & [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)（追踪 `rotatingSeatId` 在左栏席位徽章呈现 `…` / `data-rotating="true"` 轮转进度；`RotateSeatMenuItem` 捕获失败写入 `store.setError` 消除未捕获异常）
- [data-model.md](../../../docs/contracts/data-model.md)（同步更新 §三 6 步协议顺序说明）
- [roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. `rotateSeat` / `executeSeatRotation` 在完成 `onBeforeRotate` 后基于最新 manifest 构造更新（并支持乐观重试），调整清理顺序使失败回滚时绝不误删旧会话定时日程。
2. `RotateSeatMenuItem` 补充错误处理（避免未捕获异常）及合理的轮转处理反馈。
3. 在核心单测与客户端单测覆盖并发 revision 冲突恢复与错误捕获，通过 `pnpm check`。

## 验收证据

- 核心单测：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) 验证并发无关更新在 `onBeforeRotate` 期间递增 revision 时无缝合并重试并保留并发编辑，同时验证提交永久失败时回滚新日程与孤儿会话、旧日程零误删；
- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证左栏轮转在途显示 `data-rotating="true"` / `…` 且请求拒绝被优雅写入 `store.error`（零未捕获 Promise 异常）。
