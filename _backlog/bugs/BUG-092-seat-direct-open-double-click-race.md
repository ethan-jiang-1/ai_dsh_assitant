---
status: 修复就绪
severity: P2
opened: 2026-11-29
---

# BUG-092：幕僚室「1v1 直连」按钮缺少同步重入锁，双击懒专席并发发出两次 `/api/cabinet.seat-direct`

> 严重级别：P2（次要）｜发现：2026-11-29｜状态：修复就绪 ｜ 审查：—（出口前填）｜ 去向：—（出口前填）

## 症状

在「幕僚室与档案 → 席位与工作台」页面，快速双击尚未建会话的懒创建专席（「按需唤醒」）上的「1v1 直连」按钮（`[data-testid="dsha-seat-open-<id>"]`），浏览器在同一次交互内发出 2 个并发的 `POST /api/cabinet.seat-direct` 请求（实机 CDP 证据：`runtime/tmp/v4-v3-elastic-ux/elastic-v3-report.json` `V3_DirectAndHeader.seatDirectCallCount: 2`）。

## 根因（已确认）

[cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L57) 的 `openDirect` 与 [#L101](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L101) 的按钮均无同步 `ref` 重入锁或 `disabled` 忙态；而在等待首个 `api/cabinet.seat-direct` 返回期间，`seat.currentSessionId` 仍为 `undefined`，连续点击会直接重入 `store.openSeatDirect(seat.id)`。

## 复现

1. 打开「幕僚室与档案 → 席位与工作台」，找到带「按需唤醒 / Lazy」标且尚未建会话的专席（如 `finance`）。
2. 打开网络监控面板并快速双击该专席卡片上的「1v1 直连」按钮，可见网络层发出 2 条 `POST /api/cabinet.seat-direct`。

## 修复关联

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L57)
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L101)
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 为 `openDirect` 增加同步 `openingRef`（或按 `seat.id` 记录中的状态）重入防护，并在请求未决期禁用对应 `dsha-seat-open-${seat.id}` 按钮（如显示 `打开中…` / `Opening…`）。
2. 补齐客户端单测：连续同帧双击 `dsha-seat-open-<id>` 仅发起 1 次 `api/cabinet.seat-direct` 且按钮进入 `disabled` 态。
3. 实机 CDP 验证 `seatDirectCallCount === 1` 且 `pnpm check` 全绿。
