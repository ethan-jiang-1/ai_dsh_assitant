---
status: 已修
severity: P2
opened: 2026-11-28
---

# BUG-089：本地操作横幅会掩盖 `state.error` 网络错误，且全局错误横幅无关闭按钮及英文报错透出

> 严重级别：P2（次要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（75 tests / 17 gates）与无头 Chrome CDP 断网实测（中文网络错误优先展示且可关闭）｜去向：none（既定错误反馈与国际化对齐）
> 可关闭：是

## 症状

实机 CDP 在「幕僚与档案」断网测试与点击「刷新」（`runtime/tmp/v3-elastic-ux/elastic-report.json` `E6`）发现两重异常状态：
1. **错误被旧成功提示完全掩盖**：刚保存/新建席位留下绿色 `席位已保存。` 后，即使断网点击右上角「刷新」导致请求失败写入 `state.error`，面板顶部依然显示绿色 `席位已保存。`。
2. **`state.error` 既不可关闭又暴露原生英文**：关闭绿色 `notice` 后才露出底层报错 `Failed to fetch`，但横幅右侧没有 `×` 关闭按钮，用户无法主动消除，且中文界面下直接透出浏览器英文异常字符串。

## 根因（已确认）

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 此前将 `activeNotice = notice ?? relocateNotice` 置于 `state.error` 之前且点击「刷新」未清旧 `notice`；
- 关闭按钮渲染条件遗漏纯 `state.error` 分支，`dismissNotice` 未调用 `store.setError(undefined)`，且缺少网络异常中文化映射。

## 复现

1. 在「幕僚与档案」新增/保存任意席位，保持绿色 `席位已保存。` 横幅开启。
2. 断开网络后点击右上角「刷新」，观察横幅仍显示绿色成功提示。
3. 手动点 `×` 关闭绿色横幅，观察红底 `Failed to fetch` 出现且右侧无 `×` 关闭按钮。

## 修复关联

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（新增 `fmtErr` 映射中文网络错误文案；将 `storeErrNotice` 优先级置于旧成功 `notice` 之上；点击「刷新」与切 Tab/执行新操作前清理过时提示；对所有 `!isRelocating` 横幅渲染 `×` 并在 `dismissNotice` 中同步 `store.setError(undefined)`）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 点击「刷新」时清掉过时本地 `notice` 且让 `state.error` 优先展示不被旧成功提示遮盖，并为 `Failed to fetch` / `NetworkError` 等网络失败提供中文友好文案映射。
2. 对 `!isRelocating` 下渲染的 `state.error` 横幅同样展示 `[data-testid="dsha-cab-notice-close"]`（`×`），点击时调用 `store.setError(undefined)` 予以消除。
3. 补齐客户端单测，实机 CDP 断网/恢复场景验证通过且 `pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证保存绿横幅后断网刷新立刻切换为中文红底错误横幅（不含 `Failed to fetch`）且点击 `×` 清零 `store.error`；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-086-089-cdp/report.json`）：`okClass: "dsha-cab-notice ok"` → 断网刷新后 `errClass: "dsha-cab-notice err"`、`errText: "网络连接失败，无法连接幕僚服务，请检查网络或服务状态后重试。×"`、`hasCloseBtn: true`、`dismissed: true`。
