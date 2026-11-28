---
status: 已修
severity: P1
opened: 2026-11-28
---

# BUG-088：长无空格 URL/路径/文件名撑破「记忆冲突对比栏」与「右栏阅读器条目」导致严重横向溢出与文字裁切

> 严重级别：P1（重要）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 通过机械门禁 `pnpm check`（75 tests / 17 gates）与无头 Chrome CDP `1500×960` / `760×800` 双视口实测（`overflowPx = 0`、`clippedRightPx = 0`）｜去向：none（既定弹性防溢出布局修复）
> 可关闭：是

## 症状

当业务内容包含无空格长 URL、文件路径或长引文文件名时，以下两处容器发生明显横向溢出与内容裁断（实机 CDP 证据：`runtime/tmp/v3-elastic-ux/elastic-report.json` `E2`/`E3`）：
1. **「记忆冲突冻结队列」对比双栏**：在 `1500×960` 桌面端右栏盒子即撑出卡片右边框；在 `760×800` 窄视口下 `.dsha-cab-card` `scrollW` 达 `1780px` vs `clientW: 662px`，右侧对比框被裁切 `+1097px`。
2. **右栏 `SourceLinkedReader` 正文与超长引文**：`假设`/`建议` 与 `事实` 中的无空格长 URL 与 `.dsha-reader-cite` 在右栏右边界被硬截断。

## 根因（已确认）

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 中 `.dsha-cab-diff` 原为固定双列 `grid-template-columns:1fr 1fr;`，且 `.dsha-cab-box` 缺 `min-width:0;overflow-wrap:anywhere;word-break:break-word;`。
- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 中 `.dsha-reader-item` 缺 `min-width:0;overflow-wrap:anywhere;word-break:break-word;`，`.dsha-reader-cite` 设了 `white-space:nowrap` 且缺安全折行约束。

## 复现

1. 在 `shared/conflicts.json` 放入含 80+ 字符无空格 URL/路径的冲突，进入「幕僚与档案 → 档案与冲突」，在 `1500×960` 与 `760×800` 视口查看卡片。
2. 打开含无空格长 URL 与长文件名的交付包，在默认窄右栏查看「核验结论与事实」标签。

## 修复关联

- [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)（`.dsha-cab-diff` 升级为 `repeat(auto-fit,minmax(min(260px,100%),1fr))` 窄屏自动单列；`.dsha-cab-box`、`.dsha-reader-item`、`.dsha-reader-cite`、`.dsha-md-cite`、`.dsha-reader-mono` 补齐 `min-width:0;overflow-wrap:anywhere;word-break:break-word;`）
- [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)

## 修好定义

1. 为 `.dsha-cab-box`、`.dsha-reader-item` 补充 `min-width:0;overflow-wrap:anywhere;word-break:break-word;`；为 `.dsha-cab-diff` 增加自适应单列响应规则；为 `.dsha-reader-cite` 补充安全折行与最大宽度约束。
2. 补齐客户端单测校验相关 CSS 规则存在。
3. 实机 CDP 在 `1500×960` 与 `760×800` 下验证冲突卡片 `scrollWidth <= clientWidth`、`clippedRight` 为 0、右栏长 URL 完整折行显示，`pnpm check` 全绿。

## 验收证据

- 客户端单测：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) 验证 `.dsha-cab-diff`、`.dsha-cab-box`、`.dsha-reader-item` 与 `.dsha-reader-cite` 折行与响应式网格规则；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-086-089-cdp/report.json`）：
  - `1500×960`：冲突卡 `cardScrollW=1008 === cardClientW=1008`（`clippedRightPx=0`），右栏阅读器 `bodyScrollW=674 === bodyClientW=674`（`itemClippedRightPx=0`）；
  - `760×800`：冲突卡 `cardScrollW=632 === cardClientW=632`（`clippedRightPx=0`），右栏阅读器 `bodyScrollW=759 === bodyClientW=759`（`itemClippedRightPx=0`）。
